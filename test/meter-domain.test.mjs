// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The meter words are ONE list, the `meter` domain (contract.d/meter/meter.json, owner omx-contract; operator ruling
// 2026-12-04): METER_KINDS, what a meter is (`level`, `gain-reduction`), and METER_MEASUREMENTS, what
// a meter measures, each word grouped under its kind. The list gains `rms`, `vu` and `ppm` beside the descriptor's
// `peak`, `true-peak`, `lufs-m`, `lufs-s`, `lufs-i`, `lra` and `gain-reduction`. Every other list is a render of it:
// the schema's descriptor meter enums (tools/unit-enum.mjs), the TS tuples, the C defines and the resolved JSON. A word's
// title is the lowerCamel key omx-dsp's ids spell (truePeak, lufsM, gainReduction), and its code is its place, the
// first six measurement codes omx-dsp's METER_MEASUREMENTS order. Arms:
//  (a) golden: the domain holds the ruled words, in order, each x-code its place, each title its key, each measurement
//      grouped under a METER_KINDS word;
//  (b) the committed renders carry them: the schema enums, the TS words tuples, the C defines and counts;
//  (c) a descriptor meter takes every word of its kind, and rms, vu and ppm on a dBFS level meter;
//  (d) the descriptor validator measures every word in a unit, and no word the domain lacks;
//  (e) the install: `make install` puts the domain at <contractdir>/meter/meter.json and `make install-cli` beside the command;
//  (f) sabotage: a domain without `vu` leaves the schema enum stale and unit-enum --check refuses it; a render of it
//      carries no vu.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { TREE_DOMAINS } from '../lib/data.mjs';
import { METER_MEASURED_IN } from '../lib/descriptor.mjs';
import { fileProblems } from '../lib/validate.mjs';
import { descriptorProblems } from '../lib/descriptor.mjs';
import { meterWords, renderSchema } from '../tools/unit-enum.mjs';
import { ROOT, scratchDir } from './helpers.mjs';

/** The ruled words (2026-12-04), the oracle this test holds the domain to. */
const KINDS = ['level', 'gain-reduction'];
const MEASUREMENTS = ['peak', 'true-peak', 'lufs-m', 'lufs-s', 'lufs-i', 'lra', 'gain-reduction', 'rms', 'vu', 'ppm'];
const KIND_OF = { peak: 'level', 'true-peak': 'level', 'lufs-m': 'level', 'lufs-s': 'level', 'lufs-i': 'level', lra: 'level', 'gain-reduction': 'gain-reduction', rms: 'level', vu: 'level', ppm: 'level' };
/** omx-dsp's METER_MEASUREMENTS ids at 04091593d7, its order: the codes the first six words keep. */
const DSP_ORDER = ['peak', 'truePeak', 'lufsM', 'lufsS', 'lufsI', 'lra'];

