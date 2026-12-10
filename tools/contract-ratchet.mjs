#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// contract-ratchet.mjs: the ONE contract ratchet of every OpenMixer repository, installed as `omx-contract-ratchet`
// (the house rule "Contracts, docstrings and no duplicates", ruled 2026-07-30, restated 2026-12-01 and 2026-12-05;
// docs/contract-ratchet.md). A repository keeps no copy: its `check`
// runs the installed command, the same bytes on a desk and in CI.
//
//   omx-contract-ratchet ts <dir> [--base <ref>] [--src <path>]...
//   omx-contract-ratchet c  <dir> [--base <ref>] [--src <path>]... [--check <regex>]
//   omx-contract-ratchet py <dir> [--base <ref>] [--src <path>]...
//   omx-contract-ratchet --self-test [ts] [c] [py]       (no mode named: all three)
//
// It reads the diff of <dir> against the base: --base, else $CONTRACT_BASE, else the merge base of HEAD with
// origin/devel (origin/main where no devel exists). The diff includes the working tree and files not yet added. Only what the diff TOUCHES is
// judged; existing code is never a debt list and gets its contract when it is next changed.
//
// ts: every EXPORTED function the diff touches (`export function`, or `export const` bound to an arrow function or a
//     function expression) in a source file (.ts .mts .cts .js .mjs .cjs under a --src path, default `src` and `app`;
//     tests, `*.fake.*`, `__fixtures__/` and `.d.ts` excluded) must carry:
//       docstring    a TSDoc/JSDoc block (`/** ... */`);
//       PRE          a `PRE:` line (`Precondition:` is the same word). `PRE: none` says there is none;
//       checked PRE  any other PRE is checked in the body: a `throw`, an `assert`, a refusal built or returned (a call
//                    whose name ends in `Refusal` or begins with `refuse`), or a zod `.parse(`;
//       POST         a `POST:` line (or `Postcondition:`);
//       test         a test file of the package (`*.test.*`, `*.spec.*`, or a file under `test/` or `tests/`) naming it.
//     TypeScript is resolved from the judged repository first, then from beside this file; neither is NOT MEASURED.
// c:  every EXPORTED function the diff touches (a non-static definition in a .c file whose name a header of the
//     repository declares, or a non-static prototype in a header) in a source file (.c .h under a --src path, default
//     the whole tree; test/, tests/, fuzz/, bench/, examples/ excluded) must carry:
//       docstring    a doc comment (`/** */`, `/*! */` or `///` lines) on its header declaration or its definition;
//       PRE, POST    a `PRE:` and a `POST:` line in it (the long forms are the same words);
//       checked PRE  any PRE but `PRE: none` is checked in the definition's body by an assertion: `assert(`, or a macro
//                    or function whose name has a PRE, POST, ASSERT, REQUIRE or INVARIANT word (omx-contract's
//                    OMXC_PRE / OMXC_RT_PRE of <omxcontract/omx_check.h>, omx-dsp's OMX_PRE, ...), or one matching
//                    --check. A real-time function checks with OMXC_RT_PRE, compiled out of a release (NDEBUG) build, so
//                    the audio thread does no extra work there.
//     A prototype with no definition in the repository (an inline elsewhere, a callback type) is judged on its docs only.
// py: every PUBLIC module-level function the diff touches (a `def` whose name has no leading `_`) in a .py file under
//     a --src path (default the whole tree; test/, tests/, `test_*.py` and `*_test.py` excluded) carries a docstring
//     with PRE and POST lines, and any PRE but `PRE: none` is checked in its body by an `assert` or a `raise`. Read by
//     python3's own ast (python3 -I), so no parser of ours guesses at Python.
//
// PRE:  run inside a git work tree; the base resolves (a base that does not is exit 2, NOT MEASURED, never a pass).
// POST: exit 0 with `contract-ratchet: <mode> <dir>: <n> exported function(s) touched, all carry their contract`;
//       exit 1 with one `CONTRACT <file>:<line> <name>: missing <what>[, <what>]` line per function that lacks a part;
//       exit 2 NOT MEASURED; exit 64 usage. --self-test: exit 0 when both judges flag every positive fixture and pass
//       every negative one, the end-to-end runs see a change in a scratch repository, AND a copy of this file with its
//       detector words sabotaged FAILS the same self-test (rule R-006: a guard is decoration until it has been
//       sabotaged); exit 1 otherwise.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, statSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { isMain } from '../lib/entry.mjs';

/**
 * The condition words of the house rule. Exported so the self-test can sabotage them in a copy. Doxygen's `@pre`/`\pre`
 * and `@post`/`\post` (omx-dsp's headers) are the same words as `PRE:` and `POST:`; group 1 of PRE_WORD is the condition's text.
 */
