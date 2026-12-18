// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * migrate-names: the naming standard's renames (docs/naming.md) applied to a tree in one mechanical pass, read from the
 * same table check-names reads (naming/modules.json: each module's `migrate` row, the package `renames`).
 *
 * In the module's own tree: every move (`git mv`), every include of a moved header (quoted or relative, by what it
 * resolves to), every path that names a moved file, the include guard of each of its installed headers (rule 3, from
 * the path), its pc files' Cflags at the include root (rule 1), and each renamed package with its upgrade path for one
 * release (rule 6). In every tree, the module's or any other's: each old include spelling, directory, pkg-config name
 * (where pkg-config is asked), package name (where packaging names one) and word.
 *
 * One pass, so no replacement is replaced again; and idempotent: nothing a migration writes is a name it replaces, which
 * `migrateTableProblems` holds the table to, so a second run plans nothing.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { debStanza, fieldNames, guardOf, hyphenatedFile, upgradeFields, headerGuard, includePathOf, installable, placeOk, specStanza, treeFiles, type NamingModule, type NamingProblem, type NamingTable } from './naming.mjs';

export interface MigrateChange {
  /** the file as the tree names it before the migration, `:<line>` for a text change */
  file: string;
  kind: 'move' | 'include' | 'name' | 'guard' | 'pc' | 'package' | 'upgrade-path' | 'conflict' | 'repo' | 'library' | 'source' | 'tool' | 'hand' | 'old-name';
  detail: string;
}

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A source file whose bare identifiers are syntax: a name rewritten there must stay an identifier. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|c|h|cc|cpp|cxx|hh|hpp|hxx|py)$/;
const JS_FILE = /\.(?:[cm]?[jt]sx?)$/;
/** What a code file's line starts inside: a block comment, a template literal, a triple-quoted string, or code. */
type LexState = '' | 'block' | 'tpl' | "'''" | '"""';
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Lex one line of a code file from the state it starts in: whether `stop` falls in code (not in a string, a comment or a
 * regex literal), and the state the next line starts in. A light lexer: strings, comments, JS template and regex literals.
 * PRE: none (any line, any state, any path; a path of no code file lexes as plain code).
 * POST: the state the next line starts in is one of the five LexStates, never a stray string.
 */
function lexLine(line: string, start: LexState, rel: string, stop = -1): { code: boolean; state: LexState } {
  const js = JS_FILE.test(rel), py = rel.endsWith('.py');
  let st: LexState = start, q = '', re = false, cls = false;
  let prev = ''; // the last non-blank code character, to tell a regex literal from a division
  let result: { code: boolean; state: LexState } | undefined;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (i === stop) { result = { code: st === '' && !q && !re, state: st }; break; }
    if (st === 'block') { if (c === '*' && line[i + 1] === '/') { st = ''; i++; } continue; }
    if (st === "'''" || st === '"""') { if (line.startsWith(st, i)) { st = ''; i += 2; } else if (c === '\\') i++; continue; }
    if (st === 'tpl') { if (c === '\\') i++; else if (c === '`') st = ''; continue; }
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (re) { if (c === '\\') i++; else if (cls) { if (c === ']') cls = false; } else if (c === '[') cls = true; else if (c === '/') re = false; continue; }
    if ((py && c === '#') || (!py && c === '/' && line[i + 1] === '/')) { result = { code: false, state: st }; break; }
    if (!py && c === '/' && line[i + 1] === '*') { st = 'block'; i++; continue; }
    if (py && (line.startsWith("'''", i) || line.startsWith('"""', i))) { st = line.slice(i, i + 3) as LexState; i += 2; continue; }
    if (c === '"' || c === "'") { q = c; continue; }
    if (js && c === '`') { st = 'tpl'; continue; }
    if (js && c === '/' && (prev === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(prev) || /\b(?:return|typeof|case|in|of)\s*$/.test(line.slice(0, i)))) { re = true; continue; }
    if (!/\s/.test(c)) prev = c;
  }
  result ??= { code: stop >= line.length && st === '' && !q && !re, state: st };
  if (!['', 'block', 'tpl', "'''", '"""'].includes(result.state)) throw new Error(`lexLine: ${JSON.stringify(result.state)} is no lexer state`);
  return result;
}

/**
 * Each line's start state in a code file (undefined for any other file).
 * PRE: none (any text, any path).
 * POST: undefined for a path that is no code file; else one start state per line of `text`, the first line starting in code.
 */
function lexStarts(text: string, rel: string): LexState[] | undefined {
  if (!CODE_FILE.test(rel)) return undefined;
  const out: LexState[] = [];
  let st: LexState = '';
  for (const l of text.split('\n')) { out.push(st); st = lexLine(l, st, rel).state; }
  if (out.length !== text.split('\n').length || out[0] !== '') throw new Error(`lexStarts: ${rel}: one start state per line, the first in code`);
  return out;
}

/**
 * Why rewriting `hit` at `at` in `line` to `is` would change the token's syntax class, or undefined when it would not:
 * an identifier in code made a non-identifier, or a regex-escaped form.
 * PRE: none (any line, any offset, any rewrite).
 * POST: undefined, or a non-empty reason that names which of the two the rewrite would break.
 */
function syntaxBreak(line: string, at: number, hit: string, is: string, rel: string, start: LexState | undefined): string | undefined {
  const before = line.slice(0, at), after = line.slice(at + hit.length);
  let why: string | undefined;
  if ((before.endsWith('\\') && !/^[A-Za-z0-9_]/.test(hit)) || /^\\[/.-]/.test(after)) why = 'a regex-escaped form';
  else if (start !== undefined && IDENT.test(hit) && !IDENT.test(is) && lexLine(line, start, rel, at).code) why = 'an identifier in code, which the new name is not';
  if (why === '') throw new Error(`syntaxBreak: ${rel}: a break is named by a reason`);
  return why;
}

/** The include path a header row installs as, or undefined (a header no consumer includes by a path). */
const isOf = (h: { to?: string; is?: string }): string | undefined => h.is ?? (h.to ? includePathOf(h.to) : undefined);

/** Every spelling a header row replaces: `was`, and what followed `from`'s last include/. */
const wasOf = (h: { from?: string; was?: string[] }): string[] => {
  const def = h.from ? includePathOf(h.from) : undefined;
  return [...new Set([...(h.was ?? []), ...(def !== undefined ? [def] : [])])];
};

/** debhelper's per-package files: debian/<package>.<suffix>, moved with a renamed deb package. */
const DEB_SUFFIX = /^(install|dirs|docs|links|manpages|examples|info|lintian-overrides|maintscript|postinst|postrm|preinst|prerm|triggers|service|tmpfiles|sysusers|conffiles|symbols|shlibs|bash-completion|templates|config|cron\.d|default|logrotate|udev)$/;

