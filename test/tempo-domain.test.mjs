// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// TEMPO_CLOCK is the one item of the `tempo` domain (contract.d/tempo/tempo.json, owner omx-contract): the console BPM
// clock's travel, its tap reset and how a MIDI clock's estimate is published, which the console's tap-tempo module wrote
// as literals. Every render of a read that holds the
// domain carries the sheet (docs/render.md): no flag names it. Four arms:
//  (a) golden: the domain holds the six values (the travel, its come-up default, the tap reset and the MIDI-clock pair), a sheet owned by omx-contract, each value with its doc;
//  (b) the data render carries them (TREE_DOMAINS): the TS TEMPO_CLOCK sheet, the resolved JSON item and the C defines;
//  (c) the install: `make install` puts the domain at <contractdir>/tempo/tempo.json, `make install-cli` beside the
//      command, and a plain TS render of the installed directory carries the sheet;
//  (d) perturbation: a copy of the domain that says bpmMax 240 renders a TS sheet that says 240.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TREE_DOMAINS } from '../lib/data.mjs';
import { ROOT } from './helpers.mjs';

/** The five values the console's tap-tempo module held as literals; the oracle this test holds the domain to. */
const GOLDEN = { bpmMin: 30, bpmMax: 300, bpmDefault: 120, tapResetMs: 2000, midiClockHysteresisBpm: 0.5, midiClockBpmStep: 0.1 };
const DOMAIN = join(ROOT, 'contract.d/tempo');
const item = (path = join(DOMAIN, 'tempo.json')) => JSON.parse(readFileSync(path, 'utf8')).components.schemas.TEMPO_CLOCK;
const CLI = join(ROOT, 'bin/omx-contract.mjs');
/** The TEMPO_CLOCK sheet a TS render's module exports. */
const tsSheet = (js) => {
  const m = js.match(/export const TEMPO_CLOCK = (\{[^}]*\});/);
  assert.ok(m, 'the TS render exports TEMPO_CLOCK');
  return JSON.parse(m[1]);
};
/** Render `target` of `input` (the CLI's input arguments) into a scratch dir; the module's text. */
const render = (target, input) => {
  const out = mkdtempSync(join(tmpdir(), 'tempo-domain-render-'));
  try {
    execFileSync('node', [CLI, 'render', '--target', target, ...input, '--out', out], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    const file = target === 'ts' ? 'omx-contract.js' : 'omx-contract.json';
    return readFileSync(join(out, file), 'utf8');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
};

test('(a) the tempo domain holds the six values, a sheet owned by omx-contract, each documented', () => {
  const doc = JSON.parse(readFileSync(join(DOMAIN, 'tempo.json'), 'utf8'));
  assert.equal(doc.$id, 'https://openmixer.org/contract/tempo');
  assert.equal(doc.info['x-owner'], 'omx-contract');
  assert.deepEqual(Object.keys(doc.components.schemas), ['TEMPO_CLOCK']);
  assert.equal(item()['x-kind'], 'sheet');
  assert.deepEqual(item()['x-value'], GOLDEN);
  assert.deepEqual(Object.keys(item()['x-docs']), Object.keys(GOLDEN), 'every value has its doc');
  assert.ok(GOLDEN.bpmMin < GOLDEN.bpmMax, 'the travel is a travel');
  assert.ok(GOLDEN.bpmMin <= GOLDEN.bpmDefault && GOLDEN.bpmDefault <= GOLDEN.bpmMax, 'the come-up tempo is on the travel');
});

test('(b) the data render carries the sheet: the committed TS TEMPO_CLOCK, the resolved JSON item and the C defines', () => {
  assert.ok(TREE_DOMAINS.includes('tempo'), 'the data read takes the tempo domain beside data/');
  assert.deepEqual(tsSheet(readFileSync(join(ROOT, 'test/golden/ts/omx-contract.js'), 'utf8')), GOLDEN);
  assert.deepEqual(JSON.parse(readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8')).items.TEMPO_CLOCK.value, GOLDEN);
  const h = readFileSync(join(ROOT, 'include/omx-contract/numbers.h'), 'utf8');
  assert.match(h, /#define OMX_TEMPO_CLOCK_BPM_MIN 30\n/);
  assert.match(h, /#define OMX_TEMPO_CLOCK_BPM_MAX 300\n/);
});

test('(c) make install puts the domain at <contractdir>/tempo/tempo.json, beside the command, and the installed read renders it', () => {
  const dest = mkdtempSync(join(tmpdir(), 'tempo-domain-install-'));
  try {
    execFileSync('make', ['-s', 'install', 'install-cli', `DESTDIR=${dest}`, 'PREFIX=/usr'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    const cdir = join(dest, 'usr/share/omx-contract/contract.d');
    const installed = join(cdir, 'tempo/tempo.json');
    assert.ok(existsSync(installed), installed);
    assert.deepEqual(item(installed)['x-value'], GOLDEN);
    assert.equal(JSON.parse(readFileSync(installed, 'utf8')).info['x-owner'], 'omx-contract');
    const cli = execFileSync('find', [dest, '-path', '*/contract.d/tempo/tempo.json', '-not', '-path', '*/share/omx-contract/contract.d/*'], { encoding: 'utf8' }).trim();
    assert.ok(cli, 'install-cli installs the domain beside the command');
    assert.deepEqual(tsSheet(render('ts', ['--contract-dir', cdir])), GOLDEN, 'a consumer\'s TS render of the installed directory carries the sheet');
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});

test('(d) perturbation: a domain whose bpmMax is 240 renders a TS sheet that says 240', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tempo-domain-'));
  try {
    for (const d of ['data', 'contract.d', 'schema']) cpSync(join(ROOT, d), join(dir, d), { recursive: true });
    const file = join(dir, 'contract.d/tempo/tempo.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    doc.components.schemas.TEMPO_CLOCK['x-value'].bpmMax = 240;
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    assert.deepEqual(tsSheet(render('ts', ['--data', join(dir, 'data')])), { ...GOLDEN, bpmMax: 240 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
