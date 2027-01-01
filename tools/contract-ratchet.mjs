#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// contract-ratchet.mjs: the ONE contract ratchet of every OpenMixer repository, installed as `omx-contract-ratchet`
// (the house rule "Contracts, docstrings and no duplicates", ruled 2026-07-30, restated 2026-12-01 and 2026-12-05;
// docs/contract-ratchet.md). A repository keeps no copy: its `make contract-ratchet`
// runs the installed command, the same bytes on a desk and in CI.
//
//   omx-contract-ratchet <dir> [--base <ref>] [--check <regex>] [--except '<path>: <reason>']...
//   omx-contract-ratchet --self-test
//
// It reads the diff of <dir> against the base: --base, else $CONTRACT_BASE, else the merge base of HEAD with
// origin/devel (origin/main where no devel exists). The diff includes the working tree and files not yet added. Only what the diff TOUCHES is
// judged; existing code is never a debt list and gets its contract when it is next changed.
//
// The WHOLE tree under <dir> is judged, every language in one run: no folder and no language is typed, so none can be
// forgotten. Each run says what it left out and which languages it cannot read (UNREAD), and names each changed file of
// those, each generated file it left out, each file of a kind it does not know, and each place in a judged file no judge reads
// (NOT_JUDGED is the one list of what stays out, the same for every language: tests, fixtures, fuzz, bench,
// examples, vendored and build trees; and a generated file, whose head carries the banner of lib/render-banner.mjs).
// A repository leaves out more only by --except, a file or folder with the reason; the reason is printed in every run,
// and one that names no file is refused.
//
// EVERY function the diff touches is judged, internal ones too (owner ruling 2026-12-11, omx-contract#324): a function
// declared inside another function's body is part of that function. Each must carry a docstring with PRE
// and POST lines, and the body checks both: PRE: none and POST: none need no check. A check named for one condition
// serves that one (OMXC_PRE, REQUIRE: the PRE; OMXC_POST, ENSURE: the POST); a neutral one (assert, throw, raise,
// ASSERT, INVARIANT) serves one condition, so a PRE and a POST need two.
//
// A check of a constant condition (OMXC_INVARIANT(1), assert(true)) checks nothing and serves no condition. A file its
// parser refuses is a finding (`parse (...)`). A constant the diff touches (a name at file scope that holds a number or
// a text for good) is UPPER_SNAKE, the item-name of docs/grammar.md: `missing UPPER_SNAKE name`.
//
// ts: in a .ts .mts .cts .tsx .js .mjs .cjs .jsx file (a `.d.ts` is no source), and in the scripts of a Vue single-file component, at the
//     top of the module or of a namespace (`Space.f`): every function declaration, every const and default export that
//     holds a function, exported or not, and every method, constructor, accessor and property that holds a function, of a
//     class or an object literal there (named `Class.member`, `table.member`).
//       docstring    a TSDoc/JSDoc block (`/** ... */`);
//       PRE, POST    a `PRE:` and a `POST:` line (`Precondition:`, `Postcondition:` are the same words);
//       checked      a PRE check: a refusal built or returned (a call whose name ends in `Refusal` or begins with
//                    `refuse`) or a zod `.parse(`; a POST check: a call whose name begins with `ensure`; neutral: a
//                    `throw` or an `assert`;
//       test         an EXPORTED function only: a test file under <dir> naming it.
//     TypeScript is resolved from the judged repository first, then from beside this file; neither is NOT MEASURED.
// c:  in a .c or .h file: every definition, static or not, and every prototype in a header.
//       docstring    a doc comment (`/** */`, `/*! */` or `///` lines) on a declaration or the definition;
//       PRE, POST    a `PRE:` and a `POST:` line in it (the long forms and doxygen's @pre/@post are the same words);
//       checked      in the definition's body, by an assertion: `assert(`, or a macro or function whose name has a PRE,
//                    POST, ASSERT, REQUIRE, ENSURE or INVARIANT word, or one matching --check.
//       real-time    a file carrying the comment `omx-contract: real-time` alone on a line is on the audio path: its bodies check only
//                    through OMXC_RT_PRE / OMXC_RT_POST / OMXC_RT_INVARIANT of <omx-contract/check.h> (nothing in a release, NDEBUG,
//                    build) or omx-dsp's OMX_PRE / OMX_POST / OMX_INVARIANT (compiled by OMX_CONTRACTS). Any other
//                    check there is a finding (`real-time check (<name>)`) and serves no condition.
//       a struct     one the diff touches that keeps state between calls (some function that takes a pointer to it reads
//                    a field and then writes it): an `@invariant` line in its doc comment, saying what always holds in
//                    it, and a check with an INVARIANT word (OMXC_INVARIANT) in a function that takes a pointer to it.
//     A prototype with no definition in the repository (an inline elsewhere, a callback type) is judged on its docs only.
// py: in a .py file: every module-level `def`, private ones too, and every method of a module-level class (`Class.method`);
//     `@overload` stubs are signatures, not functions. A docstring with PRE and POST lines, each checked by an `assert`
//     or a `raise`. Read by python3's own ast (python3 -I), so no parser of ours guesses at Python.
//
// PRE:  run inside a git work tree; the base resolves (a base that does not is exit 2, NOT MEASURED, never a pass).
// POST: exit 0 with `contract-ratchet <version> <dir>: <n> function(s) touched (ts a, c b, py c), all carry their contract`;
//       exit 1 with one `CONTRACT <file>:<line> <name>: missing <what>[, <what>]` line per function that lacks a part;
//       exit 2 NOT MEASURED (no base; a <dir> git knows no file of; no typescript or python3 for a touched file of theirs; an --except that names no
//       file); exit 64 usage. --self-test: exit 0 when the judges flag every positive fixture and pass
//       every negative one, the end-to-end runs see a change in a scratch repository, AND each sabotaged copy of this
//       file (SABOTAGES) FAILS the same self-test
//       (rule R-006: a guard is decoration until it has been sabotaged); exit 1 otherwise.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, readFileSync, statSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { isMain } from '../lib/entry.mjs';
import { TEXT_FORMS } from '../lib/text-form.mjs';
import { isGenerated } from '../lib/render-banner.mjs';

export { isGenerated };

/**
 * The condition words of the house rule. Exported so the self-test can sabotage them in a copy. Doxygen's `@pre`/`\pre`
 * and `@post`/`\post` (omx-dsp's headers) are the same words as `PRE:` and `POST:`; group 1 of PRE_WORD is the condition's text.
 */
