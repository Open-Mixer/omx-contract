// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The one contract ratchet (tools/contract-ratchet.mjs, installed as omx-contract-ratchet) and the one checked-condition
// header (include/omxcontract/omx_check.h) every OpenMixer repository consumes: the judges over planted sources, the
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
  PRE_WORD, POST_WORD, changedLines, isTsSource, isCSource, isPySource, judgeTs, judgeC, judgePy, missingParts, blankC, cFunctions, cDocAbove, run, selfTest,
} from '../tools/contract-ratchet.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = join(ROOT, 'tools', 'contract-ratchet.mjs');
const ts = createRequire(import.meta.url)('typescript');

test('the self-test holds for every judge, and its sabotaged copy fails it', async () => {
  const r = spawnSync(process.execPath, [TOOL, '--self-test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /--self-test ts c py: .* the sabotaged detector fails them/);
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
    assert.match(r.stdout, /--self-test ts: .* the sabotaged detector fails them/);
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
  assert.deepEqual(missingParts('/** PRE: x. POST: y. */', () => false, 'f', ''), ['checked PRE', 'test']);
  assert.deepEqual(missingParts('/** PRE: none. POST: y. */', () => false, 'f', null), []);
});

test('judgeTs flags a touched export without a checked PRE and leaves an untouched one alone', () => {
  const text = '/** Clamps. PRE: x is finite. POST: in range. */\nexport function f(x: number) { return x; }\nexport function g() { return 1; }\n';
  const got = judgeTs(ts, 'a.ts', text, new Set([2]), 'f g');
  assert.deepEqual(got, [{ name: 'f', line: 2, missing: ['checked PRE'] }]);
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
    ['a.c', '#include "a.h"\nint a(int n) { OMXC_PRE(n > 0); return n; }\nint b(int n) { return n; }\nint loose(void) { return 0; }\n'],
  ]);
  const got = judgeC(files, new Map([['a.c', new Set([2, 3, 4])]]));
  assert.deepEqual(got.map((f) => [f.name, f.missing.join(',')]), [['a', ''], ['b', 'docstring']]);
});

test('judgePy takes python3 ast output and refuses an unparsed file by name', () => {
  const got = judgePy([{ file: 'm.py', name: 'f', line: 1, start: 1, end: 2, doc: 'PRE: x. POST: y.', checked: false }, { file: 'n.py', error: 'bad' }], new Map([['m.py', new Set([2])]]));
  assert.deepEqual(got.map((f) => [f.name, f.missing.join(',')]), [['f', 'checked PRE'], ['<module>', 'parse (bad)']]);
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
const PROG = (body) => `#include <omxcontract/omx_check.h>\nstatic int calls;\nstatic int touch(int v) { calls++; return v; }\nint main(void) { ${body} return calls; }\n`;

test('omx_check.h: OMXC_PRE aborts with the condition named, in a release build too', () => {
  const r = runC(PROG('int n = 0; OMXC_PRE(n > 0);'), ['-DNDEBUG']);
  assert.equal(r.signal, 'SIGABRT');
  assert.match(r.stderr, /^contract: PRE failed: n > 0 \(.*t\.c:4 main\)$/m);
  const ok = runC(PROG('OMXC_POST(touch(1) == 1);'), ['-DNDEBUG']);
  assert.equal(ok.status, 1, 'a holding POST is evaluated once and passes');
});

test('omx_check.h: OMXC_RT_PRE is nothing in a release build and checked in a debug one', () => {
  const rel = runC(PROG('OMXC_RT_PRE(touch(0) == 1); OMXC_RT_POST(touch(0) == 1);'), ['-DNDEBUG', '-O2']);
  assert.equal(rel.status, 0, 'NDEBUG: the condition is never evaluated');
  const dbg = runC(PROG('OMXC_RT_PRE(touch(0) == 1);'), []);
  assert.equal(dbg.signal, 'SIGABRT');
  assert.match(dbg.stderr, /PRE failed: touch\(0\) == 1/);
});

test('omx_check.h: OMXC_CONTRACT_FAIL replaces the abort for a test that observes a violation', () => {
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
  const none = '/** x. @pre none @post one */';
  assert.deepEqual(missingParts(none, () => false, 'f', null), []);
  assert.deepEqual(missingParts('/** x. @pre n >= 0 @post n */', () => false, 'f', null), ['checked PRE']);
  assert.deepEqual(missingParts('/** x. @post n */', () => true, 'f', null), ['PRE']);
});

test('a doxygen-only C function is judged: judged missing, then whole (omx-contract#324)', () => {
  const h = '/** Halves.\n * @pre n >= 0\n * @post half\n */\nint f(int n);\n';
  const c = '#include "f.h"\nint f(int n) { return n; }\n';
  const judged = (cc) => judgeC(new Map([['f.h', h], ['f.c', cc]]), new Map([['f.h', new Set([1, 2, 3, 4, 5])], ['f.c', new Set([2])]]));
  assert.ok(judged(c).some((f) => f.name === 'f' && f.missing.includes('checked PRE')), JSON.stringify(judged(c)));
  assert.ok(judged(c.replace('{ return', '{ assert(n >= 0); return')).every((f) => f.missing.length === 0));
});
