// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The one contract ratchet (tools/contract-ratchet.mjs, installed as omx-contract-ratchet) and the one checked-condition
// header (include/omx-contract/check.h) every OpenMixer repository consumes: the judges over planted sources, the
// command over scratch repositories, the header's three behaviours compiled and run. Each judge's self-test also runs
// over a copy of the tool with its detector words sabotaged and must go red there (R-006).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  PRE_WORD, POST_WORD, RT_MARK, changedLines, judgeOf, NOT_JUDGED, parseExcept, toolVersion, isGenerated, judgeTs, judgeC, judgePy, missingParts, blankC, cFunctions, cDocAbove, cStructs, carriesState, judgeStructs, languageOf, leftOut, vueScripts, run, selfTest, ownModules, codeC, cConstants, cCheckCalls, unknownKinds, CONSTANT_NAME,
  C_CHECK, cAtomicFields, cOneWriters, cAtomicReads,
} from '../tools/contract-ratchet.mjs';
import { TEXT_FORMS } from '../lib/text-form.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TOOL = join(ROOT, 'tools', 'contract-ratchet.mjs');
const ts = createRequire(import.meta.url)('typescript');

/** The extension of a Vue single-file component: file names are built from it. */
const VUE = 'vue';
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;

test('the self-test holds for every judge, and each sabotaged copy fails it', async () => {
  const r = spawnSync(process.execPath, [TOOL, '--self-test'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('each sabotaged arm (the detector words, the internal scope, the checked POST, the real-time mark, the thread rule, the invariant of a struct, the constant condition, the name of a constant, the syntax error, the branches of an #if, what no judge reads, the whole tree) fails them'), r.stdout);
  assert.ok(r.stdout.startsWith(`contract-ratchet ${VERSION} --self-test: `), r.stdout);
  // selfTest is also callable in process
  const log = console.log; console.log = () => {};
  try { assert.equal(await selfTest(), 0); } finally { console.log = log; }
});

/** An installed copy of the tool: its folder, the lib modules it reads and package.json (at `version`), with no typescript beside it. PRE: none. POST: `body`'s answer, the copy removed. */
const installed = (version, body) => {
  const install = mkdtempSync(join(tmpdir(), 'contract-ratchet-install-'));
  try {
    for (const d of ['tools', 'lib']) mkdirSync(join(install, d));
    const tool = join(install, 'tools', 'contract-ratchet.mjs');
    copyFileSync(TOOL, tool);
    for (const f of ownModules()) copyFileSync(join(ROOT, 'lib', f), join(install, 'lib', f));
    writeFileSync(join(install, 'package.json'), JSON.stringify({ type: 'module', version }));
    const env = { ...process.env };
    delete env.NODE_PATH;
    return body((args, cwd) => spawnSync(process.execPath, [tool, ...args], { cwd, env, encoding: 'utf8' }), install);
  } finally { rmSync(install, { recursive: true, force: true }); }
};

test('the self-test can use the calling checkout’s TypeScript', () => installed('1.2.3', (go) => {
  const r = go(['--self-test'], ROOT);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^contract-ratchet 1\.2\.3 --self-test: /);
}));

/** A scratch repository holding `files` as its base commit, then `next` on top, not committed. PRE: none. POST: `body`'s answer, the repository removed. */
const scratch = (files, next, body) => {
  const dir = mkdtempSync(join(tmpdir(), 'omx-ratchet-scratch-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } });
  const put = (m) => { for (const [p, text] of Object.entries(m)) { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), text); } };
  try {
    git('init', '-q');
    put(files); git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'base');
    put(next);
    return body(dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};
const BARE = { 'README': 'x\n' };
const cli = (...a) => spawnSync(process.execPath, [TOOL, ...a], { encoding: 'utf8' });

test('the whole tree is judged: a planted function in a .mjs, a tools/*.c and a clients/typescript file is refused, each named', () => {
  const plants = { 'tools/gen.mjs': 'function plantMjs() { return 1; }\n', 'tools/probe.c': 'static int plant_c(void) { return 1; }\n',
    'clients/typescript/client.ts': '/** Reads. PRE: n > 0. POST: r > 0. */\nfunction plantTs(n: number) { return n; }\n' };
  scratch(BARE, plants, (dir) => {
    const r = cli(dir, '--base', 'HEAD');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('CONTRACT')).sort(), [
      'CONTRACT clients/typescript/client.ts:2 plantTs: missing checked PRE, checked POST',
      'CONTRACT tools/gen.mjs:1 plantMjs: missing docstring',
      'CONTRACT tools/probe.c:1 plant_c: missing docstring']);
    assert.match(r.stdout, new RegExp(`^contract-ratchet ${VERSION.replace(/\./g, '\\.')} \\.: 3 of 3 touched function\\(s\\) \\(ts 2, c 1, py 0\\) lack their contract`, 'm'));
  });
});

