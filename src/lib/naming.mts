// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The naming standard (docs/naming.md; owner ruling 2026-11-28): one module per package, named like the package.
 *
 *   1. headers: the base, omx-contract, installs its headers straight into the include root (<omx_contract.h>); every
 *      other module installs them only under include/<module>/, and includes spell that directory;
 *   2. no repeated word: no word of a header's include path appears twice (<omx-dsp/omx_dsp_laws.h> is refused,
 *      <omx-dsp/laws.h> is the name), a plural and its singular being one word and a word spelling two of the
 *      module's words run together (omxdsp) being those words;
 *   3. the include guard is the include path, uppercased, every other character an underscore (<omx-dsp/laws.h>:
 *      OMX_DSP_LAWS_H); the renderers emit it;
 *   4. pkg-config files are <module>.pc and <module>-<part>.pc, each registered in naming/modules.json;
 *   5. every contract directory <contractdir>/<dir>/ is registered to exactly one module in naming/modules.json.
 *
 * `checkNames` reads a source tree (its tracked files, its packaging) and answers one problem per name off the rule.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';

export interface NamingModule {
  module: string;
  repo: string;
  base?: boolean;
  pc: string[];
  contractDirs: string[];
}

export interface NamingTable {
  modules: NamingModule[];
}

export interface NamingProblem {
  file: string;
  rule: 'naming.header.place' | 'naming.header.word' | 'naming.header.guard' | 'naming.pc' | 'naming.contract-dir' | 'naming.table';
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

/** The base module: the one that installs its headers straight into the include root. */
export const BASE_MODULE = 'omx-contract';

/**
 * The include path of a header module `module` installs, named by `words`, the words of what it holds: the base's at the
 * root, its words as given (`omx_vocabulary.h`); any other's `<module>/<file>.h`, every word the path already says left
 * out (plugin-hostd and [plugin, hostd, vocabulary] give `plugin-hostd/vocabulary.h`).
 * @throws naming the module: words that say nothing the module's name does not.
 */
export function headerPath(module: string, words: string[]): string {
  const flat = words.flatMap((w) => w.split(/[^A-Za-z0-9]+/)).filter(Boolean).map((w) => w.toLowerCase());
  if (module === BASE_MODULE) return `${flat.join('_')}.h`;
  const kept: string[] = [];
  for (const w of flat) if (repeatedWord(`${module}/${[...kept, w].join('_')}.h`) === undefined) kept.push(w);
  if (!kept.length) throw new Error(`${module}: a header named ${words.join('_')} says nothing ${module}/ does not: name what it holds`);
  return `${module}/${kept.join('_')}.h`;
}

/**
 * An owner's declared header path held to the standard: under `<module>/` (the base: at the root), no word repeated.
 * @throws naming the header and the rule.
 */
export function assertHeaderPath(module: string | undefined, header: string): void {
  const base = module === undefined || module === BASE_MODULE;
  if (base ? header.includes('/') : !header.startsWith(`${module}/`)) throw new Error(`the header ${header}: ${base ? 'the base installs its headers straight into the include root' : `${module} installs its headers only under ${module}/`} (docs/naming.md)`);
  const w = repeatedWord(header);
  if (w !== undefined) throw new Error(`the header ${header} repeats the word ${w}: a name says only what the file holds (docs/naming.md)`);
}

/** The problems of the table itself: a module twice, a pc name off the rule, a contract directory owned twice. */
export function tableProblems(table: NamingTable, file = 'naming/modules.json'): NamingProblem[] {
  const out: NamingProblem[] = [];
  const modules = new Map<string, NamingModule>();
  const dirs = new Map<string, string>();
  const bases = table.modules.filter((m) => m.base);
  if (bases.length !== 1) out.push({ file, rule: 'naming.table', message: `${bases.length} base modules: exactly one module installs into the include root` });
  for (const m of table.modules) {
    if (modules.has(m.module)) out.push({ file, rule: 'naming.table', message: `the module ${m.module} is listed twice` });
    modules.set(m.module, m);
    for (const pc of m.pc) if (pc !== m.module && !pc.startsWith(`${m.module}-`)) out.push({ file, rule: 'naming.table', message: `${m.module}: the pkg-config name ${pc} is neither ${m.module} nor ${m.module}-<part>` });
    for (const d of m.contractDirs) {
      if (dirs.has(d)) out.push({ file, rule: 'naming.table', message: `the contract directory ${d}/ is owned by ${dirs.get(d)} and by ${m.module}: exactly one module owns it` });
      else dirs.set(d, m.module);
    }
  }
  return out;
}

/** Path segments under which a header, a pc file or a contract directory is a test's, never installed. */
const NOT_INSTALLED = new Set(['test', 'tests', 'fixtures', 'testdata', 'golden', 'vendor', 'third_party', 'node_modules', 'fuzz', 'examples', 'build', 'dist', 'archive']);

const installable = (rel: string): boolean => !rel.split('/').slice(0, -1).some((s) => NOT_INSTALLED.has(s));

/** The files of a tree: the tracked ones of a git work tree, else every file under it. */
function treeFiles(root: string): string[] {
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

/** The module a tree is: `--module`, else the table row whose repo is the tree's origin's name or its directory's. */
export function moduleOfTree(root: string, table: NamingTable, name?: string): NamingModule | undefined {
  if (name !== undefined) return table.modules.find((m) => m.module === name);
  const names: string[] = [];
  try {
    const url = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    names.push(basename(url).replace(/\.git$/, ''));
  } catch { /* no origin: the directory's name */ }
  names.push(basename(root));
  for (const n of names) {
    const m = table.modules.find((x) => x.repo === n);
    if (m) return m;
  }
  return undefined;
}

/** The guard a header defines (`#ifndef G` then `#define G`), `#pragma once`, or undefined. */
export function headerGuard(text: string): string | undefined {
  const m = /^[ \t]*#[ \t]*ifndef[ \t]+(\w+)[ \t]*\r?\n[ \t]*#[ \t]*define[ \t]+\1\b/m.exec(text);
  if (m) return m[1];
  if (/^[ \t]*#[ \t]*pragma[ \t]+once\b/m.test(text)) return '#pragma once';
  return undefined;
}

/** The include path of a tracked header under an include/ segment (what follows the last include/), or undefined. */
function includePathOf(rel: string): string | undefined {
  const parts = rel.split('/');
  const at = parts.lastIndexOf('include');
  return at < 0 ? undefined : parts.slice(at + 1).join('/');
}

/** Where a module's include path must start: '' for the base (no directory), `<module>/` for any other. */
const placeOk = (m: NamingModule, inc: string): boolean => (m.base ? !inc.includes('/') : inc.startsWith(`${m.module}/`) && inc.length > m.module.length + 1);

const placeRule = (m: NamingModule): string => (m.base ? 'the base installs its headers straight into the include root, no directory' : `${m.module} installs its headers only under include/${m.module}/`);

/** The header problems of one include path and its text. */
export function headerProblems(m: NamingModule, file: string, inc: string, text: string, table?: NamingTable): NamingProblem[] {
  const out: NamingProblem[] = [];
  if (!placeOk(m, inc)) {
    const other = table?.modules.find((x) => x.module !== m.module && inc.startsWith(`${x.module}/`));
    out.push({ file, rule: 'naming.header.place', message: `<${inc}>: ${placeRule(m)}${other ? ` (include/${other.module}/ is ${other.module}'s)` : ''}` });
  }
  const w = repeatedWord(inc);
  if (w !== undefined) out.push({ file, rule: 'naming.header.word', message: `<${inc}> repeats the word ${w}: a name says only what the file holds` });
  const want = guardOf(inc);
  const got = headerGuard(text);
  if (got !== want) out.push({ file, rule: 'naming.header.guard', message: `<${inc}> is guarded by ${got ?? 'nothing'}, not ${want}, its path` });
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
 * headers, pc files and contract directories its RPM spec and Debian install files install, its tracked pc files and
 * contract.d/ directories.
 */
export function checkNames(root: string, table: NamingTable, m: NamingModule): NamingProblem[] {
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
    const cd = /(?:^|\/)contract\.d\/([^/]+)\//.exec(rel);
    if (cd && !seenDir.has(cd[1])) { seenDir.add(cd[1]); out.push(...contractDirProblems(m, `${rel.slice(0, cd.index + cd[0].length - 1).replace(/^\//, '')}/`, cd[1], table)); }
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
        const ok = m.base ? p !== '' && !p.includes('/') : p === m.module || p.startsWith(`${m.module}/`);
        if (!ok) out.push({ file: where, rule: 'naming.header.place', message: `installs ${deb ? 'usr/include' : '%{_includedir}'}/${inc[1]}: ${placeRule(m)}` });
      }
      for (const pc of line.matchAll(/pkgconfig\/([A-Za-z0-9_.+-]+)\.pc\b/g)) out.push(...pcProblems(m, where, pc[1]));
      const cdRe = deb ? /omx-contract\/contract\.d\/([A-Za-z0-9_.-]+)/g : /(?:%\{omx_contract_dir\}|%\{_datadir\}\/omx-contract\/contract\.d)\/([A-Za-z0-9_-]+)/g;
      for (const cd of line.matchAll(cdRe)) out.push(...contractDirProblems(m, where, cd[1], table));
    }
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