export const PRE_WORD = /(?:^|[\s*(.;/!])(?:(?:PRE|Preconditions?)\s*:|[@\\]pre\b\s*:?)\s*(.*)$/m;
export const POST_WORD = /(?:^|[\s*(.;/!])(?:(?:POST|Postconditions?)\s*:|[@\\]post\b\s*:?)\s*(.*)$/m;
/** The conditions a body must check when its docstring states them (owner ruling 2026-12-11: PRE and POST). */
export const CHECKED_CONDITIONS = ['PRE', 'POST'];
/** Internal functions (static C, non-exported TS, methods, private py) are judged too (owner ruling 2026-12-11). */
export const INTERNAL_JUDGED = true;
/** The comment that puts a C file on the real-time (audio) path, alone on its line: `/* omx-contract: real-time *\/` or `// omx-contract: real-time`; a mention in prose marks nothing. */
export const RT_MARK = /^[ \t]*(?:\/\*[ \t]*omx-contract:[ \t]*real-time[ \t]*\*\/|\/\/[ \t]*omx-contract:[ \t]*real-time)[ \t]*$/m;
/** The line of a struct's doc comment that says what always holds between its fields: the production invariant-line (docs/grammar.md). */
export const INVARIANT_WORD = new RegExp(TEXT_FORMS['invariant-line']);
/** The name of a constant: the production item-name (docs/grammar.md), whole. The text a constant holds has its own forms there. */
export const CONSTANT_NAME = new RegExp(`^(?:${TEXT_FORMS['item-name']})$`);
/** A check of a condition that is constant (`OMXC_INVARIANT(1)`, `assert(true)`) checks nothing, and serves no condition. */
export const CONSTANT_CHECKS_COUNT = false;
/** The checks a real-time file may make: compiled out of a release build (OMXC_RT_*: NDEBUG; omx-dsp's OMX_*: OMX_CONTRACTS). */
const RT_FORM = /^(?:OMXC_RT_(?:PRE|POST|INVARIANT)|OMX_(?:PRE|POST|INVARIANT)(?:_[A-Z0-9_]+)?)$/;
/** A TS/JS call that checks a precondition (`fooRefusal(...)`, `refuse(...)`, `schema.parse(...)`), a postcondition (`ensure...(...)`), or either (`assert(...)`). */
const TS_PRE_CALL = /(Refusal|^refuse\w*|\.parse)$/;
const TS_POST_CALL = /(^ensure\w*|\.ensure\w*)$/;
const TS_ANY_CALL = /(^assert(\.\w+)?|\.assert\w*)$/;
/** A C assertion: `assert(`, or a name carrying a PRE, POST, ASSERT, REQUIRE, ENSURE or INVARIANT word. */
export const C_CHECK = /\b(assert|[A-Za-z0-9_]*(?:^|_)(?:PRE|POST|ASSERT|REQUIRE|ENSURE|INVARIANT)(?:_[A-Za-z0-9_]*)?)\s*\(/;
/** THE THREAD RULE (2026-12-24; omx-clap src/clap_host.c omx_clap_host_take_role: `OMXC_POST(!atomic_load(&in->stage.in_cycle) ...)`
 * ended a correct program when a sound cycle arrived while the stage was held; it came through this ratchet, a review and a green
 * full check): a check that reads a value another thread may change does not check the function, it checks the moment. An
 * atomic read in a check's condition: atomic_load, atomic_load_explicit, a std::atomic load. */
export const ATOMIC_READ = /\batomic_load(?:_explicit)?\s*\(|\.load(?:_explicit)?\s*\(/;
/** A struct field (or a file-scope variable) declared atomic: `_Atomic`, `std::atomic<...>`, or a C11 atomic_<type> name; a check that
 * reads such a field (`->field`, `.field`) reads another thread's value as well. Declarations that end in `;` only: a parameter is none. */
export const ATOMIC_DECL = /\b(?:_Atomic\b|std::atomic\s*<[^;{}]*>|atomic_(?:bool|flag|s?char|u?char|u?short|u?int|u?long|u?llong|size_t|ptrdiff_t|u?intptr_t|u?intmax_t|u?int(?:_least|_fast)?\d+_t)\b)[^;{}]*?\b([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*(?:=[^;]*)?;/g;
/** The mark that keeps a true read of another thread's value in a check, on the check's line or the line above, WITH its reason (who may
 * write the value then, why the check still holds): `omx-contract: atomic read: <reason>`. A mark with no reason marks nothing. */
export const ATOMIC_MARK = /omx-contract:\s*atomic read:\s*(.*)$/m;
/** The mark that declares, at an atomic field's or variable's declaration (its line or the line above), the ONE thread that writes
 * it, WITH that thread's name: `omx-contract: one writer: <thread>`. A check in that thread reads its own value through such a field,
 * so no read of it is a finding (the great majority: a flag a signal handler sets once, a stage's in_cycle only its own thread moves).
 * A name declared once with the mark and once without is shared. A mark with no thread marks nothing. */
export const ONE_WRITER_MARK = /omx-contract:\s*one writer:\s*(.*)$/m;
/** What the finding says: the way out is a value this thread read itself, or a field only this thread writes. */
export const ATOMIC_HINT = "an atomic read in a check reads the moment, not the function: check the value the function itself read (a local), or a field only this thread writes, declared so at its declaration with `omx-contract: one writer: <thread>`; a read that must be of another thread's value carries `omx-contract: atomic read: <who may write it then, why the check still holds>` on its line or the line above";
/** A test file: under test/ or tests/, or named one. An exported TS/JS function needs one that names it. */
export const TEST_FILE = /(^|\/)tests?\/|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]*\.py$|_test\.py$/;
/** The trees nobody ships or nobody here writes. */
export const NOT_SHIPPED = /(^|\/)(fixtures|__fixtures__|fuzz|bench|benchmarks?|examples?|vendor|node_modules|build|dist|__pycache__)\//;
/** The one list of what is not judged, for every language: tests, and trees nobody ships or nobody here writes. */
export const NOT_JUDGED = new RegExp(`${TEST_FILE.source}|\\.fake\\.[a-z]+$|${NOT_SHIPPED.source}`);
/** The extension of a Vue single-file component. The one place it is written: file names are built from it. */
const VUE = 'vue';
/** The languages judged, by file name extension. A `.d.ts` declares and holds no function; of a Vue single-file component the scripts are read. */
const LANGUAGES = { ts: ['ts', 'mts', 'cts', 'js', 'mjs', 'cjs', 'tsx', 'jsx', VUE], c: ['c', 'h'], py: ['py'] };
/** The languages no judge reads, by extension: a run says how many such files the tree holds and names each changed one. */
const UNREAD = { shell: ['sh', 'bash'], 'C++': ['cc', 'cpp', 'cxx', 'hpp', 'hh'], awk: ['awk'], assembly: ['S', 's'], HTML: ['html'] };
/** The files whose text can name an exported TS/JS function in a test: every TS/JS and Python source, and a shell script. */
const TEST_SOURCE = new RegExp(`\\.(${[...LANGUAGES.ts, ...LANGUAGES.py, 'sh'].join('|')})$`);
/** The language of a file with no extension, by the program its first line names. */
const SHEBANG = { node: 'ts', python: 'py', python3: 'py', sh: 'shell', bash: 'shell', dash: 'shell', awk: 'awk' };

/**
 * The changed lines (new side) of each file in a unified diff with zero context.
 * PRE: `diff` is `git diff --unified=0` output (a string; anything else is refused by a throw).
 * POST: a map from the new path to the set of 1-based changed line numbers; a deleted file is absent; a pure deletion
 * inside a file marks the line it now sits at.
 * @param {string} diff
 * @returns {Map<string, Set<number>>}
 */
export function changedLines(diff) {
  if (typeof diff !== 'string') throw new TypeError('changedLines: the diff is a string');
  const out = new Map();
  let file = null;
  let [gone, come] = [0, 0]; // a hunk's lines are passed over by its two counts: an added line may itself begin with `++ `
  for (const line of diff.split('\n')) {
    if (gone > 0 && line.startsWith('-')) { gone--; continue; }
    if (come > 0 && line.startsWith('+')) { come--; continue; }
    if (line.startsWith('+++ ')) { file = line === '+++ /dev/null' ? null : line.replace(/^\+\+\+ b\//, '').replace(/\t$/, ''); continue; }
    const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m) continue;
    const start = Number(m[2]); const count = Number(m[3] ?? 1);
    [gone, come] = [Number(m[1] ?? 1), count];
    if (file === null) continue;
    const set = out.get(file) ?? new Set(); out.set(file, set);
    if (count === 0) set.add(Math.max(start, 1));
    for (let i = 0; i < count; i++) set.add(start + i);
  }
  if ([...out].some(([name, set]) => name === '' || set.has(0))) throw new Error('changedLines: a file without a name, or a line 0');
  return out;
}

/**
 * The language of the file `rel`: one that is judged, or one that no judge reads.
 * PRE: `rel` is a path relative to the repository's top (a string; anything else is refused by a throw); `head` is the
 * file's first line, needed only for a name with no extension.
 * POST: 'ts', 'c' or 'py'; a name of UNREAD; null for a file that is no source.
 * @param {string} rel
 * @param {string} head
 * @returns {string | null}
 */
export function languageOf(rel, head = '') {
  if (typeof rel !== 'string') throw new TypeError('languageOf: rel is a path');
  if (/\.d\.[cm]?ts$/.test(rel)) return null;
  const all = { ...LANGUAGES, ...UNREAD };
  const dot = /[^/]\.([^./]+)$/.exec(rel);
  const program = /^#!\s*(?:\S*\/env\s+(?:-S\s+)?)?(?:\S*\/)?([a-z]+3?)\b/.exec(head);
  const lang = dot ? (Object.keys(all).find((l) => all[l].includes(dot[1])) ?? null) : (SHEBANG[program?.[1] ?? ''] ?? null);
  if (lang !== null && !Object.hasOwn(all, lang)) throw new Error(`languageOf: ${lang} is no language`);
  return lang;
}

/**
 * The judge that reads the source file `rel`, wherever in the tree it is.
 * PRE: none of its own: languageOf refuses a `rel` that is no path.
 * POST: 'ts', 'c' or 'py'; null for a file of another kind and for one NOT_JUDGED leaves out.
 * @param {string} rel
 * @param {string} head
 * @returns {'ts' | 'c' | 'py' | null}
 */
export function judgeOf(rel, head = '') {
  const lang = languageOf(rel, head);
  const judged = lang !== null && Object.hasOwn(LANGUAGES, lang) && !NOT_JUDGED.test(rel) ? lang : null;
  if (judged !== null && !['ts', 'c', 'py'].includes(judged)) throw new Error(`judgeOf: ${judged} has no judge`);
  return /** @type {'ts' | 'c' | 'py' | null} */ (judged);
}

/**
 * What NOT_JUDGED leaves out of a tree, for the run's log.
 * PRE: `sources` are paths of files in a language that is judged (strings; anything else is refused by a throw).
 * POST: the number of files by folder (`native/fixtures`), the test files, wherever they are, under `test files`;
 * a path that is judged is in neither.
 * @param {string[]} sources
 * @returns {Map<string, number>}
 */
export function leftOut(sources) {
  if (!Array.isArray(sources) || sources.some((f) => typeof f !== 'string')) throw new TypeError('leftOut: sources are paths');
  const out = new Map();
  for (const f of sources) {
    const m = NOT_JUDGED.exec(f); if (!m) continue;
    const what = TEST_FILE.test(f) || !m[0].endsWith('/') ? 'test files' : f.slice(0, m.index + m[0].length - 1);
    out.set(what, (out.get(what) ?? 0) + 1);
  }
  if ([...out.values()].reduce((a, b) => a + b, 0) > sources.length) throw new Error('leftOut: a file is counted once');
  return out;
}

/**
 * Read one `--except` value: a file or a folder that stays out, and why.
 * PRE: none (the text comes from a command line).
 * POST: `{ path, reason }`, both non-empty and the path without a trailing slash; null when the text is not `<path>: <reason>`.
 * @param {string | undefined} text
 * @returns {{ path: string, reason: string } | null}
 */
export function parseExcept(text) {
  const m = /^\s*([^:]+?)\/*\s*:\s*(\S.*)$/.exec(text ?? '');
  const out = m ? { path: m[1], reason: m[2].trim() } : null;
  if (out !== null && (out.path === '' || out.reason === '')) throw new Error('parseExcept: a path and its reason');
  return out;
}

/**
 * The version of omx-contract this tool is part of, from the package.json beside its folder (checkout and install alike).
 * PRE: none. POST: a non-empty version string (a tree without one throws).
 * @returns {string}
 */
export function toolVersion() {
  const { version } = JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  if (typeof version !== 'string' || version === '') throw new Error('toolVersion: package.json has no version');
  return version;
}

/**
 * The checks one body makes, by the condition each serves.
 * @typedef {{ pre: number, post: number, any: number, plain: string[] }} Checks
 */

/**
 * The condition a C check serves, read from the words of its name.
 * PRE: `name` is a non-empty identifier. POST: 'pre' for a PRE/REQUIRE word alone, 'post' for a POST/ENSURE word
 * alone, 'any' otherwise (assert, ASSERT, INVARIANT, a --check word).
 * @param {string} name
 * @returns {'pre' | 'post' | 'any'}
 */
function cRole(name) {
  if (typeof name !== 'string' || name === '') throw new TypeError('cRole: name is an identifier');
  const words = name.toUpperCase().split('_');
  const pre = words.some((w) => w === 'PRE' || w === 'REQUIRE' || w === 'REQUIRES');
  const post = words.some((w) => w === 'POST' || w === 'ENSURE' || w === 'ENSURES');
  const role = pre === post ? 'any' : pre ? 'pre' : 'post';
  if (!['pre', 'post', 'any'].includes(role)) throw new Error('cRole: a role');
  return role;
}

/** What a constant C expression is written with: numbers, the words of a truth or null value, a size, and the names of the number types (a cast). */
const C_CONSTANT = /\b(?:\d[\w.]*|true|false|NULL|nullptr)\b|\bsizeof\s*(?:\((?:[^()]|\([^()]*\))*\)|\w+)/g;
const C_NUMBER_TYPE = 'char|short|int|long|signed|unsigned|float|double|bool|_Bool|size_t|ssize_t|ptrdiff_t|u?intptr_t|u?int(?:_least|_fast)?\\d+_t|u?intmax_t';

/**
 * Each check a C body makes: its name, and whether its condition is constant (no variable, field or call in it).
 * PRE: `body` is code with its comments and strings blanked; `check` a pattern whose group 1 (or whole match) names the check.
 * POST: one record per match, in order; `constant` is false for a check that takes nothing (`RING_ASSERT()`), which reads
 * its state itself.
 * @param {string} body
 * @param {RegExp} check
 * @returns {{ name: string, constant: boolean }[]}
 */
export function cCheckCalls(body, check) {
  if (typeof body !== 'string' || !(check instanceof RegExp)) throw new TypeError('cCheckCalls: a body and a pattern');
  const out = [];
  for (const m of body.matchAll(new RegExp(check.source, `${check.flags.replace('g', '')}g`))) {
    const from = m.index + m[0].length; let to = from; let depth = 1;
    for (; to < body.length && depth > 0; to++) { if (body[to] === '(') depth++; else if (body[to] === ')') depth--; }
    const condition = body.slice(from, depth === 0 ? to - 1 : to);
    const variable = /[A-Za-z_]/.test(condition.replace(C_CONSTANT, ' ').replace(new RegExp(`\\b(?:${C_NUMBER_TYPE})\\b`, 'g'), ' '));
    out.push({ name: m[1] ?? m[0].replace(/\s*\($/, ''), constant: condition !== '' && !variable });
  }
  if (out.some((c) => c.name === '')) throw new Error('cCheckCalls: a check has a name');
  return out;
}

/** Every atomic declaration in the tree's C and C++ files (ATOMIC_DECL), struct fields and file-scope variables, as [name, owned]:
 * owned when ONE_WRITER_MARK stands on the declaration's line or the line above with a thread named.
 * PRE: files is a map of path to text. POST: every name is an identifier. */
function atomicDecls(files) {
  if (!(files instanceof Map)) throw new TypeError('atomicDecls: files is a map');
  const out = [];
  for (const [f, text] of files) {
    if (!/\.(?:c|cc|cpp|cxx|h|hh|hpp|hxx)$/.test(f)) continue;
    const lines = text.split('\n');
    for (const m of codeC(text).matchAll(ATOMIC_DECL)) {
      const line = lineAt(text, m.index + m[0].length - 1);
      const mark = ONE_WRITER_MARK.exec(lines[line - 1] ?? '') ?? ONE_WRITER_MARK.exec(lines[line - 2] ?? '');
      out.push([m[1], mark !== null && mark[1].replace(/\*\/.*$/, '').trim() !== '']);
    }
  }
  if (out.some(([n]) => !/^[A-Za-z_]\w*$/.test(n))) throw new Error('atomicDecls: every name is an identifier');
  return out;
}
/** The names declared atomic anywhere in the tree's C and C++ files (ATOMIC_DECL) that another thread may write: every atomic
 * name but those every declaration of which carries ONE_WRITER_MARK (cOneWriters). A check that reads one reads the moment.
 * PRE: files is a map of path to text. POST: a set of identifiers, none of them in cOneWriters(files). */
export function cAtomicFields(files) {
  if (!(files instanceof Map)) throw new TypeError('cAtomicFields: files is a map');
  const owned = cOneWriters(files);
  const out = new Set(atomicDecls(files).map(([n]) => n).filter((n) => !owned.has(n)));
  if ([...out].some((n) => owned.has(n))) throw new Error('cAtomicFields: a name is shared or owned, never both');
  return out;
}
/** The names declared atomic whose EVERY declaration carries ONE_WRITER_MARK with a thread named: a read of such a name in a check is
 * this thread's own value, never a finding.
 * PRE: files is a map of path to text. POST: a set of identifiers. */
export function cOneWriters(files) {
  if (!(files instanceof Map)) throw new TypeError('cOneWriters: files is a map');
  const decls = atomicDecls(files);
  const out = new Set(decls.filter(([, o]) => o).map(([n]) => n));
  for (const [n, o] of decls) if (!o) out.delete(n);
  if ([...out].some((n) => !/^[A-Za-z_]\w*$/.test(n))) throw new Error('cOneWriters: every name is an identifier');
  return out;
}
/** The names an atomic read in a condition reads: the last identifier of each `atomic_load(&x->y.name)` / `atomic_load_explicit(...)`
 * argument, the object of each `name.load(...)`; '' for a read whose argument names nothing (a pointer alone).
 * PRE: condition is a string. POST: one entry per atomic read in it. */
function atomicReadNames(condition) {
  if (typeof condition !== 'string') throw new TypeError('atomicReadNames: a string');
  const out = [];
  for (const m of condition.matchAll(new RegExp(ATOMIC_READ.source, 'g'))) {
    if (m[0].startsWith('.')) { out.push(/([A-Za-z_]\w*)\s*$/.exec(condition.slice(0, m.index))?.[1] ?? ''); continue; }
    let depth = 1; let arg = '';
    for (let i = m.index + m[0].length; i < condition.length && depth > 0; i++) {
      const c = condition[i]; if (c === '(') depth++; else if (c === ')') depth--;
      if (depth > 0) arg += c;
    }
    out.push(/([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)*$/.exec(arg.split(',')[0].trim())?.[1] ?? '');
  }
  if (out.length !== (condition.match(new RegExp(ATOMIC_READ.source, 'g')) ?? []).length) throw new Error('atomicReadNames: one entry per read');
  return out;
}

/** THE THREAD RULE over one function: the checks (the `check` pattern, C_CHECK) in `fn`'s body whose condition reads another thread's
 * value: an atomic read (ATOMIC_READ) of a name not in `owned` (cOneWriters), or a member access to a name in `fields` (cAtomicFields),
 * with no mark with a reason (ATOMIC_MARK) on the check's line or the line above. Returns the name of each such check (OMXC_POST, assert).
 * PRE: text is the file, fn one of its cFunctions, check a pattern, fields and owned sets of identifiers. POST: every entry names a check. */
export function cAtomicReads(text, fn, check, fields, owned = new Set()) {
  if (typeof text !== 'string' || !(check instanceof RegExp) || !(fields instanceof Set) || !(owned instanceof Set)) throw new TypeError('cAtomicReads: a text, a pattern and two sets');
  const code = codeC(text); const body = code.slice(fn.bodyStart, fn.end); const lines = text.split('\n'); const out = [];
  for (const m of body.matchAll(new RegExp(check.source, `${check.flags.replace('g', '')}g`))) {
    const from = m.index + m[0].length; let to = from; let depth = 1;
    for (; to < body.length && depth > 0; to++) { if (body[to] === '(') depth++; else if (body[to] === ')') depth--; }
    const condition = body.slice(from, depth === 0 ? to - 1 : to);
    const reads = atomicReadNames(condition);
    const shared = [...fields].some((f) => new RegExp(`(?:->|\\.)\\s*${f}\\b`).test(condition));
    if (!shared && reads.every((n) => n !== '' && owned.has(n))) continue;
    const line = lineAt(text, fn.bodyStart + m.index);
    const mark = ATOMIC_MARK.exec(lines[line - 1] ?? '') ?? ATOMIC_MARK.exec(lines[line - 2] ?? '');
    if (mark !== null && mark[1].replace(/\*\/.*$/, '').trim() !== '') continue;
    out.push(m[1] ?? m[0].replace(/\s*\($/, ''));
  }
  if (out.some((n) => n === '')) throw new Error('cAtomicReads: every finding names its check');
  return out;
}

/**
 * The checks of one C body: each assertion `check` finds, by the condition it serves.
 * PRE: none of its own: cCheckCalls refuses a body or a pattern that is none.
 * POST: the counts by role; a check of a constant condition counts for nothing; in a real-time body (`rt`) a check that
 * is not an RT form is listed in `plain` and counts for nothing.
 * @param {string} body
 * @param {RegExp} check
 * @param {boolean} rt
 * @returns {Checks}
 */
function cChecks(body, check, rt) {
  const k = { pre: 0, post: 0, any: 0, plain: [] };
  for (const { name, constant } of cCheckCalls(body, check)) {
    if (rt && !RT_FORM.test(name)) { if (!k.plain.includes(name)) k.plain.push(name); continue; }
    if (!constant || CONSTANT_CHECKS_COUNT) k[cRole(name)]++;
  }
  if (k.pre + k.post + k.any < 0) throw new Error('cChecks: counts are never negative');
  return k;
}

// --- ts judge ----------------------------------------------------------------------------------------------------

/**
 * TypeScript from the judged repository, the calling directory, or beside this file, in that order.
 * PRE: `top` is the judged repository's directory, a string.
 * POST: the typescript module (it carries createSourceFile), or null when none of the three resolves one.
 * @param {string} top
 * @returns {any}
 */
function loadTs(top) {
  if (typeof top !== 'string') throw new TypeError('loadTs: top is a directory');
  for (const from of [join(top, 'package.json'), join(process.cwd(), 'package.json'), fileURLToPath(import.meta.url)]) {
    let ts;
    try { ts = createRequire(from)('typescript'); } catch { continue; }
    if (typeof ts?.createSourceFile !== 'function') throw new Error(`loadTs: the typescript beside ${from} has no createSourceFile`);
    return ts;
  }
  return null;
}

/**
 * The scripts of a Vue single-file component, everything else blanked, so each line keeps its number.
 * PRE: `text` is a string. POST: a string of the same length and lines, holding the content of each `<script>` element
 * that is not inside a comment.
 * @param {string} text
 * @returns {string}
 */
export function vueScripts(text) {
  if (typeof text !== 'string') throw new TypeError('vueScripts: text is a string');
  const blank = (t) => t.replace(/[^\n]/g, ' ');
  let out = ''; let at = 0;
  for (const m of text.matchAll(/<!--[\s\S]*?-->|(<script\b[^>]*>)([\s\S]*?)<\/script\s*>/g)) {
    if (m[1] === undefined) continue;
    const from = m.index + m[1].length;
    out += blank(text.slice(at, from)) + m[2]; at = from + m[2].length;
  }
  out += blank(text.slice(at));
  if (out.length !== text.length) throw new Error('vueScripts: every offset is kept');
  return out;
}

/**
 * @typedef {{ name: string, line: number, missing: string[], region?: string, constant?: boolean }} Finding
 * One thing a judge says: a touched function and what it lacks; with `constant`, a touched constant whose name is not
 * UPPER_SNAKE; with `region`, a touched place no judge reads, and what it is (nothing is missing, it is named).
 */

/**
 * The expression `n` without the parentheses, assertions of a type and non-null marks around it.
 * PRE: none. POST: none: the first node that is none of those, or undefined for undefined.
 */
function bare(ts, n) {
  let x = n;
  while (x && (ts.isParenthesizedExpression(x) || ts.isAsExpression(x) || ts.isSatisfiesExpression?.(x) || ts.isTypeAssertionExpression(x) || ts.isNonNullExpression(x))) x = x.expression;
  return x;
}

/**
 * Is the TS/JS expression `n` constant: written with literals and operators alone, so its value never depends on the run?
 * PRE: none. POST: none: true or false.
 */
function tsConstant(ts, n) {
  const x = bare(ts, n); const K = ts.SyntaxKind; const all = (list) => list.every((e) => tsConstant(ts, e));
  if (x === undefined) return false;
  if (ts.isStringLiteralLike(x) || ts.isNumericLiteral(x) || ts.isBigIntLiteral(x) || [K.TrueKeyword, K.FalseKeyword, K.NullKeyword].includes(x.kind)) return true;
  if (ts.isIdentifier(x)) return x.text === 'undefined';
  if (ts.isPrefixUnaryExpression(x)) return ![K.PlusPlusToken, K.MinusMinusToken].includes(x.operator) && tsConstant(ts, x.operand);
  if (ts.isBinaryExpression(x)) return all([x.left, x.right]);
  if (ts.isConditionalExpression(x)) return all([x.condition, x.whenTrue, x.whenFalse]);
  if (ts.isTemplateExpression(x)) return all(x.templateSpans.map((s) => s.expression));
  return ts.isArrayLiteralExpression(x) && all([...x.elements]);
}

/**
 * Does the TS/JS initializer `n` hold a number or a text that is known where it is written?
 * PRE: none. POST: none: false for a truth value, null, a list and anything computed from a variable or a call.
 */
function tsHoldsValue(ts, n) {
  const x = bare(ts, n); const K = ts.SyntaxKind;
  if (!tsConstant(ts, x)) return false;
  if (ts.isPrefixUnaryExpression(x)) return x.operator !== K.ExclamationToken;
  if (ts.isBinaryExpression(x)) return tsHoldsValue(ts, x.left) && tsHoldsValue(ts, x.right) && !/^(?:[=!<>]=?=?|&&|\|\||\?\?)$/.test(x.operatorToken.getText());
  return ts.isStringLiteralLike(x) || ts.isNumericLiteral(x) || ts.isBigIntLiteral(x) || ts.isTemplateExpression(x);
}

/** The extension of a file name, the word after its last dot. PRE: none. POST: none: a string, empty when there is no dot. */
const extensionOf = (fileName) => fileName.slice(fileName.lastIndexOf('.') + 1);
/** Is the file a Vue single-file component, by its extension. PRE: none. POST: none: a boolean. */
const isVue = (fileName) => extensionOf(fileName) === VUE;

/** The script kind of a file: by its extension, of a Vue single-file component by the `lang` of its scripts. PRE: none. POST: none: a ts.ScriptKind. */
function tsKind(ts, fileName, source) {
  const ext = isVue(fileName) ? (/<script\b[^>]*\blang=["']([jt]sx?)["']/.exec(source)?.[1] ?? 'ts') : extensionOf(fileName);
  return { tsx: ts.ScriptKind.TSX, jsx: ts.ScriptKind.JSX, js: ts.ScriptKind.JS, mjs: ts.ScriptKind.JS, cjs: ts.ScriptKind.JS }[ext] ?? ts.ScriptKind.TS;
}

/**
 * The checks of one TS/JS body, by the condition each serves.
 * PRE: none. POST: none: a count per role. A check of a constant condition (`assert(true)`, `ensure(1)`) and a throw under
 * a constant one (`if (false)`) count for nothing; `assert.fail` states no condition and is a throw.
 * @returns {Checks}
 */
function tsChecks(ts, sf, body) {
  const k = { pre: 0, post: 0, any: 0, plain: [] };
  const idle = (name, args) => !CONSTANT_CHECKS_COUNT && args.length > 0 && (/^assert(?:\.ok)?$/.test(name) ? tsConstant(ts, args[0]) : name !== 'assert.fail' && args.every((a) => tsConstant(ts, a)));
  const visit = (n) => {
    if (ts.isIfStatement(n) && !CONSTANT_CHECKS_COUNT && tsConstant(ts, n.expression)) return;
    if (ts.isThrowStatement(n)) k.any++;
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText(sf);
      const name = ts.isPropertyAccessExpression(n.expression) ? `.${n.expression.name.text}` : callee;
      const is = (re) => re.test(name) || re.test(callee);
      // a refusal and a `.parse` take the words they refuse with, constant by nature: only a stated condition is looked into
      if (is(TS_PRE_CALL)) k.pre++; else if (is(TS_POST_CALL)) k.post += idle(callee, n.arguments) ? 0 : 1; else if (is(TS_ANY_CALL)) k.any += idle(callee, n.arguments) ? 0 : 1;
    }
    if (ts.isNewExpression(n) && /Refusal/.test(n.expression.getText(sf))) k.pre++;
    ts.forEachChild(n, visit);
  };
  if (body) visit(body);
  return k;
}

/**
 * Judge one TS/JS source text: every function whose span (its docstring included) meets a changed line, at the top of the
 * module or of a namespace: declarations, consts and default exports that hold a function, and the members of classes
 * and object literals there; and every such const that holds a number or a text, for its name.
 * PRE: `ts` is the typescript module; `changed` holds 1-based line numbers; `testCorpus` is the text of the tests.
 * POST: one finding per touched function: `{ name, line, missing: string[] }`, missing empty when it conforms; only an
 * exported one needs a test naming it. A touched constant is a finding only when its name is wrong. A touched function
 * none of the above holds (an argument of a call, one inside a module-level block) is a `region`. A file typescript
 * cannot parse is the one finding `parse (<why>)`: what is after the error is not what was written.
 * @param {any} ts
 * @param {string} fileName
 * @param {string} source a Vue single-file component's whole text: its scripts are read
 * @param {Set<number>} changed
 * @param {string} testCorpus
 * @returns {Finding[]}
 */
export function judgeTs(ts, fileName, source, changed, testCorpus) {
  if (!ts || typeof ts.createSourceFile !== 'function') throw new TypeError('judgeTs: ts is the typescript module');
  const text = isVue(fileName) ? vueScripts(source) : source;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, tsKind(ts, fileName, source));
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const broken = sf.parseDiagnostics?.[0];
  if (broken) return [{ name: '<module>', line: lineOf(broken.start), missing: [`parse (${ts.flattenDiagnosticMessageText(broken.messageText, ' ')})`] }];
  const exported = (n) => (n.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  // a member's docstring may stand on the line of the `{` or `,` before it, where it is a trailing comment of that mark
  const docAt = (n, member) => [...(member ? ts.getTrailingCommentRanges(text, n.pos) ?? [] : []), ...(ts.getLeadingCommentRanges(text, n.pos) ?? [])].filter((r) => text.startsWith('/**', r.pos)).pop();
  const meets = (from, to) => { for (let l = lineOf(from); l <= lineOf(to); l++) if (changed.has(l)) return true; return false; };
  const findings = []; const judged = new Set();
  const judge = (node, fn, name, isExported, { member = false, overloadDoc = undefined } = {}) => {
    judged.add(fn);
    if (!isExported && !INTERNAL_JUDGED) return;
    const own = docAt(node, member); const doc = own ? text.slice(own.pos, own.end) : overloadDoc;
    if (!meets(own?.pos ?? node.getStart(sf), node.getEnd())) return;
    findings.push({ name, line: lineOf(node.getStart(sf)), missing: missingParts(doc, () => tsChecks(ts, sf, fn.body), name, isExported ? testCorpus : null) });
  };
  const isMethod = (m) => ts.isMethodDeclaration(m) || ts.isConstructorDeclaration(m) || ts.isGetAccessorDeclaration(m) || ts.isSetAccessorDeclaration(m);
  // what a name at the top holds: a function, a class, or an object literal with members that are functions
  const value = (node, name, init, ex, member) => {
    const v = bare(ts, init); if (v === undefined) return;
    if (ts.isArrowFunction(v) || ts.isFunctionExpression(v)) judge(node, v, name, ex, { member });
    else if (ts.isClassExpression(v)) members(v.members, name);
    else if (ts.isObjectLiteralExpression(v)) members(v.properties, name);
  };
  const members = (list, of) => {
    for (const m of list) {
      const name = `${of}.${m.name === undefined ? 'constructor' : m.name.getText(sf)}`;
      if (isMethod(m)) { if (m.body) judge(m, m, name, false, { member: true }); }
      else if (ts.isPropertyDeclaration(m) || ts.isPropertyAssignment(m)) value(m, name, m.initializer, false, true);
    }
  };
  const statements = (list, prefix) => {
    // an overload set carries its docstring on the first signature; the body is the function judged
    const overloads = new Map();
    for (const stmt of list) {
      const ex = exported(stmt);
      if (ts.isFunctionDeclaration(stmt)) {
        const name = prefix + (stmt.name?.text ?? 'default');
        if (stmt.body) judge(stmt, stmt, name, ex, { overloadDoc: overloads.get(name) });
        else if (!overloads.has(name)) { const d = docAt(stmt, false); overloads.set(name, d && text.slice(d.pos, d.end)); }
      } else if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(d.name)) continue;
          value(stmt, prefix + d.name.text, d.initializer, ex, false);
          if ((stmt.declarationList.flags & ts.NodeFlags.Const) !== 0 && tsHoldsValue(ts, d.initializer) && !CONSTANT_NAME.test(d.name.text) && meets(d.getStart(sf), d.getEnd())) findings.push({ name: prefix + d.name.text, line: lineOf(d.getStart(sf)), missing: ['UPPER_SNAKE name'], constant: true });
        }
      } else if (ts.isClassDeclaration(stmt)) members(stmt.members, prefix + (stmt.name?.text ?? 'default'));
      else if (ts.isExportAssignment(stmt)) value(stmt, 'default', stmt.expression, true, false);
      else if (ts.isModuleDeclaration(stmt)) {
        let m = stmt; let name = `${prefix}${m.name.text}`;
        while (m.body && ts.isModuleDeclaration(m.body)) { m = m.body; name += `.${m.name.text}`; }
        if (m.body && ts.isModuleBlock(m.body)) statements(m.body.statements, `${name}.`);
      }
    }
  };
  statements(sf.statements, '');
  const rest = (n) => {
    if (judged.has(n)) return;
    if ((ts.isFunctionLike(n) && n.body) || ts.isClassStaticBlockDeclaration?.(n)) { if (meets(n.getStart(sf), n.getEnd())) findings.push({ name: n.name?.getText(sf) ?? '<function>', line: lineOf(n.getStart(sf)), missing: [], region: 'a function inside a call or a block of the module' }); return; }
    ts.forEachChild(n, rest);
  };
  rest(sf);
  if (findings.some((f) => !Array.isArray(f.missing) || !Number.isInteger(f.line))) throw new Error('judgeTs: every finding has a line and its missing parts');
  return findings;
}

/**
 * The parts a docstring and its body lack (the one rule every judge applies).
 * PRE: `checks` is a thunk answering the body's checks (a Checks record, or a boolean: true for a body that checks
 * both, as a prototype judged on its docs alone); `corpus` is null when no test is required.
 * POST: the missing parts in the fixed order docstring, PRE, checked PRE, POST, checked POST, real-time check (<name>)
 * per plain check of a real-time body, test; empty when the contract is whole. A condition named for one side serves
 * that side; a neutral check serves one side, the PRE first.
 * @param {string | undefined} doc
 * @param {() => (Checks | boolean)} checks
 * @param {string} name
 * @param {string | null} corpus
 * @returns {string[]}
 */
export function missingParts(doc, checks, name, corpus) {
  if (typeof checks !== 'function') throw new TypeError('missingParts: checks is a thunk');
  const missing = [];
  let got = null;
  const counts = () => {
    if (got !== null) return got;
    const v = checks();
    got = typeof v === 'boolean' ? { pre: v ? 1 : 0, post: v ? 1 : 0, any: 0, plain: [] } : { ...v, plain: [...(v.plain ?? [])] };
    return got;
  };
  const stated = (word) => (doc === undefined ? null : word.exec(doc));
  const needs = (m) => m !== null && !/^none\b/i.test(m[1].trim());
  const served = (side) => { const k = counts(); if (k[side] > 0) { k[side]--; return true; } if (k.any > 0) { k.any--; return true; } return false; };
  if (doc === undefined) missing.push('docstring');
  const pre = stated(PRE_WORD); const post = stated(POST_WORD);
  if (doc !== undefined && pre === null) missing.push('PRE');
  if (CHECKED_CONDITIONS.includes('PRE') && needs(pre) && !served('pre')) missing.push('checked PRE');
  if (doc !== undefined && post === null) missing.push('POST');
  if (CHECKED_CONDITIONS.includes('POST') && needs(post) && !served('post')) missing.push('checked POST');
  for (const p of counts().plain) missing.push(`real-time check (${p})`);
  if (corpus !== null && !new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(corpus)) missing.push('test');
  if (new Set(missing).size !== missing.length) throw new Error('missingParts: each part is named once');
  return missing;
}

// --- c judge -----------------------------------------------------------------------------------------------------

/**
 * Blank every comment, string, character literal and preprocessor line of a C text, keeping each offset and newline,
 * so the scanner below sees only code at its own positions.
 * PRE: `text` is a string. POST: a string of the same length; a newline stays a newline.
 * @param {string} text
 * @param {{ at: number, end: number, text: string }[]} directives each preprocessor line found is added to it
 * @returns {string}
 */
export function blankC(text, directives = []) {
  if (typeof text !== 'string') throw new TypeError('blankC: text is a string');
  const out = text.split('');
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  let i = 0; let lineStart = true;
  while (i < text.length) {
    const c = text[i]; const d = text[i + 1];
    if (c === '/' && d === '*') { const e = text.indexOf('*/', i + 2); const end = e < 0 ? text.length : e + 2; blank(i, end); i = end; continue; }
    if (c === '/' && d === '/') { let e = text.indexOf('\n', i); if (e < 0) e = text.length; blank(i, e); i = e; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1; while (j < text.length && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      blank(i, Math.min(j + 1, text.length)); i = j + 1; continue;
    }
    if (lineStart && c === '#') {
      let j = i; while (j < text.length && !(text[j] === '\n' && text[j - 1] !== '\\')) j++;
      directives.push({ at: i, end: j, text: text.slice(i, j) }); blank(i, j); i = j; continue;
    }
    if (c === '\n') lineStart = true; else if (c !== ' ' && c !== '\t') lineStart = false;
    i++;
  }
  if (out.length !== text.length) throw new Error('blankC: every offset is kept');
  return out.join('');
}

/** The offsets of the braces of `code` in [from, to) that have no partner there. PRE: none. POST: none: in text order. */
function loneBraces(code, from, to) {
  const open = []; const lone = [];
  for (let i = from; i < to; i++) {
    if (code[i] === '{') open.push(i);
    else if (code[i] === '}' && open.pop() === undefined) lone.push(i);
  }
  return [...lone, ...open].sort((a, b) => a - b);
}

/**
 * The code of a C text with one reading of its braces: a compiler takes one branch of an `#if`, and a brace opened in
 * each of its branches and closed once after it is one brace.
 * PRE: none of its own: blankC refuses what is no text.
 * POST: blankC's text, the same length, where the lone braces of the branches after the first of an `#if` group are
 * blank, and so is a branch under `#if 0`, which no compiler reads. A function whole inside a branch keeps its braces.
 * @param {string} text
 * @returns {string}
 */
export function codeC(text) {
  const directives = []; const out = blankC(text, directives).split('');
  const open = []; // the groups around the place read: where the branch began, whether one was kept, whether it is dead
  const close = (g, at) => {
    if (g.dead) { for (let i = g.from; i < at; i++) if (out[i] !== '\n') out[i] = ' '; return; }
    if (g.kept) for (const i of loneBraces(out, g.from, at)) out[i] = ' ';
    g.kept = true;
  };
  for (const d of directives) {
    const word = /^#\s*(\w+)/.exec(d.text)?.[1] ?? ''; const g = open[open.length - 1];
    if (/^if/.test(word)) open.push({ from: d.end, kept: false, dead: /^#\s*if\s+0\s*$/.test(d.text.replace(/\/[*/].*$/, '')) });
    else if (g && (/^el/.test(word) || word === 'endif')) { close(g, d.at); if (word === 'endif') open.pop(); else { g.from = d.end; g.dead = false; } }
  }
  if (out.length !== text.length) throw new Error('codeC: every offset is kept');
  return out.join('');
}

/** The head of a body that is no function read here, `TEST(name) {`: not an initialiser's, nor a struct's with an attribute. */
const MACRO_BODY = /^(?!.*(?:=|\b(?:struct|union|enum)\s*(?:\w+\s*)?(?:__attribute__|_?[Aa]lignas))).*\)\s*$/s;

/**
 * The file-scope functions of a C text: each definition and each prototype.
 * PRE: `text` is a C source or header. POST: `{ name, static, def, start, nameAt, bodyStart, end }` per function at
 * brace depth 0 (start: the declaration's first offset; end: past its `}` or `;`); typedefs, initialisers, static
 * assertions and ALL-CAPS names (a macro invoked at file scope) are no functions here.
 * @param {string} text
 * @param {{ start: number, end: number }[]} bodies each body at file scope whose head is no function read here (a macro
 *   that defines one, `TEST(name) { ... }`) is added to it
 * @returns {{ name: string, static: boolean, def: boolean, start: number, nameAt: number, bodyStart: number, end: number }[]}
 */
export function cFunctions(text, bodies = []) {
  if (typeof text !== 'string') throw new TypeError('cFunctions: text is a string');
  const code = codeC(text);
  const fns = [];
  let depth = 0; let declStart = 0; let i = 0; let opened = -1;
  // an `extern "C" {` block (its string blanked to `extern     {`) is no nesting: its prototypes are file scope
  let linkage = 0;
  const skipWs = (k) => { while (k < code.length && /\s/.test(code[k])) k++; return k; };
  // past the partner of the bracket at k
  const close = (k) => { const up = code[k]; const down = up === '(' ? ')' : '}'; let q = 0; do { if (code[k] === up) q++; else if (code[k] === down) q--; k++; } while (k < code.length && q > 0); return k; };
  while (i < code.length) {
    const c = code[i];
    if (c === '{' && depth === 0 && /\bextern\s*$/.test(code.slice(declStart, i))) { linkage++; i++; declStart = i; continue; }
    if (c === '}' && depth === 0 && linkage > 0) { linkage--; i++; declStart = i; continue; }
    if (c === '{') { if (depth === 0) opened = MACRO_BODY.test(code.slice(declStart, i)) ? skipWs(declStart) : -1; depth++; i++; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); i++; if (depth === 0) { if (opened >= 0) bodies.push({ start: opened, end: i }); opened = -1; declStart = i; } continue; }
    if (depth > 0) { i++; continue; }
    if (c === ';') { i++; declStart = i; continue; }
    if (c === '(') {
      const head = code.slice(declStart, i);
      // a macro that takes the name, `int EXPORT(name)(int n)`: the name is its argument
      const wrapped = /^\(\s*([a-z_]\w*)\s*\)\s*(?=\()/.exec(code.slice(i));
      if (wrapped && /\b[A-Z][A-Z0-9_]*\s*$/.test(head) && /\w\W+[A-Z][A-Z0-9_]*\s*$/.test(head)) {
        const nameAt = i + wrapped[0].indexOf(wrapped[1]); const open = i + wrapped[0].length;
        const end = close(open); const k = skipWs(end);
        if (code[k] === '{' || code[k] === ';') {
          const def = code[k] === '{'; const e = def ? close(k) : k + 1;
          fns.push({ name: wrapped[1], static: /\bstatic\b/.test(head), def, start: skipWs(declStart), nameAt, bodyStart: def ? k : -1, end: e });
          i = e; declStart = e; continue;
        }
      }
      const m = /([A-Za-z_]\w*)\s*$/.exec(head);
      const j = close(i);
      if (!m || /\b(typedef|return|sizeof|if|while|for|switch)\s*$/.test(head) || /\b(typedef)\b|=|\(\s*\*?\s*$/.test(head.slice(0, m.index))
        || /^(if|while|for|switch|return|sizeof|_Static_assert|static_assert)$/.test(m[1]) || !/[^A-Z0-9_]/.test(m[1])) { i = j; continue; }
      // attributes and K&R-free trailers: __attribute__((...)), const-qualifiers are not legal here in C
      let k = skipWs(j);
      while (/^__attribute__/.test(code.slice(k, k + 13)) || /^[A-Z_][A-Z0-9_]*\b/.test(code.slice(k)) && code[k] !== '{') {
        const w = /^(__attribute__|[A-Z_][A-Z0-9_]*)/.exec(code.slice(k)); if (!w) break;
        k = skipWs(k + w[0].length);
        if (code[k] === '(') k = skipWs(close(k));
      }
      const name = m[1]; const nameAt = declStart + m.index;
      const start = skipWs(declStart);
      const isStatic = /\bstatic\b/.test(head);
      if (code[k] === '{') {
        const e = close(k);
        fns.push({ name, static: isStatic, def: true, start, nameAt, bodyStart: k, end: e });
        i = e; declStart = e; continue;
      }
      if (code[k] === ';') { fns.push({ name, static: isStatic, def: false, start, nameAt, bodyStart: -1, end: k + 1 }); i = k + 1; declStart = i; continue; }
      if (code[k] === ',' ) { i = k; continue; }
      i = j; continue;
    }
    i++;
  }
  if (fns.some((f) => f.end <= f.start)) throw new Error('cFunctions: a function has a span');
  return fns;
}

/** What stands before the name in the declaration of a number or a text at file scope; group 1 is a pointer that stays. */
const C_VALUE_TYPE = new RegExp(`^(?:(?:static|extern|const|volatile|constexpr|_Alignas\\s*\\([^()]*\\))\\s+)*(?:(?:const|volatile|${C_NUMBER_TYPE})\\b\\s*)+(\\*\\s*const\\s+)?$`);

/**
 * The constants a C text names at file scope: a `const` number, a `const` text (`char x[]`, `char *const x`), and a macro
 * whose whole value is a number or a string literal. A table, a struct and a pointer that may move are none; a name that
 * begins with `_` is the C library's or the compiler's (`_GNU_SOURCE`), never ours.
 * PRE: `text` is a C source or header. POST: `{ name, at }` each, at the offset of the name, in the order of the text.
 * @param {string} text
 * @returns {{ name: string, at: number }[]}
 */
export function cConstants(text) {
  if (typeof text !== 'string') throw new TypeError('cConstants: text is a string');
  const directives = []; blankC(text, directives); const code = codeC(text);
  const out = [];
  for (const d of directives) {
    const m = /^(#\s*define\s+)([A-Za-z]\w*)[ \t]+(\S.*)$/.exec(d.text.replace(/\/\*.*?\*\/|\/\/.*$/g, (c) => ' '.repeat(c.length)).trimEnd());
    if (m && /^\(*\s*(?:[-+~]?\s*(?:\d|\.\d)[\w.]*|"(?:\\.|[^"\\])*")\s*\)*$/.test(m[3])) out.push({ name: m[2], at: d.at + m[1].length });
  }
  let depth = 0; let from = 0; let value = false; // value: the open brace holds an initialiser, not a body
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '{') { if (depth === 0 && /\bextern\s*$/.test(code.slice(from, i))) { from = i + 1; continue; } if (depth === 0) value = /=/.test(code.slice(from, i)); depth++; }
    else if (c === '}') { depth = Math.max(0, depth - 1); if (depth === 0 && !value) from = i + 1; }
    else if (c === ';' && depth === 0) {
      const head = /^(\s*)([^=]*?)([A-Za-z]\w*)\s*(\[[^\]]*\])?\s*(?:=|$)/.exec(code.slice(from, i));
      const type = head && C_VALUE_TYPE.exec(head[2]);
      const text1 = head !== null && /\bchar\b/.test(head[2]);
      if (type && /\bconst\b/.test(head[2]) && (head[4] === undefined || (text1 && !/\*/.test(head[2]))) && (type[1] === undefined || text1)) out.push({ name: head[3], at: from + head[1].length + head[2].length });
      from = i + 1;
    }
  }
  if (out.some((x) => !text.startsWith(x.name, x.at))) throw new Error('cConstants: each name is where it is written');
  return out.sort((a, b) => a.at - b.at);
}

/**
 * The doc comment directly above `start` in `text` (only blank lines, attributes or nothing between), or undefined.
 * PRE: `start` is an offset into `text`. POST: the text of a `/** *\/`, `/*! *\/` block or a run of `///` lines.
 * @param {string} text
 * @param {number} start
 * @returns {string | undefined}
 */
export function cDocAbove(text, start) {
  if (!Number.isInteger(start) || start < 0 || start > text.length) throw new RangeError('cDocAbove: start is an offset of text');
  const before = text.slice(0, start).replace(/\s+$/, '');
  if (before.endsWith('*/')) {
    const open = before.lastIndexOf('/*');
    const block = before.slice(open);
    return /^\/\*[*!]/.test(block) ? block : undefined;
  }
  const lines = before.split('\n'); const doc = [];
  while (lines.length > 0 && /^\s*\/\/[/!]/.test(lines[lines.length - 1])) doc.unshift(lines.pop());
  return doc.length > 0 ? doc.join('\n') : undefined;
}

/** Is `p` a symbolic link (never read as a changed source, whatever it points at)? */
function lstatIsLink(p) { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } }

/** 1-based line of `offset` in `text`. */
function lineAt(text, offset) { let n = 1; for (let i = 0; i < offset && i < text.length; i++) if (text[i] === '\n') n++; return n; }

/**
 * Judge the C sources of a tree: every function a changed line meets, static ones too.
 * PRE: `files` maps each C source path (relative to the tree) to its text; `changed` maps a path to its changed lines;
 * `check` is the assertion pattern.
 * POST: one finding per touched function, `{ file, name, line, missing }`: a definition (static or not), a header
 * prototype, a static forward declaration; a static function, `main` and a name no header declares are their file's own
 * (two files may each have a `helper`, every program its `main`); a header-declared name is one function across files.
 * A body in a file marked real-time (RT_MARK) checks only through the RT forms. A touched constant (cConstants) is a
 * finding when its name is not UPPER_SNAKE; a touched body no judge reads is a `region`; and a file whose braces do not
 * balance, whichever branch of each `#if` is taken, is a `parse` finding when the change is at or after that brace.
 * @param {Map<string, string>} files
 * @param {Map<string, Set<number>>} changed
 * @param {RegExp} check
 * @returns {(Finding & { file: string })[]}
 */
export function judgeC(files, changed, check = C_CHECK) {
  if (!(files instanceof Map) || !(changed instanceof Map)) throw new TypeError('judgeC: files and changed are maps');
  const header = (f) => /\.h$/.test(f);
  // a name belongs to its file unless a header names it: `main`, every static function and every non-static function no
  // header declares are one translation unit's own (omx-contract#16); a header-declared name is the one function its
  // header, its definition and its prototypes all speak of
  const inHeader = new Set();
  for (const [f, text] of files) if (header(f)) for (const fn of cFunctions(text)) inHeader.add(fn.name);
  const key = (f, fn) => (fn.static || fn.name === 'main' || !inHeader.has(fn.name) ? `${f}\0${fn.name}` : fn.name);
  const decls = new Map(); const defs = new Map();
  const parsed = new Map();
  const atomicFields = cAtomicFields(files); const oneWriters = cOneWriters(files);   // THE THREAD RULE: what a check must not read, and what is its own
  for (const [f, text] of files) {
    const fns = cFunctions(text); parsed.set(f, fns);
    for (const fn of fns) {
      const rec = { file: f, text, fn, doc: cDocAbove(text, fn.start) };
      const k = key(f, fn);
      if (!fn.def && (header(f) || fn.static)) { if (!decls.has(k)) decls.set(k, []); decls.get(k).push(rec); }
      if (fn.def) defs.set(k, rec);
    }
  }
  const judged = new Map();
  const touches = (f, text, fn, doc) => {
    const set = changed.get(f); if (!set) return false;
    const from = lineAt(text, doc === undefined ? fn.start : text.lastIndexOf(doc, fn.start));
    const to = lineAt(text, fn.end);
    for (let l = from; l <= to; l++) if (set.has(l)) return true;
    return false;
  };
  for (const [f, fns] of parsed) {
    if (!changed.has(f)) continue;
    const text = files.get(f);
    for (const fn of fns) {
      const k = key(f, fn);
      // a non-static prototype in a .c file names a function defined elsewhere: its definition is what is judged
      if (!fn.def && !fn.static && !header(f)) continue;
      const exportedFn = !fn.static && (fn.def ? (decls.has(k) || header(f)) : header(f));
      if (!exportedFn && !INTERNAL_JUDGED) continue;
      const doc = cDocAbove(text, fn.start);
      if (!touches(f, text, fn, doc) || judged.has(k)) continue;
      const def = defs.get(k);
      const docs = [doc, ...(decls.get(k) ?? []).map((r) => r.doc), def?.doc].filter((d) => d !== undefined);
      const whole = docs.find((d) => PRE_WORD.test(d) && POST_WORD.test(d)) ?? docs.find((d) => PRE_WORD.test(d) || POST_WORD.test(d)) ?? docs[0];
      const checks = () => cChecks(codeC(def.text).slice(def.fn.bodyStart, def.fn.end), check, RT_MARK.test(def.text));
      const missing = missingParts(whole, def === undefined ? () => true : checks, fn.name, null);
      // THE THREAD RULE: a check that reads another thread's value is a finding of its own, whatever else the function carries
      if (def !== undefined) for (const name of cAtomicReads(def.text, def.fn, check, atomicFields, oneWriters)) missing.push(`this thread's value (atomic read in ${name})`);
      judged.set(k, { file: f, name: fn.name, line: lineAt(text, fn.nameAt), missing });
    }
  }
  const out = [...judged.values()];
  for (const [f, set] of changed) {
    const text = files.get(f); if (text === undefined) continue;
    const code = codeC(text); const lone = loneBraces(code, 0, code.length)[0];
    if (lone !== undefined && [...set].some((l) => l >= lineAt(text, lone))) out.push({ file: f, name: '<file>', line: lineAt(text, lone), missing: [`parse (this ${text[lone]} has no partner: nothing after it is read for sure)`] });
    for (const c of cConstants(text)) if (!CONSTANT_NAME.test(c.name) && set.has(lineAt(text, c.at))) out.push({ file: f, name: c.name, line: lineAt(text, c.at), missing: ['UPPER_SNAKE name'], constant: true });
    const bodies = []; cFunctions(text, bodies);
    for (const b of bodies) { const line = lineAt(text, b.start); const to = lineAt(text, b.end); if ([...set].some((l) => l >= line && l <= to)) out.push({ file: f, name: '<body>', line, missing: [], region: 'the body of a macro that defines a function' }); }
  }
  if (out.some((x) => !Array.isArray(x.missing))) throw new Error('judgeC: every finding names its missing parts');
  return out;
}

/**
 * The structs a C text defines at file scope under a name (a tag, a typedef's name, or both).
 * PRE: `text` is a C source or header. POST: `{ names, start, end }` each, end past its last `;`; a struct inside a
 * function or another struct, and one with no name, is not listed.
 * @param {string} text
 * @returns {{ names: string[], start: number, end: number }[]}
 */
export function cStructs(text) {
  if (typeof text !== 'string') throw new TypeError('cStructs: text is a string');
  const code = codeC(text).replace(/\bextern(\s*)\{/g, (_, w) => `      ${w} `); // a linkage block is no nesting
  const out = []; let depth = 0; let at = 0;
  for (const m of code.matchAll(/\b(typedef\s+)?struct\b\s*((?:[A-Za-z_]\w*\b\s*(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*)?)*)\{/g)) {
    for (; at < m.index; at++) { if (code[at] === '{') depth++; else if (code[at] === '}') depth = Math.max(0, depth - 1); }
    if (depth > 0) continue;
    let e = m.index + m[0].length; let d = 1;
    while (e < code.length && d > 0) { if (code[e] === '{') d++; else if (code[e] === '}') d--; e++; }
    const close = code.indexOf(';', e); const end = close < 0 ? code.length : close + 1;
    const tag = /([A-Za-z_]\w*)\s*$/.exec(m[2])?.[1];
    const named = m[1] ? /([A-Za-z_]\w*)\s*$/.exec(code.slice(e, end - 1))?.[1] : undefined;
    const names = [...new Set([tag, named])].filter((n) => n !== undefined);
    if (names.length > 0) out.push({ names, start: m.index, end });
  }
  if (out.some((x) => x.end <= x.start)) throw new Error('cStructs: a struct has a span');
  return out;
}

/** Library calls whose first argument is what they fill. */
const FILLS = /\b(?:mem\w+|str\w+|v?snprintf)\s*\(\s*$/;

/**
 * Does this function body find something in `*p` that an earlier call left there, and change it: a field it reads and
 * then writes (`p->n++`, `if (p->open) p->open = 0`)? A function that only fills `*p` writes a field before it reads it.
 * PRE: `body` is code with its comments blanked; `p` the name of a parameter that points at the struct.
 * POST: none. After a whole write (`*p = `, `memset(p`) nothing read is an earlier call's, so the answer comes from what precedes it.
 * @param {string} body
 * @param {string} p
 * @returns {boolean}
 */
export function carriesState(body, p) {
  if (typeof body !== 'string' || !/^[A-Za-z_]\w*$/.test(p)) throw new TypeError('carriesState: a body and a parameter name');
  const whole = new RegExp(`(?:^|[;{})])\\s*\\*\\s*${p}\\s*=(?!=)|\\bmemset\\s*\\(\\s*${p}\\b`).exec(body)?.index ?? body.length;
  const seen = new Map(); // field -> 'read' | 'written'
  for (const m of body.matchAll(new RegExp(`(?<![\\w.>])${p}\\s*->\\s*(\\w+)`, 'g'))) {
    if (m.index > whole) break;
    const field = m[1]; const before = body.slice(Math.max(0, m.index - 80), m.index);
    if (seen.get(field) === 'written' || /\bsizeof\s*\(?\s*$/.test(before)) continue;
    // the place the expression names: its subscripts and members, up to a second `->` (that object is another's)
    let k = m.index + m[0].length; let through = false;
    for (;;) {
      const t = /^\s*(?:\.\s*\w+|(->)\s*\w+)/.exec(body.slice(k));
      if (t) { through ||= t[1] !== undefined; k += t[0].length; continue; }
      if (/^\s*\[/.test(body.slice(k))) { k = body.indexOf('[', k); let d = 0; do { if (body[k] === '[') d++; else if (body[k] === ']') d--; k++; } while (k < body.length && d > 0); continue; }
      break;
    }
    const after = body.slice(k, k + 4); const atomic = /\batomic_(\w+)\s*\(\s*&\s*$/.exec(before)?.[1];
    if (!through && (/^\s*(?:\+\+|--|[-+*/%&|^]=|<<=|>>=)/.test(after) || /(?:\+\+|--)\s*$/.test(before) || (atomic !== undefined && /^(?:fetch|exchange|compare)/.test(atomic)))) return true;
    const writes = !through && (/^\s*=(?!=)/.test(after) || FILLS.test(before) || (atomic?.startsWith('store') ?? false));
    const rest = body.slice(k, body.indexOf(';', k) < 0 ? body.length : body.indexOf(';', k)).replace(/\bsizeof\s*\(?[^,;)]*/g, '');
    if (writes && (seen.get(field) === 'read' || new RegExp(`\\b${p}\\s*->\\s*${field}\\b`).test(rest))) return true;
    if (writes) seen.set(field, 'written');
    else if (atomic !== undefined ? atomic.startsWith('load') : !/(?<!&)&\s*$/.test(before)) seen.set(field, 'read');
  }
  return false;
}

/**
 * Judge the C structs of a tree: every one a changed line meets that keeps state between calls (carriesState holds for a
 * function that takes it by a pointer it may write through) says what always holds in it, and a function checks that.
 * PRE: `files` and `changed` are judgeC's; `check` is its assertion pattern.
 * POST: one finding per touched struct that keeps state, `{ file, name, line, missing }`: `invariant` when its doc comment has no
 * `@invariant` line, `checked invariant` when no function that takes a pointer to it makes a check with an INVARIANT
 * word (in a real-time file, a real-time form) of a condition that is not constant. A struct of a .c file is that file's own.
 * @param {Map<string, string>} files
 * @param {Map<string, Set<number>>} changed
 * @param {RegExp} check
 * @returns {{ file: string, name: string, line: number, missing: string[] }[]}
 */
export function judgeStructs(files, changed, check = C_CHECK) {
  if (!(files instanceof Map) || !(changed instanceof Map)) throw new TypeError('judgeStructs: files and changed are maps');
  const touched = [];
  for (const [f, set] of changed) {
    const text = files.get(f); if (text === undefined) continue;
    for (const st of cStructs(text)) {
      const doc = cDocAbove(text, st.start);
      const from = lineAt(text, doc === undefined ? st.start : text.lastIndexOf(doc, st.start)); const to = lineAt(text, st.end);
      if ([...set].some((l) => l >= from && l <= to)) touched.push({ f, text, st, doc });
    }
  }
  if (touched.length === 0) return [];
  // every function with its parameters that point at a struct
  const parsed = new Map([...files].map(([f, text]) => {
    const code = codeC(text);
    const fns = cFunctions(text).filter((fn) => fn.def).map((fn) => {
      const params = code.slice(fn.nameAt + fn.name.length, fn.bodyStart).split(/[(),]/).map((q) => /^\s*(const\s+)?(?:struct\s+)?([A-Za-z_]\w*)\s*(const\s*)?\*\s*(?:(?:const|restrict)\s+)*([A-Za-z_]\w*)\s*$/.exec(q)).filter((m) => m !== null);
      return { body: () => code.slice(fn.bodyStart, fn.end), params: params.map((m) => ({ type: m[2], constant: m[1] !== undefined || m[3] !== undefined, name: m[4] })) };
    });
    return [f, { fns, rt: RT_MARK.test(text), aliases: [...code.matchAll(/\btypedef\s+struct\s+(\w+)\s+(\w+)\s*;/g)].map((m) => [m[1], m[2]]) }];
  }));
  const out = [];
  for (const { f, text, st, doc } of touched) {
    const scope = /\.h$/.test(f) ? [...parsed.values()] : [parsed.get(f)];
    const names = new Set([...st.names, ...scope.flatMap((x) => x.aliases).filter(([tag]) => st.names.includes(tag)).map(([, alias]) => alias)]);
    const takes = scope.flatMap((x) => x.fns.map((fn) => ({ ...fn, rt: x.rt, params: fn.params.filter((q) => names.has(q.type)) }))).filter((fn) => fn.params.length > 0);
    if (!takes.some((fn) => fn.params.some((q) => !q.constant && carriesState(fn.body(), q.name)))) continue;
    const missing = [];
    if (!INVARIANT_WORD.test(doc ?? '')) missing.push('invariant');
    if (!takes.some((fn) => cCheckCalls(fn.body(), check).some((c) => /INVARIANT/.test(c.name) && (!c.constant || CONSTANT_CHECKS_COUNT) && (!fn.rt || RT_FORM.test(c.name))))) missing.push('checked invariant');
    out.push({ file: f, name: `struct ${st.names[st.names.length - 1]}`, line: lineAt(text, st.start), missing });
  }
  if (out.length > touched.length) throw new Error('judgeStructs: at most one finding per struct');
  return out;
}

// --- py judge ----------------------------------------------------------------------------------------------------

/**
 * python3's ast over each file: every module-level def and every method of a module-level class (nested classes too),
 * their spans, docstrings, whether each is public (a module-level name with no leading `_`), and how many `assert` and
 * `raise` statements the body holds that can fire (an assert of a constant, and what stands under a constant `if`,
 * cannot). An `@overload` stub is a signature, not a function. Then the constants: a module-level name bound once in the
 * file to a number or a text; one bound again (a counter) is a variable. `__name__` is Python's own.
 */
const PY_READER = `
import ast, json, sys
out = []
def overload(n):
    return any((isinstance(d, ast.Name) and d.id == 'overload') or (isinstance(d, ast.Attribute) and d.attr == 'overload') for d in n.decorator_list)
def constant(n):
    return not any(isinstance(x, (ast.Name, ast.Call, ast.Attribute, ast.Subscript, ast.Await, ast.Yield, ast.NamedExpr)) for x in ast.walk(n))
def checks(n):
    if isinstance(n, ast.If) and constant(n.test):
        return 0
    own = isinstance(n, ast.Raise) or (isinstance(n, ast.Assert) and not constant(n.test))
    return int(own) + sum(checks(c) for c in ast.iter_child_nodes(n))
def scan(path, body, prefix):
    for n in body:
        if isinstance(n, ast.ClassDef):
            scan(path, n.body, prefix + n.name + '.')
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and not overload(n):
            start = min([n.lineno] + [d.lineno for d in n.decorator_list])
            out.append({'file': path, 'name': prefix + n.name, 'public': prefix == '' and not n.name.startswith('_'), 'line': n.lineno, 'start': start, 'end': n.end_lineno, 'doc': ast.get_docstring(n), 'checks': checks(n)})
def value(n):
    if isinstance(n, ast.UnaryOp):
        return not isinstance(n.op, ast.Not) and value(n.operand)
    if isinstance(n, ast.BinOp):
        return value(n.left) and value(n.right)
    return isinstance(n, ast.Constant) and type(n.value) in (int, float, str, bytes, complex)
def rebound(n, top):
    if isinstance(n, ast.Global):
        yield from n.names
    if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
        top = False
    if top and isinstance(n, ast.Name) and not isinstance(n.ctx, ast.Load):
        yield n.id
    for c in ast.iter_child_nodes(n):
        yield from rebound(c, top)
def constants(path, tree):
    bound = list(rebound(tree, True))
    for n in tree.body:
        targets = n.targets if isinstance(n, ast.Assign) else [n.target] if isinstance(n, ast.AnnAssign) and n.value else []
        if len(targets) == 1 and isinstance(targets[0], ast.Name) and value(n.value):
            name = targets[0].id
            if bound.count(name) == 1 and not (name.startswith('__') and name.endswith('__')):
                out.append({'file': path, 'constant': name, 'line': n.lineno, 'start': n.lineno, 'end': n.end_lineno})
for path in sys.argv[1:]:
    try:
        tree = ast.parse(open(path, encoding='utf-8').read(), path)
    except (SyntaxError, ValueError) as e:
        out.append({'file': path, 'error': str(e)}); continue
    scan(path, tree.body, '')
    constants(path, tree)
print(json.dumps(out))
`;

/**
 * Judge the functions and the constants python3's ast found against the changed lines.
 * PRE: `fns` is PY_READER's output; `changed` maps a path to its changed lines. A file the reader could not parse is
 * a finding of its own (`missing: ['parse']`), never a silent pass.
 * POST: one finding per touched function, private ones and methods too, `{ file, name, line, missing }`; each
 * `assert` or `raise` of a body serves one condition. A touched constant is a finding when its name, less the `_` of a
 * private one, is not UPPER_SNAKE.
 * @param {{ file: string, name?: string, constant?: string, public?: boolean, line?: number, start?: number, end?: number, doc?: string | null, checks?: number, error?: string }[]} fns
 * @param {Map<string, Set<number>>} changed
 * @returns {(Finding & { file: string })[]}
 */
export function judgePy(fns, changed) {
  if (!Array.isArray(fns) || !(changed instanceof Map)) throw new TypeError('judgePy: fns is a list and changed a map');
  const out = [];
  for (const f of fns) {
    if (f.error !== undefined) { out.push({ file: f.file, name: '<module>', line: 1, missing: [`parse (${f.error})`] }); continue; }
    if (f.constant === undefined && f.public !== true && !INTERNAL_JUDGED) continue;
    const set = changed.get(f.file); if (!set) continue;
    let touched = false;
    for (let l = f.start; l <= f.end && !touched; l++) touched = set.has(l);
    if (!touched) continue;
    if (f.constant !== undefined) { if (!CONSTANT_NAME.test(f.constant.replace(/^_/, ''))) out.push({ file: f.file, name: f.constant, line: f.line, missing: ['UPPER_SNAKE name'], constant: true }); continue; }
    out.push({ file: f.file, name: f.name, line: f.line, missing: missingParts(f.doc ?? undefined, () => ({ pre: 0, post: 0, any: f.checks ?? 0, plain: [] }), f.name, null) });
  }
  if (out.length > fns.length) throw new Error('judgePy: at most one finding per function');
  return out;
}

/** Run PY_READER over `paths` (relative to `cwd`); null when python3 cannot run. */
function readPy(cwd, paths) {
  try { return JSON.parse(execFileSync('python3', ['-I', '-c', PY_READER, ...paths], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })); } catch { return null; }
}

// --- the runs ----------------------------------------------------------------------------------------------------

/**
 * The files of `dir` git knows (tracked, plus untracked ones not ignored) that `keep` accepts, relative to `dir`: never a
 * walk of the disk, which reads build trees, node_modules and nested worktrees as if they were the repository.
 * PRE: none: git's own error outside a work tree. POST: none: relative paths, each asked for on disk.
 * @param {string} dir
 * @param {(rel: string) => boolean} keep
 * @returns {string[]}
 */
export function walk(dir, keep) {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  return [...new Set(listed.split('\0').filter((r) => r && keep(r) && existsSync(join(dir, r))))];
}

/**
 * The changed files that are no source this tool knows, for the run's log: by the ending of their name, `no ending` for
 * a name that has none.
 * PRE: `files` are paths (strings; anything else is refused by a throw).
 * POST: one text per ending, in alphabetical order, every file named in one of them.
 * @param {string[]} files
 * @returns {string[]}
 */
export function unknownKinds(files) {
  if (!Array.isArray(files) || files.some((f) => typeof f !== 'string')) throw new TypeError('unknownKinds: files are paths');
  const by = new Map();
  for (const f of files) { const end = /[^/](\.d\.[cm]?ts|\.[^./]+)$/.exec(f)?.[1] ?? 'no ending'; by.set(end, [...(by.get(end) ?? []), f]); }
  if ([...by.values()].flat().length !== files.length) throw new Error('unknownKinds: every file is named once');
  return [...by.keys()].sort().map((end) => `${end}: ${by.get(end).join(', ')}`);
}

/**
 * Judge what a branch touches in one directory of a git work tree, in every language.
 * PRE: `dir` is a directory, a string.
 * POST: returns the exit code named in the header and prints its lines, among them the name of every changed file and
 * region it did not judge; 2 (never a pass) when the base does not resolve, git knows no file under `dir`, a language's reader is missing for a file that needs it, or an exception names no file.
 * @param {string} dir
 * @param {{ base?: string, check?: RegExp, except?: { path: string, reason: string }[], ts?: any }} opts `ts`: the typescript module, else it is resolved
 * @returns {number}
 */
export function run(dir, opts = {}) {
  if (typeof dir !== 'string') throw new TypeError('run: dir is a directory');
  const rc = (() => {
    const tool = `contract-ratchet ${toolVersion()}`;
    const unmeasured = (why) => { console.log(`${tool} ${dir}: NOT MEASURED: ${why}`); return 2; };
    const pkg = resolve(dir);
    const git = (...a) => execFileSync('git', ['-c', 'core.quotePath=off', ...a], { cwd: pkg, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    let top; let base;
    try { top = git('rev-parse', '--show-toplevel').trim(); } catch { return unmeasured('not inside a git work tree'); }
    const ref = opts.base ?? process.env.CONTRACT_BASE;
    const tryBase = (r) => { try { return git('rev-parse', '--verify', `${r}^{commit}`).trim(); } catch { return null; } };
    if (ref) base = tryBase(ref);
    else for (const b of ['origin/devel', 'origin/main']) { if (tryBase(b)) { try { base = git('merge-base', 'HEAD', b).trim(); } catch { base = null; } break; } }
    if (!base) return unmeasured(`the base ${ref ?? 'merge-base HEAD origin/devel (or origin/main)'} does not resolve (fetch it, or pass --base)`);
    const relPkg = relative(top, pkg).split(sep).join('/');
    const known = walk(pkg, () => true).map((r) => (relPkg ? `${relPkg}/${r}` : r));
    if (known.length === 0) return unmeasured('git knows no file there, so there is nothing to judge');
    const under = (f, path) => f === path || f.startsWith(`${path}/`);
    const except = opts.except ?? [];
    for (const x of except) {
      if (!known.some((f) => under(f, x.path))) return unmeasured(`--except ${x.path} names no file of the tree (it moved, or was never there)`);
      console.log(`${tool} ${relPkg || '.'}: not judged: ${x.path}: ${x.reason}`);
    }
    const text = (f) => readFileSync(join(top, f), 'utf8');
    const head = (f) => (/[^/]\.[^./]+$/.test(f) || !statSync(join(top, f), { throwIfNoEntry: false })?.isFile() ? '' : text(f).slice(0, 200).split('\n')[0]);
    const excepted = (f) => except.some((x) => under(f, x.path));
    const language = new Map(known.map((f) => [f, languageOf(f, head(f))]));
    const judge = (f) => (excepted(f) || !Object.hasOwn(LANGUAGES, language.get(f) ?? '') ? null : judgeOf(f, head(f)));
    // what this run does not judge is said, never passed over: what the one list leaves out, and the languages nothing reads
    for (const [what, n] of leftOut(known.filter((f) => !excepted(f) && Object.hasOwn(LANGUAGES, language.get(f) ?? '')))) console.log(`${tool} ${relPkg || '.'}: not judged: ${what}: ${n} file(s), left out of every repository`);
    const unread = known.filter((f) => !excepted(f) && !NOT_JUDGED.test(f) && Object.hasOwn(UNREAD, language.get(f) ?? ''));
    const kinds = Object.keys(UNREAD).map((l) => [l, unread.filter((f) => language.get(f) === l).length]).filter(([, n]) => Number(n) > 0);
    if (kinds.length > 0) console.log(`${tool} ${relPkg || '.'}: not read: ${kinds.map(([l, n]) => `${l} ${n} file(s)`).join(', ')}: no judge reads these languages`);
    // the pathspec is the top's: a pathspec relative to the directory matched nothing, and a diff empty for that reason
    // reads exactly as a branch that touched nothing (an end-to-end self-test arm found it)
    // only sources are asked for: a repository of records (a store of 800 MB) has a diff no buffer holds
    const sources = [...Object.values(LANGUAGES).flat(), ...Object.values(UNREAD).flat()].map((x) => `:(top)${relPkg ? `${relPkg}/` : ''}*.${x}`)
      .concat(known.filter((f) => language.get(f) && !/[^/]\.[^./]+$/.test(f)).map((f) => `:(top,literal)${f}`));
    const diff = git('diff', '--unified=0', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', base, '--', ...sources);
    const lines = changedLines(diff);
    // a file not yet added is all new: `git diff` never shows it, and a desk run before `git add` must judge it too
    // (regular files only: an untracked directory or symlink, a worktree's node_modules link, has no lines)
    for (const f of git('ls-files', '-z', '--full-name', '--others', '--exclude-standard', '--', `:(top)${relPkg}`).split('\0').filter((x) => x && language.get(x) && statSync(join(top, x), { throwIfNoEntry: false })?.isFile() && !lstatIsLink(join(top, x)))) {
      lines.set(f, new Set(Array.from({ length: text(f).split('\n').length }, (_, i) => i + 1)));
    }
    const say = (what) => console.log(`${tool} ${relPkg || '.'}: ${what}`);
    const present = [...lines.keys()].filter((f) => judge(f) && existsSync(join(top, f)));
    const changed = present.filter((f) => !isGenerated(text(f)));
    for (const f of present.filter((x) => !changed.includes(x))) say(`changed and not judged: ${f} (its banner says it is generated)`);
    for (const f of unread.filter((x) => lines.has(x))) say(`changed and not read: ${f} (${language.get(f)})`);
    // a file of a kind this tool does not know is named by git's list of names: its diff is never read (it may be data of any size)
    const inKnown = new Set(known);
    const named = [...git('diff', '--name-only', '-z', base, '--', `:(top)${relPkg}`).split('\0'), ...git('ls-files', '-z', '--full-name', '--others', '--exclude-standard', '--', `:(top)${relPkg}`).split('\0')];
    for (const kind of unknownKinds([...new Set(named)].filter((f) => inKnown.has(f) && !language.get(f) && !excepted(f) && !NOT_JUDGED.test(f)))) say(`changed and no source this tool knows: ${kind}`);
    const of = (lang) => changed.filter((f) => judge(f) === lang);
    /** @type {Record<string, (Finding & { file: string })[]>} */
    const findings = { ts: [], c: [], py: [] }; let structs = [];
    if (of('ts').length > 0) {
      const ts = opts.ts ?? loadTs(top);
      if (!ts) return unmeasured(`typescript, which reads ${of('ts')[0]} (${of('ts').length} changed TypeScript or JavaScript file(s)), does not resolve from ${top}, the calling directory, or beside ${fileURLToPath(import.meta.url)}`);
      const corpus = known.filter((f) => TEST_FILE.test(f) && TEST_SOURCE.test(f)).map(text).join('\n');
      for (const f of of('ts')) for (const x of judgeTs(ts, f, text(f), lines.get(f), corpus)) findings.ts.push({ file: f, ...x });
    }
    if (of('c').length > 0) {
      // a generated header and an excepted file stay in `files` (their declarations name what the hand-written sources define) but are never judged
      const files = new Map(known.filter((f) => language.get(f) === 'c' && !NOT_JUDGED.test(f)).map((f) => [f, text(f)]));
      const touched = new Map(of('c').map((f) => [f, lines.get(f)]));
      findings.c = judgeC(files, touched, opts.check ?? C_CHECK);
      structs = judgeStructs(files, touched, opts.check ?? C_CHECK);
    }
    if (of('py').length > 0) {
      const fns = readPy(top, of('py'));
      if (fns === null) return unmeasured(`python3 could not read ${of('py').length} changed Python file(s)`);
      findings.py = judgePy(fns, lines);
    }
    const every = Object.values(findings).flat();
    const regions = new Map();
    for (const f of every) if (f.region !== undefined) { const of = `${f.file}: ${f.region}`; regions.set(of, [...(regions.get(of) ?? []), f.line]); }
    for (const [of, at] of regions) say(`changed and not judged: ${of}, at line ${[...new Set(at)].join(', ')}`);
    const misnamed = every.filter((x) => x.constant);
    for (const lang of Object.keys(findings)) findings[lang] = findings[lang].filter((x) => x.region === undefined && !x.constant);
    const all = Object.values(findings).flat();
    const bad = all.filter((f) => f.missing.length > 0);
    const broken = structs.filter((f) => f.missing.length > 0);
    for (const f of [...bad, ...misnamed, ...broken]) console.log(`CONTRACT ${f.file}:${f.line} ${f.name}: missing ${f.missing.join(', ')}`);
    if (bad.some((f) => f.missing.some((x) => x.includes('atomic read')))) console.log(`${tool}: ${ATOMIC_HINT}`);
    const tally = `(${Object.entries(findings).map(([l, x]) => `${l} ${x.length}`).join(', ')})`;
    const kept = structs.length === 0 ? '' : `; ${structs.length} struct(s) that keep state touched, ${broken.length === 0 ? 'all with a checked invariant' : `${broken.length} without a checked invariant`}`;
    const said = bad.length > 0 ? `${bad.length} of ${all.length} touched function(s) ${tally} lack their contract` : `${all.length} function(s) touched ${tally}, all carry their contract`;
    const names = misnamed.length === 0 ? '' : `; ${misnamed.length} constant(s) touched whose name is not UPPER_SNAKE`;
    console.log(`${tool} ${relPkg || '.'}: ${said}${names}${kept} (base ${base.slice(0, 12)})`);
    return bad.length + misnamed.length + broken.length > 0 ? 1 : 0;
  })();
  if (![0, 1, 2].includes(rc)) throw new Error(`run: the exit is 0, 1 or 2, not ${rc}`);
  return rc;
}

// --- self-test ---------------------------------------------------------------------------------------------------

const TS_FIXTURE = `
/** Adds. PRE: none. POST: none. */
export function good(a: number, b: number): number { return a + b; }

/**
 * Halves.
 * PRE: n is finite.
 * POST: the half is finite.
 */
export const checked = (n: number): number => { if (!Number.isFinite(n)) throw new Error('n'); const h = n / 2; assert.ok(Number.isFinite(h)); return h; };

export function bare(x: number): number { return x; }

/** Doubles. */
export function noConditions(x: number): number { return x * 2; }

/** Clamps. PRE: x is finite. POST: none. */
export function preUnchecked(x: number): number { return x; }

/** Refuses by name. PRE: x is positive. POST: x is positive. */
export function refuses(x: number): number | ChainRefusal { if (x <= 0) return chainLimitRefusal('x'); ensurePositive(x); return x; }

/** Asserts. PRE: x is positive. POST: none. */
export function asserts(x: number): number { assert.ok(x > 0); return x; }

/** Not tested. PRE: none. POST: none. */
export function untested(): number { return 1; }

/** One assert for two. PRE: x is positive. POST: the result is positive. */
export function postUnchecked(x: number): number { assert.ok(x > 0); return x; }

function helperBare(): number { return 0; }

/** Internal, whole. PRE: none. POST: the result is zero. */
const helperChecked = (): number => { const r = 0; if (r !== 0) throw new Error('r'); return r; };

class Box {
  /** Reads. PRE: none. POST: a number. */
  get(): number { return 1; }
}

function internal(): number { return 0; }

/** A constant condition. PRE: x is positive. POST: the result is positive. */
export function idle(x: number): number { assert.ok(1 === 1, 'x'); if (false) throw new Error('x'); assert(true); return x; }

export const table = {
  /** Whole. PRE: none. POST: none. */
  whole() { return 1; },
  bareMethod(n: number) { return n; },
  nested: { arrow: (n: number) => n },
  get size() { return 1; },
};

namespace Space {
  export namespace Inner { function deep() { return 1; } }
}

export default (n: number) => n;

const lowerNumber = 5, UPPER_TEXT = 'a text', computed = UPPER_TEXT.length;
const lowerText = 'a text' as const;
const isOn = true;

/** Untouched and bare elsewhere. */
export function untouched(): number { return internal(); }
`;
const TS_CORPUS = 'good checked bare noConditions preUnchecked refuses asserts postUnchecked idle default untouched';
const TS_WANT = [['good', ''], ['checked', ''], ['refuses', ''], ['asserts', ''], ['bare', 'docstring'], ['noConditions', 'PRE,POST'], ['preUnchecked', 'checked PRE'],
  ['untested', 'test'], ['postUnchecked', 'checked POST'], ['helperBare', 'docstring'], ['helperChecked', ''], ['Box.get', 'checked POST'],
  ['idle', 'checked PRE,checked POST'], ['table.whole', ''], ['table.bareMethod', 'docstring'], ['table.nested.arrow', 'docstring'], ['table.size', 'docstring'], ['Space.Inner.deep', 'docstring'], ['default', 'docstring'],
  ['lowerNumber', 'UPPER_SNAKE name'], ['lowerText', 'UPPER_SNAKE name']];

const C_HEADER = `#ifndef X_H
#define X_H
#ifdef __cplusplus
extern "C" {
#endif
/**
 * Adds.
 * PRE: none. POST: none.
 */
int x_good(int a, int b);
/** Halves. PRE: n >= 0. POST: the half is >= 0. */
int x_checked(int n);
int x_bare(int n);
/** Doubles. */
int x_noconditions(int n);
/** Clamps. PRE: n >= 0. POST: none. */
int x_unchecked(int n);
/** Inline, unchecked. PRE: n >= 0. POST: n. */
static inline int x_inline(int n) { return n; }
/** Real-time form off the real-time path. PRE: buf holds n samples. POST: n >= 0. */
int x_rt(const float *buf, int n);
/// Docs by line.
/// PRE: none. POST: none.
int x_lines(void);
/**
 * Doxygen words, checked.
 * @pre n >= 0
 * @post the half
 */
int x_doxy(int n);
/** Doxygen words, no check. \\pre n >= 0 \\post n */
int x_doxy_unchecked(int n);
/** Doxygen words, none. \\pre none \\post none */
int x_doxy_none(void);
/** Doxygen post only. @post n */
int x_doxy_nopre(int n);
/** One assert for two. PRE: n >= 0. POST: n >= 0. */
int x_one_assert(int n);
/** A constant condition. PRE: n >= 0. POST: n >= 0. */
int x_idle(int n);
#define x_lower_macro 3
#define X_UPPER_MACRO 3
#define x_expands_to X_UPPER_MACRO
/** A gate another thread moves. */
struct gate { _Atomic int in_cycle; int plain;
  _Atomic int ticks;   /* omx-contract: one writer: the thread that holds the gate */
};
/** Reads the gate in its check. PRE: g != 0. POST: returns 0. */
int x_atomic_bad(struct gate *g);
/** Reads the atomic field in its check. PRE: g != 0. POST: returns 0. */
int x_atomic_field(struct gate *g);
/** Checks what it read itself. PRE: g != 0. POST: returns what the gate held. */
int x_atomic_local(struct gate *g);
/** A marked read with its reason. PRE: g != 0. POST: returns 0. */
int x_atomic_marked(struct gate *g);
/** A mark with no reason. PRE: g != 0. POST: returns 0. */
int x_atomic_bare(struct gate *g);
/** Reads a plain field. PRE: g != 0. POST: returns 0. */
int x_atomic_plain(struct gate *g);
/** Reads a field only this thread writes, atomically and plainly. PRE: g != 0. POST: returns 0. */
int x_atomic_owned(struct gate *g);
/** Reads a field only this thread writes, plainly. PRE: g != 0. POST: returns 0. */
int x_atomic_owned_field(struct gate *g);
int x_untouched(void);
#ifdef __cplusplus
}
#endif
#endif
`;
const C_SOURCE = `#include <assert.h>
#include "x.h"
static int helper(int n) { return n; }
int x_good(int a, int b) { return a + b; }
int x_checked(int n)
{
  assert(n >= 0);
  int h = n / 2;
  OMXC_POST(h >= 0);
  return h;
}
int x_bare(int n) { return n; }
int x_noconditions(int n) { return 2 * n; }
int x_unchecked(int n) { /* assert(n >= 0) only in a comment */ return helper(n); }
int x_rt(const float *buf, int n) { OMXC_RT_PRE(buf != 0 || n == 0); OMXC_RT_POST(n >= 0); return n; }
int x_lines(void) { return 0; }
int x_doxy(int n) { assert(n >= 0); OMXC_POST(n / 2 <= n); return n / 2; }
int x_doxy_unchecked(int n) { return n; }
int x_doxy_none(void) { return 1; }
int x_doxy_nopre(int n) { return n; }
int x_one_assert(int n) { assert(n >= 0); /* OMXC_POST(n >= 0) only in a comment */ return n; }
int x_idle(int n) { OMXC_PRE(1); OMXC_POST((int)sizeof(int) == 4 && true); return n; }
int X_EXPORT(wrapped)(int n) { return n; }
static const unsigned lower_number = 3, *moves;
static const char lower_text[] = "a text";
static const char *a_pointer = "a text";
const struct pair a_table[] = { { 1, 2 } };
#ifdef X_WIDE
static int branches(int n) { if (n) {
#else
static int branches(int n) { if (!n) {
#endif
  return n; } return 0; }
static int after_branches(int n) { return n; }
#if 0
static int dead(int n) { return n; {
#endif
int not_declared(int n) { return n; }
int x_atomic_bad(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(!atomic_load(&g->in_cycle)); return 0; }
int x_atomic_field(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(g->in_cycle == 0); return 0; }
int x_atomic_local(struct gate *g) { int v; OMXC_PRE(g != 0); v = atomic_load(&g->in_cycle); OMXC_POST(v == 0 || v == 1); return v; }
int x_atomic_marked(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(!atomic_load(&g->in_cycle)); /* omx-contract: atomic read: only this thread writes in_cycle while it holds the gate */ return 0; }
int x_atomic_bare(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(!atomic_load(&g->in_cycle)); /* omx-contract: atomic read: */ return 0; }
int x_atomic_plain(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(g->plain == 0); return 0; }
int x_atomic_owned(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(!atomic_load(&g->ticks)); return 0; }
int x_atomic_owned_field(struct gate *g) { OMXC_PRE(g != 0); OMXC_POST(g->ticks == 0); return 0; }
int x_untouched(void) { return 1; }
`;
const RT_HEADER = `/** RT forms. PRE: n >= 0. POST: n >= 0. */
int rt_ok(int n);
/** omx-dsp's forms. PRE: n >= 0. POST: n >= 0. */
int rt_dsp(int n);
/** Plain checks on the real-time path. PRE: n >= 0. POST: n >= 0. */
int rt_plain(int n);
`;
const RT_SOURCE = `/* omx-contract: real-time */
#include <assert.h>
#include "rt.h"
int rt_ok(int n) { OMXC_RT_PRE(n >= 0); OMXC_RT_POST(n >= 0); return n; }
int rt_dsp(int n) { OMX_PRE(n >= 0); OMX_POST(n >= 0); return n; }
int rt_plain(int n) { assert(n >= 0); OMXC_POST(n >= 0); return n; }
`;
const C_WANT = [['x_good', ''], ['x_checked', ''], ['x_bare', 'docstring'], ['x_noconditions', 'PRE,POST'], ['x_unchecked', 'checked PRE'], ['x_inline', 'checked PRE,checked POST'],
  ['x_rt', ''], ['x_lines', ''], ['x_doxy', ''], ['x_doxy_unchecked', 'checked PRE,checked POST'], ['x_doxy_none', ''], ['x_doxy_nopre', 'PRE,checked POST'],
  ['x_one_assert', 'checked POST'], ['helper', 'docstring'], ['not_declared', 'docstring'], ['x_idle', 'checked PRE,checked POST'], ['branches', 'docstring'], ['after_branches', 'docstring'], ['wrapped', 'docstring'],
  ['x_lower_macro', 'UPPER_SNAKE name'], ['lower_number', 'UPPER_SNAKE name'], ['lower_text', 'UPPER_SNAKE name'], ['rt_ok', ''], ['rt_dsp', ''],
  ['rt_plain', 'checked PRE,checked POST,real-time check (assert),real-time check (OMXC_POST)'],
  ['x_atomic_bad', "this thread's value (atomic read in OMXC_POST)"], ['x_atomic_field', "this thread's value (atomic read in OMXC_POST)"],
  ['x_atomic_local', ''], ['x_atomic_marked', ''], ['x_atomic_bare', "this thread's value (atomic read in OMXC_POST)"], ['x_atomic_plain', ''],
  ['x_atomic_owned', ''], ['x_atomic_owned_field', '']];

const STRUCT_HEADER = `/** A ring. @invariant \`cursor-in-ring\`: at stays below size. */
typedef struct ring { unsigned at, size; } ring;
/** A ring nobody explains. */
struct bare_ring { unsigned at, size; };
/** A ring nobody checks. @invariant \`cursor-in-ring\`: at stays below size. */
typedef struct { unsigned at, size; } unchecked_ring;
/** A ring checked against nothing. @invariant \`cursor-in-ring\`: at stays below size. */
struct idle_ring { unsigned at, size; };
/** A message a function fills. */
struct message { unsigned n; const char *names[4]; };
struct plain { float x, y; };
struct untouched_ring { unsigned at, size; };
`;
const STRUCT_SOURCE = `#include "s.h"
/** One in this file alone. */
struct local { int open; };
static void ring_check(const ring *r) { OMXC_INVARIANT(r->at < r->size); }
void ring_step(struct ring *r) { if (++r->at >= r->size) r->at = 0; ring_check(r); }
void bare_step(struct bare_ring *r) { r->at = (r->at + 1) % r->size; }
void unchecked_step(unchecked_ring *r) { if (r->at) r->at = 0; assert(r->size); }
void idle_step(struct idle_ring *r) { r->at++; OMXC_INVARIANT(1); }
void message_fill(struct message *m, const struct plain *p) { m->n = 0; m->names[m->n++] = "x"; if (p->x > p->y) m->names[m->n++] = "y"; }
void local_close(struct local *l) { if (l->open) l->open = 0; }
void untouched_step(struct untouched_ring *r) { r->at++; }
`;
const STRUCT_WANT = [['struct ring', ''], ['struct bare_ring', 'invariant,checked invariant'], ['struct unchecked_ring', 'checked invariant'], ['struct idle_ring', 'checked invariant'], ['struct local', 'invariant,checked invariant']];

const PY_FIXTURE = `
from typing import overload


def good(a, b):
    """Adds. PRE: none. POST: none."""
    return a + b


def checked(n):
    """Halves.

    PRE: n >= 0.
    POST: the half is >= 0.
    """
    if n < 0:
        raise ValueError(n)
    h = n / 2
    assert h >= 0
    return h


def asserts(n):
    """Asserts. PRE: n >= 0. POST: none."""
    assert n >= 0
    return n


def bare(n):
    return n


def no_conditions(n):
    """Doubles."""
    return 2 * n


def unchecked(n):
    """Clamps. PRE: n >= 0. POST: in range."""
    return n


def post_unchecked(n):
    """One raise for two. PRE: n >= 0. POST: n >= 0."""
    if n < 0:
        raise ValueError(n)
    return n


def _private(n):
    return n


def idle(n):
    """A constant condition. PRE: n >= 0. POST: n >= 0."""
    assert True, n
    if False:
        raise ValueError(n)
    return n


UPPER = 1
_PRIVATE_UPPER = 'a text'
lower_limit = 5
counted = 0
counted += 1


class K:
    def m(self):
        """Reads. PRE: none. POST: one."""
        return 1


@overload
def over(n: int) -> int: ...


def untouched():
    """UNTOUCHED and bare elsewhere."""
    return 'untouched'
`;
const PY_WANT = [['good', ''], ['checked', ''], ['asserts', ''], ['bare', 'docstring'], ['no_conditions', 'PRE,POST'], ['unchecked', 'checked PRE,checked POST'],
  ['post_unchecked', 'checked POST'], ['_private', 'docstring'], ['idle', 'checked PRE,checked POST'], ['lower_limit', 'UPPER_SNAKE name'], ['K.m', 'checked POST']];

/**
 * The sabotages of R-006, one per arm: each rewrites detector lines of a copy of this file, and the copy's self-test
 * must fail.
 */
const SABOTAGES = [
  { arm: 'the detector words', edits: [[/^export const PRE_WORD = .*$/m, 'export const PRE_WORD = /(?!)/m;'], [/^export const POST_WORD = .*$/m, 'export const POST_WORD = /(?!)/m;'], [/^export const C_CHECK = .*$/m, 'export const C_CHECK = /(?!)/;']] },
  { arm: 'the internal scope', edits: [[/^export const INTERNAL_JUDGED = .*$/m, 'export const INTERNAL_JUDGED = false;']] },
  { arm: 'the checked POST', edits: [[/^export const CHECKED_CONDITIONS = .*$/m, "export const CHECKED_CONDITIONS = ['PRE'];"]] },
  { arm: 'the real-time mark', edits: [[/^export const RT_MARK = .*$/m, 'export const RT_MARK = /(?!)/;']] },
  { arm: 'the thread rule', edits: [[/^export const ATOMIC_READ = .*$/m, 'export const ATOMIC_READ = /(?!)/;'], [/^export const ATOMIC_DECL = .*$/m, 'export const ATOMIC_DECL = /(?!)/g;']] },
  { arm: 'the invariant of a struct', edits: [[/^export const INVARIANT_WORD = .*$/m, 'export const INVARIANT_WORD = /(?:)/;']] },
  { arm: 'the constant condition', edits: [[/^export const CONSTANT_CHECKS_COUNT = .*$/m, 'export const CONSTANT_CHECKS_COUNT = true;']] },
  { arm: 'the name of a constant', edits: [[/^export const CONSTANT_NAME = .*$/m, 'export const CONSTANT_NAME = /(?:)/;']] },
  { arm: 'the syntax error', edits: [[/^  const broken = .*$/m, '  const broken = undefined;'], [/^    const code = codeC\(text\); const lone = .*$/m, '    const lone = undefined; const code = [];']] },
  { arm: 'the branches of an #if', edits: [[/^    if \(g\.kept\) for .*$/m, '']] },
  { arm: 'what no judge reads', edits: [[/^export function unknownKinds\(files\) \{$/m, 'export function unknownKinds(files) { return [];'], [/^    const regions = new Map\(\);$/m, '    const regions = new Map(); every.length = 0;']] },
  { arm: 'the whole tree', edits: [[/^export const NOT_JUDGED = .*$/m, 'export const NOT_JUDGED = /^(?!src\\/|include\\/)/;']] },
];

/**
 * The modules of lib/ this file imports, read from its own text: a copy of the tool needs them, and a list typed beside
 * the imports would miss the next one.
 * PRE: none. POST: their file names, one at least.
 * @returns {string[]}
 */
export function ownModules() {
  const out = [...readFileSync(fileURLToPath(import.meta.url), 'utf8').matchAll(/^import .* from '\.\.\/lib\/([\w-]+\.mjs)';$/gm)].map((m) => m[1]);
  if (out.length === 0) throw new Error('ownModules: this file reads modules of lib/');
  return out;
}

/** Make a scratch repository: `files` committed as the base, then `next` written on top; returns [dir, base]. */
function scratchRepo(files, next) {
  const repo = mkdtempSync(join(tmpdir(), 'contract-ratchet-e2e-'));
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  g('init', '-q'); g('config', 'user.email', 'selftest@invalid'); g('config', 'user.name', 'selftest'); g('config', 'commit.gpgsign', 'false');
  const put = (m) => { for (const [p, t] of Object.entries(m)) { mkdirSync(dirname(join(repo, p)), { recursive: true }); writeFileSync(join(repo, p), t); } };
  put(files); g('add', '-A'); g('commit', '-q', '-m', 'base'); const b = g('rev-parse', 'HEAD').trim();
  put(next);
  return [repo, b];
}

/** Run `run` with console.log captured; returns [rc, lines]. */
function quiet(fn) {
  const log = console.log; const said = []; console.log = (m) => said.push(String(m));
  try { return [fn(), said]; } finally { console.log = log; }
}

/**
 * The end-to-end arms: `run` over scratch repositories, each a base and a change, with the lines it must print.
 * PRE: `run` is the function under test; `ts` the typescript module.
 * POST: the failures, one text each; empty when every arm holds.
 * @param {typeof run} runIt
 * @param {any} ts
 * @returns {string[]}
 */
function endToEnd(runIt, ts) {
  if (typeof runIt !== 'function') throw new TypeError('endToEnd: run is a function');
  const h = '/** Old. PRE: none. POST: one. */\nint old(void);\n';
  const BASE = { 'README': 'x\n' };
  const arms = [
    { name: 'a change in every language and folder, none of them typed',
      files: { 'include/l.h': h, 'src/l.c': '#include "l.h"\nint old(void) { return 1; }\n', 'test/t.c': 'int t(void){return 0;}\n', 'tools/old.mjs': 'function kept() { return 1; }\n' },
      next: { 'include/l.h': `${h}/** Fresh. */\nint fresh(int n);\n`, 'src/l.c': '#include "l.h"\nint old(void) { return 1; }\nstatic int s(void) { return 0; }\nint fresh(int n) { return n + s(); }\n',
        'test/t.c': 'int t2(void){return 0;}\n', 'test/fixtures/f.mjs': 'export function fixture() {}\n', 'include/gen.h': '/* GENERATED: DO NOT EDIT BY HAND. */\nstatic inline int gen(void) { return 0; }\n',
        'tools/old.mjs': 'function kept() { return 1; }\nfunction plantMjs() { return 2; }\n', 'tools/probe.c': '/** Doubles. PRE: n >= 0. POST: even. */\nstatic int plant_c(int n) { return 2 * n; }\n',
        'clients/typescript/client.ts': 'export function plantTs(): number { return 3; }\n', 'share/reader.py': 'def plant_py(n):\n    return n\n',
        [`ui/Card.${VUE}`]: '<template>\n  <p @click="go()">function no() {}</p>\n</template>\n<!-- <script>function old() {}</script> -->\n<script setup lang="ts">\nfunction plantVue(n: number) { return n; }\n</script>\n',
        'bin/plant-tool': '#!/usr/bin/python3\ndef plant_script(n):\n    return n\n', 'tools/go.sh': 'go() { :; }\n' },
      want: ['include/l.h:4 fresh: missing PRE, POST', 'src/l.c:3 s: missing docstring', 'tools/old.mjs:2 plantMjs: missing docstring', 'tools/probe.c:2 plant_c: missing checked PRE, checked POST',
        'clients/typescript/client.ts:1 plantTs: missing docstring, test', 'share/reader.py:1 plant_py: missing docstring', `ui/Card.${VUE}:6 plantVue: missing docstring`, 'bin/plant-tool:2 plant_script: missing docstring'],
      says: ['not judged: test files: 2 file(s), left out of every repository', 'not read: shell 1 file(s): no judge reads these languages', 'changed and not read: tools/go.sh (shell)'] },
    { name: 'a file no parser takes, in each language', files: BASE,
      next: { 'a.ts': 'export function f( { return 1; }\n', 'b.c': 'static int g(void) {\n  if (1) {\n}\nstatic int h(void) { return 1; }\n', 'c.py': 'def f(:\n' },
      want: ["a.ts:1 <module>: missing parse (':' expected.)", 'b.c:1 <file>: missing parse (this { has no partner: nothing after it is read for sure)', 'b.c:1 g: missing docstring', 'c.py:1 <module>: missing parse (invalid syntax (c.py, line 1))'] },
    { name: 'a file, a kind of file and a place no judge reads are named', files: BASE,
      next: { 'a.rs': 'fn f() {}\n', 'src/b.zig': 'fn g() void {}\n', 'src/c.zig': '\n', 'View.tsx': 'const View = () => <p>1</p>;\n', 'call.mjs': 'go(() => 1);\ngo(function () { return 2; });\n', 'm.c': 'TEST(name) { return 1; }\n',
        'made.ts': '// GENERATED by a tool.\nfunction made() {}\n', 'hand.ts': '/** The menus are GENERATED; do not edit them in the browser. */\nfunction hand() {}\n' },
      want: ['View.tsx:1 View: missing docstring', 'hand.ts:2 hand: missing PRE, POST'],
      says: ['changed and no source this tool knows: .rs: a.rs', 'changed and no source this tool knows: .zig: src/b.zig, src/c.zig', 'changed and not judged: call.mjs: a function inside a call or a block of the module, at line 1, 2',
        'changed and not judged: m.c: the body of a macro that defines a function, at line 1', 'changed and not judged: made.ts (its banner says it is generated)'] },
    { name: 'a directory git knows no file of', dir: 'empty', files: BASE, next: {}, folder: 'empty', want: null },
    { name: 'the folders the one list leaves out are named', files: { 'src/y.c': '\n', 'native/fixtures/a/f.c': '\n', 'native/fixtures/g.c': '\n' }, next: {}, want: [], says: ['not judged: native/fixtures: 2 file(s), left out of every repository'] },
    { name: 'a package below the top', dir: 'packages/p',
      files: { 'packages/p/src/a.ts': 'export function old() { return 1; }\n', 'packages/q/src/b.ts': '' },
      next: { 'packages/p/src/a.ts': 'export function old() { return 1; }\nexport function fresh() { return 2; }\n', 'packages/p/a.test.ts': 'fresh\n', 'packages/q/src/b.ts': 'function other() {}\n' },
      want: ['packages/p/src/a.ts:2 fresh: missing docstring'] },
    { name: 'an exception with its reason', except: [{ path: 'third', reason: 'copied from upstream' }],
      files: { 'third/x.c': '\n', 'src/y.c': '\n' }, next: { 'third/x.c': 'int x(void) { return 1; }\n' }, want: [] },
    { name: 'an exception that names no file', except: [{ path: 'gone', reason: 'it was copied' }], files: { 'src/y.c': '\n' }, next: {}, want: null },
  ];
  const failures = [];
  for (const a of arms) {
    const [repo, base] = scratchRepo(a.files, a.next);
    try {
      if (a.folder) mkdirSync(join(repo, a.folder));
      const [code, said] = quiet(() => runIt(join(repo, a.dir ?? '.'), { base, except: a.except, ts }));
      const got = said.filter((l) => l.startsWith('CONTRACT ')).map((l) => l.slice(9)).sort();
      const wantCode = a.want === null ? 2 : a.want.length > 0 ? 1 : 0;
      for (const l of a.says ?? []) if (!said.some((x) => x.endsWith(`: ${l}`))) failures.push(`end to end, ${a.name}: the run does not say "${l}": ${said.join(' | ')}`);
      if (code !== wantCode || got.join('\n') !== [...(a.want ?? [])].sort().join('\n')) failures.push(`end to end, ${a.name}: wanted exit ${wantCode}, got ${code}: ${said.join(' | ')}`);
    } finally { rmSync(repo, { recursive: true, force: true }); }
  }
  if (failures.some((f) => !f.startsWith('end to end, '))) throw new Error('endToEnd: a failure names its arm');
  return failures;
}

/**
 * The self-test: the judges over their fixtures, end-to-end runs in scratch repositories, then one sabotaged copy
 * of this file per arm of SABOTAGES, each of which must fail the same arms.
 * PRE: `mod` carries the judges and `run` (anything else is refused by a throw).
 * POST: 0 when every arm holds and every sabotaged copy fails, 1 with the failing arm named; never anything else.
 * @param {{ judgeTs: typeof judgeTs, judgeC: typeof judgeC, judgeStructs: typeof judgeStructs, judgePy: typeof judgePy, changedLines: typeof changedLines, run: typeof run }} mod the tool under test
 * @param {any} sabotagedTs the typescript module when this is the run over a sabotaged copy (it must fail, and not recurse)
 * @returns {Promise<number>}
 */
export async function selfTest(mod = { judgeTs, judgeC, judgeStructs, judgePy, changedLines, run }, sabotagedTs = null) {
  if (typeof mod?.judgeTs !== 'function' || typeof mod.run !== 'function') throw new TypeError('selfTest: mod carries the judges and run');
  const rc = await (async () => {
    const failures = [];
    const ts = sabotagedTs ?? loadTs(process.cwd());
    // typescript is needed: without it the ts arms are NOT MEASURED and the self-test fails, never passes by skipping
    if (!ts) { console.log('SELF-TEST FAIL typescript does not resolve, the ts arms cannot run'); return 1; }
    const compare = (lang, want, got, never) => {
      for (const [n, m] of want) if (got.get(n) !== m) failures.push(`${lang} ${n}: wanted missing [${m}], got [${got.get(n) ?? 'not judged'}]`);
      for (const n of never) if (got.has(n)) failures.push(`${lang}: ${n} (untouched, or no function) was judged`);
    };
    const byName = (found) => new Map(found.map((f) => [f.name, f.missing.join(',')]));
    const lines = (text, but) => new Set(text.split('\n').flatMap((l, i) => (but.test(l) ? [] : [i + 1])));
    compare('ts', TS_WANT, byName(mod.judgeTs(ts, 'fixture.ts', TS_FIXTURE, lines(TS_FIXTURE, /untouched|internal|Untouched/), TS_CORPUS)), ['untouched', 'internal', 'UPPER_TEXT', 'computed', 'isOn']);
    const cfiles = new Map([['x.h', C_HEADER], ['x.c', C_SOURCE], ['rt.h', RT_HEADER], ['rt.c', RT_SOURCE]]);
    compare('c', C_WANT, byName(mod.judgeC(cfiles, new Map([...cfiles].map(([f, t]) => [f, lines(t, /x_untouched/)])))), ['x_untouched', 'dead', 'moves', 'a_pointer', 'a_table', 'X_UPPER_MACRO', 'x_expands_to']);
    const sfiles = new Map([['s.h', STRUCT_HEADER], ['s.c', STRUCT_SOURCE]]);
    compare('struct', STRUCT_WANT, byName(mod.judgeStructs(sfiles, new Map([...sfiles].map(([f, t]) => [f, lines(t, /untouched/)])))), ['struct message', 'struct plain', 'struct untouched_ring']);
    const d = mkdtempSync(join(tmpdir(), 'contract-ratchet-py-'));
    try {
      writeFileSync(join(d, 'm.py'), PY_FIXTURE);
      const fns = readPy(d, ['m.py']);
      if (fns === null) failures.push('python3 does not run, the py arms cannot run');
      else compare('py', PY_WANT, byName(mod.judgePy(fns, new Map([['m.py', lines(PY_FIXTURE, /untouched|UNTOUCHED/)]]))), ['over', 'untouched', 'UPPER', '_PRIVATE_UPPER', 'counted']);
    } finally { rmSync(d, { recursive: true, force: true }); }
    const cl = mod.changedLines('diff --git a/x b/x\n+++ b/src/x.ts\n@@ -1,0 +3,2 @@\n+a\n+++ b/y\n@@ -9 +12,0 @@\n-z\n').get('src/x.ts');
    if (!cl || [...cl].join(',') !== '3,4,12') failures.push(`changedLines: ${cl ? [...cl] : 'none'}`);
    failures.push(...endToEnd(mod.run, ts));
    if (sabotagedTs !== null) return failures.length > 0 ? 1 : 0;
    for (const f of failures) console.log(`SELF-TEST FAIL ${f}`);
    if (failures.length > 0) return 1;
    // R-006: break each arm's detector in its own copy and watch the arms go red. A copy is a small tree of its own in a
    // scratch directory (the installed one is not writable), with the files this one reads beside its folder
    const root = join(dirname(fileURLToPath(import.meta.url)), '..');
    const dir = mkdtempSync(join(tmpdir(), 'contract-ratchet-sabotage-'));
    try {
      for (const [i, s] of SABOTAGES.entries()) {
        let broken = readFileSync(fileURLToPath(import.meta.url), 'utf8');
        for (const [re, line] of s.edits) {
          const next = broken.replace(re, () => line);
          if (next === broken) { console.log(`SELF-TEST FAIL the sabotage of ${s.arm} did not apply (its detector line moved)`); return 1; }
          broken = next;
        }
        const copy = join(dir, String(i), 'tools', 'contract-ratchet.mjs');
        for (const sub of ['tools', 'lib']) mkdirSync(join(dir, String(i), sub), { recursive: true });
        for (const f of ['package.json', ...ownModules().map((m) => join('lib', m))]) copyFileSync(join(root, f), join(dir, String(i), f));
        writeFileSync(copy, broken);
        const r = await import(pathToFileURL(copy).href).then((m) => m.selfTest(m, ts)).catch((e) => { console.log(`SELF-TEST FAIL the copy without ${s.arm} did not run (${e.message})`); return -1; });
        if (r !== 1) { console.log(`SELF-TEST FAIL with ${s.arm} sabotaged the self-test still passes: the ratchet is blind there`); return 1; }
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
    console.log(`contract-ratchet ${toolVersion()} --self-test: the fixture arms, changedLines and the end-to-end runs hold; each sabotaged arm (${SABOTAGES.map((s) => s.arm).join(', ')}) fails them`);
    return 0;
  })();
  if (rc !== 0 && rc !== 1) throw new Error(`selfTest: the verdict is 0 or 1, not ${rc}`);
  return rc;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  const usage = (why) => { console.error(`omx-contract-ratchet ${toolVersion()}: ${why}\nusage: omx-contract-ratchet <dir> [--base <ref>] [--check <regex>] [--except '<path>: <reason>']... | --self-test`); process.exit(64); };
  if (args[0] === '--self-test') {
    if (args.length > 1) usage(`--self-test proves every judge and takes no argument (${args.slice(1).join(' ')})`);
    process.exit(await selfTest());
  }
  const opts = { except: [] }; const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base') opts.base = args[++i] || usage('--base takes a ref');
    else if (args[i] === '--check') { try { opts.check = new RegExp(`\\b(${args[++i] || usage('--check takes a pattern')})\\s*\\(`); } catch (e) { usage(`--check: ${e.message}`); } }
    else if (args[i] === '--except') opts.except.push(parseExcept(args[++i]) ?? usage("--except takes '<path>: <reason>', and the reason is not optional"));
    else if (args[i].startsWith('--')) usage(`${args[i]} is no option (the whole tree is judged; --except leaves a path out)`);
    else rest.push(args[i]);
  }
  if (rest.length !== 1) usage(`one directory, not ${rest.length} (every language is judged in one run)`);
  if (!statSync(rest[0], { throwIfNoEntry: false })?.isDirectory()) usage(`${rest[0]} is no directory`);
  process.exit(run(rest[0], opts));
}