/** A text file the pass may read: no NUL byte in its head, under 16 MiB. */
function readText(path: string): string | undefined {
  const st = statSync(path);
  if (!st.isFile() || st.size > 16 << 20) return undefined;
  const buf = readFileSync(path);
  if (buf.subarray(0, 8192).includes(0)) return undefined;
  return buf.toString('utf8');
}

/** Where a package-like name starts: after no name character, or right after a debhelper option (-p<pkg>, -N<pkg>, -X<path>). */
const PKG_LEFT = '(?:(?<![A-Za-z0-9_-])|(?<=(?<![A-Za-z0-9_])-[pNX]))';

/**
 * An RPM spec's Name, or undefined.
 * PRE: none (any text).
 * POST: undefined, or a non-empty name with no white space, read before %changelog.
 */
const specName = (text: string): string | undefined => {
  const name = /^Name:\s*(\S+)\s*$/m.exec(text.split(/^%changelog/m)[0])?.[1];
  if (name !== undefined && !/^\S+$/.test(name)) throw new Error(`specName: ${JSON.stringify(name)} is no package name`);
  return name;
};

/** A spec section line: its name and what follows it. */
const SECTION = /^%(package|description|prep|build|install|check|files|pre|post|preun|postun|pretrans|posttrans|preuntrans|postuntrans|triggerin|triggerun|triggerpostun|triggerprein|filetriggerin|filetriggerun|filetriggerpostun|transfiletriggerin|transfiletriggerun|transfiletriggerpostun|verifyscript|generate_buildrequires|conf|sourcelist|patchlist)\b(.*)$/;
/** The sections of the source, never of a package. */
const SOURCE_SECTIONS = new Set(['prep', 'build', 'install', 'check', 'generate_buildrequires', 'conf', 'sourcelist', 'patchlist']);
/** The preamble tags that are the main package's, not the source's. */
const PKG_TAG = /^(Requires(\([^)]*\))?|Provides|Obsoletes|Conflicts|Recommends|Suggests|Supplements|Enhances|OrderWithRequires)\s*:/i;

/**
 * A spec whose source package `was` is renamed `is`: Name says `is`, and every binary package keeps its name. The main
 * package's sections become `-n <was>` (its stanza `%package -n <was>`, with the preamble's Summary and the main package's
 * own tags, each with the comment above it), a relative subpackage `-n <was>-<sub>`, `%{name}` the old name it spelled.
 * A main package's tag inside a preamble conditional is left where it is and named as a conflict, to move by hand.
 * PRE: `was` and `is` are two package names (non-empty, no white space, not the same); refused with a throw otherwise.
 * POST: the text from %changelog on is unchanged; `Name:` says `is`; every change made is one entry of `changes`.
 * @throws Error naming the two names, when the PRE does not hold.
 */
export function sourceSpec(text: string, was: string, is: string): { text: string; changes: { line: number; detail: string; conflict?: boolean }[] } {
  if (!/^\S+$/.test(was) || !/^\S+$/.test(is) || was === is) throw new Error(`sourceSpec: ${JSON.stringify(was)} -> ${JSON.stringify(is)} is not a rename of a package name`);
  const cut = text.search(/^%changelog\b/m);
  const head = cut < 0 ? text : text.slice(0, cut);
  const tail = cut < 0 ? '' : text.slice(cut);
  const lines = head.split('\n');
  const changes: { line: number; detail: string; conflict?: boolean }[] = [];
  const first = lines.findIndex((l) => SECTION.test(l));
  const end = first < 0 ? lines.length : first;
  const NAME = /%\{name\}|%name\b/g;
  // does any section name the main package?
  const subOf = (rest: string): { sub?: string; explicit: boolean } => {
    const toks = rest.trim().split(/\s+/).filter(Boolean);
    if (toks.includes('-n')) return { explicit: true };
    for (let k = 0; k < toks.length; k++) {
      if (toks[k] === '--') break;
      if (toks[k].startsWith('-')) { if (/^-[fpPl]$/.test(toks[k])) k++; continue; }
      return { sub: toks[k], explicit: false };
    }
    return { explicit: false };
  };
  const main = lines.slice(end).some((l) => { const m = SECTION.exec(l); return m !== null && !SOURCE_SECTIONS.has(m[1]) && m[1] !== 'package' && !subOf(m[2]).explicit && subOf(m[2]).sub === undefined; });
  const pre: string[] = [];
  const stanza: string[] = [`%package -n ${was}`];
  let comments: string[] = [];
  let depth = 0;
  for (let i = 0; i < end; i++) {
    const l = lines[i];
    if (/^\s*#/.test(l)) { comments.push(l); continue; }
    if (/^%if/.test(l)) depth++;
    else if (/^%endif/.test(l)) depth--;
    if (/^Name\s*:/.test(l)) { pre.push(...comments, l.replace(/^(Name\s*:\s*)\S+/, `$1${is}`)); comments = []; changes.push({ line: i + 1, detail: `Name: ${was} -> ${is}` }); continue; }
    if (main && /^Summary\s*:/i.test(l)) { pre.push(...comments, l); stanza.push(l); comments = []; continue; }
    if (main && PKG_TAG.test(l)) {
      if (depth > 0) { changes.push({ line: i + 1, detail: `${l.trim()}: the main package's tag inside a conditional, not moved to %package -n ${was}`, conflict: true }); }
      else { stanza.push(...comments, l.replace(NAME, was)); comments = []; changes.push({ line: i + 1, detail: `${l.trim()} -> %package -n ${was}` }); continue; }
    }
    pre.push(...comments, l.replace(NAME, was));
    comments = [];
  }
  pre.push(...comments);
  const body: string[] = [];
  for (let i = end; i < lines.length; i++) {
    const l = lines[i];
    const m = SECTION.exec(l);
    if (!m || SOURCE_SECTIONS.has(m[1])) { body.push(l.replace(NAME, was)); continue; }
    const s = subOf(m[2]);
    let to = l;
    if (s.sub !== undefined) to = `%${m[1]}${m[2].replace(new RegExp(`(\\s)${esc(s.sub)}(?=\\s|$)`), `$1-n ${was}-${s.sub}`)}`;
    else if (!s.explicit && m[1] !== 'package') to = `%${m[1]} -n ${was}${m[2]}`;
    to = to.replace(NAME, was);
    if (to !== l) changes.push({ line: i + 1, detail: `${l.trim()} -> ${to.trim()}` });
    body.push(to);
  }
  const out = main && first >= 0 ? [...pre, ...stanza, '', ...body] : [...pre, ...body];
  const result = out.join('\n') + tail;
  if (!result.endsWith(tail)) throw new Error('sourceSpec: the text from %changelog on is changed');
  return { text: result, changes };
}

/**
 * A spec whose subpackage `old` is renamed to the spec's Name: it becomes the main package. Its stanza's tags join the
 * preamble (its Summary in place of the preamble's), and each of its sections (`%description -n <old>`, `%files -n <old>`,
 * a scriptlet) becomes the main package's.
 * PRE: none; a spec with no `%package -n <old>` is answered unchanged.
 * POST: the text from %changelog on is unchanged; no section before it names `-n <old>`; every change is one entry of `changes`.
 */
export function mainSpec(text: string, old: string): { text: string; changes: { line: number; detail: string }[] } {
  const cut = text.search(/^%changelog\b/m);
  const head = cut < 0 ? text : text.slice(0, cut);
  const tail = cut < 0 ? '' : text.slice(cut);
  const lines = head.split('\n');
  const changes: { line: number; detail: string }[] = [];
  const pkg = new RegExp(`^%package\\s+-n\\s+${esc(old)}\\s*$`);
  const k = lines.findIndex((l) => pkg.test(l));
  if (k < 0) return { text, changes };
  let end = k + 1;
  while (end < lines.length && !SECTION.test(lines[end])) end++;
  const tags = lines.slice(k + 1, end);
  while (tags.length && tags[tags.length - 1].trim() === '') tags.pop();
  const summary = tags.find((l) => /^Summary\s*:/i.test(l));
  const moved = tags.filter((l) => l !== summary);
  changes.push({ line: k + 1, detail: `%package -n ${old} -> the main package` });
  const named = new RegExp(`^(%[A-Za-z_]+\\b.*?)\\s+-n\\s+${esc(old)}(?=\\s|$)`);
  const body: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (i >= k && i < end) continue;
    const m = SECTION.exec(lines[i]) ? named.exec(lines[i]) : null;
    if (m) { body.push(lines[i].replace(named, '$1')); changes.push({ line: i + 1, detail: `${lines[i].trim()} -> ${body[body.length - 1].trim()}` }); }
    else body.push(lines[i]);
  }
  // the preamble ends at the first section; its trailing blank lines stay after what joins it
  let first = body.findIndex((l) => SECTION.test(l));
  if (first < 0) first = body.length;
  let at = first;
  while (at > 0 && body[at - 1].trim() === '') at--;
  const pre = body.slice(0, at).map((l) => (summary !== undefined && /^Summary\s*:/i.test(l) ? summary : l));
  const joined = [...pre, ...moved, ...body.slice(at)];
  const result = joined.join('\n') + tail;
  if (!result.endsWith(tail) || joined.some((l) => pkg.test(l))) throw new Error(`mainSpec: the text from %changelog on is changed, or the stanza of ${old} is left`);
  return { text: result, changes };
}

