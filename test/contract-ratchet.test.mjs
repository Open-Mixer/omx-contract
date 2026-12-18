// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The one contract ratchet (tools/contract-ratchet.mjs, installed as omx-contract-ratchet) and the one checked-condition
// header (include/omx-contract/check.h) every OpenMixer repository consumes: the judges over planted sources, the
// command over scratch repositories, the header's three behaviours compiled and run. Each judge's self-test also runs
// over a copy of the tool with its detector words sabotaged and must go red there (R-006).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  PRE_WORD, POST_WORD, RT_MARK, changedLines, isTsSource, isCSource, isPySource, isGenerated, judgeTs, judgeC, judgePy, missingParts, blankC, cFunctions, cDocAbove, run, selfTest,
} from '../tools/contract-ratchet.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = join(ROOT, 'tools', 'contract-ratchet.mjs');
const ts = createRequire(import.meta.url)('typescript');

test('the self-test holds for every judge, and its sabotaged copy fails it', async () => {
  const r = spawnSync(process.execPath, [TOOL, '--self-test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /--self-test ts c py: .* each sabotaged arm \(the detector words, the internal scope, the checked POST, the real-time mark\) fails them/);
  // selfTest is also callable in process, one judge at a time (a C repository has no typescript)
  const log = console.log; console.log = () => {};
  try { assert.equal(await selfTest(undefined, false, ['c']), 0); } finally { console.log = log; }
});

test('the TypeScript self-test can use the calling checkout’s TypeScript', () => {
  const install = mkdtempSync(join(tmpdir(), 'contract-ratchet-install-'));
  try {
    mkdirSync(join(install, 'tools'));
    mkdirSync(join(install, 'lib'));
    const installedTool = join(install, 'tools', 'contract-ratchet.mjs');
    copyFileSync(TOOL, installedTool);
    copyFileSync(join(ROOT, 'lib', 'entry.mjs'), join(install, 'lib', 'entry.mjs'));
    const env = { ...process.env };
    delete env.NODE_PATH;
    const r = spawnSync(process.execPath, [installedTool, '--self-test', 'ts'], {
      cwd: ROOT, env, encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /--self-test ts: .* each sabotaged arm .* fails them/);
  } finally { rmSync(install, { recursive: true, force: true }); }
});

test('changedLines reads the new side of a zero-context diff', () => {
  const m = changedLines('+++ b/a.c\n@@ -1,0 +3,2 @@\n+x\n+y\n@@ -9 +12,0 @@\n+++ /dev/null\n@@ -1 +0,0 @@\n');
  assert.deepEqual([...m.get('a.c')], [3, 4, 12]);
  assert.equal(m.size, 1);
  assert.throws(() => changedLines(null), /a string/);
});

test('isTsSource, isCSource and isPySource keep sources and leave tests, fakes and build trees out', () => {
  assert.ok(isTsSource('src/a.ts') && isTsSource('src/a.mjs') && isTsSource('tools/x.mjs', ['tools']));
  assert.ok(!isTsSource('src/a.test.ts') && !isTsSource('src/a.d.ts') && !isTsSource('src/a.fake.ts') && !isTsSource('test/a.mjs', ['.']));
  assert.ok(isCSource('src/a.c') && isCSource('include/x/a.h') && !isCSource('test/a.c') && !isCSource('fuzz/f.c') && !isCSource('build/a.c'));
  assert.ok(isPySource('tools/a.py') && !isPySource('tests/a.py') && !isPySource('tools/test_a.py'));
  assert.throws(() => isCSource('a.c', []), /non-empty/);
});

test('missingParts names the parts in order and reads PRE: none as no check needed', () => {
  assert.deepEqual(missingParts(undefined, () => true, 'f', 'f'), ['docstring']);
  assert.deepEqual(missingParts('/** PRE: x. POST: y. */', () => false, 'f', ''), ['checked PRE', 'checked POST', 'test']);
  assert.deepEqual(missingParts('/** PRE: none. POST: none. */', () => false, 'f', null), []);
  assert.deepEqual(missingParts('/** PRE: none. POST: y. */', () => false, 'f', null), ['checked POST']);
});

test('judgeTs flags a touched export without a checked PRE and leaves an untouched one alone', () => {
  const text = '/** Clamps. PRE: x is finite. POST: in range. */\nexport function f(x: number) { return x; }\nexport function g() { return 1; }\n';
  const got = judgeTs(ts, 'a.ts', text, new Set([2]), 'f g');
  assert.deepEqual(got, [{ name: 'f', line: 2, missing: ['checked PRE', 'checked POST'] }]);
});

test('blankC and cFunctions see code only: a function in a comment or a string is none', () => {
  const text = '/* int fake(void) { } */\nconst char *s = "int nope(void);";\nint real(int n) { return n; }\n#define M(x) int mac(x)\n';
  assert.equal(blankC(text).length, text.length);
  assert.deepEqual(cFunctions(text).map((f) => [f.name, f.def]), [['real', true]]);
  assert.equal(cDocAbove('/** D. */\nint f(void);', 10), '/** D. */');
  assert.equal(cDocAbove('/* plain */\nint f(void);', 12), undefined);
});

test('judgeC reads the doc on the header and the check in the definition', () => {
  const files = new Map([
    ['a.h', '/** A. PRE: n > 0. POST: n. */\nint a(int n);\nint b(int n);\n'],
    ['a.c', '#include "a.h"\nint a(int n) { OMXC_PRE(n > 0); OMXC_POST(n > 0); return n; }\nint b(int n) { return n; }\nint loose(void) { return 0; }\n'],
  ]);
  const got = judgeC(files, new Map([['a.c', new Set([2, 3, 4])]]));
  assert.deepEqual(got.map((f) => [f.name, f.missing.join(',')]), [['a', ''], ['b', 'docstring'], ['loose', 'docstring']]);
});

test('judgePy takes python3 ast output and refuses an unparsed file by name', () => {
  const got = judgePy([{ file: 'm.py', name: 'f', line: 1, start: 1, end: 2, doc: 'PRE: x. POST: y.', checks: 0 }, { file: 'n.py', error: 'bad' }], new Map([['m.py', new Set([2])]]));
  assert.deepEqual(got.map((f) => [f.name, f.missing.join(',')]), [['f', 'checked PRE,checked POST'], ['<module>', 'parse (bad)']]);
});

test('run: a base that does not resolve is NOT MEASURED (2), never a pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'omx-ratchet-nobase-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    const log = console.log; const said = []; console.log = (m) => said.push(m);
    let rc; try { rc = run('c', dir, { base: 'no-such-ref' }); } finally { console.log = log; }
    assert.equal(rc, 2);
    assert.match(said.join('\n'), /NOT MEASURED/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const cc = process.env.CC || 'cc';
const runC = (src, flags) => {
  const dir = mkdtempSync(join(tmpdir(), 'omx-check-'));
  try {
    writeFileSync(join(dir, 't.c'), src);
    const b = spawnSync(cc, ['-std=c11', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', `-I${join(ROOT, 'include')}`, ...flags, join(dir, 't.c'), '-o', join(dir, 't')], { encoding: 'utf8' });
    assert.equal(b.status, 0, b.stderr);
    // no core file: an abort here is the expected outcome, and a core dump takes seconds on a desk with systemd-coredump
    return spawnSync('sh', ['-c', 'ulimit -c 0; exec "$0"', join(dir, 't')], { encoding: 'utf8' });
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const PROG = (body) => `#include <omx-contract/check.h>\nstatic int calls;\nstatic int touch(int v) { calls++; return v; }\nint main(void) { ${body} return calls; }\n`;

test('omx-contract/check.h: OMXC_PRE aborts with the condition named, in a release build too', () => {
  const r = runC(PROG('int n = 0; OMXC_PRE(n > 0);'), ['-DNDEBUG']);
  assert.equal(r.signal, 'SIGABRT');
  assert.match(r.stderr, /^contract: PRE failed: n > 0 \(.*t\.c:4 main\)$/m);
  const ok = runC(PROG('OMXC_POST(touch(1) == 1);'), ['-DNDEBUG']);
  assert.equal(ok.status, 1, 'a holding POST is evaluated once and passes');
});

test('omx-contract/check.h: OMXC_RT_PRE is nothing in a release build and checked in a debug one', () => {
  const rel = runC(PROG('OMXC_RT_PRE(touch(0) == 1); OMXC_RT_POST(touch(0) == 1);'), ['-DNDEBUG', '-O2']);
  assert.equal(rel.status, 0, 'NDEBUG: the condition is never evaluated');
  const dbg = runC(PROG('OMXC_RT_PRE(touch(0) == 1);'), []);
  assert.equal(dbg.signal, 'SIGABRT');
  assert.match(dbg.stderr, /PRE failed: touch\(0\) == 1/);
});

test('omx-contract/check.h: OMXC_CONTRACT_FAIL replaces the abort for a test that observes a violation', () => {
  const src = `#include <stdio.h>\n#define OMXC_CONTRACT_FAIL(k, t, f, l, fn) (void)printf("%s %s\\n", (k), (t))\n${PROG('OMXC_POST(1 == 2);')}`;
  const r = runC(src, []);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'POST 1 == 2\n');
});

test('sabotage: an OMXC_PRE that never fires is caught by the abort test', () => {
  // the header with its check inverted into a no-op must fail the first header test's expectation
  const r = runC('#define OMXC_CONTRACT_FAIL(k, t, f, l, fn) (void)0\n' + PROG('int n = 0; OMXC_PRE(n > 0);'), ['-DNDEBUG']);
  assert.notEqual(r.signal, 'SIGABRT', 'positive control: with the failure handler emptied, nothing aborts');
});

test('doxygen @pre/\\pre and @post/\\post are the same words as PRE: and POST: (omx-contract#324)', () => {
  assert.ok(PRE_WORD.test(' * @pre n >= 0') && PRE_WORD.test('/** \\pre n >= 0 */') && PRE_WORD.test(' * @pre: n'));
  assert.ok(POST_WORD.test(' * @post the half') && POST_WORD.test('/** \\post n */'));
  assert.ok(!PRE_WORD.test(' * @prefix x') && !POST_WORD.test(' * @postfix x') && !PRE_WORD.test('the pre value'));
  const none = '/** x. @pre none @post none */';
  assert.deepEqual(missingParts(none, () => false, 'f', null), []);
  assert.deepEqual(missingParts('/** x. @pre n >= 0 @post n */', () => false, 'f', null), ['checked PRE', 'checked POST']);
  assert.deepEqual(missingParts('/** x. @post n */', () => true, 'f', null), ['PRE']);
});

test('a doxygen-only C function is judged: judged missing, then whole (omx-contract#324)', () => {
  const h = '/** Halves.\n * @pre n >= 0\n * @post half\n */\nint f(int n);\n';
  const c = '#include "f.h"\nint f(int n) { return n; }\n';
  const judged = (cc) => judgeC(new Map([['f.h', h], ['f.c', cc]]), new Map([['f.h', new Set([1, 2, 3, 4, 5])], ['f.c', new Set([2])]]));
  assert.ok(judged(c).some((f) => f.name === 'f' && f.missing.includes('checked PRE')), JSON.stringify(judged(c)));
  assert.ok(judged(c.replace('{ return n;', '{ assert(n >= 0); OMXC_POST(n / 2 >= 0); return n;')).every((f) => f.missing.length === 0));
});

// omx-contract#16: a name no header declares belongs to its file (every program has its own `main`; two tools may each
// define a non-static `emit`). Before the fix the C arm keyed a non-static function by its bare name, so the later file's
// definition replaced the earlier one and a contracted `main` was judged by another program's body.
test('#16 each program\'s main is judged alone, whichever file is read first; a header-declared name still joins its files', () => {
  const good = '/** Good. PRE: none. POST: none. */\nint main(void) { return 0; }\n';
  const bad = 'int main(void) { return 1; }\n';
  const touched = new Map([['a.c', new Set([1, 2])], ['b.c', new Set([1, 2])]]);
  for (const [a, b] of [[good, bad], [bad, good]]) {
    const got = judgeC(new Map([['a.c', a], ['b.c', b]]), touched);
    assert.deepEqual(got.map((f) => [f.file, f.name, f.missing.join(',')]).sort(), [['a.c', 'main', a === good ? '' : 'docstring'], ['b.c', 'main', b === good ? '' : 'docstring']]);
  }
  // a non-static function no header declares is each file's own, too
  const emit = (n) => `/** E. PRE: none. POST: none. */\nint emit(int n) { OMXC_PRE(n >= ${n}); OMXC_POST(n >= ${n}); return n; }\n`;
  const got = judgeC(new Map([['a.c', emit(0)], ['b.c', 'int emit(int n) { return n; }\n']]), new Map([['a.c', new Set([2])], ['b.c', new Set([1])]]));
  assert.deepEqual(got.map((f) => [f.file, f.missing.join(',')]).sort(), [['a.c', ''], ['b.c', 'docstring']]);
  // a name a header declares is ONE function: the header's doc and the .c body join
  const h = '/** H. PRE: n >= 0. POST: n >= 0. */\nint h(int n);\n';
  const joined = judgeC(new Map([['h.h', h], ['h.c', '#include "h.h"\nint h(int n) { OMXC_PRE(n >= 0); OMXC_POST(n >= 0); return n; }\n']]), new Map([['h.c', new Set([2])]]));
  assert.deepEqual(joined.map((f) => f.missing.length), [0]);
  // the other arms already judge per file: the same private name in two modules is two findings
  const p = judgePy([{ file: 'a.py', name: '_h', line: 1, start: 1, end: 2, doc: 'PRE: x. POST: y.', checks: 2 }, { file: 'b.py', name: '_h', line: 1, start: 1, end: 2, doc: null, checks: 0 }], new Map([['a.py', new Set([1])], ['b.py', new Set([1])]]));
  assert.deepEqual(p.map((f) => [f.file, f.missing.length > 0]), [['a.py', false], ['b.py', true]]);
  const t = (f) => judgeTs(ts, f, 'function inner(x: number) { return x; }\n', new Set([1]), '').map((x) => x.name);
  assert.deepEqual([t('a.ts'), t('b.ts')], [['inner'], ['inner']]);
});

// omx-contract#324, owner ruling 2026-12-11: every touched function (internal too), PRE and POST both checked in the
// body, a real-time file checks only through the forms a release build compiles out.
test('#324 an internal function touched without a contract is red: static C, non-exported TS, a method, private py', () => {
  const c = judgeC(new Map([['a.c', '/** Pub. PRE: none. POST: none. */\nint pub(void);\nstatic int helper(int n) { return n; }\nint loose(void) { return 0; }\n']]), new Map([['a.c', new Set([3, 4])]]));
  assert.deepEqual(c.map((f) => [f.name, f.missing.join(',')]), [['helper', 'docstring'], ['loose', 'docstring']]);
  const t = judgeTs(ts, 'a.ts', 'function inner(x: number) { return x; }\nclass K { m(): number { return 1; } }\nconst arrow = () => 1;\n', new Set([1, 2, 3]), '');
  assert.deepEqual(t.map((f) => [f.name, f.missing.join(',')]), [['inner', 'docstring'], ['K.m', 'docstring'], ['arrow', 'docstring']]);
  const p = judgePy([{ file: 'm.py', name: '_private', line: 1, start: 1, end: 2, doc: null, checks: 0 }], new Map([['m.py', new Set([1])]]));
  assert.deepEqual(p.map((f) => [f.name, f.missing.join(',')]), [['_private', 'docstring']]);
});

test('#324 a POST stated but unchecked is red; POST: none needs no check; one neutral check never serves both', () => {
  assert.deepEqual(missingParts('/** PRE: none. POST: none. */', () => ({ pre: 0, post: 0, any: 0, plain: [] }), 'f', null), []);
  assert.deepEqual(missingParts('/** PRE: n > 0. POST: r > 0. */', () => ({ pre: 1, post: 0, any: 0, plain: [] }), 'f', null), ['checked POST']);
  assert.deepEqual(missingParts('/** PRE: n > 0. POST: r > 0. */', () => ({ pre: 0, post: 0, any: 1, plain: [] }), 'f', null), ['checked POST']);
  assert.deepEqual(missingParts('/** PRE: none. POST: r > 0. */', () => ({ pre: 0, post: 0, any: 1, plain: [] }), 'f', null), []);
  const h = '/** H. PRE: n >= 0. POST: r >= 0. */\nint h(int n);\n';
  const judged = (body) => judgeC(new Map([['h.h', h], ['h.c', `#include "h.h"\nint h(int n) { ${body} }\n`]]), new Map([['h.c', new Set([2])]]))[0].missing.join(',');
  assert.equal(judged('OMXC_PRE(n >= 0); return n;'), 'checked POST');
  assert.equal(judged('assert(n >= 0); return n;'), 'checked POST');
  assert.equal(judged('OMXC_PRE(n >= 0); int r = n; OMXC_POST(r >= 0); return r;'), '');
  assert.equal(judged('OMXC_POST(n >= 0); return n;'), 'checked PRE');
  const tsPost = (body) => judgeTs(ts, 'a.ts', `/** F. PRE: x > 0. POST: r > 0. */\nfunction f(x: number) { ${body} }\n`, new Set([2]), '')[0].missing.join(',');
  assert.equal(tsPost('if (x <= 0) throw new Error(); return x;'), 'checked POST');
  assert.equal(tsPost('if (x <= 0) throw new Error(); const r = x; assert.ok(r > 0); return r;'), '');
  const py = (checks) => judgePy([{ file: 'm.py', name: 'f', line: 1, start: 1, end: 3, doc: 'PRE: x. POST: y.', checks }], new Map([['m.py', new Set([1])]]))[0].missing.join(',');
  assert.equal(py(1), 'checked POST');
  assert.equal(py(2), '');
});

test('#324 a real-time file checking with a plain assert or OMXC_PRE, not the RT forms, is red', () => {
  const h = '/* omx-contract: real-time */\n/** K. PRE: n >= 0. POST: r >= 0. */\nint k(int n);\n';
  const judged = (body, mark = true) => judgeC(new Map([['k.h', h], ['k.c', `${mark ? '/* omx-contract: real-time */\n' : '\n'}#include "k.h"\nint k(int n) { ${body} }\n`]]), new Map([['k.c', new Set([3])]]))[0].missing.join(',');
  assert.equal(judged('assert(n >= 0); OMXC_POST(n >= 0); return n;'), 'checked PRE,checked POST,real-time check (assert),real-time check (OMXC_POST)');
  assert.equal(judged('OMXC_RT_PRE(n >= 0); OMXC_RT_POST(n >= 0); return n;'), '');
  assert.equal(judged('OMX_PRE(n >= 0); OMX_POST(n >= 0); return n;'), '');
  assert.equal(judged('assert(n >= 0); OMXC_POST(n >= 0); return n;', false), '', 'off the real-time path the plain forms are the checks');
  // the mark is a comment alone on its line: a header that only mentions it in prose is not on the real-time path
  const prose = judgeC(new Map([['p.c', '/* A file marked omx-contract: real-time checks through OMXC_RT_. */\n/** P. PRE: n >= 0. POST: none. */\nint p(int n) { assert(n >= 0); return n; }\n']]), new Map([['p.c', new Set([3])]]));
  assert.equal(prose[0].missing.join(','), '');
  assert.ok(RT_MARK.test('// SPDX\n// omx-contract: real-time\n') && RT_MARK.test('x\n  /* omx-contract: real-time */\n'));
});

test('#324 a generated file stays out (its first lines say GENERATED or do not edit)', () => {
  assert.ok(isGenerated('/* SPDX */\n/*\n * GENERATED: DO NOT EDIT BY HAND.\n */\n'));
  assert.ok(isGenerated('// @generated by x\n') && isGenerated('/* rendered, do not edit. */\n'));
  assert.ok(!isGenerated('/** the generated headers are read here */\nint f(void);\n'));
});
