// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// LAW_KINDS is the one item of the `law` domain (contract.d/law/law.json, owner omx-contract): the closed law vocabulary
// a DSP stage's postconditions are classified under, moved here from the console's core, the one source. omx-contract
// holds the vocabulary and no law list: a stage's list is its stage file's, a plugin's its decl file's. Four arms:
//  (a) golden: the domain holds the ten words the operator ruled on 2026-09-17, in their order, x-code its place;
//  (b) the committed renders carry them: the TS set (a tuple, the shape the console's LawKind is typed from), the C enum
//      with its count, the resolved JSON; and the data read takes the domain beside data/ (lib/data.mjs TREE_DOMAINS);
//  (c) the install: `make install` puts the domain at <contractdir>/law/law.json and `make install-cli` beside the command;
//  (d) perturbation: a copy of the tool whose domain lacks `tail-decays` renders a TS set and a C enum without it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TREE_DOMAINS } from '../lib/data.mjs';
import { ROOT } from './helpers.mjs';

/** The ten words of the law vocabulary, as ruled (2026-09-17); the oracle this test holds the domain to. */
const GOLDEN = [
  'no-gain-added', 'output-le-input-plus', 'unity-at-default', 'delayed-copy', 'bypass-identity',
  'tail-decays', 'constant-power-pan', 'linear-sum', 'finite', 'no-denormal-state',
];
const DOMAIN = join(ROOT, 'contract.d/law/law.json');
const item = (path = DOMAIN) => JSON.parse(readFileSync(path, 'utf8')).components.schemas.LAW_KINDS;
const enumName = (w) => `OMX_LAW_KINDS_${w.replace(/-/g, '_').toUpperCase()}`;

test('(a) the law domain holds the ten ruled words, in order, each x-code its place, a set owned by omx-contract', () => {
  const doc = JSON.parse(readFileSync(DOMAIN, 'utf8'));
  assert.equal(doc.$id, 'https://openmixer.org/contract/law');
  assert.equal(doc.info['x-owner'], 'omx-contract');
  assert.deepEqual(Object.keys(doc.components.schemas), ['LAW_KINDS'], 'the domain holds the vocabulary and no law list');
  const words = item().oneOf;
  assert.deepEqual(words.map((w) => w.const), GOLDEN);
  words.forEach((w, i) => { assert.equal(w['x-code'], i, w.const); assert.equal(w.title, w.const); });
  assert.equal(item()['x-kind'], 'set');
});

test('(b) the committed renders carry the words: the TS tuple, the C enum and its count, the resolved JSON', () => {
  assert.ok(TREE_DOMAINS.includes('law'), 'the data read takes the law domain beside data/');
  const dts = readFileSync(join(ROOT, 'test/golden/ts/omx-contract.d.ts'), 'utf8');
  assert.match(dts, new RegExp(`export declare const LAW_KINDS: readonly \\[${GOLDEN.map((w) => `"${w}"`).join(', ')}\\];`));
  const js = readFileSync(join(ROOT, 'test/golden/ts/omx-contract.js'), 'utf8');
  const tuple = js.match(/export const LAW_KINDS = (\[[^\]]*\]);/);
  assert.ok(tuple, 'the TS render exports LAW_KINDS');
  assert.deepEqual(JSON.parse(tuple[1]), GOLDEN);
  const h = readFileSync(join(ROOT, 'include/omxcontract/omx_contract.h'), 'utf8');
  GOLDEN.forEach((w, i) => assert.match(h, new RegExp(`\\b${enumName(w)} = ${i},`), w));
  assert.match(h, new RegExp(`#define OMX_LAW_KINDS_COUNT ${GOLDEN.length}u`));
  const resolved = JSON.parse(readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8'));
  assert.ok(JSON.stringify(resolved).includes('"LAW_KINDS"'), 'the resolved JSON carries LAW_KINDS');
});

test('(c) make install puts the domain at <contractdir>/law/law.json, make install-cli beside the command', () => {
  const dest = mkdtempSync(join(tmpdir(), 'law-domain-install-'));
  try {
    execFileSync('make', ['-s', 'install', 'install-cli', `DESTDIR=${dest}`, 'PREFIX=/usr'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    const installed = join(dest, 'usr/share/omx-contract/contract.d/law/law.json');
    assert.ok(existsSync(installed), installed);
    assert.deepEqual(item(installed).oneOf.map((w) => w.const), GOLDEN);
    const manifest = JSON.parse(readFileSync(join(dest, 'usr/share/omx-contract/contract.d/law/MANIFEST.json'), 'utf8'));
    assert.equal(manifest.owner, 'omx-contract');
    const cli = execFileSync('find', [dest, '-path', '*/contract.d/law/law.json', '-not', '-path', '*/share/omx-contract/contract.d/*'], { encoding: 'utf8' }).trim();
    assert.ok(cli, 'install-cli installs the domain beside the command');
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});

test('(d) perturbation: a domain without tail-decays renders a TS set and a C enum without it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'law-domain-'));
  try {
    for (const d of ['bin', 'lib', 'render', 'tools', 'schema', 'data', 'contract.d', 'include', 'catalogs', 'share', 'shapes', 'package.json']) cpSync(join(ROOT, d), join(dir, d), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    const file = join(dir, 'contract.d/law/law.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const words = doc.components.schemas.LAW_KINDS.oneOf.filter((w) => w.const !== 'tail-decays');
    words.forEach((w, i) => { w['x-code'] = i; });
    doc.components.schemas.LAW_KINDS.oneOf = words;
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    const out = join(dir, 'out');
    for (const target of ['ts', 'c']) execFileSync('node', [join(dir, 'bin/omx-contract.mjs'), 'render', '--target', target, '--out', join(out, target), '--data', join(dir, 'data')], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    const js = readFileSync(join(out, 'ts/omx-contract.js'), 'utf8');
    assert.deepEqual(JSON.parse(js.match(/export const LAW_KINDS = (\[[^\]]*\]);/)[1]), GOLDEN.filter((w) => w !== 'tail-decays'));
    const h = readFileSync(join(out, 'c/omx_contract.h'), 'utf8');
    assert.doesNotMatch(h, /OMX_LAW_KINDS_TAIL_DECAYS/);
    assert.match(h, /#define OMX_LAW_KINDS_COUNT 9u/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