/**
 * The problems of the table's migrate rows: what would make a migration incomplete, ambiguous, or not idempotent, and
 * a review row off the rule it declares.
 * PRE: none (a malformed row is a problem reported, never a throw).
 * POST: one `naming.table` problem per fault found, each naming the module; an empty list is a table migrate-names may run.
 */
export function migrateTableProblems(table: NamingTable, file = 'naming/modules.json'): NamingProblem[] {
  const out: NamingProblem[] = [];
  const p = (message: string) => out.push({ file, rule: 'naming.table', message });
  const olds = new Map<string, string>(); // an old spelling -> the module that replaces it
  const news: [string, string][] = [];
  for (const m of table.modules) {
    const g = m.migrate;
    if (!g) continue;
    for (const h of g.headers ?? []) {
      if (!h.from && !h.was?.length) p(`${m.module}: a header row names nothing it replaces (from or was)`);
      if ((h.from === undefined) !== (h.to === undefined)) p(`${m.module}: the header row ${h.from ?? h.to}: a move names both from and to`);
      const is = isOf(h);
      if (h.was?.length && is === undefined) p(`${m.module}: the header row ${h.from ?? h.was.join(', ')} spells was but no include path (is, or a to under include/)`);
      if (is !== undefined && !placeOk(m, is)) p(`${m.module}: the header row ${h.from ?? h.was?.join(', ')} installs <${is}>, off the place rule`);
      if (is !== undefined && hyphenatedFile(is) !== undefined) p(`${m.module}: the header row ${h.from ?? h.was?.join(', ')} installs <${is}>, a file name with a hyphen (rule 9)`);
      for (const w of wasOf(h)) {
        if (olds.has(w) && olds.get(w) !== m.module) p(`the include spelling ${w} is replaced by ${olds.get(w)} and by ${m.module}`);
        olds.set(w, m.module);
      }
      if (is !== undefined) news.push([is, m.module]);
      if (h.to) news.push([h.to, m.module]);
    }
    for (const x of g.pc ?? []) news.push([x.is, m.module]);
    for (const x of g.dirs ?? []) {
      if (!x.was) p(`${m.module}: a dirs row with no was`);
      // rule 1 has no exception (owner 2026-12-14): no directory becomes the include root
      if (!x.is) p(`${m.module}: the dirs row ${x.was} renames it to the include root: no module installs there (rule 1)`);
      else news.push([x.is, m.module]);
    }
    for (const x of g.words ?? []) news.push([x.is, m.module]);
    for (const x of g.files ?? []) news.push([x.to, m.module]);
    // the review rows, held to the rules they declare (docs/naming.md): a repository carries the module name, a library is
    // lib<module>[-<part>], a tool <module>-<what>, the source package the module's name
    if (g.repo) {
      if (g.repo.is !== m.repo) p(`${m.module}: the repository row renames to ${g.repo.is}, not the module's repository ${m.repo}`);
      if (!table.forges?.length) p(`${m.module}: a repository row, and no forges in the table to name a repository under`);
      news.push([g.repo.is, m.module]);
    }
    for (const x of g.libs ?? []) {
      const lib = `lib${m.module}`;
      if (!x.was.startsWith('lib')) p(`${m.module}: the library row ${x.was} names no library (lib<name>)`);
      if (x.is !== lib && !x.is.startsWith(`${lib}-`)) p(`${m.module}: the library ${x.is} is neither ${lib} nor ${lib}-<part>`);
      news.push([x.is, m.module]);
    }
    for (const x of g.tools ?? []) {
      if (!x.is.startsWith(`${m.module}-`)) p(`${m.module}: the tool ${x.is} is not ${m.module}-<what>`);
      news.push([x.is, m.module]);
    }
    if (g.source && g.source.is !== m.module) p(`${m.module}: the source package ${g.source.is} is not the module's name, ${m.module}`);
  }
  // idempotent: no name a migration writes contains, at a token boundary, a name a migration replaces
  const replaced = table.modules.flatMap((m) => [
    ...(m.migrate?.headers ?? []).flatMap((h) => [...wasOf(h).filter((w) => w.includes('/')), ...(h.from ? [h.from] : [])]),
    ...(m.migrate?.pc ?? []).map((x) => x.was),
    ...(m.migrate?.dirs ?? []).map((x) => `${x.was}/`),
    ...(m.migrate?.words ?? []).map((x) => x.was),
    ...(m.migrate?.files ?? []).map((x) => x.from),
    ...(m.migrate?.repo ? [m.migrate.repo.was] : []),
    ...(m.migrate?.libs ?? []).map((x) => x.was),
    ...(m.migrate?.tools ?? []).map((x) => x.was),
  ]);
  for (const [n, mod] of news) {
    for (const o of replaced) {
      if (!o || o === n) { if (o === n) p(`${mod}: ${n} is both a name it writes and a name a migration replaces`); continue; }
      if (new RegExp(`(?<![A-Za-z0-9_.-])${esc(o)}(?![A-Za-z0-9_])`).test(n)) p(`${mod}: the new name ${n} contains ${o}, a name a migration replaces: a second run would rename it again`);
    }
  }
  if (!out.every((x) => x.rule === 'naming.table' && x.file === file)) throw new Error('migrateTableProblems: every problem is a naming.table problem of the table file');
  return out;
}

