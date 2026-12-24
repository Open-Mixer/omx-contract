// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// Plugin descriptors (docs/descriptors.md): the example files of the three origins are valid and read back to the
// values they state; the words are the closed lists the docs give; every rule the schema cannot state is refused by
// its own code, one sabotage arm per code, both by validation and by the contract-directory reader, which then
// returns nothing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { CONTRACT_CODES, ContractRefusal } from '../lib/codes.mjs';
import { CONTRACT_FORMAT, loadContractDir, sha256 } from '../lib/contract-dir.mjs';
import { entriesOf, isDescriptor, loadData, packageVersion, resolveData } from '../lib/data.mjs';
import { PARAM_SCALE_IDS } from '../lib/descriptor.mjs';
import { fileProblems } from '../lib/validate.mjs';
import { renderC } from '../render/c.mjs';
import { renderJson } from '../render/json.mjs';
import { renderTs } from '../render/ts.mjs';
import { DATA, installTreeDomains, ROOT, installOmxContract } from './helpers.mjs';

const FIXTURES = join(ROOT, 'examples/descriptors');
const SCHEMA = JSON.parse(readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8'));
const fixture = (name) => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8'));
const AUTHORED = 'authored-omx-delay';
/** The authored EQ: its edges state their filter response (#208). */
const AUTHORED_EQ = 'authored-omx-eq8';
/** A well-formed meter: a gain reduction read off a kernel readout. */
const METER = () => ({ id: 0, symbol: 'gr', name: 'Gain reduction', kind: 'gain-reduction', channels: 1, unit: 'dB', min: -60, max: 0, scale: 'linear' });
/** A full commit, as a release tag names one. */
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const BUILT = 'built-wrapped-synth';
const SCANNED_LV2 = 'scanned-lv2-compressor';
const SCANNED_CLAP = 'scanned-clap-unknown';

/** The problems of one descriptor, as validation finds them, each as `item:rule`. */
const problemsOf = (doc) => fileProblems({ rel: 'descriptors/x.json', text: '', doc, installed: true });
const codesOf = (doc) => [...new Set(problemsOf(doc).map((p) => p.code ?? p.rule))];

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-contract-desc-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
let n = 0;

/** A contract directory holding omx-contract's data/ as the install writes it and the package `pkg` holding `files`. */
function directory(files, pkg = 'omx-plugins') {
  const root = join(SCRATCH, `cd-${n++}`);
  installOmxContract(root);
  installTreeDomains(root);
  const dir = join(root, pkg);
  const listed = {};
  for (const [rel, doc] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    const text = `${JSON.stringify(doc, null, 2)}\n`;
    writeFileSync(p, text);
    listed[rel] = sha256(Buffer.from(text));
  }
  writeFileSync(join(dir, 'MANIFEST.json'), `${JSON.stringify({ package: pkg, version: '0.6.0', 'x-omx-contract': CONTRACT_FORMAT, files: listed }, null, 2)}\n`);
  return root;
}

const raised = new Set();
/** The code the read of a directory holding the valid authored fixture and `doc` refuses with; the read returns nothing. */
function readerRefusal(doc) {
  const root = directory({ 'plugins/omx-delay.json': fixture(AUTHORED), 'plugins/x.json': doc });
  let got;
  try {
    got = loadContractDir({ dir: root });
    // a fault of one file drops that file, named: the other files are read (owner ruling 2026-12-06)
    const hit = got.refusals.find((r) => r.entry === '*');
    if (hit) { raised.add(hit.rule); return hit.rule; }
  } catch (e) {
    assert.ok(e instanceof ContractRefusal, `a refusal, not ${e.message}`);
    raised.add(e.code);
    assert.equal(got, undefined, 'the read returned nothing');
    return e.code;
  }
  assert.fail('the read was not refused');
}

/** Break one copy of fixture `name` with `fn` and return the copy. */
const broken = (name, fn) => { const d = fixture(name); fn(d); return d; };

test('the five example descriptors, one per origin, one stating unknown and an EQ stating its responses, are valid', () => {
  assert.deepEqual(readdirSync(FIXTURES).sort(), [`${AUTHORED}.json`, `${AUTHORED_EQ}.json`, `${BUILT}.json`, `${SCANNED_CLAP}.json`, `${SCANNED_LV2}.json`]);
  for (const name of [AUTHORED, AUTHORED_EQ, BUILT, SCANNED_LV2, SCANNED_CLAP]) {
    const doc = fixture(name);
    assert.ok(isDescriptor(doc), name);
    assert.deepEqual(problemsOf(doc), [], name);
    assert.deepEqual(entriesOf(`descriptors/${name}.json`, doc), [], `${name}: a descriptor declares no item`);
  }
  assert.deepEqual([AUTHORED, AUTHORED_EQ, BUILT, SCANNED_LV2, SCANNED_CLAP].map((x) => fixture(x).origin), ['authored', 'authored', 'built', 'scanned', 'scanned']);
  // a scanned descriptor is marked with the scanner that wrote it, the two words omx-clap-scan --json prints as its
  // preamble; an authored or built one is its owner's build, named by integrity (plugin-hostd#506)
  for (const name of [SCANNED_LV2, SCANNED_CLAP]) assert.deepEqual(fixture(name).scan, { scanner: 'omx-clap-scan', version: '0.42.3' }, name);
  for (const name of [AUTHORED, AUTHORED_EQ, BUILT]) assert.equal(fixture(name).scan, undefined, name);
});

// The example states travels of its own: the delay kernel's values are omx-dsp's, held by its own tests.
test('the authored delay: its travels on a linear scale, a toggle, the meanings, ids and latency it states', () => {
  const d = fixture(AUTHORED);
  for (const c of d.controls.filter((x) => x.kind === 'travel')) assert.equal(c.travel.scale, 'linear', c.name);
  assert.equal(d.controls.find((c) => c.name === 'pingpong').kind, 'toggle');
  assert.deepEqual(d.controls.map((c) => c.meaning), ['delay', 'feedback', 'tone', 'wetDryRatio', 'pingpong']);
  assert.deepEqual(d.controls.map((c) => c.id), [0, 1, 2, 3, 4]);
  assert.deepEqual(d.latency, { reports: true, frames: 0 });
});

test('the built instrument: notes in, audio out, its voices, needs and the words a scan cannot state', () => {
  const d = fixture(BUILT);
  assert.deepEqual(d.plugin.features, ['instrument']);
  assert.deepEqual(d.instrument, { voices: 16, polyphonic: true });
  assert.deepEqual(d.ports.map((p) => [p.kind, p.direction]), [['note', 'in'], ['audio', 'out']]);
  assert.deepEqual(d.ports[0].dialects, ['clap', 'midi']);
  assert.deepEqual(d.needs.extensions, { required: ['clap.note-ports'], optional: ['clap.voice-info'] });
  assert.deepEqual(d.controls.map((c) => c.kind), ['travel', 'travel', 'travel', 'travel', 'choice', 'travel', 'trigger', 'travel']);
  const glide = d.controls.find((c) => c.name === 'glide');
  assert.deepEqual([glide.travel.unit, glide.travel.scale, glide.meaning], ['unknown', 'unknown', 'unknown']);
  assert.deepEqual(d.controls.find((c) => c.name === 'pulseWidth').when, { control: 'waveform', is: 'square' });
  assert.deepEqual(d.controls.filter((c) => c.hidden).map((c) => [c.name, c.readonly]), [['voicesActive', true]]);
});

test('the scanned CLAP plugin: every unit and scale unknown, its module path as the group', () => {
  const d = fixture(SCANNED_CLAP);
  const cutoff = d.controls.find((c) => c.id === 5);
  assert.deepEqual([cutoff.travel.min, cutoff.travel.max, cutoff.travel.default, cutoff.travel.unit, cutoff.travel.scale], [20, 20000, 1000, 'unknown', 'unknown']);
  assert.deepEqual(cutoff.group, ['Filter', 'Envelope']);
  const shape = d.controls.find((c) => c.id === 3);
  assert.deepEqual([shape.ids, shape.values, shape.default], [['sine', 'square', 'saw'], [0, 1, 2], 'sine']);
  assert.ok(d.controls.every((c) => c.meaning === 'unknown'));
  assert.equal(d.source.from, 'controls.clap#clap_entry');
});

test('the scanned LV2 plugin: its units, a unit with no word as unknown, a side-chain input', () => {
  const d = fixture(SCANNED_LV2);
  assert.deepEqual(d.controls.map((c) => c.travel?.unit ?? null), ['dB', 'none', 'unknown', 'dB', null, 'dB']);
  assert.deepEqual(d.ports.map((p) => [p.role, p.channels, p.layout]), [['main', 2, 'stereo'], ['sidechain', 1, 'mono'], ['main', 2, 'stereo']]);
  assert.ok(d.controls.every((c) => c.source.from.startsWith('compressor.lv2/compressor.ttl#')));
});

test('the words are the closed lists of docs/descriptors.md', () => {
  const $ = SCHEMA.$defs;
  // the descriptor units of PARAM_UNITS (the param domain, docs/units.md), then unknown; every unit a descriptor took before still taken, but x, removed for coef (omx-contract#167)
  assert.deepEqual($.descriptorUnit.anyOf, [{ $ref: '#/$defs/unit' }, { $comment: 'words of PARAM_UNITS, group descriptor, and unknown', enum: ['dBTP', 'dBu', 'LU', 'kHz', 'MHz', 'bpm', 'bar', 'beat', 'm', 'cm', 'mm', 'km', 'inch', 'mile', 'deg', 'midiNote', 'ratio', 'us', 'bytes', 'nsPerSample', 'plainCount', 'flag', 'unknown'] }]);
  for (const u of ['frames', 'bpm', 'midiNote', 'LUFS', 'deg', 'ratio', 'dBTP', 'LU', 'unknown']) assert.ok([...$.unit.enum, ...$.descriptorUnit.anyOf[1].enum].includes(u), `${u} is still a descriptor's unit`);
  for (const u of ['bpm', 'midiNote', 'deg', 'ratio', 'unknown']) assert.ok(!$.unit.enum.includes(u), `${u} is no unit of the items`);
  assert.deepEqual($.unit.enum, ['dB', 'dBFS', 'ms', 's', 'min', 'Hz', 'oct', 'cents', 'st', 'percent', 'none', 'dBPerOct', 'LUFS', 'dBPerS', 'frames', 'coef'], 'the items\' units: dB/oct appended in 3.1.0, LUFS and dB/s in 3.7.0, x removed for coef in 3.21.0 (omx-contract#167), frames a param unit (omx-contract#164)');
  assert.deepEqual($.meaning.enum, [
    'gain', 'threshold', 'ratio', 'attack', 'release', 'hold', 'decay', 'frequency', 'cutoffFrequency', 'resonance', 'bypass',
    'wetDryRatio', 'delay', 'enabled',
    'range', 'knee', 'hysteresis', 'makeup', 'lookahead', 'ceiling', 'output', 'q', 'bandwidth', 'slope', 'width', 'drive', 'tone', 'rate',
    'depth', 'feedback', 'spread', 'predelay', 'size', 'damping', 'lowCut', 'highCut', 'shift', 'fine', 'sync', 'division', 'listen',
    'shape', 'model', 'algorithm', 'mode', 'type', 'pingpong',
    'amount', 'number', 'balance', 'link', 'solo', 'order', 'acceleration', 'dispersion', 'window',
    'position',
    'unknown',
  ]);
  assert.deepEqual($.descriptor.properties.origin.enum, ['authored', 'built', 'scanned']);
  assert.deepEqual($.descriptorControl.properties.kind.enum, ['travel', 'choice', 'toggle', 'trigger']);
  assert.deepEqual($.port.properties.kind.enum, ['audio', 'midi', 'note', 'cv']);
  assert.deepEqual($.port.properties.role.enum, ['main', 'sidechain', 'aux']);
  assert.deepEqual($.port.properties.layout.enum, ['mono', 'stereo', 'surround']);
  assert.deepEqual($.port.properties.dialects.items.enum, ['clap', 'midi', 'midiMpe', 'midi2']);
  assert.deepEqual($.plugin.properties.features.items.enum, ['audio-effect', 'instrument', 'note-effect', 'analyzer']);
  assert.deepEqual(Object.keys($.descriptor.properties), ['$schema', 'requires', 'origin', 'plugin', 'controls', 'ports', 'instrument', 'needs', 'latency', 'easy', 'meters', 'choiceUnits', 'units', 'integrity', 'scan', 'extensions', 'source']);
  assert.deepEqual($.descriptorIntegrity.required, ['version', 'commit']);
  assert.deepEqual(Object.keys($.descriptorIntegrity.properties), ['version', 'commit']);
  assert.deepEqual($.descriptorScan.required, ['scanner', 'version']);
  assert.deepEqual(Object.keys($.descriptorScan.properties), ['scanner', 'version']);
  assert.equal($.descriptorScan.additionalProperties, false);
  // the mark stands only on a scanned descriptor: the schema says so, no reader keeps the rule
  assert.deepEqual($.descriptor.if, { required: ['scan'] });
  assert.deepEqual($.descriptor.then, { properties: { origin: { const: 'scanned' } } });
  assert.deepEqual(PARAM_SCALE_IDS, ['linear', 'log', 'stepped']);
  assert.deepEqual($.descriptorMeter.properties.kind.enum, ['level', 'gain-reduction']);
  const doc = readFileSync(join(ROOT, 'docs/descriptors.md'), 'utf8');
  assert.deepEqual($.filterResponse.enum, ['peaking', 'lowShelf', 'highShelf', 'highpass', 'lowpass', 'notch', 'bandpass', 'allpass1', 'allpass2']);
  for (const w of [...$.meaning.enum, ...$.filterResponse.enum, 'frames', 'bpm', 'midiNote', 'LUFS', 'deg', 'ratio', 'dBTP', 'LU', 'midiMpe', 'midi2']) assert.ok(doc.includes(`\`${w}\``), `docs/descriptors.md names ${w}`);
});

test('a word the schema does not have is contract.file.invalid, never skipped', () => {
  const arms = [
    ['a unit with no word', (d) => { d.controls[0].travel.unit = 'volts'; }],
    ['a kind with no word', (d) => { d.controls[0].kind = 'knob'; }],
    ['a meaning with no word (mix is wetDryRatio)', (d) => { d.controls[0].meaning = 'mix'; }],
    ['a filter response with no word (hpf is highpass)', (d) => { d.controls[0].response = 'hpf'; }],
    ['an origin with no word', (d) => { d.origin = 'guessed'; }],
    ['a feature with no word', (d) => { d.plugin.features = ['delay']; }],
    ['a layout with no word', (d) => { d.ports[0].layout = 'quad'; }],
    ['a key no descriptor has', (d) => { d.verdict = 'good'; }],
    ['an item beside the words', (d) => { d.TEST_A = { kind: 'scalar', doc: 'x', unit: 'none', value: 1 }; }],
    ['a toggle with a travel', (d) => { d.controls[4].travel = { min: 0, max: 1, unit: 'none', scale: 'linear' }; }],
    ['a trigger with a default', (d) => { d.controls[4].kind = 'trigger'; }],
    ['a travel without its unit', (d) => { delete d.controls[0].travel.unit; }],
    ['a travel without its scale', (d) => { delete d.controls[0].travel.scale; }],
    ['a control without its id', (d) => { delete d.controls[0].id; }],
    ['a symbol that is no identifier', (d) => { d.controls[0].symbol = 'fx delay'; }],
    ['an integrity commit that is no full commit', (d) => { d.integrity = { version: d.plugin.version, commit: 'abc123' }; }],
    ['an integrity commit in capitals', (d) => { d.integrity = { version: d.plugin.version, commit: COMMIT.toUpperCase() }; }],
    ['an integrity without its commit', (d) => { d.integrity = { version: d.plugin.version }; }],
    ['an integrity with a key it does not have', (d) => { d.integrity = { version: d.plugin.version, commit: COMMIT, sha256: COMMIT }; }],
    ['a scan on an authored descriptor (its owner\'s build wrote it; integrity names the build)', (d) => { d.scan = { scanner: 'omx-clap-scan', version: '0.42.3' }; }],
  ];
  for (const [what, fn] of arms) {
    const d = broken(AUTHORED, fn);
    assert.deepEqual(codesOf(d), ['schema'], what);
    assert.equal(readerRefusal(d), CONTRACT_CODES.fileInvalid, what);
  }
  // the scan word's shape, on the scanned fixture that carries it well formed (plugin-hostd#506)
  const scanArms = [
    ['a scan without its version', (d) => { delete d.scan.version; }],
    ['a scan without its scanner', (d) => { delete d.scan.scanner; }],
    ['a scan with a key it does not have', (d) => { d.scan.sha256 = COMMIT; }],
    ['a scan whose version is no string', (d) => { d.scan.version = 42; }],
    ['a scan whose scanner is empty', (d) => { d.scan.scanner = ''; }],
    ['a scan that is a bare string', (d) => { d.scan = 'omx-clap-scan 0.42.3'; }],
  ];
  for (const [what, fn] of scanArms) {
    const d = broken(SCANNED_CLAP, fn);
    assert.deepEqual(codesOf(d), ['schema'], what);
  }
  const builtScan = broken(BUILT, (d) => { d.scan = { scanner: 'omx-clap-scan', version: '0.42.3' }; });
  assert.deepEqual(codesOf(builtScan), ['schema'], 'a scan on a built descriptor');
  const noScan = broken(SCANNED_CLAP, (d) => { delete d.scan; });
  assert.deepEqual(codesOf(noScan), [], 'a scanned descriptor before the word is valid: a consumer treats it as absent and rescans, the schema refuses nothing');
  const midi1 = broken(BUILT, (d) => { d.ports[0].dialects = ['midi1']; });
  assert.deepEqual(codesOf(midi1), ['schema'], 'midi1 is CLAP\'s midi');
});

/** One arm per descriptor code: the fixture, the break, the code it is refused with. */
const ARMS = [
  ['an authored descriptor with no impl link', AUTHORED, (d) => { delete d.source; }, 'descriptorOriginSource'],
  ['a built control with no from link, its own or the file\'s', BUILT, (d) => { delete d.source; d.controls.slice(1).forEach((c) => { c.source = { from: 'build/wrapped-synth.clap#clap_entry' }; }); }, 'descriptorOriginSource'],
  ['an authored unit of unknown', AUTHORED, (d) => { d.controls[0].travel.unit = 'unknown'; }, 'descriptorUnknownAuthored'],
  ['an authored scale of unknown', AUTHORED, (d) => { d.controls[1].travel.scale = 'unknown'; }, 'descriptorUnknownAuthored'],
  ['an authored meaning of unknown', AUTHORED, (d) => { d.controls[2].meaning = 'unknown'; }, 'descriptorUnknownAuthored'],
  ['an easy key that names no control', AUTHORED, (d) => { d.easy = ['nothing']; }, 'descriptorEasy'],
  ['an easy key named twice', AUTHORED, (d) => { const k = d.controls[0].symbol ?? d.controls[0].id; d.easy = [k, k]; }, 'descriptorEasy'],
  ['an easy read-only control', AUTHORED, (d) => { d.controls[0].readonly = true; d.easy = [d.controls[0].symbol ?? d.controls[0].id]; }, 'descriptorEasy'],
  ['two meters with one id', AUTHORED, (d) => { d.meters = [METER(), { ...METER(), symbol: 'other' }]; }, 'descriptorMeter'],
  ['two meters with one symbol', AUTHORED, (d) => { d.meters = [METER(), { ...METER(), id: 1 }]; }, 'descriptorMeter'],
  ['a meter on a control\'s symbol', AUTHORED, (d) => { d.meters = [{ ...METER(), symbol: d.controls[0].symbol }]; }, 'descriptorMeter'],
  ['a two-channel meter whose channel symbol is another meter\'s', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', channels: 2, symbol: 'lvl', unit: 'dBFS' }, { ...METER(), id: 1, symbol: 'lvl_1' }]; }, 'descriptorMeter'],
  ['a meter whose min is not below its max', AUTHORED, (d) => { d.meters = [{ ...METER(), min: 0, max: 0 }]; }, 'descriptorMeter'],
  ['a meter scale no PARAM_SCALES id names', AUTHORED, (d) => { d.meters = [{ ...METER(), scale: 'squiggly' }]; }, 'descriptorMeter'],
  ['a clip word on a gain-reduction meter', AUTHORED, (d) => { d.meters = [{ ...METER(), clip: false }]; }, 'descriptorMeter'],
  ['a clip word that is true on a loudness meter', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'LUFS', clip: true }]; }, 'descriptorMeter'],
  ['a gain-reduction meter in dBFS', AUTHORED, (d) => { d.meters = [{ ...METER(), unit: 'dBFS' }]; }, 'descriptorMeter'],
  ['a level meter in dB', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'dB' }]; }, 'descriptorMeter'],
  ['a true-peak measurement in dBFS', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'dBFS', measurement: 'true-peak' }]; }, 'descriptorMeter'],
  ['a lufs-m measurement in dBFS', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'dBFS', measurement: 'lufs-m' }]; }, 'descriptorMeter'],
  ['an lra measurement in LUFS', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'LUFS', measurement: 'lra' }]; }, 'descriptorMeter'],
  ['a peak measurement in LUFS', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'LUFS', measurement: 'peak' }]; }, 'descriptorMeter'],
  ['a level meter whose measurement is gain-reduction', AUTHORED, (d) => { d.meters = [{ ...METER(), kind: 'level', unit: 'dBFS', measurement: 'gain-reduction' }]; }, 'descriptorMeter'],
  ['a gain-reduction meter whose measurement is peak', AUTHORED, (d) => { d.meters = [{ ...METER(), measurement: 'peak' }]; }, 'descriptorMeter'],
  ['an integrity version that is not the plugin\'s', AUTHORED, (d) => { d.integrity = { version: '9.9.9', commit: COMMIT }; }, 'descriptorIntegrity'],
  ['an integrity on a plugin that states no version', AUTHORED, (d) => { delete d.plugin.version; d.integrity = { version: '0.5.0', commit: COMMIT }; }, 'descriptorIntegrity'],
  ['two controls with one id', AUTHORED, (d) => { d.controls[1].id = 0; }, 'descriptorControlDuplicate'],
  ['two controls with one name', SCANNED_CLAP, (d) => { d.controls[1].name = 'shape'; }, 'descriptorControlDuplicate'],
  ['two controls with one symbol', AUTHORED, (d) => { d.controls[1].symbol = d.controls[0].symbol; }, 'descriptorControlDuplicate'],
  ['two audio inputs with one id', AUTHORED, (d) => { d.ports.push({ ...d.ports[0], name: 'Again' }); }, 'descriptorPortDuplicate'],
  ['a default above the max', AUTHORED, (d) => { d.controls[0].travel.default = 2001; }, 'descriptorRange'],
  ['a min above the max', BUILT, (d) => { d.controls[0].travel.min = 30000; d.controls[0].travel.default = 25000; }, 'descriptorRange'],
  ['a negative step', AUTHORED, (d) => { d.controls[0].travel.step = -1; }, 'descriptorRange'],
  ['a choice default that is no id', BUILT, (d) => { d.controls[4].default = 'triangle'; }, 'descriptorChoice'],
  ['two labels for three ids', SCANNED_CLAP, (d) => { d.controls[0].labels.pop(); }, 'descriptorChoice'],
  ['four values for three ids', SCANNED_CLAP, (d) => { d.controls[0].values.push(3); }, 'descriptorChoice'],
  ['a scale that is no PARAM_SCALES id', AUTHORED, (d) => { d.controls[0].travel.scale = 'exp'; }, 'descriptorScale'],
  ['a layout on a note port', BUILT, (d) => { d.ports[0].layout = 'stereo'; }, 'descriptorPortWords'],
  ['a note port without dialects', BUILT, (d) => { delete d.ports[0].dialects; }, 'descriptorPortWords'],
  ['dialects on an audio port', AUTHORED, (d) => { d.ports[0].dialects = ['midi']; }, 'descriptorPortWords'],
  ['stereo with one channel', AUTHORED, (d) => { d.ports[1].channels = 1; }, 'descriptorPortWords'],
  ['the instrument feature without the block', BUILT, (d) => { delete d.instrument; }, 'descriptorInstrument'],
  ['the block without the feature', AUTHORED, (d) => { d.instrument = { polyphonic: false }; }, 'descriptorInstrument'],
  ['an instrument with no note input', BUILT, (d) => { d.ports[0].direction = 'out'; }, 'descriptorInstrument'],
  ['an instrument with no audio output', BUILT, (d) => { d.ports[1].kind = 'cv'; delete d.ports[1].role; delete d.ports[1].channels; delete d.ports[1].layout; }, 'descriptorInstrument'],
  ['a when naming no control', BUILT, (d) => { d.controls[5].when.control = 'shape'; }, 'descriptorWhen'],
  ['a when naming a travel', BUILT, (d) => { d.controls[5].when.control = 'cutoff'; }, 'descriptorWhen'],
  ['a when with an id the choice lacks', BUILT, (d) => { d.controls[5].when.is = 'triangle'; }, 'descriptorWhen'],
];