test('--except leaves a path out with its reason printed; without a reason, or naming no file, it is refused', () => {
  scratch({ 'copied/x.c': '\n' }, { 'copied/x.c': 'int x(void) { return 1; }\n' }, (dir) => {
    const ok = cli(dir, '--base', 'HEAD', '--except', 'copied/: upstream wrote it');
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /: not judged: copied: upstream wrote it$/m);
    const none = cli(dir, '--base', 'HEAD', '--except', 'copied');
    assert.equal(none.status, 64);
    assert.match(none.stderr, /the reason is not optional/);
    const gone = cli(dir, '--base', 'HEAD', '--except', 'gone: it was copied');
    assert.equal(gone.status, 2);
    assert.match(gone.stdout, /NOT MEASURED: --except gone names no file/);
  });
  assert.deepEqual(parseExcept('a/b/: why: because'), { path: 'a/b', reason: 'why: because' });
  assert.equal(parseExcept(undefined), null);
  assert.equal(toolVersion(), VERSION);
});

test('a typed folder or language list is refused, never read as a narrower run', () => {
  for (const old of [['c', '.', '--src', 'src'], ['ts', '.'], ['--self-test', 'c'], ['.', '--src', 'src']]) {
    const r = cli(...old);
    assert.equal(r.status, 64, old.join(' '));
    assert.match(r.stderr, new RegExp(`^omx-contract-ratchet ${VERSION.replace(/\./g, '\\.')}: .*\nusage: `), 'the refusal names the version');
  }
});

test('a changed .mjs with no typescript to read it is NOT MEASURED (2); a C change alone needs none', () => installed('1.2.3', (go) => {
  scratch(BARE, { 'a.c': '\n' }, (dir) => assert.equal(go([dir, '--base', 'HEAD'], dir).status, 0));
  scratch(BARE, { 'a.mjs': '\n' }, (dir) => {
    const r = go([dir, '--base', 'HEAD'], dir);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stdout, /^contract-ratchet 1\.2\.3 .*: NOT MEASURED: typescript, which reads a\.mjs /);
  });
}));

test('changedLines reads the new side of a zero-context diff', () => {
  const m = changedLines('+++ b/a.c\n@@ -1,0 +3,2 @@\n+x\n+y\n@@ -9 +12,0 @@\n+++ /dev/null\n@@ -1 +0,0 @@\n');
  assert.deepEqual([...m.get('a.c')], [3, 4, 12]);
  assert.equal(m.size, 1);
  assert.throws(() => changedLines(null), /a string/);
});

