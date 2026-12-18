// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The naming standard (docs/naming.md; owner ruling 2026-11-28): one module per package, named like the package.
 *
 *   1. headers: every module, omx-contract too (owner ruling 2026-12-14, "the rule without exceptions"), installs them
 *      only under include/<module>/, and includes spell that directory (<omx-contract/numbers.h>, <omx-dsp/laws.h>);
 *   2. no repeated word: no word of a header's include path appears twice (<omx-dsp/omx_dsp_laws.h> is refused,
 *      <omx-dsp/laws.h> is the name), a plural and its singular being one word and a word spelling two of the
 *      module's words run together (omxdsp) being those words;
 *   3. the include guard is the include path, uppercased, every other character an underscore (<omx-dsp/laws.h>:
 *      OMX_DSP_LAWS_H); the renderers emit it;
 *   4. pkg-config files are <module>.pc and <module>-<part>.pc, each registered in naming/modules.json;
 *   5. every contract directory <contractdir>/<dir>/ is registered to exactly one module in naming/modules.json;
 *   7. a shared C library's module is its library's name without "lib" (diginet, mackie, surface); its packages keep the
 *      distribution's naming: deb lib<module>[-<part>]<soversion> and lib<module>[-<part>]-dev, rpm lib<module>[-<part>]
 *      and lib<module>[-<part>]-devel, and the repository's other packages <module>-<what> (diginet-tools);
 *   6. a package the standard renamed carries, for one release, its upgrade path from the old name: rpm Obsoletes and
 *      Provides, deb Replaces and Breaks (naming/modules.json, renames);
 *   8-11. no shared parent directory above <module>/, file names with underscores, tools named <module>-<what>, and a
 *      repository (and source package) named like its module: the table's repo, libs, tools and source rows rename what
 *      is still off them, and check-names refuses each old name a tree spells (naming-migrate.mts, rowProblems).
 *
 * `checkNames` reads a source tree (its tracked files, its packaging) and answers one problem per name off the rule.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

export interface NamingModule {
  module: string;
  repo: string;
  /** a shared C library: its packages keep the distribution's library naming (lib<module>..., <module>-<what>) */
  library?: boolean;
  pc: string[];
  contractDirs: string[];
  /** the renames the standard makes to this module, applied by migrate-names (src/lib/naming-migrate.mts) */
  migrate?: NamingMigrate;
}

/**
 * One module's renames as data (docs/naming.md, "Migrating"): what `omx-contract migrate-names` applies, in the module's
 * own tree (the moves, the guards, the upgrade path) and in every tree that spells its names (the spellings).
 */
export interface NamingMigrate {
  /**
   * A header: `from` -> `to` in the module's tree (git mv); its include path `is` (default: what follows `to`'s last
   * include/), spelled before as `was` (default: what followed `from`'s last include/), and as `from` by its own tree.
   */
  headers?: { from?: string; to?: string; is?: string; was?: string[] }[];
  /** a pkg-config file `from` -> `to`, its name `was` -> `is` wherever pkg-config is asked for it */
  pc?: { from?: string; to?: string; was: string; is: string }[];
  /**
   * an include or data directory `was` -> `is` as a path segment, everywhere; never the include root, where no module
   * installs (rule 1)
   */
  dirs?: { was: string; is: string }[];
  /** any other file `from` -> `to` in the module's tree */
  files?: { from: string; to: string }[];
  /**
   * a word `was` -> `is`, everywhere (a repository, an npm package, a command), never inside a longer name; a `stem`
   * renames the names it starts too (omx-panel-db-devel, libomx-panel-db0)
   */
  words?: { was: string; is: string; stem?: boolean }[];
  /**
   * the module's repository renamed `was` -> `is` (the module's `repo`): a tree still called `was` is the module, and every
   * tree's references to it change, `<forge>/<was>` (a forge of the table's `forges`) and `<was>#<n>`, never a longer name
   */
  repo?: { was: string; is: string };
  /**
   * a shared library renamed (`libomx-dsp-view` -> `libomx-dsp-view`), everywhere: its file names (`.so.0`, `.a`), its packages
   * (`<lib>0`, `<lib>-dev`, `<lib>-devel`), its link flag (`-l<name>`); in the module's own tree the files named after it
   * move. A pkg-config name of the same spelling is the pc row's (rule 4).
   */
  libs?: { was: string; is: string }[];
  /**
   * a tool renamed, its package and its command together and with no alias (`omx-dsp-rt-gate` -> `omx-dsp-rt-gate`): the word
   * everywhere, a debhelper `-p`/`-N` option's too; in the module's own tree every path segment named after it moves
   */
  tools?: { was: string; is: string }[];
  /**
   * the source package renamed `was` -> `is` in the module's own tree: the spec's Name (and the spec file), debian/control's
   * Source and debian/changelog's entries. Every binary package it builds keeps its name: the main package's stanza
   * becomes `%package -n <was>`, a relative subpackage `-n <was>-<sub>`, `%{name}` the old name it spelled.
   */
  source?: { was: string; is: string };
}