export const PRE_WORD = /(?:^|[\s*(.;/!])(?:(?:PRE|Preconditions?)\s*:|[@\\]pre\b\s*:?)\s*(.*)$/m;
export const POST_WORD = /(?:^|[\s*(.;/!])(?:(?:POST|Postconditions?)\s*:|[@\\]post\b)/m;
/** A TS/JS call that checks a precondition: `fooRefusal(...)`, `refuse(...)`, `refuseX(...)`, `schema.parse(...)`, `assert(...)`. */
const CHECK_CALL = /(Refusal|^refuse\w*|\.parse|^assert(\.\w+)?|\.assert\w*)$/;
/** A C assertion: `assert(`, or a name carrying a PRE, POST, ASSERT, REQUIRE or INVARIANT word. */
export const C_CHECK = /\b(assert|[A-Za-z0-9_]*(?:^|_)(?:PRE|POST|ASSERT|REQUIRE|INVARIANT)(?:_[A-Za-z0-9_]*)?)\s*\(/;
const TEST_FILE = /(^|\/)(tests?)\/|\.(test|spec)\.[cm]?[jt]s$/;
const PY_EXCLUDED = /(^|\/)(tests?)\/|(^|\/)test_[^/]*\.py$|_test\.py$/;
const C_EXCLUDED = /(^|\/)(tests?|fuzz|bench|benchmarks?|examples?)\//;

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
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) { file = line === '+++ /dev/null' ? null : line.replace(/^\+\+\+ b\//, ''); continue; }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!m || file === null) continue;
    const start = Number(m[1]); const count = m[2] === undefined ? 1 : Number(m[2]);
    const set = out.get(file) ?? new Set(); out.set(file, set);
    if (count === 0) set.add(Math.max(start, 1));
    for (let i = 0; i < count; i++) set.add(start + i);
  }
  return out;
}

/**
 * Is `rel` a TS/JS source file the ts judge reads?
 * PRE: `rel` is a path relative to the judged directory; `srcs` a non-empty list of relative directories.
 * POST: true only for a .ts .mts .cts .js .mjs .cjs file under one of `srcs` that is no test, fake, fixture or declaration.
 * @param {string} rel
 * @param {string[]} srcs
 * @returns {boolean}
 */
export function isTsSource(rel, srcs = ['src', 'app']) {
  if (!Array.isArray(srcs) || srcs.length === 0) throw new TypeError('isTsSource: srcs is a non-empty list');
  const under = srcs.some((s) => s === '.' || rel === s || rel.startsWith(`${s.replace(/\/$/, '')}/`));
  return under && /\.[cm]?[jt]s$/.test(rel) && !/\.d\.[cm]?ts$/.test(rel) && !TEST_FILE.test(rel)
    && !/\.fake\.[cm]?[jt]s$/.test(rel) && !/(^|\/)(__fixtures__|node_modules|dist)\//.test(rel);
}

/**
 * Is `rel` a C source file the c judge reads?
 * PRE: as isTsSource. POST: true only for a .c or .h file under one of `srcs` outside test/, tests/, fuzz/, bench/, examples/.
 * @param {string} rel
 * @param {string[]} srcs
 * @returns {boolean}
 */
export function isCSource(rel, srcs = ['.']) {
  if (!Array.isArray(srcs) || srcs.length === 0) throw new TypeError('isCSource: srcs is a non-empty list');
  const under = srcs.some((s) => s === '.' || rel === s || rel.startsWith(`${s.replace(/\/$/, '')}/`));
  return under && /\.[ch]$/.test(rel) && !C_EXCLUDED.test(`/${rel}`) && !/(^|\/)(build|node_modules|vendor)\//.test(rel);
}

// --- ts judge ----------------------------------------------------------------------------------------------------

/** TypeScript from the judged repository, the calling directory, or beside this file, in that order. */
function loadTs(top) {
  for (const from of [join(top, 'package.json'), join(process.cwd(), 'package.json'), fileURLToPath(import.meta.url)]) {
    try { return createRequire(from)('typescript'); } catch { /* next */ }
  }
  return null;
}

/**
 * Judge one TS/JS source text: every exported function whose span (its docstring included) meets a changed line.
 * PRE: `ts` is the typescript module; `changed` holds 1-based line numbers; `testCorpus` is the text of the tests.
 * POST: one finding per touched exported function: `{ name, line, missing: string[] }`, missing empty when it conforms.
 * @param {any} ts
 * @param {string} fileName
 * @param {string} text
 * @param {Set<number>} changed
 * @param {string} testCorpus
 * @returns {{ name: string, line: number, missing: string[] }[]}
 */
export function judgeTs(ts, fileName, text, changed, testCorpus) {
  if (!ts || typeof ts.createSourceFile !== 'function') throw new TypeError('judgeTs: ts is the typescript module');
  const kind = /\.[cm]?js$/.test(fileName) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const exported = (n) => (n.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
  const docOf = (n) => {
    const docs = (ts.getLeadingCommentRanges(text, n.pos) ?? []).filter((r) => text.startsWith('/**', r.pos));
    return docs.length > 0 ? text.slice(docs[docs.length - 1].pos, docs[docs.length - 1].end) : undefined;
  };
  const checksPre = (body) => {
    let found = false;
    const visit = (n) => {
      if (found) return;
      if (ts.isThrowStatement(n)) { found = true; return; }
      if (ts.isCallExpression(n)) {
        const callee = n.expression.getText(sf);
        const name = ts.isPropertyAccessExpression(n.expression) ? `.${n.expression.name.text}` : callee;
        if (CHECK_CALL.test(name) || CHECK_CALL.test(callee)) { found = true; return; }
      }
      if (ts.isNewExpression(n) && /Refusal/.test(n.expression.getText(sf))) { found = true; return; }
      ts.forEachChild(n, visit);
    };
    if (body) visit(body);
    return found;
  };
  const findings = [];
  const judge = (stmt, name, body) => {
    const doc = docOf(stmt);
    const from = lineOf(doc === undefined ? stmt.getStart(sf) : stmt.getFullStart() + text.slice(stmt.getFullStart()).indexOf('/**'));
    const to = lineOf(stmt.getEnd());
    let touched = false;
    for (let l = from; l <= to && !touched; l++) touched = changed.has(l);
    if (!touched) return;
    findings.push({ name, line: lineOf(stmt.getStart(sf)), missing: missingParts(doc, () => checksPre(body), name, testCorpus) });
  };
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && exported(stmt) && stmt.name) judge(stmt, stmt.name.text, stmt.body);
    if (ts.isVariableStatement(stmt) && exported(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        const init = d.initializer;
        if (ts.isIdentifier(d.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) judge(stmt, d.name.text, init.body);
      }
    }
  }
  return findings;
}

/**
 * The parts a docstring and its body lack (the one rule both judges apply).
 * PRE: `checked` is a thunk answering whether the body checks its PRE; `corpus` is null when no test is required.
 * POST: the missing parts in the fixed order docstring, PRE, checked PRE, POST, test; empty when the contract is whole.
 * @param {string | undefined} doc
 * @param {() => boolean} checked
 * @param {string} name
 * @param {string | null} corpus
 * @returns {string[]}
 */
export function missingParts(doc, checked, name, corpus) {
  if (typeof checked !== 'function') throw new TypeError('missingParts: checked is a thunk');
  const missing = [];
  if (doc === undefined) missing.push('docstring');
  const pre = doc === undefined ? null : PRE_WORD.exec(doc);
  if (doc !== undefined && pre === null) missing.push('PRE');
  if (pre !== null && !/^none\b/i.test(pre[1].trim()) && !checked()) missing.push('checked PRE');
  if (doc !== undefined && !POST_WORD.test(doc)) missing.push('POST');
  if (corpus !== null && !new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`).test(corpus)) missing.push('test');
  return missing;
}

// --- c judge -----------------------------------------------------------------------------------------------------

/**
 * Blank every comment, string, character literal and preprocessor line of a C text, keeping each offset and newline,
 * so the scanner below sees only code at its own positions.
 * PRE: `text` is a string. POST: a string of the same length; a newline stays a newline.
 * @param {string} text
 * @returns {string}
 */
export function blankC(text) {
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
      blank(i, j); i = j; continue;
    }
    if (c === '\n') lineStart = true; else if (c !== ' ' && c !== '\t') lineStart = false;
    i++;
  }
  return out.join('');
}

/**
 * The file-scope functions of a C text: each definition and each prototype.
 * PRE: `text` is a C source or header. POST: `{ name, static, def, start, nameAt, bodyStart, end }` per function at
 * brace depth 0 (start: the declaration's first offset; end: past its `}` or `;`); typedefs, initialisers, static
 * assertions and ALL-CAPS names (a macro invoked at file scope) are no functions here.
 * @param {string} text
 * @returns {{ name: string, static: boolean, def: boolean, start: number, nameAt: number, bodyStart: number, end: number }[]}
 */
export function cFunctions(text) {
  if (typeof text !== 'string') throw new TypeError('cFunctions: text is a string');
  const code = blankC(text);
  const fns = [];
  let depth = 0; let declStart = 0; let i = 0;
  // an `extern "C" {` block (its string blanked to `extern     {`) is no nesting: its prototypes are file scope
  let linkage = 0;
  const skipWs = (k) => { while (k < code.length && /\s/.test(code[k])) k++; return k; };
  while (i < code.length) {
    const c = code[i];
    if (c === '{' && depth === 0 && /\bextern\s*$/.test(code.slice(declStart, i))) { linkage++; i++; declStart = i; continue; }
    if (c === '}' && depth === 0 && linkage > 0) { linkage--; i++; declStart = i; continue; }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth = Math.max(0, depth - 1); i++; if (depth === 0) declStart = i; continue; }
    if (depth > 0) { i++; continue; }
    if (c === ';') { i++; declStart = i; continue; }
    if (c === '(') {
      const head = code.slice(declStart, i);
      const m = /([A-Za-z_]\w*)\s*$/.exec(head);
      let j = i; let p = 0;
      do { if (code[j] === '(') p++; else if (code[j] === ')') p--; j++; } while (j < code.length && p > 0);
      if (!m || /\b(typedef|return|sizeof|if|while|for|switch)\s*$/.test(head) || /\b(typedef)\b|=|\(\s*\*?\s*$/.test(head.slice(0, m.index))
        || /^(if|while|for|switch|return|sizeof|_Static_assert|static_assert)$/.test(m[1]) || /^[A-Z0-9_]+$/.test(m[1])) { i = j; continue; }
      // attributes and K&R-free trailers: __attribute__((...)), const-qualifiers are not legal here in C
      let k = skipWs(j);
      while (/^__attribute__/.test(code.slice(k, k + 13)) || /^[A-Z_][A-Z0-9_]*\b/.test(code.slice(k)) && code[k] !== '{') {
        const w = /^(__attribute__|[A-Z_][A-Z0-9_]*)/.exec(code.slice(k)); if (!w) break;
        k = skipWs(k + w[0].length);
        if (code[k] === '(') { let q = 0; do { if (code[k] === '(') q++; else if (code[k] === ')') q--; k++; } while (k < code.length && q > 0); k = skipWs(k); }
      }
      const name = m[1]; const nameAt = declStart + m.index;
      const start = skipWs(declStart);
      const isStatic = /\bstatic\b/.test(head);
      if (code[k] === '{') {
        let q = 0; let e = k;
        do { if (code[e] === '{') q++; else if (code[e] === '}') q--; e++; } while (e < code.length && q > 0);
        fns.push({ name, static: isStatic, def: true, start, nameAt, bodyStart: k, end: e });
        i = e; declStart = e; continue;
      }
      if (code[k] === ';') { fns.push({ name, static: isStatic, def: false, start, nameAt, bodyStart: -1, end: k + 1 }); i = k + 1; declStart = i; continue; }
      if (code[k] === ',' ) { i = k; continue; }
      i = j; continue;
    }
    i++;
  }
  return fns;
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
 * Judge the C sources of a tree: every exported function a changed line meets.
 * PRE: `files` maps each C source path (relative to the tree) to its text; `changed` maps a path to its changed lines;
 * `check` is the assertion pattern. POST: one finding per touched exported function, `{ file, name, line, missing }`.
 * @param {Map<string, string>} files
 * @param {Map<string, Set<number>>} changed
 * @param {RegExp} check
 * @returns {{ file: string, name: string, line: number, missing: string[] }[]}
 */
export function judgeC(files, changed, check = C_CHECK) {
  if (!(files instanceof Map) || !(changed instanceof Map)) throw new TypeError('judgeC: files and changed are maps');
  const decls = new Map(); const defs = new Map();
  const parsed = new Map();
  for (const [f, text] of files) {
    const fns = cFunctions(text); parsed.set(f, fns);
    for (const fn of fns) {
      if (fn.static) continue;
      const rec = { file: f, text, fn, doc: cDocAbove(text, fn.start) };
      if (/\.h$/.test(f) && !fn.def) { if (!decls.has(fn.name)) decls.set(fn.name, []); decls.get(fn.name).push(rec); }
      if (fn.def) defs.set(fn.name, rec);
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
      if (fn.static) continue;
      const exportedFn = fn.def ? (decls.has(fn.name) || /\.h$/.test(f)) : /\.h$/.test(f);
      if (!exportedFn) continue;
      const doc = cDocAbove(text, fn.start);
      if (!touches(f, text, fn, doc) || judged.has(fn.name)) continue;
      const docs = [doc, ...(decls.get(fn.name) ?? []).map((r) => r.doc), defs.get(fn.name)?.doc].filter((d) => d !== undefined);
      const whole = docs.find((d) => PRE_WORD.test(d) && POST_WORD.test(d)) ?? docs.find((d) => PRE_WORD.test(d) || POST_WORD.test(d)) ?? docs[0];
      const def = defs.get(fn.name);
      const checked = () => def !== undefined && check.test(blankKeepCalls(def.text.slice(def.fn.bodyStart, def.fn.end)));
      const missing = missingParts(whole, def === undefined ? () => true : checked, fn.name, null);
      judged.set(fn.name, { file: f, name: fn.name, line: lineAt(text, fn.nameAt), missing });
    }
  }
  return [...judged.values()];
}

/** A body with its comments and strings blanked, so a word in a comment is never read as an assertion. */
function blankKeepCalls(body) { return blankC(body); }

// --- py judge ----------------------------------------------------------------------------------------------------

/** python3's ast over one file: the public module-level functions, their spans, docstrings and whether the body asserts or raises. */
const PY_READER = `
import ast, json, sys
out = []
for path in sys.argv[1:]:
    try:
        tree = ast.parse(open(path, encoding='utf-8').read(), path)
    except SyntaxError as e:
        out.append({'file': path, 'error': str(e)}); continue
    for n in tree.body:
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and not n.name.startswith('_'):
            start = min([n.lineno] + [d.lineno for d in n.decorator_list])
            checked = any(isinstance(x, (ast.Assert, ast.Raise)) for x in ast.walk(n))
            out.append({'file': path, 'name': n.name, 'line': n.lineno, 'start': start, 'end': n.end_lineno, 'doc': ast.get_docstring(n), 'checked': checked})
print(json.dumps(out))
`;

/**
 * Is `rel` a Python source file the py judge reads?
 * PRE: as isTsSource. POST: true only for a .py file under one of `srcs` that is no test.
 * @param {string} rel
 * @param {string[]} srcs
 * @returns {boolean}
 */
export function isPySource(rel, srcs = ['.']) {
  if (!Array.isArray(srcs) || srcs.length === 0) throw new TypeError('isPySource: srcs is a non-empty list');
  const under = srcs.some((s) => s === '.' || rel === s || rel.startsWith(`${s.replace(/\/$/, '')}/`));
  return under && /\.py$/.test(rel) && !PY_EXCLUDED.test(rel) && !/(^|\/)(build|node_modules|vendor|__pycache__)\//.test(rel);
}

/**
 * Judge the public functions python3's ast found against the changed lines.
 * PRE: `fns` is PY_READER's output; `changed` maps a path to its changed lines. A file the reader could not parse is
 * a finding of its own (`missing: ['parse']`), never a silent pass.
 * POST: one finding per touched public function, `{ file, name, line, missing }`.
 * @param {{ file: string, name?: string, line?: number, start?: number, end?: number, doc?: string | null, checked?: boolean, error?: string }[]} fns
 * @param {Map<string, Set<number>>} changed
 * @returns {{ file: string, name: string, line: number, missing: string[] }[]}
 */
export function judgePy(fns, changed) {
  if (!Array.isArray(fns) || !(changed instanceof Map)) throw new TypeError('judgePy: fns is a list and changed a map');
  const out = [];
  for (const f of fns) {
    if (f.error !== undefined) { out.push({ file: f.file, name: '<module>', line: 1, missing: [`parse (${f.error})`] }); continue; }
    const set = changed.get(f.file); if (!set) continue;
    let touched = false;
    for (let l = f.start; l <= f.end && !touched; l++) touched = set.has(l);
    if (!touched) continue;
    out.push({ file: f.file, name: f.name, line: f.line, missing: missingParts(f.doc ?? undefined, () => f.checked === true, f.name, null) });
  }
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
 * PRE: `dir` is inside a git work tree. POST: relative paths that exist on disk.
 * @param {string} dir
 * @param {(rel: string) => boolean} keep
 * @returns {string[]}
 */
function walk(dir, keep) {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.'], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  return [...new Set(listed.split('\0').filter((r) => r && keep(r) && existsSync(join(dir, r))))];
}

/**
 * Run one judge over one directory of a git work tree.
 * PRE: `mode` is 'ts', 'c' or 'py'; `dir` is a directory inside a git work tree; the base resolves there.
 * POST: returns the exit code named in the header and prints its lines.
 * @param {'ts' | 'c' | 'py'} mode
 * @param {string} dir
 * @param {{ base?: string, srcs?: string[], check?: RegExp }} opts
 * @returns {number}
 */
export function run(mode, dir, opts = {}) {
  if (!['ts', 'c', 'py'].includes(mode)) throw new TypeError(`run: mode is ts, c or py, not ${mode}`);
  const pkg = resolve(dir);
  const git = (...a) => execFileSync('git', a, { cwd: pkg, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
  let top; let base;
  try { top = git('rev-parse', '--show-toplevel').trim(); } catch { console.log(`NOT MEASURED ${dir}: not inside a git work tree`); return 2; }
  const ref = opts.base ?? process.env.CONTRACT_BASE;
  const tryBase = (r) => { try { return git('rev-parse', '--verify', `${r}^{commit}`).trim(); } catch { return null; } };
  if (ref) base = tryBase(ref);
  else for (const b of ['origin/devel', 'origin/main']) { if (tryBase(b)) { try { base = git('merge-base', 'HEAD', b).trim(); } catch { base = null; } break; } }
  if (!base) { console.log(`NOT MEASURED ${dir}: the base ${ref ?? 'merge-base HEAD origin/devel (or origin/main)'} does not resolve (fetch it, or pass --base)`); return 2; }
  const relPkg = relative(top, pkg).split(sep).join('/');
  const srcs = opts.srcs && opts.srcs.length > 0 ? opts.srcs : (mode === 'ts' ? ['src', 'app'] : ['.']);
  // the pathspec is the top's: a pathspec relative to the directory matched nothing, and a diff empty for that reason
  // reads exactly as a branch that touched nothing (an end-to-end self-test arm found it)
  const diff = git('diff', '--unified=0', '--no-color', '--no-ext-diff', base, '--', `:(top)${relPkg}`); // `:(top).` matches nothing at the root; `:(top)` is the whole tree
  const lines = changedLines(diff);
  // a file not yet added is all new: `git diff` never shows it, and a desk run before `git add` must judge it too
  // (regular files only: an untracked directory or symlink, a worktree's node_modules link, has no lines)
  for (const f of git('ls-files', '-z', '--full-name', '--others', '--exclude-standard', '--', `:(top)${relPkg}`).split('\0').filter((x) => x && statSync(join(top, x), { throwIfNoEntry: false })?.isFile() && !lstatIsLink(join(top, x)))) {
    const n = readFileSync(join(top, f), 'utf8').split('\n').length;
    lines.set(f, new Set(Array.from({ length: n }, (_, i) => i + 1)));
  }
  const rel = (f) => relative(relPkg, f).split(sep).join('/');
  const name = relPkg || '.';
  let findings = [];
  if (mode === 'ts') {
    const changedSrc = [...lines.keys()].filter((f) => isTsSource(rel(f), srcs));
    if (changedSrc.length === 0) { console.log(`contract-ratchet: ts ${name}: 0 exported function(s) touched (no changed source file, base ${base.slice(0, 12)})`); return 0; }
    const ts = loadTs(top);
    if (!ts) { console.log(`NOT MEASURED ${dir}: typescript could not be resolved from ${top}, the calling directory, or beside ${fileURLToPath(import.meta.url)} (npm ci first)`); return 2; }
    const corpus = walk(pkg, (r) => TEST_FILE.test(r) && !/\.(json|md|txt|wav|bin)$/.test(r)).map((f) => readFileSync(join(pkg, f), 'utf8')).join('\n');
    for (const f of changedSrc) for (const x of judgeTs(ts, f, readFileSync(join(top, f), 'utf8'), lines.get(f), corpus)) findings.push({ file: f, ...x });
  } else if (mode === 'py') {
    const changedPy = [...lines.keys()].filter((f) => isPySource(rel(f), srcs) && existsSync(join(top, f)));
    if (changedPy.length > 0) {
      const fns = readPy(top, changedPy);
      if (fns === null) { console.log(`NOT MEASURED ${dir}: python3 could not read ${changedPy.length} changed Python file(s)`); return 2; }
      findings = judgePy(fns, lines);
    }
  } else {
    const all = walk(pkg, (r) => isCSource(r, srcs));
    const files = new Map(all.map((r) => [join(relPkg, r), readFileSync(join(pkg, r), 'utf8')]));
    const changedC = new Map([...lines].filter(([f]) => files.has(f)));
    findings = changedC.size === 0 ? [] : judgeC(files, changedC, opts.check ?? C_CHECK);
  }
  const bad = findings.filter((f) => f.missing.length > 0);
  for (const f of bad) console.log(`CONTRACT ${f.file}:${f.line} ${f.name}: missing ${f.missing.join(', ')}`);
  if (bad.length > 0) {
    console.log(`contract-ratchet: ${mode} ${name}: ${bad.length} of ${findings.length} touched exported function(s) lack their contract (base ${base.slice(0, 12)})`);
    return 1;
  }
  console.log(`contract-ratchet: ${mode} ${name}: ${findings.length} exported function(s) touched, all carry their contract (base ${base.slice(0, 12)})`);
  return 0;
}

// --- self-test ---------------------------------------------------------------------------------------------------

const TS_FIXTURE = `
/** Adds. PRE: none. POST: the sum. */
export function good(a: number, b: number): number { return a + b; }

/**
 * Halves.
 * PRE: n is finite.
 * POST: the half.
 */
export const checked = (n: number): number => { if (!Number.isFinite(n)) throw new Error('n'); return n / 2; };

export function bare(x: number): number { return x; }

/** Doubles. */
export function noConditions(x: number): number { return x * 2; }

/** Clamps. PRE: x is finite. POST: in range. */
export function preUnchecked(x: number): number { return x; }

/** Refuses by name. PRE: x is positive. POST: x. */
export function refuses(x: number): number | ChainRefusal { if (x <= 0) return chainLimitRefusal('x'); return x; }

/** Asserts. PRE: x is positive. POST: x. */
export function asserts(x: number): number { assert.ok(x > 0); return x; }

/** Not tested. PRE: none. POST: one. */
export function untested(): number { return 1; }

function internal(): number { return 0; }

/** Untouched and bare elsewhere. */
export function untouched(): number { return internal(); }
`;
const TS_CORPUS = 'good checked bare noConditions preUnchecked refuses asserts untouched';
const TS_WANT = [['good', ''], ['checked', ''], ['refuses', ''], ['asserts', ''], ['bare', 'docstring'], ['noConditions', 'PRE,POST'], ['preUnchecked', 'checked PRE'], ['untested', 'test']];

const C_HEADER = `#ifndef X_H
#define X_H
#ifdef __cplusplus
extern "C" {
#endif
/**
 * Adds.
 * PRE: none. POST: the sum.
 */
int x_good(int a, int b);
/** Halves. PRE: n >= 0. POST: the half. */
int x_checked(int n);
int x_bare(int n);
/** Doubles. */
int x_noconditions(int n);
/** Clamps. PRE: n >= 0. POST: in range. */
int x_unchecked(int n);
/** Real time. PRE: n >= 0. POST: n. */
static inline int x_inline(int n) { return n; }
/** Real time. PRE: buf holds n samples. POST: n. */
int x_rt(const float *buf, int n);
/// Docs by line.
/// PRE: none. POST: zero.
int x_lines(void);
/**
 * Doxygen words, checked.
 * @pre n >= 0
 * @post the half
 */
int x_doxy(int n);
/** Doxygen words, no check. \\pre n >= 0 \\post n */
int x_doxy_unchecked(int n);
/** Doxygen words, none. \\pre none \\post one */
int x_doxy_none(void);
/** Doxygen post only. @post n */
int x_doxy_nopre(int n);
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
  assert(n >= 0); /* POST: n / 2 */
  return n / 2;
}
int x_bare(int n) { return n; }
int x_noconditions(int n) { return 2 * n; }
int x_unchecked(int n) { /* assert(n >= 0) only in a comment */ return helper(n); }
int x_rt(const float *buf, int n) { OMXC_RT_PRE(buf != 0 || n == 0); return n; }
int x_lines(void) { return 0; }
int x_doxy(int n) { assert(n >= 0); return n / 2; }
int x_doxy_unchecked(int n) { return n; }
int x_doxy_none(void) { return 1; }
int x_doxy_nopre(int n) { return n; }
int not_declared(int n) { return n; }
int x_untouched(void) { return 1; }
`;
const C_WANT = [['x_good', ''], ['x_checked', ''], ['x_bare', 'docstring'], ['x_noconditions', 'PRE,POST'], ['x_unchecked', 'checked PRE'], ['x_rt', ''], ['x_lines', ''], ['x_doxy', ''], ['x_doxy_unchecked', 'checked PRE'], ['x_doxy_none', ''], ['x_doxy_nopre', 'PRE']];

const PY_FIXTURE = `
def good(a, b):
    """Adds. PRE: none. POST: the sum."""
    return a + b


def checked(n):
    """Halves.

    PRE: n >= 0.
    POST: the half.
    """
    if n < 0:
        raise ValueError(n)
    return n / 2


def asserts(n):
    """Asserts. PRE: n >= 0. POST: n."""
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


def _private(n):
    return n


def untouched():
    """UNTOUCHED and bare elsewhere."""
    return 'untouched'
`;
const PY_WANT = [['good', ''], ['checked', ''], ['asserts', ''], ['bare', 'docstring'], ['no_conditions', 'PRE,POST'], ['unchecked', 'checked PRE']];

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
 * The self-test: the judges named over their fixtures, end-to-end runs in scratch repositories, then a sabotaged copy of this
 * file, which must fail the same arms.
 * PRE: none. POST: 0 when every arm holds, 1 with the failing arm named.
 * @param {{ judgeTs: typeof judgeTs, judgeC: typeof judgeC, judgePy: typeof judgePy, changedLines: typeof changedLines }} mod the judges under test
 * @param {boolean} sabotaged true when this is the run over the sabotaged copy (it must fail, and not recurse)
 * @param {string[]} modes the judges to prove (a C repository has no typescript to load): some of ts, c, py
 * @returns {Promise<number>}
 */
export async function selfTest(mod = { judgeTs, judgeC, judgePy, changedLines }, sabotaged = false, modes = ['ts', 'c', 'py']) {
  if (!Array.isArray(modes) || modes.length === 0 || modes.some((m) => !['ts', 'c', 'py'].includes(m))) throw new TypeError('selfTest: modes are some of ts, c, py');
  const say = (m) => { if (!sabotaged) console.log(m); };
  let fail = 0;
  const ts = modes.includes('ts') ? loadTs(process.cwd()) : null;
  // ts arms (they need typescript; without it they are NOT MEASURED and the self-test fails, never passes by skipping)
  if (!modes.includes('ts')) { /* not asked */ } else if (!ts) { say('SELF-TEST FAIL typescript does not resolve, the ts arms cannot run'); fail++; } else {
    const lines = TS_FIXTURE.split('\n');
    const touched = new Set(lines.map((_, i) => i + 1).filter((l) => !/untouched|internal|Untouched/.test(lines[l - 1] ?? '')));
    const got = new Map(mod.judgeTs(ts, 'fixture.ts', TS_FIXTURE, touched, TS_CORPUS).map((f) => [f.name, f.missing.join(',')]));
    for (const [n, m] of TS_WANT) if (got.get(n) !== m) { fail++; say(`SELF-TEST FAIL ts ${n}: wanted missing [${m}], got [${got.get(n) ?? 'not judged'}]`); }
    if (got.has('untouched') || got.has('internal')) { fail++; say('SELF-TEST FAIL ts: an untouched or unexported function was judged'); }
  }
  // c arms: every line of both files changed except the x_untouched lines
  if (modes.includes('c')) {
    const ch = (t) => new Set(t.split('\n').map((_, i) => i + 1).filter((l) => !/x_untouched/.test(t.split('\n')[l - 1])));
    const cgot = new Map(mod.judgeC(new Map([['x.h', C_HEADER], ['x.c', C_SOURCE]]), new Map([['x.h', ch(C_HEADER)], ['x.c', ch(C_SOURCE)]])).map((f) => [f.name, f.missing.join(',')]));
    for (const [n, m] of C_WANT) if (cgot.get(n) !== m) { fail++; say(`SELF-TEST FAIL c ${n}: wanted missing [${m}], got [${cgot.get(n) ?? 'not judged'}]`); }
    for (const n of ['helper', 'not_declared', 'x_untouched', 'x_inline']) if (cgot.has(n)) { fail++; say(`SELF-TEST FAIL c: ${n} (static, undeclared or untouched) was judged`); }
  }
  // py arms: python3's ast over the fixture, every line but the untouched function's changed
  if (modes.includes('py')) {
    const d = mkdtempSync(join(tmpdir(), 'contract-ratchet-py-'));
    try {
      writeFileSync(join(d, 'm.py'), PY_FIXTURE);
      const fns = readPy(d, ['m.py']);
      if (fns === null) { fail++; say('SELF-TEST FAIL python3 does not run, the py arms cannot run'); } else {
        const pl = PY_FIXTURE.split('\n');
        const touched = new Map([['m.py', new Set(pl.map((_, i) => i + 1).filter((l) => !/untouched|UNTOUCHED/.test(pl[l - 1])))]]);
        const pgot = new Map(mod.judgePy(fns, touched).map((f) => [f.name, f.missing.join(',')]));
        for (const [n, m] of PY_WANT) if (pgot.get(n) !== m) { fail++; say(`SELF-TEST FAIL py ${n}: wanted missing [${m}], got [${pgot.get(n) ?? 'not judged'}]`); }
        for (const n of ['_private', 'untouched']) if (pgot.has(n)) { fail++; say(`SELF-TEST FAIL py: ${n} (private or untouched) was judged`); }
      }
    } finally { rmSync(d, { recursive: true, force: true }); }
  }
  const cl = mod.changedLines('diff --git a/x b/x\n+++ b/src/x.ts\n@@ -1,0 +3,2 @@\n+a\n+b\n@@ -9 +12,0 @@\n').get('src/x.ts');
  if (!cl || [...cl].join(',') !== '3,4,12') { fail++; say(`SELF-TEST FAIL changedLines: ${cl ? [...cl] : 'none'}`); }
  if (sabotaged) return fail > 0 ? 1 : 0;
  if (fail > 0) return 1;
  // end to end, ts: an undocumented new export in a package's working tree is flagged
  if (ts && modes.includes('ts')) {
    const [repo, b] = scratchRepo({ 'packages/p/src/a.ts': '/** Old. PRE: none. POST: one. */\nexport function old(): number { return 1; }\n', 'packages/p/test/a.test.ts': 'old\n' },
      { 'packages/p/src/a.ts': '/** Old. PRE: none. POST: one. */\nexport function old(): number { return 1; }\nexport function fresh(): number { return 2; }\n' });
    try {
      const [rc, said] = quiet(() => run('ts', join(repo, 'packages', 'p'), { base: b }));
      if (rc !== 1 || !said.some((l) => /^CONTRACT packages\/p\/src\/a\.ts:3 fresh: missing docstring, test$/.test(l))) { say(`SELF-TEST FAIL ts end to end (rc ${rc}: ${said.join(' | ')})`); return 1; }
    } finally { rmSync(repo, { recursive: true, force: true }); }
  }
  // end to end, c: a new exported function declared in a header with no conditions is flagged; a static one is not
  if (modes.includes('c')) {
    const h = '/** Old. PRE: none. POST: one. */\nint old(void);\n';
    const [repo, b] = scratchRepo({ 'include/l.h': h, 'src/l.c': '#include "l.h"\nint old(void) { return 1; }\n', 'test/t.c': 'int t(void){return 0;}\n' },
      { 'include/l.h': `${h}/** Fresh. */\nint fresh(int n);\n`, 'src/l.c': '#include "l.h"\nint old(void) { return 1; }\nstatic int s(void) { return 0; }\nint fresh(int n) { return n + s(); }\n', 'test/t.c': 'int t2(void){return 0;}\n' });
    try {
      const [rc, said] = quiet(() => run('c', repo, { base: b }));
      if (rc !== 1 || said.filter((l) => l.startsWith('CONTRACT')).length !== 1 || !said.some((l) => /^CONTRACT include\/l\.h:4 fresh: missing PRE, POST$/.test(l))) {
        say(`SELF-TEST FAIL c end to end (rc ${rc}: ${said.join(' | ')})`); return 1;
      }
    } finally { rmSync(repo, { recursive: true, force: true }); }
  }
  // R-006: break the detector in a copy (the PRE, POST and C check words match nothing) and watch the arms go red
  const self = fileURLToPath(import.meta.url);
  // the copy goes to a scratch directory (the installed tree is not writable), its one relative import made absolute
  const dir = mkdtempSync(join(tmpdir(), 'contract-ratchet-sabotage-'));
  try {
    const src = readFileSync(self, 'utf8').replace("from '../lib/entry.mjs'", `from ${JSON.stringify(pathToFileURL(join(dirname(self), '..', 'lib', 'entry.mjs')).href)}`);
    const broken = src.replace(/^export const PRE_WORD = .*$/m, 'export const PRE_WORD = /(?!)/m;')
      .replace(/^export const POST_WORD = .*$/m, 'export const POST_WORD = /(?!)/m;')
      .replace(/^export const C_CHECK = .*$/m, 'export const C_CHECK = /(?!)/;');
    if (broken === src || (broken.match(/\(\?!\)/g) ?? []).length < 3) { console.log('SELF-TEST FAIL the sabotage did not apply (the detector lines moved)'); return 1; }
    const copy = join(dir, 'contract-ratchet.mjs'); writeFileSync(copy, broken);
    const r = await import(pathToFileURL(copy).href).then((m) => selfTest(m, true, modes)).catch((e) => { console.log(`SELF-TEST FAIL the sabotaged copy did not load (${e.message})`); return -1; });
    if (r !== 1) { console.log('SELF-TEST FAIL with the detector words sabotaged the self-test still passes: the ratchet is blind'); return 1; }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  console.log(`contract-ratchet --self-test ${modes.join(' ')}: the fixture arms, changedLines and the end-to-end runs hold; the sabotaged detector fails them`);
  return 0;
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--self-test') {
    const modes = args.slice(1);
    if (modes.some((m) => !['ts', 'c', 'py'].includes(m))) { console.error('usage: omx-contract-ratchet --self-test [ts] [c] [py]'); process.exit(64); }
    process.exit(await selfTest(undefined, false, modes.length > 0 ? modes : ['ts', 'c', 'py']));
  }
  const opts = { srcs: [] }; const rest = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base') opts.base = args[++i];
    else if (args[i] === '--src') opts.srcs.push(args[++i]);
    else if (args[i] === '--check') { try { opts.check = new RegExp(`\\b(${args[++i]})\\s*\\(`); } catch { opts.check = null; } }
    else rest.push(args[i]);
  }
  const bad = rest.length !== 2 || !['ts', 'c', 'py'].includes(rest[0]) || opts.base === undefined && args.includes('--base') || opts.srcs.some((s) => !s)
    || opts.check === null || !statSync(rest[1] ?? '', { throwIfNoEntry: false })?.isDirectory();
  if (bad) { console.error('usage: omx-contract-ratchet ts|c|py <dir> [--base <ref>] [--src <path>]... [--check <regex>] | --self-test [ts] [c] [py]'); process.exit(64); }
  process.exit(run(rest[0], rest[1], opts));
}