const DOMAIN = join(ROOT, 'contract.d/meter/meter.json');
const items = (path = DOMAIN) => JSON.parse(readFileSync(path, 'utf8')).components.schemas;
const camel = (w) => w.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const macro = (item, w) => `OMX_${item}_${w.replace(/-/g, '_').toUpperCase()}`;
const tsWords = (js, item) => {
  const m = js.match(new RegExp(`export const ${item}_WORDS = (\\[[^\\]]*\\]);`));
  assert.ok(m, `the TS render exports ${item}_WORDS`);
  return JSON.parse(m[1]);
};
const SCHEMA = () => JSON.parse(readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8'));
const example = (name) => JSON.parse(readFileSync(join(ROOT, 'examples/descriptors', name), 'utf8'));
const problemsOf = (doc) => fileProblems({ rel: 'descriptors/x.json', text: '', doc, installed: true }).map((p) => `${p.code ?? p.rule}:${p.message}`);

test('(a) the meter domain holds the ruled kinds and measurements, in order, each measurement under its kind', () => {
  const doc = JSON.parse(readFileSync(DOMAIN, 'utf8'));
  assert.equal(doc.$id, 'https://openmixer.org/contract/meter');
  assert.equal(doc.info['x-owner'], 'omx-contract');
  assert.deepEqual(Object.keys(doc.components.schemas), ['METER_KINDS', 'METER_MEASUREMENTS']);
  const { METER_KINDS: k, METER_MEASUREMENTS: m } = items();
  assert.equal(k['x-kind'], 'words');
  assert.equal(m['x-kind'], 'words');
  assert.deepEqual(k.oneOf.map((w) => w.const), KINDS);
  assert.deepEqual(m.oneOf.map((w) => w.const), MEASUREMENTS);
  for (const w of [...k.oneOf, ...m.oneOf]) assert.equal(w.title, camel(w.const), w.const);
  k.oneOf.forEach((w, i) => assert.equal(w['x-code'], i, w.const));
  m.oneOf.forEach((w, i) => assert.equal(w['x-code'], i, w.const));
  assert.equal(m['x-groups'], 'METER_KINDS');
  for (const w of m.oneOf) assert.equal(w['x-group'], KIND_OF[w.const], w.const);
  assert.deepEqual(m.oneOf.slice(0, DSP_ORDER.length).map((w) => w.title), DSP_ORDER, 'omx-dsp\'s codes are the first six');
});

test('(b) the committed renders carry the words: schema enums, TS tuples, C defines and counts', () => {
  assert.ok(TREE_DOMAINS.includes('meter'), 'the data read takes the meter domain beside data/');
  const meter = SCHEMA().$defs.descriptorMeter.properties;
  assert.deepEqual(meter.kind.enum, KINDS);
  assert.deepEqual(meter.measurement.enum, MEASUREMENTS);
  const js = readFileSync(join(ROOT, 'test/golden/ts/omx-contract.js'), 'utf8');
  assert.deepEqual(tsWords(js, 'METER_KINDS'), KINDS);
  assert.deepEqual(tsWords(js, 'METER_MEASUREMENTS'), MEASUREMENTS);
  const h = readFileSync(join(ROOT, 'include/omx-contract/vocabulary.h'), 'utf8');
  for (const w of KINDS) assert.match(h, new RegExp(`#define ${macro('METER_KINDS', w)} "${w}"`), w);
  for (const w of MEASUREMENTS) assert.match(h, new RegExp(`#define ${macro('METER_MEASUREMENTS', w)} "${w}"`), w);
  assert.match(h, new RegExp(`#define OMX_METER_KINDS_COUNT ${KINDS.length}u`));
  assert.match(h, new RegExp(`#define OMX_METER_MEASUREMENTS_COUNT ${MEASUREMENTS.length}u`));
  const resolved = JSON.parse(readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8')).items;
  assert.equal(resolved.METER_MEASUREMENTS?.rel, 'meter/meter.json');
});

test('(c) a descriptor meter takes every word of its kind; rms, vu and ppm on a dBFS level meter; no other spelling', () => {
  const ok = (m) => { const d = example('authored-omx-delay.json'); d.meters = [m]; return problemsOf(d); };
  const level = { id: 0, symbol: 'lvl', name: 'Level', kind: 'level', channels: 1, unit: 'dBFS', min: -60, max: 6, scale: 'linear' };
  const gr = { id: 0, symbol: 'gr', name: 'Gain reduction', kind: 'gain-reduction', channels: 1, unit: 'dB', min: -60, max: 0, scale: 'linear' };
  assert.deepEqual(ok(level), [], 'positive control: a dBFS level meter with no word');
  for (const w of ['peak', 'rms', 'vu', 'ppm']) assert.deepEqual(ok({ ...level, measurement: w }), [], w);
  assert.deepEqual(ok({ ...gr, measurement: 'gain-reduction' }), [], 'a gain reduction\'s own');
  for (const bad of ['lufs', 'truePeak', 'lufsM', 'gainReduction', 'gain_reduction', 'RMS']) {
    assert.ok(ok({ ...level, measurement: bad }).some((p) => p.includes('/meters/0/measurement')), `${bad} refused`);
  }
  for (const bad of ['gainReduction', 'gain_reduction']) assert.ok(ok({ ...gr, kind: bad }).some((p) => p.includes('/meters/0/kind')), `kind ${bad} refused`);
  // a word grouped under the other kind is refused by its group, not by a unit table alone
  assert.ok(ok({ ...gr, measurement: 'rms' }).some((p) => p.startsWith('contract.descriptor.meter:') && p.includes('rms')), 'rms on a gain-reduction meter');
});

test('(d) the validator measures every domain word in its x-unit, read from the domain, and no word the domain lacks', () => {
  // W4 (owner ruling 2026-12-21): the unit is the domain's x-unit, a PARAM_UNITS id; no table of units is kept here
  const words = items().METER_MEASUREMENTS.oneOf;
  const units = new Map(JSON.parse(readFileSync(join(ROOT, 'contract.d/param/param.json'), 'utf8')).components.schemas.PARAM_UNITS.oneOf.map((u) => [u.const, u['x-dimension']]));
  assert.deepEqual(Object.keys(METER_MEASURED_IN).sort(), [...MEASUREMENTS].sort());
  for (const w of words) {
    assert.equal(typeof w['x-unit'], 'string', `${w.const} states its x-unit`);
    assert.deepEqual(METER_MEASURED_IN[w.const], [w['x-unit']], `${w.const}: the validator reads the domain's x-unit`);
    // a level is a level or a loudness, a gain reduction a gain: what the unit measures follows the word's kind
    const dim = units.get(w['x-unit']);
    assert.ok(w['x-group'] === 'level' ? ['level', 'loudness'].includes(dim) : dim === 'gain', `${w.const} in ${w['x-unit']} (${dim}) under ${w['x-group']}`);
  }
});

test('(e) make install puts the domain at <contractdir>/meter/meter.json, make install-cli beside the command', () => {
  const dest = mkdtempSync(join(tmpdir(), 'meter-domain-install-'));
  try {
    execFileSync('make', ['-s', 'install', 'install-cli', `DESTDIR=${dest}`, 'PREFIX=/usr'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
    const installed = join(dest, 'usr/share/omx-contract/contract.d/meter/meter.json');
    assert.ok(existsSync(installed), installed);
    assert.deepEqual(items(installed).METER_MEASUREMENTS.oneOf.map((w) => w.const), MEASUREMENTS);
    const cli = execFileSync('find', [dest, '-path', '*/contract.d/meter/meter.json', '-not', '-path', '*/share/omx-contract/contract.d/*'], { encoding: 'utf8' }).trim();
    assert.ok(cli, 'install-cli installs the domain beside the command');
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});

test('(f) sabotage: a domain without vu leaves the schema stale (unit-enum --check exits 1) and renders no vu', () => {
  const dir = mkdtempSync(join(tmpdir(), 'meter-domain-'));
  try {
    for (const d of ['bin', 'lib', 'render', 'tools', 'schema', 'data', 'contract.d', 'include', 'catalogs', 'share', 'shapes', 'package.json']) cpSync(join(ROOT, d), join(dir, d), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
    const file = join(dir, 'contract.d/meter/meter.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const words = doc.components.schemas.METER_MEASUREMENTS.oneOf.filter((w) => w.const !== 'vu');
    words.forEach((w, i) => { w['x-code'] = i; });
    doc.components.schemas.METER_MEASUREMENTS.oneOf = words;
    writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
    const r = spawnSync(process.execPath, [join(dir, 'tools/unit-enum.mjs'), '--check', '--root', dir], { encoding: 'utf8' });
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /descriptorMeter/);
    const out = join(dir, 'out');
    for (const target of ['ts', 'c']) execFileSync('node', [join(dir, 'bin/omx-contract.mjs'), 'render', '--target', target, '--out', join(out, target), '--data', join(dir, 'data')], { cwd: dir, stdio: ['ignore', 'ignore', 'inherit'] });
    assert.deepEqual(tsWords(readFileSync(join(out, 'ts/omx-contract.js'), 'utf8'), 'METER_MEASUREMENTS'), MEASUREMENTS.filter((w) => w !== 'vu'));
    assert.doesNotMatch(readFileSync(join(out, 'c/omx-contract/vocabulary.h'), 'utf8'), /OMX_METER_MEASUREMENTS_VU\b/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('(g) meterWords reads the domain; renderSchema rewrites a stale descriptorMeter enum and nothing else', () => {
  assert.deepEqual(meterWords(ROOT), { kinds: KINDS, measurements: MEASUREMENTS });
  const text = readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8');
  const stale = text.replace(/("measurement": \{ "enum": )\[[^\]\n]*\]/, '$1["peak"]').replace(/("descriptorMeter": \{\n(?:[^\n]*\n)*?\s+"kind": \{ "enum": )\[[^\]\n]*\]/, '$1["level"]');
  assert.notEqual(stale, text, 'positive control: the stale copy differs');
  const $ = JSON.parse(text).$defs;
  const back = renderSchema(stale, $.unit.enum, $.descriptorUnit.anyOf[1].enum, $.meaning.enum, $.filterResponse.enum, meterWords(ROOT));
  assert.equal(back, text);
  // and descriptorProblems, the reader of the domain's kinds, names the group a word belongs to
  const p = descriptorProblems('x.json', { meters: [{ id: 0, symbol: 'gr', kind: 'gain-reduction', channels: 1, unit: 'dB', min: -60, max: 0, scale: 'linear', measurement: 'vu' }] });
  assert.ok(p.some((q) => q.message.includes('measurement vu on a gain-reduction meter: it measures a level')), JSON.stringify(p));
});