export interface NamingRename {
  module: string;
  kind: 'rpm' | 'deb';
  old: string;
  new: string;
  /**
   * false for a renamed tool: the old package is replaced on upgrade and its name is not provided (rpm Obsoletes only,
   * deb Replaces and Breaks, no Provides of the old name anywhere); default true, the whole upgrade path
   */
  provides?: boolean;
}

/**
 * The fields a renamed package's stanza must name its old name in (rule 6).
 * PRE: none.
 * POST: rpm Obsoletes and Provides (Obsoletes alone when `provides` is false), deb Replaces and Breaks.
 */
export const upgradeFields = (r: NamingRename): string[] => {
  const fields = r.kind === 'rpm' ? (r.provides === false ? ['Obsoletes'] : ['Obsoletes', 'Provides']) : ['Replaces', 'Breaks'];
  if (!fields.includes(r.kind === 'rpm' ? 'Obsoletes' : 'Replaces')) throw new Error(`upgradeFields: ${r.new}: the upgrade path names no ${r.kind === 'rpm' ? 'Obsoletes' : 'Replaces'}`);
  return fields;
};

export interface NamingTable {
  modules: NamingModule[];
  renames?: { packages: NamingRename[] };
  /** files migrate-names never edits in any tree: history and the standard's own record of the old names */
  keep?: string[];
  /** the owners a repository is named under (`Open-Mixer/omx-dsp`, `git.openmixer.org/omx-dsp`): where a repo row renames */
  forges?: string[];
}

export interface NamingProblem {
  file: string;
  rule: 'naming.header.place' | 'naming.header.word' | 'naming.header.guard' | 'naming.header.underscore' | 'naming.pc' | 'naming.contract-dir' | 'naming.package-rename' | 'naming.package' | 'naming.table' | 'naming.repo' | 'naming.library' | 'naming.source' | 'naming.tool';
  message: string;
}