test('judgeOf reads a source wherever it is, and one list leaves tests, fixtures, vendored and build trees out for every language', () => {
  for (const [f, lang] of [['src/a.ts', 'ts'], ['tools/x.mjs', 'ts'], ['clients/typescript/a.mts', 'ts'], ['a.cjs', 'ts'], ['tools/rt/a.c', 'c'], ['include/x/a.h', 'c'], ['share/a.py', 'py'],
    ['test-support/a.ts', 'ts'], ['src/bench.ts', 'ts'], ['src/a.d.ts', null], ['a.sh', null], ['a.cc', null]]) assert.equal(judgeOf(f), lang, f);
  for (const d of ['test', 'tests', 'fixtures', '__fixtures__', 'fuzz', 'bench', 'examples', 'vendor', 'node_modules', 'build', 'dist']) {
    for (const f of ['a.ts', 'a.mjs', 'a.c', 'a.py']) for (const at of [`${d}/${f}`, `x/${d}/${f}`]) assert.ok(NOT_JUDGED.test(at) && judgeOf(at) === null, at);
  }
  for (const f of ['src/a.test.ts', 'src/a.test.c', 'src/a.spec.mjs', 'src/a.fake.ts', 'tools/test_a.py', 'tools/a_test.py']) assert.equal(judgeOf(f), null, f);
  assert.throws(() => judgeOf(null), /a path/);
});

test('languageOf reads the extension, or the first line of a file without one', () => {
  for (const [f, head, want] of [['a.ts', '', 'ts'], ['a.d.ts', '', null], [`a.${VUE}`, '', 'ts'], ['a.cc', '', 'C++'], ['a.sh', '', 'shell'], ['a.json', '', null], ['bin/x', '#!/usr/bin/env python3', 'py'],
    ['bin/x', '#!/usr/bin/env -S node --no-warnings', 'ts'], ['bin/x', '#!/bin/sh', 'shell'], ['bin/x', '#!/usr/bin/make -f', null], ['LICENSE', 'GNU', null], ['.eslintrc', '', null]]) assert.equal(languageOf(f, head), want, `${f} ${head}`);
  assert.throws(() => languageOf(undefined), TypeError);
});

test('leftOut counts what the one list leaves out, by folder', () => {
  assert.deepEqual([...leftOut(['src/a.c', 'test/a.c', 'src/a.test.ts', 'native/fixtures/x/a.c', 'native/fixtures/b.c', 'bench/b.c'])], [['test files', 2], ['native/fixtures', 2], ['bench', 1]]);
  assert.throws(() => leftOut([1]), TypeError);
});

