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
import { debStanza, fieldNames, guardOf, hyphenatedFile, headerGuard, includePathOf, installable, placeOk, specStanza, treeFiles, type NamingModule, type NamingProblem, type NamingTable } from './naming.mjs';

export interface MigrateChange {
  /** the file as the tree names it before the migration, `:<line>` for a text change */
  file: string;
  kind: 'move' | 'include' | 'name' | 'guard' | 'pc' | 'package' | 'upgrade-path' | 'conflict' | 'repo' | 'library' | 'source' | 'tool';
  detail: string;
}

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

/** An RPM spec's Name, or undefined. */
const specName = (text: string): string | undefined => /^Name:\s*(\S+)\s*$/m.exec(text.split(/^%changelog/m)[0])?.[1];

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
  return { text: out.join('\n') + tail, changes };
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
    for (const x of g.dirs ?? []) { if (!x.was) p(`${m.module}: a dirs row with no was`); if (x.is) news.push([x.is, m.module]); }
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

  // the global pass: include spellings with a directory, the own tree's moved paths, directories, words
  const lits: Lit[] = [];
  const L = '(?<![A-Za-z0-9_.-])', R = '(?![A-Za-z0-9_])';
  for (const [w, is] of headerOld) if (w.includes('/')) lits.push({ was: w, is, kind: 'include', left: L, right: R });
  for (const [from, to] of moves) lits.push({ was: from, is: to, kind: moveKind.get(from) ?? 'name', left: L, right: R });
  for (const mod of table.modules) {
    for (const d of mod.migrate?.dirs ?? []) {
      // a directory that becomes the include root, named whole (a %files line), is the files it held: its glob
      if (!d.is && d.glob) lits.push({ was: `${d.was}/`, is: d.glob, kind: 'name', left: L, right: '(?=[ \\t]*$)' });
      lits.push({ was: `${d.was}/`, is: d.is ? `${d.is}/` : '', kind: 'name', left: L, right: '' });
      lits.push({ was: `/${d.was}`, is: d.is ? `/${d.is}` : '', kind: 'name', left: '', right: '(?![A-Za-z0-9_./-])' });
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
  }
  // a tool renamed: its package and its command, the one word, a debhelper option's (-p<pkg>, -N<pkg>) too
  for (const mod of table.modules) for (const x of mod.migrate?.tools ?? []) lits.push({ was: x.was, is: x.is, kind: 'tool', left: PKG_LEFT, right: '(?![A-Za-z0-9_]|-[A-Za-z0-9])' });
  const dirRows = new Set(table.modules.flatMap((x) => (x.migrate?.dirs ?? []).map((d) => d.was)));
  // longest first; of one spelling, the one with a condition (a right context) first
  lits.sort((a, b) => b.was.length - a.was.length || b.right.length - a.right.length || (a.was < b.was ? -1 : 1));
  const globalRe = lits.length ? new RegExp(lits.map((l) => `(${l.left}${esc(l.was)}${l.right})`).join('|'), 'g') : undefined;

  // pkg-config names, where pkg-config is asked for one
  const pcs = table.modules.flatMap((x) => x.migrate?.pc ?? []).sort((a, b) => b.was.length - a.was.length);
  // a pkg-config name, never a library file of the same name (libomx-domain.so.0 is the ABI's, rule 4)
  const pcAlt = pcs.map((x) => esc(x.was)).join('|');
  const pcRe = pcs.length ? new RegExp(`(?<![A-Za-z0-9_.+-])(${pcAlt})(?![A-Za-z0-9_+-]|\\.(?:so|a)\\b)`, 'g') : undefined;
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
  const pcLine = (rel: string, line: string) => /pkg-config|PKG_CONFIG|pkgconfig|PKG_CHECK_MODULES|\bdependency\(/.test(line) || (/\.pc(\.in)?$/.test(rel) && /^\s*(Name|Requires(\.private)?|Conflicts)\s*:/.test(line));

  // package names, where packaging names one
  const pkgRe = (kind: 'rpm' | 'deb') => {
    const rs = renames.filter((r) => r.kind === kind).sort((a, b) => b.old.length - a.old.length);
    return rs.length ? { re: new RegExp(`(?<![A-Za-z0-9_.+-])(${rs.map((r) => esc(r.old)).join('|')})(?![A-Za-z0-9_.+-])`, 'g'), to: new Map(rs.map((r) => [r.old, r.new])) } : undefined;
  };
  const rpmPkg = pkgRe('rpm'), debPkg = pkgRe('deb');
  const RPM_FIELD = /^(Name|Requires|BuildRequires|Recommends|Suggests|Supplements|Enhances|Conflicts|OrderWithRequires)(\([^)]*\))?\s*:|^%(package|files|description|pre|post|preun|postun|pretrans|posttrans)\b.*\s-n\s/;
  const DEB_FIELD = /^(Source|Package|Depends|Pre-Depends|Recommends|Suggests|Enhances|Build-Depends|Build-Depends-Indep|Build-Depends-Arch|Conflicts)\s*:/i;

  const texts = new Map<string, string>();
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
    const lines = text.split('\n');
    let inChangelog = false, debField = '';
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
          const held = one === undefined && !pk[1].includes('%dir') ? [...new Set([...headerOld].filter(([w]) => w.startsWith(`${pk[3]}/`) && !w.slice(pk[3].length + 1).includes('/')).map(([, is]) => is))].sort() : [];
          if (one !== undefined) line = `${pk[1]}${pk[2]}${one}`;
          else if (held.length) line = held.map((is) => `${pk[1]}${pk[2]}${is}`).join('\n');
          if (line !== before) changes.push({ file: at, kind: 'include', detail: `${pk[2]}${pk[3]} -> ${one ?? held.join(', ')}` });
        }
      }
      // 2. the global pass: one alternation, so nothing written is read again
      if (globalRe) line = line.replace(globalRe, (hit: string, ...groups: unknown[]) => {
        const l = lits[groups.findIndex((g) => g !== undefined)];
        changes.push({ file: at, kind: l.kind, detail: `${hit} -> ${l.is || '(the include root)'}` });
        return l.is;
      });
      // 3. pkg-config names
      const pcHit = (hit: string) => { changes.push({ file: at, kind: 'pc', detail: `${hit} -> ${pcIs.get(hit)}` }); return pcIs.get(hit)!; };
      if (pcRe && pcLine(rel, line)) line = line.replace(pcRe, pcHit);
      else if (pcFileRe) line = line.replace(pcFileRe, pcHit);
      // 3b. library names, after the pkg-config names
      if (libRe) line = line.replace(libRe, (hit: string, ...groups: unknown[]) => {
        const l = libLits[groups.findIndex((g) => g !== undefined)];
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
      const fields = r.kind === 'rpm' ? ['Obsoletes', 'Provides'] : ['Replaces', 'Breaks'];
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
  return { moves: [...moves], texts, changes };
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
  return planMigration(root, table, m).changes.flatMap((c) => (ROW_RULE[c.kind] ? [{ file: c.file, rule: ROW_RULE[c.kind]!, message: c.detail }] : []));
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