/** The include guard of an include path: uppercased, every character that is not a letter or a digit an underscore. */
export function guardOf(includePath: string): string {
  return includePath.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/** One word as the no-repeat rule compares it: lowercase, a plural and its singular the same word. */
const wordKey = (w: string): string => {
  const l = w.toLowerCase();
  return l.length > 3 && l.endsWith('s') ? l.slice(0, -1) : l;
};

/** The words of an include path, its extension left out. */
export function pathWords(includePath: string): string[] {
  return includePath.replace(/\.h$/, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
}

/**
 * The first word of `includePath` that repeats an earlier one, or undefined: a word seen before, or a word that spells
 * two or more consecutive earlier words run together (omxdsp after omx-dsp, plugindb after plugin-db).
 */
export function repeatedWord(includePath: string): string | undefined {
  const words = pathWords(includePath);
  const seen: string[] = [];
  for (const w of words) {
    const k = wordKey(w);
    if (seen.includes(k)) return w;
    for (let i = 0; i < seen.length; i++) {
      let run = '';
      for (let j = i; j < seen.length; j++) {
        run += seen[j];
        if (j > i && (wordKey(run) === k || run === w.toLowerCase())) return w;
      }
    }
    seen.push(k);
  }
  return undefined;
}

/**
 * omx-contract, the module of this package: the owner of a read that names no package. Its headers sit under
 * include/omx-contract/ like every module's (rule 1 has no exception); the name is no special case of any rule.
 */
export const BASE_MODULE = 'omx-contract';

/**
 * The include path of a header module `module` installs, named by `words`, the words of what it holds:
 * `<module>/<file>.h`, every word the path already says left out (plugin-hostd and [plugin, hostd, vocabulary] give
 * `plugin-hostd/vocabulary.h`, omx-contract and [omx, contract, codes] give `omx-contract/codes.h`).
 * PRE: `module` is a module name (non-empty, no slash); refused with a throw otherwise.
 * POST: the answer starts with `<module>/`, ends in `.h`, and repeats no word of its path (rule 2).
 * @throws naming the module: words that say nothing the module's name does not.
 */
export function headerPath(module: string, words: string[]): string {
  if (!module || module.includes('/')) throw new Error(`headerPath: ${JSON.stringify(module)} is no module name`);
  const flat = words.flatMap((w) => w.split(/[^A-Za-z0-9]+/)).filter(Boolean).map((w) => w.toLowerCase());
  const kept: string[] = [];
  for (const w of flat) if (repeatedWord(`${module}/${[...kept, w].join('_')}.h`) === undefined) kept.push(w);
  if (!kept.length) throw new Error(`${module}: a header named ${words.join('_')} says nothing ${module}/ does not: name what it holds`);
  const path = `${module}/${kept.join('_')}.h`;
  if (!path.startsWith(`${module}/`) || repeatedWord(path) !== undefined) throw new Error(`headerPath: ${path} is off rules 1-2`);
  return path;
}

/**
 * An owner's declared header path held to the standard: under `<module>/` (omx-contract's, for a read that names no
 * package), no word repeated.
 * PRE: `header` is a string; anything else is a TypeError thrown.
 * POST: returns only when `header` starts with `<module>/` and repeats no word (rules 1-2).
 * @throws naming the header and the rule.
 */
export function assertHeaderPath(module: string | undefined, header: string): void {
  if (typeof header !== 'string') throw new TypeError('assertHeaderPath: the header is a path');
  const mod = module ?? BASE_MODULE;
  if (!header.startsWith(`${mod}/`)) throw new Error(`the header ${header}: ${mod} installs its headers only under ${mod}/ (docs/naming.md)`);
  const w = repeatedWord(header);
  if (w !== undefined) throw new Error(`the header ${header} repeats the word ${w}: a name says only what the file holds (docs/naming.md)`);
}

/**
 * The problems of the table itself: a module twice, a pc name off the rule, a contract directory owned twice, a
 * repository not named like its module.
 * PRE: none (a fault of the table is a problem reported, never a throw).
 * POST: one `naming.table` problem per fault found; an empty list is a table check-names may hold a tree to.
 */
export function tableProblems(table: NamingTable, file = 'naming/modules.json'): NamingProblem[] {
  const out: NamingProblem[] = [];
  const modules = new Map<string, NamingModule>();
  const dirs = new Map<string, string>();
  for (const m of table.modules) {
    // rule 1 has no exception (owner 2026-12-14): the key that once let the base install at the include root is refused
    if (Object.hasOwn(m, 'base')) out.push({ file, rule: 'naming.table', message: `${m.module}: the key base: no module installs into the include root, every module's headers sit under include/<module>/` });
    if (modules.has(m.module)) out.push({ file, rule: 'naming.table', message: `the module ${m.module} is listed twice` });
    modules.set(m.module, m);
    // a repository carries the module name; a shared C library's may keep its lib<module> name (rule 7)
    if (m.repo !== m.module && !(m.library && m.repo === `lib${m.module}`)) out.push({ file, rule: 'naming.table', message: `${m.module}: the repository ${m.repo} carries the module name: ${m.module}${m.library ? ` (or lib${m.module})` : ''}` });
    for (const pc of m.pc) if (pc !== m.module && !pc.startsWith(`${m.module}-`)) out.push({ file, rule: 'naming.table', message: `${m.module}: the pkg-config name ${pc} is neither ${m.module} nor ${m.module}-<part>` });
    for (const d of m.contractDirs) {
      if (dirs.has(d)) out.push({ file, rule: 'naming.table', message: `the contract directory ${d}/ is owned by ${dirs.get(d)} and by ${m.module}: exactly one module owns it` });
      else dirs.set(d, m.module);
    }
  }
  if (!out.every((x) => x.rule === 'naming.table' && x.file === file)) throw new Error('tableProblems: every problem is a naming.table problem of the table file');
  return out;
}

/** Path segments under which a header, a pc file or a contract directory is a test's, never installed. */
export const NOT_INSTALLED = new Set(['test', 'tests', 'fixtures', 'testdata', 'golden', 'vendor', 'third_party', 'node_modules', 'fuzz', 'examples', 'build', 'dist', 'archive']);

export const installable = (rel: string): boolean => !rel.split('/').slice(0, -1).some((s) => NOT_INSTALLED.has(s));

/** The files of a tree: the tracked ones of a git work tree, else every file under it. */
export function treeFiles(root: string): string[] {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 });
    return out.split('\0').filter(Boolean).filter((f) => existsSync(join(root, f)));
  } catch {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d).sort()) {
        if (e === '.git' || e === 'node_modules') continue;
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else files.push(relative(root, p).split(sep).join('/'));
      }
    };
    walk(root);
    return files;
  }
}