test('vueScripts keeps the scripts, their lines and offsets, and nothing else', () => {
  const v = '<template>{{ f() }}</template>\n<!-- <script>const a = 1;</script> -->\n<script lang="ts">\nlet b = 1;\n</script>\n<script setup>\nlet c = 2;\n</script>\n';
  const out = vueScripts(v);
  assert.equal(out.length, v.length); assert.deepEqual(out.split('\n').map((l) => l.trim()), ['', '', '', 'let b = 1;', '', '', 'let c = 2;', '', '']);
  const plant = (script) => judgeTs(ts, `A.${VUE}`, `<template/>\n<script setup lang="ts">\n${script}\n</script>\n`, new Set([3]), '');
  assert.deepEqual(plant('function f(n: number) { return n; }').map((f) => [f.name, f.line, f.missing]), [['f', 3, ['docstring']]]);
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

test('cStructs lists each named struct at file scope once, its attributes and its typedef name read', () => {
  const text = 'extern "C" {\nstruct a { struct { int x; } in; int y; };\ntypedef struct __attribute__((aligned(16))) tag { int v; } name_t;\ntypedef struct { int v; } only_t;\nvoid f(void) { struct local { int z; } l; }\nstatic const struct a one = { { 1 }, 2 };\n}\n';
  assert.deepEqual(cStructs(text).map((s) => s.names), [['a'], ['tag', 'name_t'], ['only_t']]);
  const long = 'struct a_word_that_never_ends_in_a_brace '.repeat(2000);
  const t0 = Date.now(); cStructs(long); assert.ok(Date.now() - t0 < 5000, 'the scan is linear');
});

test('carriesState: a field read and then written is state; one filled first, or only read, is not', () => {
  const yes = ['p->n++;', '--p->n;', 'p->n += 2;', 'if (p->open) p->open = 0;', 'p->at = (p->at + 1) % p->size;', 'p->w[1] = p->w[0];', 'atomic_fetch_add(&p->n, 1);', 'x = atomic_load(&p->n); atomic_store(&p->n, x + 1);'];
  const no = ['p->n = 0; p->n++;', 'return p->n;', 'q->n++;', '*p = zero; p->n++;', 'memset(p, 0, sizeof *p); p->n++;', 'snprintf(p->name, sizeof p->name, "x"); p->name[0] = 1;', 'x->p->n++;', 'p->other->n = p->other->n + 1;', 'if (p->n == 1) return;'];
  for (const b of yes) assert.equal(carriesState(b, 'p'), true, b);
  for (const b of no) assert.equal(carriesState(b, 'p'), false, b);
});

test('judgeStructs: a struct that keeps state needs its @invariant line and its check; a message does not', () => {
  const judged = (doc, check, mark = '') => {
    const files = new Map([['r.h', `${mark}/** ${doc} */\nstruct r { int at, size; };\n`], ['r.c', `${mark}static void r_check(const struct r *r) { ${check}; }\nvoid r_step(struct r *r) { r->at++; r_check(r); }\n`]]);
    return judgeStructs(files, new Map([['r.h', new Set([1, 2, 3, 4])]])).flatMap((f) => [f.name, ...f.missing]);
  };
  const line = '@invariant `in-range`: at stays below size.';
  assert.deepEqual(judged('@invariant at stays below size.', 'OMXC_INVARIANT(r->at < r->size)'), ['struct r', 'invariant'], 'an invariant with no name is no invariant-line (docs/grammar.md)');
  assert.deepEqual(judged('A ring.', '(void)r'), ['struct r', 'invariant', 'checked invariant']);
  assert.deepEqual(judged(line, '(void)r'), ['struct r', 'checked invariant']);
  assert.deepEqual(judged('A ring.', 'OMXC_INVARIANT(r->at < r->size)'), ['struct r', 'invariant']);
  assert.deepEqual(judged(line, 'OMXC_INVARIANT(r->at < r->size)'), ['struct r']);
  assert.deepEqual(judged(line, 'OMXC_PRE(r->at < r->size)'), ['struct r', 'checked invariant'], 'a PRE is no invariant');
  const rt = '/* omx-contract: real-time */\n';
  assert.deepEqual(judged(line, 'OMXC_INVARIANT(r->at < r->size)', rt), ['struct r', 'checked invariant'], 'the audio thread never pays');
  assert.deepEqual(judged(line, 'OMXC_RT_INVARIANT(r->at < r->size)', rt), ['struct r']);
  const message = new Map([['m.h', 'struct m { int n; };\n'], ['m.c', 'void m_fill(struct m *m) { m->n = 0; m->n++; }\nint m_n(const struct m *m) { return m->n; }\n']]);
  assert.deepEqual(judgeStructs(message, new Map([['m.h', new Set([1])]])), []);
});

test('a touched struct that keeps state without its line is refused by the command, and an untouched one is not', () => {
  const user = 'struct ring { int at, size; };\nstruct old { int n; };\n/** S. PRE: none. POST: none. */\nstatic void s(struct ring *r) { r->at++; }\n/** O. PRE: none. POST: none. */\nstatic void o(struct old *r) { r->n++; }\n';
  scratch({ 'ring.c': user }, { 'ring.c': user.replace('at, size', 'at, len') }, (dir) => {
    const r = cli(dir, '--base', 'HEAD');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^CONTRACT ring\.c:1 struct ring: missing invariant, checked invariant$/m);
    assert.match(r.stdout, /1 struct\(s\) that keep state touched, 1 without a checked invariant/);
    assert.ok(!r.stdout.includes('struct old'), r.stdout);
  });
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
    let rc; try { rc = run(dir, { base: 'no-such-ref' }); } finally { console.log = log; }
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

test('omx-contract/check.h: a struct whose invariant is broken aborts at its check, and an unbroken one runs', () => {
  const ring = (wrap, form = 'OMXC_INVARIANT') => `struct ring { unsigned at, size; };\nstatic void ring_check(const struct ring *r) { (void)r; ${form}(r->at < r->size); }\nstatic void ring_step(struct ring *r) { r->at++; ${wrap} ring_check(r); }\n`;
  const prog = (r) => PROG('struct ring r = { 0, 4 }; for (int i = 0; i < 9; i++) ring_step(&r);').replace('int main', `${r}int main`);
  const good = 'if (r->at == r->size) r->at = 0;'; const broken = 'if (r->at > r->size) r->at = 0;';
  assert.equal(runC(prog(ring(good)), ['-DNDEBUG']).status, 0);
  const r = runC(prog(ring(broken)), ['-DNDEBUG']);
  assert.equal(r.signal, 'SIGABRT', r.stderr);
  assert.match(r.stderr, /contract: INVARIANT failed: r->at < r->size \(.* ring_check\)/);
  assert.equal(runC(prog(ring(broken, 'OMXC_RT_INVARIANT')), ['-DNDEBUG', '-O2']).status, 0, 'nothing in a release build');
  assert.equal(runC(prog(ring(broken, 'OMXC_RT_INVARIANT')), []).signal, 'SIGABRT');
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

test('#324 a generated file stays out: a line of its head begins with a banner; the words inside a sentence are none', () => {
  for (const yes of ['/* SPDX */\n/*\n * GENERATED: DO NOT EDIT BY HAND.\n */\n', '// @generated by x\n', '# GENERATED by x.py from y, do not edit.\n', '/**\n * seeds.h — GENERATED from the console.\n */\n',
    '// Code generated by protoc. DO NOT EDIT.\n', '<!-- GENERATED by x -->\n', '{\n  "description": "GENERATED by x from data/"\n}\n']) assert.ok(isGenerated(yes), yes);
  for (const no of ['/** the generated headers are read here */\nint f(void);\n', '/* rendered, do not edit. */\n', '/** The header menus, GENERATED: SETUP, PATCH. Do not edit them by hand. */\n', '// its text is generated from the headers\n',
    'const GENERATED = 1;\n', `${'\n'.repeat(20)}// GENERATED by x\n`]) assert.ok(!isGenerated(no), no);
  assert.throws(() => isGenerated(null), TypeError);
});

/** The findings of one TS source, every line of it changed. PRE: none. POST: none: `name: missing` texts, a region as `name ~`. */
const tsAll = (source, file = 'a.ts', corpus = '') => judgeTs(ts, file, source, new Set(source.split('\n').map((_, i) => i + 1)), corpus).map((f) => (f.region ? `${f.name} ~` : `${f.name}: ${f.missing.join(',')}`));

test('judgeTs refuses a file typescript cannot parse, with the line and the reason', () => {
  for (const [file, bad] of [['a.ts', 'const a = 1;\nfunction f( { }\n'], ['a.mjs', 'const a = 1;\nfunction f() {\n'], ['a.jsx', '\nconst a = <p>;\n'], [`A.${VUE}`, '<script setup>\nlet a = ;\n</script>\n']]) {
    const got = judgeTs(ts, file, bad, new Set([1]), '');
    assert.equal(got.length, 1, file); assert.equal(got[0].name, '<module>'); assert.match(got[0].missing[0], /^parse \(.+\)$/); assert.ok(got[0].line >= 2, `${file} ${got[0].line}`);
  }
  assert.deepEqual(tsAll('const A = <p>1</p>;\n', 'a.tsx'), []); assert.deepEqual(tsAll('<script lang="tsx">\nconst A = <p>1</p>;\n</script>\n', `a.${VUE}`), []);
});

test('judgeTs reaches a default export, the members of an object literal and of a class expression, and a namespace', () => {
  assert.deepEqual(tsAll('export default () => 1;\n', 'a.ts', 'default'), ['default: docstring']);
  assert.deepEqual(tsAll('export default function () { return 1; }\n', 'a.ts', 'default'), ['default: docstring']);
  assert.deepEqual(tsAll('export default { run() {}, stop: function () {} };\n'), ['default.run: docstring', 'default.stop: docstring']);
  assert.deepEqual(tsAll('const o = { a() {}, get b() { return 1; }, c: { d: () => 1 }, e: 1, f } as const;\n'), ['o.a: docstring', 'o.b: docstring', 'o.c.d: docstring']);
  assert.deepEqual(tsAll('const K = class { m() {} };\n'), ['K.m: docstring']);
  assert.deepEqual(tsAll('namespace A.B { export function f() {} const n = 1; class C { m() {} } }\n', 'a.ts', 'A.B.f'), ['A.B.f: docstring', 'A.B.n: UPPER_SNAKE name', 'A.B.C.m: docstring']);
  assert.deepEqual(tsAll('const o = { /** D. PRE: none. POST: none. */ a() {}, /** D. PRE: n > 0. POST: none. */ b(n) { return n; },\n /** D. PRE: none. POST: none. */\n c() {} };\n'), ['o.a: ', 'o.b: checked PRE', 'o.c: ']);
});

test('judgeTs names a touched function it does not judge, once, and says nothing of one inside a judged function', () => {
  assert.deepEqual(tsAll('go(() => { xs.map((x) => x); });\nif (a) { function f() {} }\nexports.g = function () {};\n'), ['<function> ~', 'f ~', '<function> ~']);
  assert.deepEqual(tsAll('/** D. PRE: none. POST: none. */\nfunction f() { return xs.map((x) => x); }\n'), ['f: ']);
});

test('a constant condition serves nothing, in TS, C and Python', () => {
  const body = (b) => tsAll(`/** D. PRE: x. POST: none. */\nfunction f(x) { ${b} return x; }\n`)[0];
  for (const idle of ['assert(true);', 'assert.ok(1, "x");', 'assert(!0);', 'assert.equal(1, 1);', 'if (false) throw new Error(x);', 'assert((1 as number) === 1);', "assert('x is positive');"]) assert.equal(body(idle), 'f: checked PRE', idle);
  for (const real of ['assert(x);', 'assert.ok(x > 0, "x");', 'assert.equal(1, x);', 'if (x) throw new Error("x");', 'if (x) assert.fail("x");', 'return refuse("bad");', 'S.parse(x);']) assert.equal(body(real), 'f: ', real);
  const calls = (b) => cCheckCalls(blankC(b), C_CHECK).map((c) => c.constant);
  assert.deepEqual(calls('OMXC_PRE(1); assert(true); assert("n"); OMXC_POST((int)sizeof(struct a) > 0x3u); assert(!0 && NULL == 0);'), [true, true, true, true, true]);
  assert.deepEqual(calls('OMXC_PRE(n); assert(p && "p"); OMXC_POST(f(1)); RING_ASSERT(); assert(sizeof(a) > n);'), [false, false, false, false, false]);
  assert.throws(() => cCheckCalls(null, /x/), TypeError);
});

test('codeC reads one branch of each #if where the branches share a brace, and cFunctions sees what follows', () => {
  const names = (t) => cFunctions(t).map((f) => f.name);
  const after = 'int after(int n) { return n; }\n';
  assert.deepEqual(names(`int f(int n) {\n#ifdef A\n  if (n) {\n#elif B\n  if (!n) {\n#else\n  {\n#endif\n  }\n  return 1;\n}\n${after}`), ['f', 'after']);
  assert.deepEqual(names(`#ifdef A\nint f(int n) {\n#else\nint f(long n) {\n#endif\n  return 1;\n}\n${after}`), ['f', 'after']);
  assert.deepEqual(names(`#ifdef A\nint f(int n) { return n; }\n#else\nint g(int n) { return n; }\n#endif\n${after}`), ['f', 'g', 'after'], 'a function whole in a branch is read in each');
  assert.deepEqual(names(`#if 0 /* off */\nint dead(int n) { {\n#endif\n${after}`), ['after']);
  const t = '#if 0\nx {\n#else\n{\n#endif\n}\n'; assert.equal(codeC(t).length, t.length);
  assert.throws(() => codeC(1), TypeError);
});

test('judgeC refuses a file whose braces do not balance when the change is at or after the brace, and names a macro\'s body', () => {
  const t = 'static int a(void) { return 1; }\nstatic int f(void) {\n  if (1) {\n}\nstatic int g(void) { return 1; }\n';
  const at = (line) => judgeC(new Map([['a.c', t]]), new Map([['a.c', new Set([line])]])).map((f) => `${f.line} ${f.name}`);
  assert.deepEqual(at(1), ['1 a']); assert.deepEqual(at(5), ['2 f', '2 <file>']);
  const m = judgeC(new Map([['a.c', 'TEST(x) {\n  go();\n}\nstruct __attribute__((packed)) s { int n; };\nstruct s v = (struct s) { 1 };\n']]), new Map([['a.c', new Set([2, 4, 5])]]));
  assert.deepEqual(m.map((f) => [f.line, f.name, f.missing, f.region]), [[1, '<body>', [], 'the body of a macro that defines a function']]);
});

test('a constant is UPPER_SNAKE: the pattern is the item-name of the grammar, and a variable is no constant', () => {
  assert.ok(CONSTANT_NAME.source.includes(TEXT_FORMS['item-name']), 'read from the grammar, not spelled here');
  for (const [n, ok] of [['A_1', true], ['A__B', false], ['aB', false], ['A_', false]]) assert.equal(CONSTANT_NAME.test(n), ok, n);
  for (const bad of ['const maxLen = 5;', "const kicker = 'a b';", 'const n = -(60 * 1000);', 'const t = `a`;', 'export const Max_Len = 5 as const;']) assert.equal(tsAll(`${bad}\n`).length, 1, bad);
  for (const ok of ['const MAX_LEN = 5;', 'let n = 5;', 'const isOn = true;', 'const xs = [1];', 'const id = `${a}`;', 'const n = f(1);', 'const none = null;', 'const both = 1 < 2;', '{ const n = 5; }']) assert.deepEqual(tsAll(`${ok}\n`), [], ok);
  assert.deepEqual(cConstants('#define foo 3\n#define BAR "b" /* c */\n#define baz(x) 3\n#define _GNU_SOURCE 1\n#define e other\nextern const size_t count;\nextern "C" {\nconst char *const name = "n";\n}\nconst char *moves = "n";\nstatic const int t[] = { 1 };\nvoid f(void) { const int k = 1; }\nconst struct s one = { 1 };\n').map((c) => c.name), ['foo', 'BAR', 'count', 'name']);
  assert.throws(() => cConstants(1), TypeError);
});

test('the command refuses a lower-case constant the diff touches, and leaves an old one alone', () => {
  scratch({ 'a.mjs': 'const oldLimit = 1;\n', 'a.h': '#define old_limit 1\n' }, { 'a.mjs': 'const oldLimit = 1;\nconst newLimit = 1;\n', 'a.h': '#define old_limit 1\n#define new_limit 1\n', 'a.py': 'new_limit = 1\nfailed = 0\nfailed += 1\n' }, (dir) => {
    const r = cli(dir, '--base', 'HEAD'); assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.deepEqual(r.stdout.split('\n').filter((l) => l.startsWith('CONTRACT')), ['CONTRACT a.mjs:2 newLimit: missing UPPER_SNAKE name', 'CONTRACT a.h:2 new_limit: missing UPPER_SNAKE name', 'CONTRACT a.py:1 new_limit: missing UPPER_SNAKE name']);
    assert.match(r.stdout, /3 constant\(s\) touched whose name is not UPPER_SNAKE/);
  });
});

test('a directory git knows no file of is NOT MEASURED, never a pass', () => {
  scratch(BARE, {}, (dir) => {
    mkdirSync(join(dir, 'empty')); const r = cli(join(dir, 'empty'), '--base', 'HEAD');
    assert.equal(r.status, 2, r.stdout); assert.match(r.stdout, /NOT MEASURED: git knows no file there/);
  });
});

test('unknownKinds names every file, by the ending of its name', () => {
  assert.deepEqual(unknownKinds(['b.rs', 'x/a.go', 'a.rs', 'Makefile', 'a.d.ts', '.rc']), ['.d.ts: a.d.ts', '.go: x/a.go', '.rs: b.rs, a.rs', 'no ending: Makefile, .rc']);
  assert.throws(() => unknownKinds([1]), TypeError);
});

test('the thread rule: cAtomicFields and cOneWriters read the declarations, a declared one writer apart; cAtomicReads names a check that reads another thread\'s value', () => {
  const h = 'struct s {\n  _Atomic int busy;\n  atomic_bool stop;   /* omx-contract: one writer: the signal handler */\n  int plain;\n  std::atomic<int> depth;\n  /* omx-contract: one writer: */\n  _Atomic int bare;\n};\n/* _Atomic int in_a_comment; */\nstatic atomic_int g_runs;\n';
  const files = new Map([['s.h', h], ['notes.md', '_Atomic int prose;'], ['t.c', 'struct t { _Atomic int stop; };\n']]);
  assert.deepEqual([...cAtomicFields(files)].sort(), ['bare', 'busy', 'depth', 'g_runs', 'stop'], 'stop is declared once more without the mark: shared');
  assert.deepEqual([...cOneWriters(files)], []);
  files.delete('t.c');
  assert.deepEqual([...cAtomicFields(files)].sort(), ['bare', 'busy', 'depth', 'g_runs']);
  assert.deepEqual([...cOneWriters(files)], ['stop']);
  assert.throws(() => cAtomicFields([]), /files is a map/);
  const c = 'int f(struct s *p) {\n  int v = atomic_load(&p->busy);\n  OMXC_PRE(p != 0);\n  OMXC_POST(!atomic_load(&p->busy));\n  OMXC_POST(p->depth == 0);\n  OMXC_POST(v == 0);\n  OMXC_POST(!atomic_load(&p->stop));\n  OMXC_POST(p->stop == 0);\n  /* omx-contract: atomic read: the stage thread is joined above */\n  OMXC_POST(!atomic_load(&p->busy));\n  OMXC_POST(p->plain == 0);\n  OMXC_INVARIANT(atomic_load(&p->busy) == 0); /* omx-contract: atomic read: */\n  OMXC_POST(!atomic_load(q));\n  return v;\n}\n';
  const fn = cFunctions(c)[0];
  assert.deepEqual(cAtomicReads(c, fn, C_CHECK, cAtomicFields(files), cOneWriters(files)), ['OMXC_POST', 'OMXC_POST', 'OMXC_INVARIANT', 'OMXC_POST'],
    'the shared field atomically and plainly, the bare mark, and a read that names no field; the local, the owned field both ways, the marked place and the plain field are none');
  assert.deepEqual(cAtomicReads(c, fn, C_CHECK, cAtomicFields(files)), ['OMXC_POST', 'OMXC_POST', 'OMXC_POST', 'OMXC_INVARIANT', 'OMXC_POST'], 'with no owners given, the owned field reads as shared');
  assert.throws(() => cAtomicReads(c, fn, C_CHECK, []), /two sets/);
});

test('judgeC: the thread rule is a finding of its own, and a field with one declared writer is none', () => {
  const files = new Map([
    ['g.h', '/** G. PRE: p. POST: none. */\nint g(struct s *p);\n/** K. PRE: p. POST: none. */\nint k(struct s *p);\nstruct s {\n  _Atomic int busy;\n  _Atomic int mine;   /* omx-contract: one writer: this thread */\n};\n'],
    ['g.c', '#include "g.h"\nint g(struct s *p) { OMXC_PRE(atomic_load(&p->busy) == 0); return 0; }\nint k(struct s *p) { OMXC_PRE(atomic_load(&p->mine) == 0); return 0; }\n'],
  ]);
  const got = judgeC(files, new Map([['g.c', new Set([2, 3])]]));
  assert.deepEqual(got.map((f) => [f.name, f.missing.join(',')]), [['g', "this thread's value (atomic read in OMXC_PRE)"], ['k', '']]);
});