/** The literal replacements of the one global pass: longest first, each with what it reports as. */
interface Lit { was: string; is: string; kind: MigrateChange['kind']; left: string; right: string }

/**
 * Plan the migration of the tree at `root`, module `m`: the moves, the new text of each file it changes (by its new
 * path), and one change per rename. Nothing is written.
 * PRE: `root` is a directory; refused with a throw otherwise.
 * POST: nothing under `root` is written; every move and every changed text is named by at least one change.
 * @throws Error naming `root`, when it is not a directory.
 */
export function planMigration(root: string, table: NamingTable, m: NamingModule): { moves: [string, string][]; texts: Map<string, string>; changes: MigrateChange[] } {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`planMigration: ${root} is not a directory`);
  const files = treeFiles(root);
  const have = new Set(files);
  const changes: MigrateChange[] = [];
  const keep = (rel: string) => (table.keep ?? []).some((k) => rel === k || rel.endsWith(`/${k}`));
  const own = m.migrate ?? {};
  const renames = table.renames?.packages ?? [];

  // the moves of the module's own tree
  const moves = new Map<string, string>();
  const move = (from: string, to: string) => {
    if (from === to || !have.has(from) || moves.has(from)) return;
    if (have.has(to) && !moves.has(to)) { changes.push({ file: from, kind: 'conflict', detail: `${to} exists: not moved` }); return; }
    moves.set(from, to);
  };
  for (const h of own.headers ?? []) if (h.from && h.to) move(h.from, h.to);
  for (const x of own.pc ?? []) if (x.from && x.to) move(x.from, x.to);
  for (const x of own.files ?? []) move(x.from, x.to);
  for (const r of renames.filter((x) => x.module === m.module)) {
    for (const f of files) {
      if (r.kind === 'deb' && f.startsWith('debian/') && !f.slice(7).includes('/') && f.startsWith(`debian/${r.old}.`) && DEB_SUFFIX.test(f.slice(8 + r.old.length))) move(f, `debian/${r.new}.${f.slice(8 + r.old.length)}`);
      if (r.kind === 'rpm' && posix.basename(f) === `${r.old}.spec` && /^Name:\s*(\S+)\s*$/m.exec(readFileSync(join(root, f), 'utf8'))?.[1] === r.old) move(f, posix.join(posix.dirname(f), `${r.new}.spec`));
    }
  }
  // the review rows' moves in the module's own tree: the files named after a library, every path segment named after a
  // tool, the spec named after the source package
  const moveKind = new Map<string, MigrateChange['kind']>();
  const rowMove = (from: string, to: string, kind: MigrateChange['kind']) => { move(from, to); if (moves.get(from) === to) moveKind.set(from, kind); };
  for (const f of files) {
    const b = posix.basename(f);
    for (const x of own.libs ?? []) if (b.startsWith(x.was) && !/^[A-Za-z_]/.test(b.slice(x.was.length))) rowMove(f, posix.join(posix.dirname(f), x.is + b.slice(x.was.length)), 'library');
    const to = f.split('/').map((seg) => { const x = (own.tools ?? []).find((t) => seg === t.was || seg.startsWith(`${t.was}.`)); return x ? x.is + seg.slice(x.was.length) : seg; }).join('/');
    if (to !== f) rowMove(f, to, 'tool');
    if (own.source && b === `${own.source.was}.spec` && specName(readFileSync(join(root, f), 'utf8')) === own.source.was) rowMove(f, posix.join(posix.dirname(f), `${own.source.is}.spec`), 'source');
  }
  for (const [from, to] of moves) changes.push({ file: from, kind: moveKind.get(from) ?? 'move', detail: `-> ${to}` });
  const newPath = (rel: string) => moves.get(rel) ?? rel;

  // the module's headers by where they were: for an include its own tree spells by a relative or bare name
  const ownHeaders = (own.headers ?? []).filter((h) => h.from && h.to) as { from: string; to: string; is?: string; was?: string[] }[];
  const headerOld = new Map<string, string>(); // an old include spelling (slashless too) -> the new include path, every module's
  for (const mod of table.modules) for (const h of mod.migrate?.headers ?? []) { const is = isOf(h); if (is !== undefined) for (const w of wasOf(h)) headerOld.set(w, is); }

  // what a path built in pieces may name: an old include spelling with a directory, a path the own tree moves
  const pieceOld = [...[...headerOld.keys()].filter((w) => w.includes('/')), ...moves.keys()].sort((a, b) => b.length - a.length);
  // the global pass: include spellings with a directory, the own tree's moved paths, directories, words
  const lits: Lit[] = [];
  const L = '(?<![A-Za-z0-9_.-])', R = '(?![A-Za-z0-9_])';
  for (const [w, is] of headerOld) if (w.includes('/')) lits.push({ was: w, is, kind: 'include', left: L, right: R });
  for (const [from, to] of moves) lits.push({ was: from, is: to, kind: moveKind.get(from) ?? 'name', left: L, right: R });
  for (const mod of table.modules) {
    for (const d of mod.migrate?.dirs ?? []) {
      lits.push({ was: `${d.was}/`, is: `${d.is}/`, kind: 'name', left: L, right: '' });
      lits.push({ was: `/${d.was}`, is: `/${d.is}`, kind: 'name', left: '', right: '(?![A-Za-z0-9_./-])' });
    }
    // a word: never inside a longer word; a `stem` row is renamed with what follows it too (-devel, 0, .so)
    for (const w of mod.migrate?.words ?? []) lits.push({ was: w.was, is: w.is, kind: 'name', left: !/^[A-Za-z0-9_]/.test(w.was) ? '' : w.stem ? '(?<![A-Za-z0-9_])' : '(?<![A-Za-z0-9_-])', right: !/[A-Za-z0-9_]$/.test(w.was) ? '' : w.stem ? '(?![A-Za-z_])' : '(?![A-Za-z0-9_]|-[A-Za-z0-9])' });
  }
  // a file renamed in its own directory, named bare by its tree (a Makefile's list, a comment): when no other file of
  // the tree carries its old name or its new one, the bare name is that file's wherever the tree spells it
  const base = (f: string) => posix.basename(f);
  const baseCount = new Map<string, number>();
  for (const f of files) baseCount.set(base(f), (baseCount.get(base(f)) ?? 0) + 1);
  for (const [from, to] of moves) {
    if (posix.dirname(from) !== posix.dirname(to) || baseCount.get(base(from)) !== 1 || baseCount.has(base(to))) continue;
    lits.push({ was: base(from), is: base(to), kind: moveKind.get(from) ?? 'name', left: L, right: R });
  }
  // a repository renamed: named under a forge (Open-Mixer/<repo>, a URL), or by an issue reference (<repo>#12); never a
  // longer name that starts with it (a helper <repo>.sh, a library lib<repo>)
  for (const mod of table.modules) {
    const r = mod.migrate?.repo;
    if (!r) continue;
    for (const f of table.forges ?? []) lits.push({ was: `${f}/${r.was}`, is: `${f}/${r.is}`, kind: 'repo', left: L, right: '(?![A-Za-z0-9_-]|\\.(?!git\\b)[A-Za-z0-9])' });
    lits.push({ was: r.was, is: r.is, kind: 'repo', left: L, right: '(?=#[0-9])' });
    // and before a path in it: <repo>:<path> (omx-clap:lv2/core/lv2_core.h), never followed by prose
    lits.push({ was: r.was, is: r.is, kind: 'repo', left: L, right: '(?=:[A-Za-z0-9_.-]+/)' });
  }
  // a tool renamed: its package and its command, the one word, a debhelper option's (-p<pkg>, -N<pkg>) too
  for (const mod of table.modules) for (const x of mod.migrate?.tools ?? []) lits.push({ was: x.was, is: x.is, kind: 'tool', left: PKG_LEFT, right: '(?![A-Za-z0-9_]|-[A-Za-z0-9])' });
  const dirRows = new Set(table.modules.flatMap((x) => (x.migrate?.dirs ?? []).map((d) => d.was)));
  // longest first; of one spelling, the one with a condition (a right context) first
  lits.sort((a, b) => b.was.length - a.was.length || b.right.length - a.right.length || (a.was < b.was ? -1 : 1));
  const globalRe = lits.length ? new RegExp(lits.map((l) => `(${l.left}${esc(l.was)}${l.right})`).join('|'), 'g') : undefined;

  // pkg-config names, where pkg-config is asked for one
  const pcs = table.modules.flatMap((x) => x.migrate?.pc ?? []).sort((a, b) => b.was.length - a.was.length);
  // a pkg-config name, never a library file of the same name (libomx-contract-domain.so.0 is the ABI's, rule 4)
  const pcAlt = pcs.map((x) => esc(x.was)).join('|');
  // a path segment (../libdiginet, Open-Mixer/libdiginet.git) names a directory or a repository, never a pkg-config name
  const pcRe = pcs.length ? new RegExp(`(?<![A-Za-z0-9_.+/-])(${pcAlt})(?![A-Za-z0-9_+/-]|\\.(?:so|a|git)\\b)`, 'g') : undefined;
  // a pc file named anywhere: <name>.pc
  const pcFileRe = pcs.length ? new RegExp(`(?<![A-Za-z0-9_.+-])(${pcAlt})(?=\\.pc\\b)`, 'g') : undefined;
  const pcIs = new Map(pcs.map((x) => [x.was, x.is]));
  // a library renamed, after the pkg-config names (a pc name of the same spelling is the pc row's): the name and what it
  // starts (.so.0, 0, -dev, -devel), and its link flag -l<name>
  const libLits = table.modules.flatMap((mod) => (mod.migrate?.libs ?? []).flatMap((x) => [
    { was: x.was, is: x.is, left: PKG_LEFT, right: '(?![A-Za-z_])' },
    { was: `-l${x.was.slice(3)}`, is: `-l${x.is.slice(3)}`, left: '(?<![A-Za-z0-9_])', right: '(?![A-Za-z0-9_-])' },
  ])).sort((a, b) => b.was.length - a.was.length);
  const libRe = libLits.length ? new RegExp(libLits.map((l) => `(${l.left}${esc(l.was)}${l.right})`).join('|'), 'g') : undefined;
  // a line that asks pkg-config, a pc file's own fields, or a shell list named for pc files (for pc in ...; PC_NAMES=...)
  const pcLine = (rel: string, line: string) => /pkg-config|PKG_CONFIG|pkgconfig|PKG_CHECK_MODULES|\bdependency\(/.test(line) || (/\.pc(\.in)?$/.test(rel) && /^\s*(Name|Requires(\.private)?|Conflicts)\s*:/.test(line))
    || /\bfor\s+(?:[A-Za-z0-9]+_)?pcs?(?:_[A-Za-z0-9]+)?\s+in\s/i.test(line) || /^\s*(?:export\s+)?(?:[A-Za-z0-9]+_)?pcs?(?:_[A-Za-z0-9]+)?\s*[:?+]?=/i.test(line);

  // package names, where packaging names one
  const pkgRe = (kind: 'rpm' | 'deb') => {
    const rs = renames.filter((r) => r.kind === kind).sort((a, b) => b.old.length - a.old.length);
    return rs.length ? { re: new RegExp(`(?<![A-Za-z0-9_.+-])(${rs.map((r) => esc(r.old)).join('|')})(?![A-Za-z0-9_.+-])`, 'g'), to: new Map(rs.map((r) => [r.old, r.new])) } : undefined;
  };
  const rpmPkg = pkgRe('rpm'), debPkg = pkgRe('deb');
  const RPM_FIELD = /^(Name|Requires|BuildRequires|Recommends|Suggests|Supplements|Enhances|Conflicts|OrderWithRequires)(\([^)]*\))?\s*:|^%(package|files|description|pre|post|preun|postun|pretrans|posttrans)\b.*\s-n\s/;
  const DEB_FIELD = /^(Source|Package|Depends|Pre-Depends|Recommends|Suggests|Enhances|Build-Depends|Build-Depends-Indep|Build-Depends-Arch|Conflicts)\s*:/i;

  const texts = new Map<string, string>();
  const oldGuards = new Map<string, string>(); // an include guard the pass renamed -> its new spelling
  // debian/changelog is history, kept; only the source package each entry names follows a rename (dpkg reads it)
  const debName = (name: string): string | undefined => {
    const r = renames.find((x) => x.kind === 'deb' && x.old === name);
    if (r) return r.new;
    if (own.source?.was === name) return own.source.is;
    for (const mod of table.modules) for (const w of mod.migrate?.words ?? []) if (w.was === name) return w.is;
    return undefined;
  };
  for (const rel of files) {
    if (rel === 'debian/changelog') {
      const text = readFileSync(join(root, rel), 'utf8');
      let n = 0;
      const out = text.replace(/^([a-z0-9][a-z0-9.+-]+)(?= \()/gm, (name: string) => {
        const to = debName(name);
        if (to === undefined) return name;
        n++;
        return to;
      });
      if (n) { texts.set(rel, out); changes.push({ file: rel, kind: 'package', detail: `the source package of ${n} entries` }); }
      continue;
    }
    if (keep(rel)) continue;
    let text = readText(join(root, rel));
    if (text === undefined) continue;
    const isSpec = rel.endsWith('.spec');
    const isControl = rel === 'debian/control';
    let changed = false;
    // the source package renamed: its spec's Name, every binary package it builds keeping its name
    if (isSpec && own.source && specName(text) === own.source.was) {
      const s = sourceSpec(text, own.source.was, own.source.is);
      for (const c of s.changes) changes.push({ file: `${rel}:${c.line}`, kind: c.conflict ? 'conflict' : 'source', detail: c.detail });
      if (s.text !== text) { text = s.text; changed = true; }
    }
    // a subpackage renamed to the spec's Name is its main package now (omx-clap-libs -> omx-clap)
    if (isSpec) {
      const main = specName(text);
      for (const r of renames.filter((x) => x.kind === 'rpm' && x.module === m.module && x.new === main)) {
        const s = mainSpec(text, r.old);
        for (const c of s.changes) changes.push({ file: `${rel}:${c.line}`, kind: 'package', detail: c.detail });
        if (s.text !== text) { text = s.text; changed = true; }
      }
    }
    const lines = text.split('\n');
    let inChangelog = false, debField = '';
    const starts = lexStarts(text, rel);
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      const at = `${rel}:${i + 1}`;
      if (isSpec && /^%changelog\b/.test(line)) inChangelog = true;
      if (inChangelog) continue;
      if (isControl) {
        const f = /^([A-Za-z-]+)\s*:/.exec(line);
        if (f) debField = f[1];
        else if (!/^[ \t]/.test(line)) debField = '';
      }
      // the upgrade path a renamed package carries names the old name on purpose (rule 6)
      if ((isSpec || isControl) && (/^(Obsoletes|Provides|Replaces|Breaks)\s*:/i.test(line) || /^# the upgrade path from /.test(line) || (isControl && /^[ \t]/.test(line) && /^(Provides|Replaces|Breaks)$/i.test(debField)))) continue;
      const before = line;
      // a rewrite that would change the token's syntax class is left as it is and named for hand work; `groups` ends
      // with the replace callback's offset and the whole line
      const broken = (hit: string, is: string, groups: unknown[]): boolean => {
        const why = syntaxBreak(groups[groups.length - 1] as string, groups[groups.length - 2] as number, hit, is, rel, starts?.[i]);
        if (why !== undefined) changes.push({ file: at, kind: 'hand', detail: `${hit} -> ${is || '(the include root)'}: ${why}, left for hand work` });
        return why !== undefined;
      };
      // 0. debian/control's Source, the source package renamed
      if (isControl && own.source) line = line.replace(new RegExp(`^(Source:[ \\t]*)${esc(own.source.was)}(?=[ \\t]*$)`), (_all, pre: string) => { changes.push({ file: at, kind: 'source', detail: `the source package ${own.source!.was} -> ${own.source!.is}` }); return `${pre}${own.source!.is}`; });
      // 1. include directives: by what they resolve to
      line = line.replace(/^([ \t]*#[ \t]*include[ \t]*)([<"])([^>"\n]+)([>"])/, (all, pre: string, open: string, p: string) => {
        let is: string | undefined;
        let quoted: string | undefined;
        if (headerOld.has(p) && (open === '<' || p.includes('/'))) is = headerOld.get(p);
        else if (open === '"') {
          const resolved = posix.normalize(posix.join(posix.dirname(rel), p));
          let h = ownHeaders.find((x) => x.from === resolved);
          if (!h && !have.has(resolved) && !p.startsWith('.')) {
            const c = ownHeaders.filter((x) => x.from === p || includePathOf(x.from) === p || x.from.endsWith(`/${p}`));
            if (c.length === 1) h = c[0];
          }
          // a quoted name the tree holds no file of is found on the include path: the installed header, renamed
          if (!h && headerOld.has(p) && !baseCount.has(posix.basename(p))) is = headerOld.get(p);
          if (h) {
            const inc = isOf(h);
            if (inc !== undefined && includePathOf(h.to) !== undefined) is = inc;
            else quoted = p.slice(0, p.length - posix.basename(p).length) + posix.basename(h.to);
          }
        }
        if (is !== undefined) { changes.push({ file: at, kind: 'include', detail: `${open}${p}${open === '<' ? '>' : '"'} -> <${is}>` }); return `${pre}<${is}>`; }
        if (quoted !== undefined && quoted !== p) { changes.push({ file: at, kind: 'include', detail: `"${p}" -> "${quoted}"` }); return `${pre}"${quoted}"`; }
        return all;
      });
      // 1b. a packaging line that installs one old header path, or a whole old directory whose headers moved into a
      // module's directory: the new path, or one line per header it held (a dirs row renames a directory whole instead)
      if ((isSpec || /^debian\/[^/]+\.install$/.test(rel)) && !/\*/.test(line)) {
        const pk = /^(\s*(?:%dir\s+)?)((?:\/?usr\/include|%\{_includedir\})\/)(\S+?)\/?\s*$/.exec(line);
        if (pk && !dirRows.has(pk[3])) {
          const one = headerOld.get(pk[3]);
          // the headers it held, at any depth: the tree's own module's when it renames any (with the headers no row moves,
          // by the names they kept), else every module's
          const heldOf = (rows: [string, string][]) => [...new Set(rows.filter(([w]) => w.startsWith(`${pk[3]}/`)).map(([, is]) => is))].sort();
          const ownOld = (own.headers ?? []).flatMap((h) => { const is = isOf(h); return is === undefined ? [] : wasOf(h).map((w): [string, string] => [w, is]); });
          const kept: [string, string][] = heldOf(ownOld).length ? files.filter((f) => f.endsWith('.h') && installable(f) && !moves.has(f)).flatMap((f) => { const inc = includePathOf(f); return inc === undefined ? [] : [[inc, inc] as [string, string]]; }) : [];
          const held = one === undefined && !pk[1].includes('%dir') ? (heldOf(ownOld).length ? heldOf([...ownOld, ...kept]) : heldOf([...headerOld])) : [];
          if (one !== undefined) line = `${pk[1]}${pk[2]}${one}`;
          // a directory whose headers all stay under it is installed whole, as it was (its subdirectories with it)
          else if (held.length && !held.every((is) => is.startsWith(`${pk[3]}/`))) line = held.map((is) => `${pk[1]}${pk[2]}${is}`).join('\n');
          if (line !== before) changes.push({ file: at, kind: 'include', detail: `${pk[2]}${pk[3]} -> ${one ?? held.join(', ')}` });
        }
      }
      // a path built in pieces (os.path.join(ROOT, "include", "omxdsp", "x.h")) is never edited piece by piece: when the
      // pieces joined name an old spelling it is named for hand work
      if (starts !== undefined) {
        for (const call of line.matchAll(/\bjoin\(([^()]*)\)/g)) {
          const runs: string[][] = [[]];
          for (const arg of call[1].split(',')) {
            const lit = /^\s*(['"])([^'"]*)\1\s*$/.exec(arg);
            if (lit) runs[runs.length - 1].push(lit[2]);
            else if (runs[runs.length - 1].length) runs.push([]);
          }
          for (const run of runs.filter((r) => r.length > 1)) {
            const joined = run.join('/');
            const old = pieceOld.find((w) => new RegExp(`(?<![A-Za-z0-9_.-])${esc(w)}(?![A-Za-z0-9_])`).test(joined));
            if (old !== undefined) changes.push({ file: at, kind: 'hand', detail: `${joined}: a path built in pieces names ${old}, left for hand work` });
          }
        }
      }
      // 2. the global pass: one alternation, so nothing written is read again
      if (globalRe) line = line.replace(globalRe, (hit: string, ...groups: unknown[]) => {
        const l = lits[groups.findIndex((g) => g !== undefined)];
        if (broken(hit, l.is, groups)) return hit;
        changes.push({ file: at, kind: l.kind, detail: `${hit} -> ${l.is || '(the include root)'}` });
        return l.is;
      });
      // 3. pkg-config names
      const pcHit = (hit: string, ...groups: unknown[]) => {
        if (broken(hit, pcIs.get(hit)!, groups)) return hit;
        changes.push({ file: at, kind: 'pc', detail: `${hit} -> ${pcIs.get(hit)}` });
        return pcIs.get(hit)!;
      };
      // a pc file named by its path (pkgconfig/<name>.pc) first: the bare name never follows a slash
      if (pcFileRe) line = line.replace(pcFileRe, pcHit);
      if (pcRe && pcLine(rel, line)) line = line.replace(pcRe, pcHit);
      // 3b. library names, after the pkg-config names
      if (libRe) line = line.replace(libRe, (hit: string, ...groups: unknown[]) => {
        const l = libLits[groups.findIndex((g) => g !== undefined)];
        if (broken(hit, l.is, groups)) return hit;
        changes.push({ file: at, kind: 'library', detail: `${hit} -> ${l.is}` });
        return l.is;
      });
      // 4. package names: an RPM spec's package lines, debian/control's relation fields (never the upgrade path's own)
      if (isSpec && rpmPkg && RPM_FIELD.test(line)) line = line.replace(rpmPkg.re, (hit: string) => { changes.push({ file: at, kind: 'package', detail: `${hit} -> ${rpmPkg.to.get(hit)}` }); return rpmPkg.to.get(hit)!; });
      if (isControl) {
        if (debPkg && DEB_FIELD.test(`${debField}:`)) line = line.replace(debPkg.re, (hit: string) => { changes.push({ file: at, kind: 'package', detail: `${hit} -> ${debPkg.to.get(hit)}` }); return debPkg.to.get(hit)!; });
      }
      // 5. the module's own pc files: Cflags at the include root (rule 1: a consumer spells <module>/x.h)
      if (/\.pc(\.in)?$/.test(rel) && /^Cflags\s*:/.test(line)) {
        const root1 = line.replace(/-I(\$\{includedir\}|@includedir@)\/[^\s]+/g, '-I$1');
        const dedup = root1.replace(/(-I\S+)((?:\s+\S+)*?)\s+\1(?=\s|$)/g, '$1$2');
        if (dedup !== line) { changes.push({ file: at, kind: 'pc', detail: 'Cflags -I at the include root' }); line = dedup; }
      }
      if (line !== before) { lines[i] = line; changed = true; }
    }
    let out = lines.join('\n');
    // 6. the include guard of each installed header of the module, from its path
    const dest = newPath(rel);
    if (dest.endsWith('.h') && installable(dest)) {
      const inc = includePathOf(dest);
      const g = headerGuard(out);
      if (inc !== undefined && placeOk(m, inc) && g !== undefined && g !== '#pragma once' && g !== guardOf(inc)) {
        out = out.replace(new RegExp(`\\b${esc(g)}\\b`, 'g'), guardOf(inc));
        oldGuards.set(g, guardOf(inc));
        changes.push({ file: rel, kind: 'guard', detail: `${g} -> ${guardOf(inc)}` });
        changed = true;
      }
    }
    if (changed) texts.set(dest, out);
  }

  // 7. the upgrade path of each package of the module the standard renamed (rule 6), for one release
  for (const r of renames.filter((x) => x.module === m.module)) {
    const targets = r.kind === 'rpm' ? files.filter((f) => f.endsWith('.spec') && installable(f)) : files.filter((f) => f === 'debian/control');
    for (const f of targets) {
      const dest = newPath(f);
      const text = texts.get(dest) ?? readFileSync(join(root, f), 'utf8');
      const st = (r.kind === 'rpm' ? specStanza : debStanza)(text, r.new);
      if (st === undefined) continue;
      const fields = upgradeFields(r);
      const missing = fields.filter((x) => !fieldNames(st, x, r.old));
      if (!missing.length) continue;
      let add: string;
      let at: number;
      if (r.kind === 'rpm') {
        const lines = missing.map((x) => `${x}: ${r.old} ${x === 'Obsoletes' ? '<' : '='} %{version}-%{release}`);
        add = `# the upgrade path from ${r.old} (omx-contract docs/naming.md, rule 6): it goes in the next release\n${lines.join('\n')}\n`;
        const sum = /^Summary:.*\n/m.exec(st);
        at = text.indexOf(st) + (sum ? sum.index + sum[0].length : st.indexOf('\n') + 1);
      } else {
        const lines = missing.map((x) => `${x}: ${r.old} (<< \${binary:Version})`);
        add = `# the upgrade path from ${r.old} (omx-contract docs/naming.md, rule 6): it goes in the next release\n${lines.join('\n')}\n`;
        const desc = /^Description:/m.exec(st);
        at = text.indexOf(st) + (desc ? desc.index : st.length + 1);
      }
      texts.set(dest, text.slice(0, at) + add + text.slice(at));
      changes.push({ file: f, kind: 'upgrade-path', detail: `${r.new}: ${missing.join(', ')} ${r.old}` });
    }
  }
  // 8. an old name left in a script or test: a sed/grep pattern spells it as a regex (OMXDSP\_FASTMATH\_H), which no rewrite
  // may touch, so the pass refuses while any old name of the map still matches in tools/ or tests/ (omx-contract#12)
  oldNameChanges(files, newPath, (rel) => texts.get(rel) ?? readText(join(root, rel)), keep, [
    ...oldGuards,
    ...table.modules.flatMap((x) => [...(x.migrate?.libs ?? []), ...(x.migrate?.pc ?? []), ...(x.migrate?.dirs ?? [])]
      .flatMap((r): [string, string][] => (r.was && r.is !== undefined && !r.was.includes('/') ? [[r.was, r.is]] : []))),
  ], changes);
  const named = new Set(changes.map((c) => c.file));
  for (const from of moves.keys()) if (!named.has(from)) throw new Error(`planMigration: the move of ${from} is named by no change`);
  return { moves: [...moves], texts, changes };
}

/** Where an old name left in a script or a test is refused: the tool and test directories of a tree. */
const OLD_NAME_SCOPE = /^(?:tools|tests?)\//;

/**
 * Append to `changes` one `old-name` per line of a tools/ or tests/ file (its text after the rename, `textOf`) that still
 * spells an old name of `olds` (`[old, new]`) as a token, a regex-escaped spelling included (`A\_B\_H` for `A_B_H`). A file
 * `keep` names is the intended record of old names and is not read.
 * PRE: `olds` rows differ in their two names; `textOf` answers the text of a file by its new path, undefined for a non-text one.
 * POST: only `old-name` changes are appended, one per matching line and old name (a line already named `hand` is skipped; the scan reads the names a pattern spells: include guards, pkg-config names, libraries, directories; a word, a tool, a package or a repository is prose too and is no row of it), `<file>:<line>`; nothing is written.
 */
function oldNameChanges(files: string[], newPath: (rel: string) => string, textOf: (rel: string) => string | undefined, keep: (rel: string) => boolean, olds: [string, string][], changes: MigrateChange[]): void {
  if (olds.some(([was, is]) => typeof was !== 'string' || typeof is !== 'string')) throw new Error('oldNameChanges: every old name row is a pair of names');
  const already = changes.length;
  // a line the pass already named for hand work is not named twice, nor refused: hand is its own reported state
  const hand = new Set(changes.filter((c) => c.kind === 'hand').map((c) => c.file));
  const rows = [...new Map(olds.filter(([was, is]) => was.length >= 3 && was !== is)).entries()].sort((a, b) => b[0].length - a[0].length);
  if (!rows.length) return;
  const post = () => { if (!changes.slice(already).every((c) => c.kind === 'old-name')) throw new Error('oldNameChanges: only old-name changes are appended'); };
  // a punctuation mark of the name may carry any number of backslashes before it: the regex spelling of the same token
  const spelled = (w: string) => [...w].map((c) => (/[A-Za-z0-9]/.test(c) ? c : `\\\\*${esc(c)}`)).join('');
  const re = new RegExp(rows.map(([w]) => `(${/^[A-Za-z0-9_]/.test(w) ? '(?<![A-Za-z0-9_-])' : ''}${spelled(w)}${/[A-Za-z0-9_]$/.test(w) ? '(?![A-Za-z0-9_]|-[A-Za-z0-9])' : ''})`).join('|'), 'g');
  for (const rel of files) {
    if (keep(rel) || !OLD_NAME_SCOPE.test(newPath(rel))) continue;
    const text = textOf(newPath(rel));
    if (text === undefined) continue;
    text.split('\n').forEach((line, i) => {
      if (hand.has(`${rel}:${i + 1}`)) return;
      for (const m of line.matchAll(re)) {
        const [was, is] = rows[m.slice(1).findIndex((g) => g !== undefined)];
        changes.push({ file: `${rel}:${i + 1}`, kind: 'old-name', detail: `${m[0]} still names ${was} (renamed ${is}): a pattern the rewrite cannot edit, change it by hand or list the file under keep` });
      }
    });
  }
  post();
}

const ROW_RULE: Partial<Record<MigrateChange['kind'], NamingProblem['rule']>> = { repo: 'naming.repo', library: 'naming.library', source: 'naming.source', tool: 'naming.tool' };

/**
 * The review rows' old names in the tree at `root` (module `m`): one problem per rename migrate-names would make for a
 * repository, a library, a source package or a tool row (check-names, docs/naming.md).
 * PRE: `root` is a directory; refused with a throw otherwise.
 * POST: nothing is written; each problem is a planMigration change of a review row, its rule naming.repo, naming.library,
 * naming.source or naming.tool.
 * @throws Error naming `root`, when it is not a directory.
 */
export function rowProblems(root: string, table: NamingTable, m: NamingModule): NamingProblem[] {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`rowProblems: ${root} is not a directory`);
  const problems = planMigration(root, table, m).changes.flatMap((c) => (ROW_RULE[c.kind] ? [{ file: c.file, rule: ROW_RULE[c.kind]!, message: c.detail }] : []));
  if (!problems.every((x) => Object.values(ROW_RULE).includes(x.rule))) throw new Error('rowProblems: every problem names a review row rule');
  return problems;
}

/** Whether `root` is a git work tree (its moves go through `git mv`). */
function isGit(root: string): boolean {
  try { return execFileSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== ''; } catch { return false; }
}

/**
 * Migrate the tree at `root` (module `m`) to the standard's names: plan, then (unless `check`) move with `git mv` (a
 * plain rename outside git) and write each changed file. Answers the changes, planned or made.
 */
export function migrateNames(root: string, table: NamingTable, m: NamingModule, check = false): MigrateChange[] {
  const plan = planMigration(root, table, m);
  if (check) return plan.changes;
  const git = isGit(root);
  for (const [from, to] of plan.moves) {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    if (git) execFileSync('git', ['-C', root, 'mv', '--', from, to], { stdio: ['ignore', 'ignore', 'pipe'] });
    else renameSync(join(root, from), join(root, to));
  }
  // a directory the moves emptied goes with them
  for (const [from] of plan.moves) {
    for (let d = dirname(from); d !== '.' && d !== ''; d = dirname(d)) {
      const abs = join(root, d);
      if (!existsSync(abs) || readdirSync(abs).length) break;
      rmdirSync(abs);
    }
  }
  for (const [rel, text] of plan.texts) if (existsSync(join(root, rel))) writeFileSync(join(root, rel), text);
  return plan.changes;
}