/**
 * The module a tree is: `--module`, else the table row whose repo is the tree's origin's name or its directory's, else
 * the row whose repo row renamed that name.
 * PRE: none (a tree that is no module answers undefined).
 * POST: the answer is a row of `table.modules`, or undefined; nothing is written.
 */
export function moduleOfTree(root: string, table: NamingTable, name?: string): NamingModule | undefined {
  let found: NamingModule | undefined;
  if (name !== undefined) found = table.modules.find((m) => m.module === name);
  else {
    const names: string[] = [];
    try {
      const url = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      names.push(basename(url).replace(/\.git$/, ''));
    } catch { /* no origin: the directory's name */ }
    names.push(basename(root));
    for (const n of names) {
      // a repository the review renamed is still its module under the old name, until the forge renames it
      found = table.modules.find((x) => x.repo === n) ?? table.modules.find((x) => x.migrate?.repo?.was === n);
      if (found) break;
    }
  }
  if (found !== undefined && !table.modules.includes(found)) throw new Error('moduleOfTree: the answer is a row of the table');
  return found;
}

/** The guard a header defines (`#ifndef G` then `#define G`), `#pragma once`, or undefined. */
export function headerGuard(text: string): string | undefined {
  const m = /^[ \t]*#[ \t]*ifndef[ \t]+(\w+)[ \t]*\r?\n[ \t]*#[ \t]*define[ \t]+\1\b/m.exec(text);
  if (m) return m[1];
  if (/^[ \t]*#[ \t]*pragma[ \t]+once\b/m.test(text)) return '#pragma once';
  return undefined;
}

/** The include path of a tracked header under an include/ segment (what follows the last include/), or undefined. */
export function includePathOf(rel: string): string | undefined {
  const parts = rel.split('/');
  const at = parts.lastIndexOf('include');
  return at < 0 ? undefined : parts.slice(at + 1).join('/');
}

/**
 * Where every module's include path must start, omx-contract's too: `<module>/`, and a file under it (rule 1).
 * PRE: `m.module` is a module name (non-empty); refused with a throw otherwise.
 * POST: true exactly when `inc` names a file under `<module>/`; nothing is written.
 */
export const placeOk = (m: NamingModule, inc: string): boolean => {
  if (!m?.module) throw new Error('placeOk: a module has a name');
  const ok = inc.startsWith(`${m.module}/`) && inc.length > m.module.length + 1;
  if (ok && inc.slice(m.module.length + 1) === '') throw new Error(`placeOk: <${inc}> names no file under ${m.module}/`);
  return ok;
};

/**
 * The words of rule 1 for module `m`, as a refusal names them.
 * PRE: `m.module` is a module name (non-empty); refused with a throw otherwise.
 * POST: a sentence naming `include/<module>/`.
 */
const placeRule = (m: NamingModule): string => {
  if (!m?.module) throw new Error('placeRule: a module has a name');
  const rule = `${m.module} installs its headers only under include/${m.module}/`;
  if (!rule.includes(`include/${m.module}/`)) throw new Error('placeRule: the rule names the module directory');
  return rule;
};

/**
 * Rule 9: the file name of an include path when it joins words with a hyphen, or undefined. The module's directory is
 * the package's name and keeps its hyphens; only what follows it is the file's.
 * PRE: none.
 * POST: the answer is the include path's last segment when it holds a hyphen, else undefined.
 */
export function hyphenatedFile(inc: string): string | undefined {
  const file = inc.split('/').pop() ?? '';
  const hyphenated = file.includes('-') ? file : undefined;
  if (hyphenated !== undefined && hyphenated !== inc.slice(inc.length - hyphenated.length)) throw new Error(`hyphenatedFile: ${hyphenated} is not the last segment of ${inc}`);
  return hyphenated;
}

/**
 * The header problems of one include path and its text: place (rule 1), repeated word (rule 2), hyphenated file name
 * (rule 9), guard (rule 3).
 * PRE: none (a header off the rule is a problem reported, never a throw).
 * POST: one problem per rule the header breaks, each naming `file`.
 */
export function headerProblems(m: NamingModule, file: string, inc: string, text: string, table?: NamingTable): NamingProblem[] {
  const out: NamingProblem[] = [];
  if (!placeOk(m, inc)) {
    const other = table?.modules.find((x) => x.module !== m.module && inc.startsWith(`${x.module}/`));
    out.push({ file, rule: 'naming.header.place', message: `<${inc}>: ${placeRule(m)}${other ? ` (include/${other.module}/ is ${other.module}'s)` : ''}` });
  }
  const w = repeatedWord(inc);
  if (w !== undefined) out.push({ file, rule: 'naming.header.word', message: `<${inc}> repeats the word ${w}: a name says only what the file holds` });
  const hy = hyphenatedFile(inc);
  if (hy !== undefined) out.push({ file, rule: 'naming.header.underscore', message: `<${inc}>: the file name ${hy} joins words with a hyphen: ${hy.replace(/-/g, '_')}` });
  const want = guardOf(inc);
  const got = headerGuard(text);
  if (got !== want) out.push({ file, rule: 'naming.header.guard', message: `<${inc}> is guarded by ${got ?? 'nothing'}, not ${want}, its path` });
  if (!out.every((x) => x.file === file)) throw new Error(`headerProblems: every problem names ${file}`);
  return out;
}

/** The pc problems of one pkg-config name. */
function pcProblems(m: NamingModule, file: string, pc: string): NamingProblem[] {
  if (pc !== m.module && !pc.startsWith(`${m.module}-`)) return [{ file, rule: 'naming.pc', message: `${pc}.pc is neither ${m.module}.pc nor ${m.module}-<part>.pc` }];
  if (!m.pc.includes(pc)) return [{ file, rule: 'naming.pc', message: `${pc}.pc is not registered to ${m.module} in naming/modules.json` }];
  return [];
}

/** The contract-directory problems of one directory a tree installs. */
function contractDirProblems(m: NamingModule, file: string, dir: string, table: NamingTable): NamingProblem[] {
  const owners = table.modules.filter((x) => x.contractDirs.includes(dir)).map((x) => x.module);
  if (owners.includes(m.module)) return [];
  if (!owners.length) return [{ file, rule: 'naming.contract-dir', message: `the contract directory ${dir}/ is registered to no module in naming/modules.json` }];
  return [{ file, rule: 'naming.contract-dir', message: `the contract directory ${dir}/ is ${owners.join(' and ')}'s, not ${m.module}'s` }];
}

/** Every line of `text` with its 1-based number. */
const linesOf = (text: string): [string, number][] => text.split('\n').map((l, i) => [l, i + 1]);

/**
 * Every name of the tree at `root` that is off the rule, for module `m`: its tracked headers under include/, the
 * headers, pc files and contract directories its RPM spec and Debian install files install, its tracked pc files and the
 * directories of its own contract.d/ (a deeper contract.d/, a committed input, is never installed).
 * PRE: `root` is a directory; refused with a throw otherwise.
 * POST: nothing under `root` is written; each problem names its file and its rule, and an empty list is a tree that
 * follows the standard.
 * @throws Error naming `root`, when it is not a directory.
 */
export function checkNames(root: string, table: NamingTable, m: NamingModule): NamingProblem[] {
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`checkNames: ${root} is not a directory`);
  const out: NamingProblem[] = [];
  const files = treeFiles(root);
  const seenPc = new Set<string>();
  const seenDir = new Set<string>();
  for (const rel of files) {
    if (!installable(rel)) continue;
    const name = basename(rel);
    if (name.endsWith('.h')) {
      const inc = includePathOf(rel);
      if (inc !== undefined) out.push(...headerProblems(m, rel, inc, readFileSync(join(root, rel), 'utf8'), table));
    }
    const pc = /^(.+)\.pc(\.in)?$/.exec(name);
    if (pc && !seenPc.has(`${rel}`)) { seenPc.add(rel); out.push(...pcProblems(m, rel, pc[1])); }
    // a contract directory is installed from the tree's own contract.d/ (install-contract-dir.sh --domain contract.d/<x>);
    // one deeper (base/contract.d/<x>/) is a committed input, never installed, and not judged
    const cd = /^contract\.d\/([^/]+)\//.exec(rel);
    if (cd && !seenDir.has(cd[1])) { seenDir.add(cd[1]); out.push(...contractDirProblems(m, `contract.d/${cd[1]}/`, cd[1], table)); }
  }
  // the packaging: what an RPM spec's %files and a Debian .install name under the include root, pkgconfig and the contract directory
  for (const rel of files.filter((f) => /\.spec$/.test(f) || /^debian\/[^/]+\.install$/.test(f))) {
    const deb = rel.endsWith('.install');
    // a spec installs only what its %files sections list; a description or a changelog may name a path in prose
    let files = deb;
    for (const [line, n] of linesOf(readFileSync(join(root, rel), 'utf8'))) {
      if (!deb && /^%(files|package|description|changelog|prep|build|install|check|pre|post|preun|postun|posttrans|pretrans|generate_buildrequires|conf|triggerin|triggerun|filetriggerin)\b/.test(line)) files = line.startsWith('%files');
      if (!files || /^\s*#/.test(line)) continue;
      const where = `${rel}:${n}`;
      const inc = deb ? /(?:^|\s)\/?usr\/include\/(\S*)/.exec(line) : /%\{_includedir\}\/(\S*)/.exec(line);
      if (inc) {
        const p = inc[1].replace(/\/$/, '');
        const ok = p === m.module || p.startsWith(`${m.module}/`);
        if (!ok) out.push({ file: where, rule: 'naming.header.place', message: `installs ${deb ? 'usr/include' : '%{_includedir}'}/${inc[1]}: ${placeRule(m)}` });
      }
      for (const pc of line.matchAll(/pkgconfig\/([A-Za-z0-9_.+-]+)\.pc\b/g)) out.push(...pcProblems(m, where, pc[1]));
      const cdRe = deb ? /omx-contract\/contract\.d\/([A-Za-z0-9_.-]+)/g : /(?:%\{omx_contract_dir\}|%\{_datadir\}\/omx-contract\/contract\.d)\/([A-Za-z0-9_-]+)/g;
      for (const cd of line.matchAll(cdRe)) out.push(...contractDirProblems(m, where, cd[1], table));
    }
  }
  out.push(...renameProblems(root, table, m, files));
  out.push(...libraryPackageProblems(root, m, files));
  if (!out.every((x) => x.file !== '' && x.rule.startsWith('naming.'))) throw new Error('checkNames: every problem names its file and its rule');
  return out;
}

/** The lines of one package's stanza in an RPM spec (the main package by Name, a subpackage by %package), or undefined. */
export function specStanza(text: string, pkg: string): string | undefined {
  const head = text.split(/^%changelog/m)[0];
  const name = /^Name:\s*(\S+)\s*$/m.exec(head)?.[1];
  const sections = head.split(/^(?=%(?:package|description|prep|build|install|check|files)\b)/m);
  if (name === pkg) return sections[0];
  for (const sec of sections) {
    const m = /^%package\s+(?:-n\s+(\S+)|(\S+))\s*$/m.exec(sec);
    if (m && (m[1] === pkg || (m[2] !== undefined && `${name}-${m[2]}` === pkg))) return sec;
  }
  return undefined;
}

/** The fields of one binary package's stanza in a Debian control file, or undefined. */
export function debStanza(text: string, pkg: string): string | undefined {
  return text.split(/\n\s*\n/).find((st) => new RegExp(`^Package:\\s*${pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(st));
}

/** A relation field of a stanza names `old` (a whole package name). */
export function fieldNames(stanza: string, field: string, old: string): boolean {
  const esc = old.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // a deb field's value runs over its continuation lines
  const re = new RegExp(`^${field}:((?:.*)(?:\\n[ \\t].*)*)$`, 'gm');
  for (const m of stanza.matchAll(re)) if (new RegExp(`(^|[\\s,(])${esc}(?=[\\s,(]|$)`).test(m[1].trim())) return true;
  return false;
}

/**
 * Rule 6: each package the table names as renamed, of module `m`, declares its upgrade path in the tree's packaging:
 * an rpm stanza Obsoletes and Provides the old name, a deb stanza Replaces and Breaks it; a tool's (provides false)
 * Obsoletes only, and no Provides of the old name.
 * PRE: none (a missing stanza or field is a problem reported, never a throw).
 * POST: one `naming.package-rename` problem per missing stanza, missing field and forbidden Provides; nothing written.
 */
export function renameProblems(root: string, table: NamingTable, m: NamingModule, files: string[]): NamingProblem[] {
  const out: NamingProblem[] = [];
  const specs = files.filter((f) => /\.spec$/.test(f) && !f.split('/').some((x) => NOT_INSTALLED.has(x)));
  const controls = files.filter((f) => f === 'debian/control');
  for (const r of table.renames?.packages ?? []) {
    if (r.module !== m.module) continue;
    const fields = upgradeFields(r);
    const where = (r.kind === 'rpm' ? specs : controls).map((f) => ({ f, st: (r.kind === 'rpm' ? specStanza : debStanza)(readFileSync(join(root, f), 'utf8'), r.new) })).find((x) => x.st !== undefined);
    if (!where) { out.push({ file: r.kind === 'rpm' ? (specs[0] ?? 'packaging/*.spec') : 'debian/control', rule: 'naming.package-rename', message: `no ${r.kind} package ${r.new}, the new name of ${r.old}` }); continue; }
    for (const field of fields) if (!fieldNames(where.st!, field, r.old)) out.push({ file: where.f, rule: 'naming.package-rename', message: `${r.new} (was ${r.old}) declares no ${field}: ${r.old}: a renamed package carries its upgrade path for one release` });
    if (r.provides === false && fieldNames(where.st!, 'Provides', r.old)) out.push({ file: where.f, rule: 'naming.package-rename', message: `${r.new} (was ${r.old}) declares Provides: ${r.old}: a renamed tool provides no old name` });
  }
  if (!out.every((x) => x.rule === 'naming.package-rename')) throw new Error('renameProblems: every problem is a naming.package-rename problem');
  return out;
}

/** Rule 7: the package names of a shared C library's module, from its RPM specs and debian/control. */
export function libraryPackageProblems(root: string, m: NamingModule, files: string[]): NamingProblem[] {
  if (!m.library) return [];
  const out: NamingProblem[] = [];
  const esc = m.module.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lib = `lib${esc}(?:-[a-z0-9]+)*`;
  const ok = { rpm: new RegExp(`^(?:${lib}(?:-devel)?|${esc}-[a-z0-9][a-z0-9-]*)$`), deb: new RegExp(`^(?:${lib}(?:[0-9][0-9.]*|-dev)|${esc}-[a-z0-9][a-z0-9-]*)$`) };
  const want = { rpm: `lib${m.module}[-<part>], lib${m.module}[-<part>]-devel or ${m.module}-<what>`, deb: `lib${m.module}[-<part>]<soversion>, lib${m.module}[-<part>]-dev or ${m.module}-<what>` };
  for (const f of files) {
    const kind = f.endsWith('.spec') && !f.split('/').some((x) => NOT_INSTALLED.has(x)) ? 'rpm' : f === 'debian/control' ? 'deb' : undefined;
    if (!kind) continue;
    const text = readFileSync(join(root, f), 'utf8').split(/^%changelog/m)[0];
    const names: [string, number][] = [];
    const name = /^Name:\s*(\S+)\s*$/m.exec(text)?.[1];
    for (const [line, n] of linesOf(text)) {
      let pm;
      if (kind === 'rpm' && (pm = /^Name:\s*(\S+)\s*$/.exec(line))) names.push([pm[1], n]);
      else if (kind === 'rpm' && (pm = /^%package\s+(?:-n\s+(\S+)|(\S+))\s*$/.exec(line))) names.push([pm[1] ?? `${name}-${pm[2]}`, n]);
      else if (kind === 'deb' && (pm = /^Package:\s*(\S+)\s*$/.exec(line))) names.push([pm[1], n]);
    }
    // <module>-<what> names the repository's other packages: a development or library package spelled that way is not one
    const misspelt = new RegExp(`^${esc}(?:-[a-z0-9]+)*-(?:dev|devel)$|^${esc}[0-9]`);
    for (const [pkg, n] of names) if (!ok[kind].test(pkg) || misspelt.test(pkg)) out.push({ file: `${f}:${n}`, rule: 'naming.package', message: `the ${kind} package ${pkg}: a package of the C library ${m.module} is ${want[kind]}` });
  }
  return out;
}

/** The headers of an installed include root (a staged <DESTDIR><includedir>): each held to `m` as a tracked one is. */
export function checkInstalled(includeRoot: string, table: NamingTable, m: NamingModule): NamingProblem[] {
  const out: NamingProblem[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e.endsWith('.h')) {
        const inc = relative(includeRoot, p).split(sep).join('/');
        out.push(...headerProblems(m, p, inc, readFileSync(p, 'utf8'), table));
      }
    }
  };
  walk(includeRoot);
  return out;
}