for (const [what, name, fn, code] of ARMS) {
  test(`${CONTRACT_CODES[code]}: ${what}`, () => {
    const d = broken(name, fn);
    const problems = problemsOf(d);
    assert.deepEqual([...new Set(problems.map((p) => p.code))], [CONTRACT_CODES[code]], `${what}: ${JSON.stringify(problems)}`);
    assert.ok(problems.every((p) => p.name === code && p.file === 'descriptors/x.json'));
    // the reader refuses a scanned file for its origin before its rules, so a scanned fixture is read as built, and
    // without its scan word: the schema allows that only on a scanned descriptor
    const { scan: _scan, ...asBuilt } = d;
    assert.equal(readerRefusal(d.origin === 'scanned' ? { ...asBuilt, origin: 'built' } : d), CONTRACT_CODES[code]);
  });
}

test('the reader reads authored and built descriptors beside the items; they declare none and move no render', () => {
  const root = directory({ 'plugins/omx-delay.json': fixture(AUTHORED), 'plugins/wrapped-synth.json': fixture(BUILT) });
  const read = loadContractDir({ dir: root });
  assert.deepEqual(read.files.filter((f) => f.pkg === 'omx-plugins').map((f) => [f.rel, f.doc.origin]), [['omx-plugins/plugins/omx-delay.json', 'authored'], ['omx-plugins/plugins/wrapped-synth.json', 'built']]);
  const data = loadData(DATA);
  assert.deepEqual([...read.items.keys()], [...data.items.keys()]);
  const a = resolveData(read);
  for (const [render, dir] of [[renderC, 'include'], [renderTs, 'test/golden/ts']]) {
    for (const f of render(a)) assert.equal(f.text, readFileSync(join(ROOT, dir, f.path), 'utf8'), `${dir}/${f.path}`);
  }
  assert.equal(renderJson(a, packageVersion(ROOT))[0].text, readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8'));
});

test('a scanned descriptor in the contract directory is contract.origin.misplaced, and the read stops', () => {
  for (const name of [SCANNED_LV2, SCANNED_CLAP]) assert.equal(readerRefusal(fixture(name)), CONTRACT_CODES.originMisplaced, name);
});

// latency.sweep (omx-contract#155): the range a modulated delay's lag lies in. Each end is a non-negative integer of
// frames or a ref to a scalar in frames or ms; min above max is refused by name, by validation and by the reader.
const SWEEP_ITEMS = () => ({
  ROT_BASE_MS: { kind: 'scalar', doc: 'The shortest read of the sweep.', unit: 'ms', value: 0.1 },
  ROT_LONGEST_MS: { kind: 'scalar', doc: 'The longest read of the sweep.', unit: 'ms', value: 1 },
  ROT_MID_MS: { kind: 'scalar', doc: 'A read between the two.', unit: 'ms', value: 0.5 },
  ROT_RATE_HZ: { kind: 'scalar', doc: 'A rate, which is no length.', unit: 'Hz', value: 6 },
});
const withLatency = (latency) => { const d = fixture(AUTHORED); d.latency = latency; return d; };
const sweepRead = (latency) => {
  const root = directory({ 'plugins/omx-delay.json': fixture(AUTHORED), 'plugins/x.json': withLatency(latency), 'plugins/sweep-items.json': { $schema: fixture(AUTHORED).$schema, requires: fixture(AUTHORED).requires, ...SWEEP_ITEMS() } });
  try { const hit = loadContractDir({ dir: root }).refusals.find((r) => r.entry === '*'); if (hit) { raised.add(hit.rule); return hit.rule; } } catch (e) { assert.ok(e instanceof ContractRefusal, e.message); raised.add(e.code); return e.code; }
  return undefined;
};

test('latency.sweep: two integers of frames are valid, and the schema holds each end to a non-negative integer or a ref', () => {
  assert.deepEqual(problemsOf(withLatency({ reports: true, sweep: { min: 5, max: 47 } })), [], 'positive control: 5..47 frames');
  assert.deepEqual(problemsOf(withLatency({ reports: true, sweep: { min: 5, max: 5 } })), [], 'a sweep of one frame is no break');
  assert.deepEqual(problemsOf(withLatency({ reports: true, sweep: { min: { ref: 'ROT_BASE_MS' }, max: { ref: 'ROT_LONGEST_MS' } } })), [], 'refs are valid per file');
  for (const [what, sweep] of [['a missing max', { min: 5 }], ['a missing min', { max: 5 }], ['a negative min', { min: -1, max: 5 }], ['a fractional max', { min: 1, max: 2.5 }], ['an extra key', { min: 1, max: 2, step: 1 }], ['a string end', { min: '5', max: 6 }]]) {
    assert.ok(problemsOf(withLatency({ reports: true, sweep })).length > 0, `${what} is refused`);
  }
  assert.ok(SCHEMA.$defs.latency.properties.sweep, 'the schema declares latency.sweep');
});

test('latency.sweep: a min above its max is refused by name, as validation and as the reader', () => {
  const d = withLatency({ reports: true, sweep: { min: 48, max: 5 } });
  assert.deepEqual(codesOf(d), [CONTRACT_CODES.descriptorLatency]);
  assert.equal(sweepRead(d.latency), CONTRACT_CODES.descriptorLatency);
});

test('latency.sweep: refs to scalars in ms are read, an ms pair in order passes and a pair out of order is refused', () => {
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_BASE_MS' }, max: { ref: 'ROT_LONGEST_MS' } } }), undefined);
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_BASE_MS' }, max: { ref: 'ROT_MID_MS' } } }), undefined, 'a pair in order');
  assert.equal(sweepRead({ reports: true, sweep: { min: 5, max: { ref: 'ROT_BASE_MS' } } }), CONTRACT_CODES.descriptorLatency, 'mixed units: frames and ms');
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_BASE_MS' }, max: 47 } }), CONTRACT_CODES.descriptorLatency, 'mixed units: ms and frames');
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_LONGEST_MS' }, max: { ref: 'ROT_BASE_MS' } } }), CONTRACT_CODES.descriptorLatency, 'ms pair out of order');
});

test('latency.sweep: a latency ref to an item that is no scalar in frames or ms is refused, for sweep and for frames', () => {
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_RATE_HZ' }, max: { ref: 'ROT_LONGEST_MS' } } }), CONTRACT_CODES.descriptorLatency, 'a scalar in Hz');
  assert.equal(sweepRead({ reports: true, frames: { ref: 'ROT_RATE_HZ' } }), CONTRACT_CODES.descriptorLatency, 'frames: a scalar in Hz');
  assert.equal(sweepRead({ reports: true, frames: { ref: 'PARAM_SCALES' } }), CONTRACT_CODES.descriptorLatency, 'frames: an item that is no scalar');
  assert.equal(sweepRead({ reports: true, frames: { ref: 'ROT_BASE_MS' } }), undefined, 'frames: a scalar in ms is read at the running rate');
  assert.equal(sweepRead({ reports: true, sweep: { min: { ref: 'ROT_NO_SUCH' }, max: 5 } }), CONTRACT_CODES.refUnresolved, 'an unknown ref is still the existing refusal');
});

// omx-contract#164: a scalar item may be in frames ($defs.unit holds frames), so a latency ref to a constant count of
// frames can occur: frames and sweep refs to scalars in frames are read, and a frames pair out of order is refused.
test('latency: a scalar item in frames is valid, and latency refs to it are read and held in order', () => {
  const items = { ROT_LAG_FRAMES: { kind: 'scalar', doc: 'The shortest lag, in frames.', unit: 'frames', value: 5 }, ROT_LONG_FRAMES: { kind: 'scalar', doc: 'The longest lag, in frames.', unit: 'frames', value: 47 } };
  const read = (latency) => {
    const root = directory({ 'plugins/omx-delay.json': fixture(AUTHORED), 'plugins/x.json': withLatency(latency), 'plugins/frame-items.json': { $schema: fixture(AUTHORED).$schema, requires: fixture(AUTHORED).requires, ...items } });
    try { const hit = loadContractDir({ dir: root }).refusals.find((r) => r.entry === '*'); if (hit) return `${hit.rule}: ${hit.message}`; } catch (e) { assert.ok(e instanceof ContractRefusal, e.message); return `${e.code}: ${e.message}`; }
    return undefined;
  };
  assert.equal(read({ reports: true, frames: { ref: 'ROT_LAG_FRAMES' } }), undefined, 'frames: a scalar in frames');
  assert.equal(read({ reports: true, sweep: { min: { ref: 'ROT_LAG_FRAMES' }, max: { ref: 'ROT_LONG_FRAMES' } } }), undefined, 'a frames pair in order');
  assert.equal(read({ reports: true, sweep: { min: 3, max: { ref: 'ROT_LONG_FRAMES' } } }), undefined, 'an integer and a frames ref are one unit');
  assert.match(read({ reports: true, sweep: { min: { ref: 'ROT_LONG_FRAMES' }, max: { ref: 'ROT_LAG_FRAMES' } } }) ?? '', new RegExp(`^${CONTRACT_CODES.descriptorLatency.replace(/\./g, '\\.')}`), 'a frames pair out of order');
});

// N1 (omx-contract#162, docs/units.md "Plugin particulars"): a descriptor's own units are its own. One whose id or symbol
// is that of a PARAM_UNITS unit, or of another of its own, is contract.descriptor.unit-duplicate, by validation and by
// the reader; a distinct own unit passes.
test('units: a descriptor\'s own unit that repeats a standard unit, or another own unit, is contract.descriptor.unit-duplicate', () => {
  const withUnits = (units) => { const d = fixture(AUTHORED); d.units = units; return d; };
  const STONE = { id: 'stone', symbol: 'st.', dimension: 'count', text: { en: 'Stones in the sling' } };
  assert.deepEqual(problemsOf(withUnits([STONE])), [], 'positive control: a unit of its own passes');
  const code = 'contract.descriptor.unit-duplicate';
  assert.equal(CONTRACT_CODES.descriptorUnitDuplicate, code, 'the code is in the contract domain');
  for (const [what, units] of [
    ['the id of a standard unit (dBu)', [{ id: 'dBu', symbol: 'dBu (mine)', dimension: 'level' }]],
    ['the symbol of a standard unit (%)', [{ id: 'myPercent', symbol: '%', dimension: 'none' }]],
    ['the id of another of its own', [STONE, { ...STONE, symbol: 'stones' }]],
  ]) {
    const d = withUnits(units);
    assert.deepEqual(codesOf(d), [code], what);
    assert.match(problemsOf(d)[0].message, /repeats|is also/, `${what}: the message names what it repeats`);
    assert.equal(readerRefusal(d), code, `${what}: the reader refuses it too`);
  }
});

// The codes another package raises, each with the code that raises it (test/fixtures/codes-raised-elsewhere.json).
const ELSEWHERE = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/codes-raised-elsewhere.json'), 'utf8')).codes;

test('every descriptor code was raised by an arm above, through validation and through the reader', () => {
  const descriptor = Object.entries(CONTRACT_CODES).filter(([k]) => k.startsWith('descriptor')).map(([, c]) => c).filter((c) => !(c in ELSEWHERE));
  assert.equal(descriptor.length, 15);
  assert.deepEqual(descriptor.filter((c) => !raised.has(c)), []);
  assert.ok(raised.has(CONTRACT_CODES.originMisplaced));
});

// A code raised outside this repository has no arm here: its arm is the fixture's entry, which names the package
// and the code that raise it. The entry must be a registered code, and one no arm above raises (a code this
// repository raises needs its arm, not an entry).
test('every code raised elsewhere is registered, names its raiser, and is raised by no arm here', () => {
  const codes = new Set(Object.values(CONTRACT_CODES));
  assert.ok(Object.keys(ELSEWHERE).length > 0, 'positive control: the fixture names a code');
  for (const [code, raiser] of Object.entries(ELSEWHERE)) {
    assert.ok(codes.has(code), `${code} is not in the contract domain`);
    assert.match(raiser, /^[a-z0-9-]+ \S+\.(mjs|js|ts|sh|c): \S/, `${code}: name the package, the file and what it compares`);
    assert.equal(raised.has(code), false, `${code} is raised here: give it an arm instead`);
  }
  assert.ok(codes.has('contract.descriptor.face-differs') && 'contract.descriptor.face-differs' in ELSEWHERE);
});

test('easy names a plugin\'s Easy face in order, by each control\'s key, at most eight', () => {
  const d = fixture(AUTHORED);
  const keys = d.controls.map((c) => c.symbol ?? c.id);
  d.easy = [keys[1], keys[0]];
  assert.deepEqual(problemsOf(d).filter((p) => p.name === 'descriptorEasy'), []);
  assert.equal(SCHEMA.$defs.descriptor.properties.easy.maxItems, 8);
  const nine = fixture(AUTHORED);
  nine.easy = Array.from({ length: 9 }, () => nine.controls[0].symbol ?? nine.controls[0].id);
  const refused = problemsOf(nine);
  assert.ok(refused.length > 0, 'more than eight keys is refused');
  assert.ok(refused.some((p) => /easy/.test(`${p.item} ${p.message}`)), JSON.stringify(refused));
  const scan = fixture(SCANNED_CLAP);
  scan.easy = [scan.controls[0].id];
  assert.ok(problemsOf(scan).some((p) => p.name === 'descriptorEasy'), 'a scan has nothing to read it from');
});

test('integrity names the source a descriptor was generated from: its version and the commit its release tag names', () => {
  const d = fixture(AUTHORED);
  d.integrity = { version: d.plugin.version, commit: COMMIT };
  assert.deepEqual(problemsOf(d), [], 'positive control: the plugin\'s version and a full commit pass');
  const read = loadContractDir({ dir: directory({ 'plugins/omx-delay.json': d }) });
  assert.deepEqual(read.files.filter((f) => f.rel.endsWith('plugins/omx-delay.json')).map((f) => f.doc.integrity), [{ version: '0.5.0', commit: COMMIT }], 'and the reader reads it');
  const none = fixture(AUTHORED);
  assert.equal(none.integrity, undefined);
  assert.deepEqual(problemsOf(none), [], 'optional: a descriptor without it is as valid as before');
});

test('meters name what a plugin publishes while it runs, each by the output symbol a host reads it by', () => {
  const d = fixture(AUTHORED);
  d.meters = [METER(), { ...METER(), id: 1, symbol: 'level', name: 'Output', kind: 'level', channels: 2, unit: 'dBFS', min: -60, max: 6 }];
  assert.deepEqual(problemsOf(d), [], 'positive control: two meters, one of two channels, pass');
  assert.deepEqual(SCHEMA.$defs.descriptorMeter.required, ['id', 'symbol', 'kind', 'channels', 'unit', 'min', 'max', 'scale']);
  const unknown = fixture(AUTHORED);
  unknown.meters = [{ ...METER(), unit: 'unknown' }];
  assert.ok(problemsOf(unknown).length > 0, 'a meter states its unit');
});

test('a meter says whether the plugin holds its value and whether it carries a clip word; the kinds are the measured ones', () => {
  const ok = (m) => { const d = fixture(AUTHORED); d.meters = [m]; return problemsOf(d); };
  const level = { ...METER(), kind: 'level', unit: 'dBFS', min: -60, max: 6 };
  assert.deepEqual(ok({ ...level, held: true, clip: true }), [], 'positive control: a held level meter with a clip word');
  assert.deepEqual(ok({ ...level, held: false, clip: false }), [], 'a foreign plugin\'s meter is unheld and says no clip');
  assert.deepEqual(ok({ ...METER(), held: true }), [], 'a gain reduction may be held');
  for (const unit of ['dBTP', 'LUFS', 'LU']) assert.deepEqual(ok({ ...level, unit, clip: false }), [], `${unit} is a level unit`);
  assert.deepEqual(ok({ ...level, unit: 'dBTP', clip: true }), [], 'a true-peak meter may clip');
  const $ = SCHEMA.$defs.descriptorMeter.properties;
  assert.equal($.held.type, 'boolean');
  assert.equal($.clip.type, 'boolean');
  assert.ok(!SCHEMA.$defs.descriptorMeter.required.includes('held') && !SCHEMA.$defs.descriptorMeter.required.includes('clip'), 'optional: a descriptor written before the words stays valid');
  for (const [word, value] of [['held', 'yes'], ['held', 1], ['held', null], ['clip', 'true'], ['clip', 0]]) {
    assert.ok(ok({ ...level, [word]: value }).length > 0, `${word}: ${JSON.stringify(value)} is no boolean`);
  }
  for (const kind of ['rms', 'vu', 'ppm', 'peak', 'true-peak', 'lufs-m']) assert.ok(ok({ ...level, kind }).length > 0, `${kind} is no meter kind: the kinds are level and gain-reduction`);
  assert.ok(ok({ ...level, rms: true }).length > 0, 'no other word');
});

test('a meter names its measurement: the nine of a level, the one of a gain reduction, each in its unit', () => {
  const ok = (m) => { const d = fixture(AUTHORED); d.meters = [m]; return problemsOf(d); };
  const level = { ...METER(), kind: 'level', unit: 'dBFS', min: -60, max: 6 };
  const UNIT = { peak: 'dBFS', 'true-peak': 'dBTP', 'lufs-m': 'LUFS', 'lufs-s': 'LUFS', 'lufs-i': 'LUFS', lra: 'LU', rms: 'dBFS', vu: 'dBFS', ppm: 'dBFS' };
  for (const [measurement, unit] of Object.entries(UNIT)) assert.deepEqual(ok({ ...level, measurement, unit }), [], `${measurement} in ${unit}`);
  assert.deepEqual(ok({ ...METER(), measurement: 'gain-reduction' }), [], 'a gain reduction\'s own');
  assert.deepEqual(ok(level), [], 'optional: a meter written before the word stays valid');
  assert.deepEqual([...SCHEMA.$defs.descriptorMeter.properties.measurement.enum].sort(), [...Object.keys(UNIT), 'gain-reduction'].sort());
  for (const measurement of ['lufs', 'truePeak', 'gain_reduction', 5]) assert.ok(ok({ ...level, measurement }).length > 0, `${measurement} is no measurement`);
});
