// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The contract directory (docs/contract-dir.md): omx-contract's own data installed by tools/install-contract-dir.sh
// and read back through loadContractDir() renders byte for byte what data/ renders; every refusal of the reader is
// raised by its CONTRACT_CODES code, one sabotage arm per code, and stops the whole read.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { main } from '../bin/omx-contract.mjs';
import { CONTRACT_CODES, ContractRefusal } from '../lib/codes.mjs';
import { CONTRACT_FORMAT, SCHEMA_MAJOR, contractRoots, contractVersion, installedSchemaUrl, loadContractDir, sha256 } from '../lib/contract-dir.mjs';
import { dataFiles, loadData, packageVersion, resolveData, TREE_DOMAINS } from '../lib/data.mjs';
import { SCHEMA_VERSION, fileProblems } from '../lib/validate.mjs';
import { renderC } from '../render/c.mjs';
import { renderJson } from '../render/json.mjs';
import { renderTs } from '../render/ts.mjs';
import { contractCodesDoc, DATA, DATA_ITEMS, installOmxContract, installTreeDomains, MOVED_RATES, ROOT } from './helpers.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-contract-dir-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
let n = 0;
const VERSION = packageVersion(ROOT);
const URL3 = installedSchemaUrl(SCHEMA_MAJOR);

/** A fresh contract directory holding omx-contract's data/ as the install writes it; returns its root. */
function installed() {
  const root = join(SCRATCH, `cd-${n++}`);
  installOmxContract(root);
  installTreeDomains(root);
  return root;
}

/**
 * The package of classic data files these reader tests perturb: omx-contract installs none since W12 (its last two
 * files moved to their owners), so a fixture package `acme` holds them, data/rates.json and
 * data/resource-profile.json as omx-contract 0.29.4 installed them. Returns `root`.
 */
const DATA_PKG = 'acme';
function withData(root) {
  execFileSync('sh', [join(ROOT, 'tools/install-contract-dir.sh'), '-x', 'measurement.json', DATA_PKG, '1.0.0', dirname(MOVED_RATES), root, 'data'], { stdio: 'ignore' });
  return root;
}

const pkgDir = (root, pkg) => join(root, pkg);

/** Rewrite a package's manifest from what is on disk, as the install would. `edit(m)` may change it after. */
function rehash(root, pkg, edit) {
  const dir = pkgDir(root, pkg);
  const mp = join(dir, 'MANIFEST.json');
  const m = existsSync(mp) ? JSON.parse(readFileSync(mp, 'utf8')) : { package: pkg, version: '1.0.0', 'x-omx-contract': CONTRACT_FORMAT };
  m.files = {};
  const walk = (d, pre) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const rel = pre ? `${pre}/${f.name}` : f.name;
      if (f.isDirectory()) walk(join(d, f.name), rel);
      else if (rel !== 'MANIFEST.json') m.files[rel] = sha256(readFileSync(join(d, f.name)));
    }
  };
  walk(dir, '');
  edit?.(m);
  writeFileSync(mp, `${JSON.stringify(m, null, 2)}\n`);
}

/** Add a package `pkg` at `version` holding `files` ({ rel: doc | text }), with its manifest. */
function addPackage(root, pkg, files, version = '1.0.0') {
  for (const [rel, doc] of Object.entries(files)) {
    const p = join(pkgDir(root, pkg), rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
  }
  rehash(root, pkg, (m) => { m.version = version; });
}

/** A file of a package other than omx-contract: the installed $schema, the names it refers to (none: no requires), and its items. */
const owned = (items, requires = []) => ({ $schema: URL3, ...(requires.length ? { requires } : {}), ...items });
const scalar = (value, extra = {}) => ({ kind: 'scalar', doc: 'a test scalar', unit: 'none', value, ...extra });

const codesRaised = new Set();
/** The code the read of `root` refuses with: thrown by a fault of the whole read, or the first one the read dropped and named. */
function refusalOf(opts) {
  try {
    const read = loadContractDir(opts);
    const hit = read.refusals.find((r) => Object.values(CONTRACT_CODES).includes(r.rule));
    if (hit) { codesRaised.add(hit.rule); return hit.rule; }
  } catch (e) {
    assert.ok(e instanceof ContractRefusal, `a refusal, not ${e.message}`);
    codesRaised.add(e.code);
    return e.code;
  }
  assert.fail('the read was not refused');
}

test('the install writes omx-contract\'s manifest, domains only, and a package\'s data/ with every file, its hash, the installed $schema', () => {
  const root = withData(installed());
  const own = JSON.parse(readFileSync(join(pkgDir(root, 'omx-contract'), 'MANIFEST.json'), 'utf8'));
  assert.equal(own.package, 'omx-contract');
  assert.equal(own.version, VERSION);
  assert.equal(own['x-omx-contract'], CONTRACT_FORMAT, 'the manifest states the format, MAJOR.MINOR of the schema');
  assert.ok(!('schemaMajor' in own), 'and no schemaMajor beside it');
  // data/ declares no item since W12: omx-contract is a package of domains only (install-contract-dir.sh --owner)
  assert.deepEqual(own.files, {});
  assert.deepEqual(own.domains, TREE_DOMAINS);
  assert.deepEqual(dataFiles(DATA), [], 'data/ holds no declaration file');
  const from = dirname(MOVED_RATES);
  const dir = pkgDir(root, DATA_PKG);
  const m = JSON.parse(readFileSync(join(dir, 'MANIFEST.json'), 'utf8'));
  assert.equal(m.tree, 'data');
  const want = ['rates.json', 'resource-profile.json'];
  assert.deepEqual(Object.keys(m.files).sort(), want);
  for (const rel of want) {
    const bytes = readFileSync(join(dir, rel));
    assert.equal(m.files[rel], sha256(bytes), `${rel}: the manifest lists its hash`);
    const doc = JSON.parse(bytes);
    assert.equal(doc.$schema, URL3);
    const { $schema, ...items } = JSON.parse(readFileSync(join(from, rel), 'utf8'));
    const { $schema: s2, ...got } = doc;
    assert.deepEqual(got, items, `${rel}: only $schema differs`);
  }
});

test('read back through the reader, omx-contract renders c, ts and json byte for byte as data/ and the goldens', () => {
  const root = installed();
  const fromDir = loadContractDir({ dir: root });
  const fromData = loadData(DATA);
  assert.deepEqual(fromDir.files.map((f) => f.rel), fromData.files.map((f) => f.rel), 'the files read in the order of data/');
  assert.deepEqual([...fromDir.items.keys()], [...fromData.items.keys()]);
  assert.equal(fromDir.items.size, DATA_ITEMS);
  const a = resolveData(fromDir);
  const b = resolveData(fromData);
  for (const [render, dir] of [[renderC, 'include'], [renderTs, 'test/golden/ts']]) {
    const x = render(a);
    assert.deepEqual(x, render(b));
    for (const f of x) assert.equal(f.text, readFileSync(join(ROOT, dir, f.path), 'utf8'), `${dir}/${f.path}`);
  }
  const json = renderJson(a, contractVersion(fromDir, 'none'));
  assert.equal(contractVersion(fromDir, 'none'), VERSION, 'the json render carries the manifest\'s version');
  assert.equal(json[0].text, readFileSync(join(ROOT, 'share/omx-contract/omx-contract.json'), 'utf8'));
  for (const target of ['c', 'json', 'lv2', 'ts']) {
    const out = { c: 'include', json: 'share/omx-contract', lv2: 'share/omx-contract', ts: 'test/golden/ts' }[target];
    assert.equal(main(['render', '--target', target, '--out', join(ROOT, out), '--check', '--contract-dir', root]), 0, target);
  }
  assert.equal(main(['validate', '--contract-dir', root]), 0);
  assert.equal(main(['fmt', '--check', '--contract-dir', root]), 0);
});

test('a perturbed installed value moves every render: the reader reads the directory, not data/', () => {
  const ref = withData(installed());
  const outs = {};
  for (const target of ['c', 'ts', 'json']) {
    outs[target] = join(SCRATCH, `perturb-${n}-${target}`);
    assert.equal(main(['render', '--target', target, '--out', outs[target], '--contract-dir', ref]), 0, target);
  }
  const root = withData(installed());
  for (const target of ['c', 'ts', 'json']) assert.equal(main(['render', '--target', target, '--out', outs[target], '--check', '--contract-dir', root]), 0, `positive control: ${target}`);
  const p = join(pkgDir(root, DATA_PKG), 'rates.json');
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  doc.STANDARD_SAMPLE_RATES.values.push(384000);
  writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
  rehash(root, DATA_PKG);
  const r = resolveData(loadContractDir({ dir: root }));
  assert.ok(JSON.stringify(r.get('STANDARD_SAMPLE_RATES')).includes('384000'));
  for (const target of ['c', 'ts', 'json']) assert.equal(main(['render', '--target', target, '--out', outs[target], '--check', '--contract-dir', root]), 1, target);
});

test('discovery: --contract-dir, else OMX_CONTRACT_PATH (first directory wins a package), else pkg-config', () => {
  const a = installed();
  const b = installed();
  rehash(b, 'omx-contract', (m) => { m.version = '9.9.9'; });
  assert.deepEqual(contractRoots({ dir: a }), [a]);
  assert.deepEqual(contractRoots({ env: { OMX_CONTRACT_PATH: `${a}::${b}` } }), [a, b]);
  assert.equal(loadContractDir({ env: { OMX_CONTRACT_PATH: `${a}:${b}` } }).packages.get('omx-contract').manifest.version, VERSION);
  assert.equal(loadContractDir({ env: { OMX_CONTRACT_PATH: `${b}:${a}` } }).packages.get('omx-contract').manifest.version, '9.9.9');
  const pc = join(SCRATCH, 'pkg-config');
  writeFileSync(pc, `#!/bin/sh\n[ "$1" = --variable=contractdir ] && [ "$2" = omx-contract ] && echo '${a}'\n`);
  chmodSync(pc, 0o755);
  assert.deepEqual(contractRoots({ env: {}, pkgConfig: pc }), [a]);
  assert.equal(loadContractDir({ env: {}, pkgConfig: pc }).items.size, DATA_ITEMS);
});

test('discovery: pkg-config runs once per process, however many calls ask (omx-contract#273)', () => {
  const a = installed();
  const runs = join(SCRATCH, 'pkg-config-runs');
  const pc = join(SCRATCH, 'pkg-config-counted');
  writeFileSync(pc, `#!/bin/sh\necho run >> '${runs}'\n[ "$1" = --variable=contractdir ] && [ "$2" = omx-contract ] && echo '${a}'\n`);
  chmodSync(pc, 0o755);
  for (let i = 0; i < 5; i++) assert.deepEqual(contractRoots({ env: {}, pkgConfig: pc }), [a]);
  assert.equal(loadContractDir({ env: {}, pkgConfig: pc }).items.size, DATA_ITEMS);
  assert.equal(readFileSync(runs, 'utf8').split('\n').filter(Boolean).length, 1);
  // an answer of none is kept too: a missing pkg-config is asked once, and every call still refuses
  const gone = join(SCRATCH, 'pkg-config-gone');
  writeFileSync(gone, `#!/bin/sh\necho run >> '${runs}.gone'\nexit 1\n`);
  chmodSync(gone, 0o755);
  for (let i = 0; i < 3; i++) assert.throws(() => contractRoots({ env: {}, pkgConfig: gone }), (e) => e?.code === CONTRACT_CODES.dirAbsent);
  assert.equal(readFileSync(`${runs}.gone`, 'utf8').split('\n').filter(Boolean).length, 1);
});

test('contract.dir.absent: nothing names a directory, the one named is missing, or it holds no package of this major', () => {
  assert.equal(refusalOf({ env: {}, pkgConfig: join(SCRATCH, 'no-such-pkg-config') }), CONTRACT_CODES.dirAbsent);
  assert.equal(refusalOf({ dir: join(SCRATCH, 'missing') }), CONTRACT_CODES.dirAbsent);
  // the schema-major level of before 2026-11-25 (<contractdir>/3/<owner>/) is refused by name, never read nor skipped
  for (const major of ['2', '3', String(SCHEMA_MAJOR)]) {
    const root = installed();
    mkdirSync(join(root, major, 'omx-dsp'), { recursive: true });
    let e;
    try { loadContractDir({ dir: root }); } catch (x) { e = x; }
    assert.equal(e?.code, CONTRACT_CODES.schemaMajor, major);
    assert.match(e.message, /is a schema-major directory, the layout before 2026-11-25: the contract directory has no major level/, major);
  }
  // positive control: the same tree without it is read
  assert.ok(loadContractDir({ dir: installed() }).packages.has('omx-contract'));
});

test('contract.manifest.absent and contract.manifest.invalid', () => {
  let root = installed();
  rmSync(join(pkgDir(root, 'omx-contract'), 'MANIFEST.json'));
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestAbsent);
  for (const edit of [
    (m) => { m.package = 'omx-dsp'; },
    (m) => { m['x-omx-contract'] = 'x'; },
    (m) => { m['x-omx-contract'] = '0.23.0'; },
    (m) => { m['x-omx-contract'] = 0; },
    (m) => { delete m['x-omx-contract']; },
    (m) => { m.schemaMajor = SCHEMA_MAJOR; },
    (m) => { m.version = '2.14'; },
    (m) => { m.extra = true; },
    (m) => { m.tree = '../data'; },
    (m) => { m.files['../x.json'] = m.files['rates.json']; },
    (m) => { m.files['rates.json'] = 'abc'; },
  ]) {
    // a package of files (omx-contract's own manifest lists none since W12)
    root = withData(installed());
    rehash(root, DATA_PKG, edit);
    assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestInvalid, edit.toString());
  }
  root = installed();
  writeFileSync(join(pkgDir(root, 'omx-contract'), 'MANIFEST.json'), '{ not json');
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestInvalid);
});

test('contract.manifest.mismatch: an unlisted file, a listed file missing, a hash that differs', () => {
  let root = installed();
  writeFileSync(join(pkgDir(root, 'omx-contract'), 'stray.json'), '{}\n');
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestMismatch);
  root = withData(installed());
  rmSync(join(pkgDir(root, DATA_PKG), 'resource-profile.json'));
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestMismatch);
  root = withData(installed());
  const p = join(pkgDir(root, DATA_PKG), 'rates.json');
  const text = readFileSync(p, 'utf8');
  assert.ok(text.includes('192000'));
  writeFileSync(p, text.replace('192000', '176400'));
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.manifestMismatch, 'an edit after install is caught by its hash');
});

test('contract.schema.major: a manifest of another format major is refused by name, the major read from the document, never a path', () => {
  for (const other of [SCHEMA_MAJOR + 1, SCHEMA_MAJOR === 0 ? 3 : SCHEMA_MAJOR - 1]) {
    const root = installed();
    rehash(root, 'omx-contract', (m) => { m['x-omx-contract'] = `${other}.0`; });
    let e;
    try { loadContractDir({ dir: root }); } catch (x) { e = x; }
    assert.equal(e?.code, CONTRACT_CODES.schemaMajor, String(other));
    assert.equal(e.message, `x-omx-contract ${other}.0 is of the format major ${other}; this reader reads ${SCHEMA_MAJOR}`);
    assert.equal(e.file, 'omx-contract/MANIFEST.json', 'named by the manifest that states it');
  }
  const root = installed();
  rehash(root, 'omx-contract', (m) => { m['x-omx-contract'] = `${SCHEMA_MAJOR}.999`; });
  assert.ok(loadContractDir({ dir: root }).packages.has('omx-contract'), 'positive control: a higher minor of the reader\'s major is read');
});

test('a domain document of the read states its format: absent or not MAJOR.MINOR is contract.manifest.invalid, another major contract.schema.major', () => {
  for (const [what, format, code, says] of [
    ['absent', undefined, CONTRACT_CODES.manifestInvalid, /x-omx-contract is absent: a document states the omx-contract format it is written in/],
    ['not MAJOR.MINOR', '0.23.0', CONTRACT_CODES.manifestInvalid, /x-omx-contract "0\.23\.0" is not MAJOR\.MINOR/],
    ['another major', `${SCHEMA_MAJOR + 1}.0`, CONTRACT_CODES.schemaMajor, new RegExp(`x-omx-contract ${SCHEMA_MAJOR + 1}\\.0 is of the format major ${SCHEMA_MAJOR + 1}; this reader reads ${SCHEMA_MAJOR}`)],
  ]) {
    const root = installed();
    const p = join(root, 'param/param.json');
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    if (format === undefined) delete doc['x-omx-contract'];
    else doc['x-omx-contract'] = format;
    writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
    let e;
    try { loadContractDir({ dir: root }); } catch (x) { e = x; }
    assert.equal(e?.code, code, what);
    assert.match(e.message, says, what);
    assert.equal(e.file, 'param/param.json', `${what}: named by the document`);
  }
  const root = installed();
  const p = join(root, 'param/param.json');
  writeFileSync(p, readFileSync(p, 'utf8').replace(/"x-omx-contract": "[^"]*"/, `"x-omx-contract": "${SCHEMA_MAJOR}.999"`));
  assert.ok(loadContractDir({ dir: root }).packages.has('param'), 'positive control: a higher minor of the reader\'s major is read');
});

test('contract.schema.major, and requires: a sorted list of names, never a map of floors, never empty (the devel wave 2026-11-24)', () => {
  let root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': { ...owned({ TEST_A: scalar(1) }), $schema: installedSchemaUrl(2) } });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.schemaMajor);
  root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': { ...owned({ TEST_A: scalar(1) }), $schema: '../schema/omx-contract.schema.json' } });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.schemaMajor, 'the relative $schema of data/ is not an installed form');
  root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': { $schema: URL3, TEST_A: scalar(1) } });
  assert.equal(loadContractDir({ dir: root }).items.get('TEST_A').pkg, 'omx-dsp', 'a file with no requires refers to nothing and is read: no schema floor');
  // red-first arm of the devel wave 2026-11-24: the map of floors, the form before it, is refused by name, as is an empty list
  for (const [what, requires, says] of [['a map of floors', { 'omx-contract-schema': `>= ${SCHEMA_VERSION}` }, /map of version floors/], ['an empty map', {}, /map of version floors/], ['an empty list', [], /empty list/], ['a list out of order', ['omx-dsp', 'omx-clap'], /ascending order/], ['a name twice', ['omx-dsp', 'omx-dsp'], /ascending order/]]) {
    root = installed();
    addPackage(root, 'omx-dsp', { 'x.json': { $schema: URL3, requires, TEST_A: scalar(1) } });
    let e;
    try { e = loadContractDir({ dir: root }).refusals[0]; } catch (x) { e = x; }
    assert.equal(e?.code ?? e?.rule, CONTRACT_CODES.fileInvalid, what);
    assert.match(e.message, says, what);
  }
});

test('contract.file.not-json and contract.file.invalid', () => {
  let root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': '{ "TEST_A": ' });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.fileNotJson);
  // a file's own breakage, not one entry's, still refuses the file (a bad entry is dropped alone: the next test)
  root = installed();
  addPackage(root, 'omx-dsp', { 'kernels/k.json': { ...owned({}), controls: [{ name: 'a', kind: 'travel', doc: 'a', travel: { min: 0, max: 1, unit: 'none' } }], extra: {} } });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.fileInvalid, 'an unknown top-level key of a kernel file');
});

test('a bad entry is dropped alone: 1 bad of N entries keeps N-1 and reports the 1 by file, entry and rule', () => {
  const N = 5;
  const good = Object.fromEntries(Array.from({ length: N - 1 }, (_, i) => [`TEST_G${i}`, scalar(i)]));
  for (const [what, bad] of [['an unknown unit', { TEST_A: scalar(1, { unit: 'decibel' }) }], ['an unknown key', { TEST_A: scalar(1, { colour: 'red' }) }], ['a name that is no item name', { lower: scalar(1) }]]) {
    const root = installed();
    addPackage(root, 'omx-dsp', { 'x.json': owned({ ...good, ...bad }) });
    const read = loadContractDir({ dir: root });
    const name = Object.keys(bad)[0];
    for (const g of Object.keys(good)) assert.equal(read.items.get(g)?.pkg, 'omx-dsp', `${what}: ${g} is kept`);
    assert.equal(read.items.has(name), false, `${what}: ${name} is dropped`);
    assert.equal(read.refusals.length, 1, `${what}: one refusal`);
    assert.equal(read.refusals[0].file, 'omx-dsp/x.json');
    assert.equal(read.refusals[0].entry, name);
    assert.ok(read.refusals[0].rule && read.refusals[0].message, `${what}: the rule and why`);
  }
  assert.deepEqual(loadContractDir({ dir: installed() }).refusals, [], 'a clean read reports none');
});

test('a bad code of a codes item is dropped alone, the item\'s other codes are read (the incident this was written for)', () => {
  const root = installed();
  const codes = { goodOne: { code: 'contract.test.good-one' }, goodTwo: { code: 'contract.test.good-two' }, badOne: { code: 'Bad.Code' }, goodThree: { code: 'contract.test.good-three' } };
  addPackage(root, 'omx-dsp', { 'codes.json': owned({ TEST_CODES: { kind: 'codes', doc: 'test codes', codes } }) });
  const read = loadContractDir({ dir: root });
  assert.deepEqual(Object.keys(read.items.get('TEST_CODES').item.codes).sort(), ['goodOne', 'goodThree', 'goodTwo']);
  assert.equal(read.refusals.length, 1);
  assert.equal(read.refusals[0].entry, 'TEST_CODES.badOne');
  assert.equal(read.refusals[0].file, 'omx-dsp/codes.json');
  assert.match(read.refusals[0].message, /pattern/);
});

test('contract.item.duplicate: two packages declare one name', () => {
  const root = withData(installed());
  addPackage(root, 'omx-dsp', { 'x.json': owned({ STANDARD_QUANTA: scalar(1) }) });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.itemDuplicate);
});

test('contract.item.prefix: an item of a domain that does not start with its domain\'s name', () => {
  const root = installed();
  const doc = { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://openmixer.org/contract/panel', 'x-omx-contract': CONTRACT_FORMAT, info: { title: 'The panel', version: '1.0.0', 'x-owner': 'omx-panel', 'x-stability': 'experimental' }, components: { schemas: { WIDGETS: { description: 'The widgets.', oneOf: [{ const: 'knob', title: 'knob', 'x-code': 0 }] } } } };
  mkdirSync(join(root, 'panel'));
  writeFileSync(join(root, 'panel', 'panel.json'), JSON.stringify(doc));
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.itemPrefix);
});

test('contract.kernel.duplicate: two packages each install a file of one kernel, even with names of their own', () => {
  const root = installed();
  addPackage(root, 'omx-dsp', { 'kernels/hrp.json': { ...owned({}), controls: [{ name: 'amount', kind: 'travel', doc: 'the kernel\'s row', travel: { min: 0, max: 1, unit: 'none' } }] } });
  addPackage(root, 'openmixer', { 'kernels/hrp.json': { ...owned({}), controls: [{ name: 'consoleOnly', kind: 'travel', doc: 'a console row', travel: { min: 0, max: 1, unit: 'none' } }] } });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.kernelDuplicate);
  const other = installed();
  addPackage(other, 'openmixer', { 'kernels/console_hrp.json': { ...owned({}), controls: [{ name: 'consoleOnly', kind: 'travel', doc: 'a console row', travel: { min: 0, max: 1, unit: 'none' } }] } });
  assert.ok(loadContractDir({ dir: other }).items.has('CONSOLE_HRP_CONSOLE_ONLY_RANGE'), 'a kernel of its own is read');
});

test('contract.ref.unresolved and contract.ref.undeclared, and a reference its requires names is read', () => {
  let root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': owned({ TEST_A: scalar({ ref: 'NO_SUCH_ITEM' }) }) });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.refUnresolved);
  // omx-plugins refers to an omx-dsp item: refused unless its requires names omx-dsp
  root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': owned({ TEST_A: scalar(3) }) }, '0.21.0');
  addPackage(root, 'omx-plugins', { 'y.json': owned({ TEST_B: scalar({ ref: 'TEST_A' }) }) });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.refUndeclared);
  root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': owned({ TEST_A: scalar(3) }) }, '0.21.0');
  addPackage(root, 'omx-plugins', { 'y.json': owned({ TEST_B: scalar({ ref: 'TEST_A' }), TEST_C: scalar({ ref: 'ORACLE_TONE.hz' }) }, ['omx-dsp']) });
  const r = resolveData(loadContractDir({ dir: root }));
  assert.equal(r.get('TEST_B').value, 3);
  assert.equal(r.get('TEST_C').value, r.get('ORACLE_TONE').value.hz, 'an item of omx-contract needs no requires');
});

test('contract.package.absent from a file\'s requires (a name, no version: any installed omx-dsp is read), and from the consumer\'s needs', () => {
  let root = installed();
  addPackage(root, 'omx-plugins', { 'y.json': owned({ TEST_B: scalar(1) }, ['omx-dsp']) });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.packageAbsent);
  root = installed();
  addPackage(root, 'omx-dsp', { 'x.json': owned({ TEST_A: scalar(3) }) }, '0.20.9');
  addPackage(root, 'omx-plugins', { 'y.json': owned({ TEST_B: scalar(1) }, ['omx-dsp']) });
  assert.equal(loadContractDir({ dir: root }).items.get('TEST_B').pkg, 'omx-plugins', 'no floor is held: the installed omx-dsp is the one read');
  root = installed();
  assert.equal(refusalOf({ dir: root, needs: { 'omx-dsp': '>= 0.21.0' } }), CONTRACT_CODES.packageAbsent);
  assert.equal(refusalOf({ dir: root, needs: { 'omx-contract': '>= 99.0.0' } }), CONTRACT_CODES.packageTooOld);
  assert.equal(loadContractDir({ dir: root, needs: { 'omx-contract': `>= ${VERSION}` } }).items.size, DATA_ITEMS);
});

test('a refusal stops the whole read: the CLI prints the code first, as JSON with --json, and renders nothing', () => {
  const root = withData(installed());
  addPackage(root, 'omx-dsp', { 'x.json': owned({ STANDARD_QUANTA: scalar(1) }) });
  const out = join(SCRATCH, 'render-out');
  const r = spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), 'render', '--target', 'c', '--out', out, '--contract-dir', root, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).code, 'contract.item.duplicate');
  assert.match(r.stderr, /^contract\.item\.duplicate /);
  assert.equal(existsSync(out), false, 'no partial render');
  const u = spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), 'fmt', '--contract-dir', root], { encoding: 'utf8' });
  assert.equal(u.status, 2, 'fmt never writes an installed directory');
});

test('the schema words: requires is a sorted list of names, source a closed object of links; both validate in data/ too', () => {
  const probs = (doc, rel = 'data/x.json') => [...new Set(fileProblems({ rel, text: '', doc }).map((p) => `${p.item}:${p.rule}`))];
  const base = { $schema: '../schema/omx-contract.schema.json' };
  const link = 'include/omx-dsp/eq_design.h#OMX_EQ_LOWPASS_HANDOVER_Q_PEAK';
  assert.deepEqual(probs({ ...base, requires: ['omx-dsp'], source: { impl: link }, A: scalar(1, { source: { from: link, impl: [link, 'src/a.c#omx_a_plan'] } }) }), []);
  assert.deepEqual(probs({ ...base, A: scalar(1, { source: { from: { max: link }, impl: link, at: 'openmixer@6ee8a9b' } }) }), []);
  assert.deepEqual(probs({ ...base, A: scalar(1, { source: { impl: 'include/omx-dsp/eq_design.h#enum omx_eq_kind' } }) }), []);
  assert.deepEqual(probs({ ...base, A: scalar(1, { source: { impl: 'src/x.h#omx_hrp_family_search[guitar].maxVoices' } }) }), []);
  assert.deepEqual(probs({ ...base, requires: { 'omx-dsp': '>= 0.21.0' } }), ['requires:schema'], 'a map of floors');
  assert.deepEqual(probs({ ...base, requires: [] }), ['requires:schema'], 'an empty list: absent is the one form');
  assert.deepEqual(probs({ ...base, requires: ['omx-dsp', 'omx-dsp'] }), ['requires:schema'], 'a name twice');
  assert.deepEqual(probs({ ...base, source: { impl: 'no-hash-here' } }), ['source:schema']);
  assert.deepEqual(probs({ ...base, source: { impl: link, extra: 1 } }), ['source:schema']);
  assert.deepEqual(probs({ ...base, A: scalar(1, { source: { from: link } }) }).length > 0, false, 'from alone is a source');
  assert.deepEqual(probs({ ...base, A: scalar(1, { source: { at: 'not a package' } }) }), ['A:schema']);
  const kernel = { $schema: '../../schema/omx-contract.schema.json', source: { impl: link },
    controls: [{ name: 'a', kind: 'travel', source: { impl: link }, doc: 'a', travel: { min: 0, max: 1, unit: 'none' } },
      { name: 'b', kind: 'travel', table: 'K_T', source: { impl: link }, travel: { min: 0, max: 1, unit: 'none' } }], tables: { K_T: { doc: 't' } } };
  assert.deepEqual(probs(kernel, 'data/kernels/k.json'), ['-:shape'], 'a table field carries no source of its own');
  delete kernel.controls[1].source;
  assert.deepEqual(probs(kernel, 'data/kernels/k.json'), []);
  assert.equal(loadData(null, { 'data/x.json': JSON.stringify({ ...base, requires: ['omx-dsp'], source: { impl: link }, A: scalar(1) }) }).items.size, 1, 'requires and source declare no item');
});

test('the schema states its version, its major is the package\'s', () => {
  assert.match(SCHEMA_VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(SCHEMA_MAJOR, Number(VERSION.split('.')[0]));
  // no directory carries it (owner ruling 2026-11-25): the install has no major, the .pc only the contract directory
  const makefile = spawnSync('make', ['-s', '-C', ROOT, '-pn', 'install'], { encoding: 'utf8' }).stdout;
  assert.match(makefile, /install-contract-dir\.sh --owner omx-contract \S+ \S+ contract( [a-z]+)+$/m, 'the install of omx-contract names no major');
  assert.doesNotMatch(makefile, /^SCHEMA_MAJOR :?=/m, 'the Makefile holds no schema major');
  const pc = readFileSync(join(ROOT, 'omx-contract.pc.in'), 'utf8');
  assert.match(pc, /^contractdir=@CONTRACTDIR@$/m);
  assert.doesNotMatch(pc, /schema_major|@SCHEMA_MAJOR@/, 'no schema_major variable');
});

test('the codes are the contract domain\'s: its item holds every code once, valid, and no render carries them', () => {
  const doc = contractCodesDoc();
  assert.deepEqual(fileProblems({ rel: 'contract.d/contract/contract.json', text: '', doc }), []);
  const codes = Object.values(CONTRACT_CODES);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((c) => /^contract\.[a-z]+\.[a-z-]+$/.test(c)));
  assert.equal(loadData(DATA).items.has('CONTRACT_CODES'), false);
  assert.ok(!readFileSync(join(ROOT, 'include/omx-contract/numbers.h'), 'utf8').includes('contract.dir.absent'));
});

test('a scanned plugin descriptor is no declaration: contract.origin.misplaced, the whole read', () => {
  const root = installed();
  const scanned = JSON.parse(readFileSync(join(ROOT, 'examples/descriptors/scanned-clap-unknown.json'), 'utf8'));
  addPackage(root, 'omx-plugins', { 'plugins/a.json': owned({ TEST_A: scalar(1) }), 'plugins/b.json': scanned });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.originMisplaced);
});

// The links codes are raised in test/links.test.mjs, the descriptor codes in test/descriptor.test.mjs and the verb
// codes in test/verbs.test.mjs and the override codes in test/override.test.mjs; every other reader code must have its arm here.
test('every reader refusal code was raised by an arm above (a code with no arm is a column with no reader)', () => {
  const reader = Object.entries(CONTRACT_CODES).filter(([k]) => !k.startsWith('source') && !k.startsWith('descriptor') && !k.startsWith('override') && !k.startsWith('verb') && !k.startsWith('role') && !k.startsWith('requires') && !k.startsWith('owner')).map(([, c]) => c);
  const elsewhere = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/codes-raised-elsewhere.json'), 'utf8')).codes;
  // retired by the devel wave 2026-11-24 (no schema floor is read): never raised, kept so no later code moves; the
  // reader names neither, which the second assertion holds
  const retired = [CONTRACT_CODES.schemaTooOld, CONTRACT_CODES.schemaFloorAbsent];
  assert.deepEqual(reader.filter((c) => !codesRaised.has(c) && !(c in elsewhere) && !retired.includes(c)), []);
  for (const f of ['src/lib/contract-dir.mts', 'bin/omx-contract.mjs', 'src/c/omx_domain.c']) assert.doesNotMatch(readFileSync(join(ROOT, f), 'utf8'), /schemaTooOld|schemaFloorAbsent|SCHEMA_TOO_OLD|SCHEMA_FLOOR_ABSENT/, `${f} raises a retired code`);
  assert.ok(codesRaised.size >= 14);
});

test('a duplicate item, an unresolved or undeclared ref and a faulty file drop alone, cascading; the rest of the read goes on (owner ruling 2026-12-06)', () => {
  const root = withData(installed());
  // the duplicate: the first declaration stands, the later one is dropped by name
  addPackage(root, 'omx-dsp', { 'x.json': owned({ STANDARD_QUANTA: scalar(1), TEST_OK: scalar(5), TEST_BAD: scalar({ ref: 'NO_SUCH_ITEM' }), TEST_DEP: scalar({ ref: 'TEST_BAD' }) }) });
  // a file whose own hash lies: that file is dropped, the other files are read
  addPackage(root, 'omx-plugins', { 'y.json': owned({ TEST_Y: scalar(7) }) });
  writeFileSync(join(pkgDir(root, 'omx-plugins'), 'y.json'), JSON.stringify({ tampered: true }));
  const read = loadContractDir({ dir: root });
  assert.ok(read.items.has('TEST_OK'), 'the good entry is read');
  assert.ok(!read.items.has('TEST_BAD') && !read.items.has('TEST_DEP'), 'the bad ref and what refers to it are dropped');
  const named = read.refusals.map((r) => `${r.entry}:${r.rule}`).sort();
  assert.ok(named.includes(`STANDARD_QUANTA:${CONTRACT_CODES.itemDuplicate}`));
  assert.ok(named.includes(`TEST_BAD:${CONTRACT_CODES.refUnresolved}`));
  assert.ok(named.includes(`TEST_DEP:${CONTRACT_CODES.refUnresolved}`), 'the cascade names the dependant');
  assert.ok(named.includes(`*:${CONTRACT_CODES.manifestMismatch}`), 'the faulty file is named');
  assert.ok(read.items.has('STANDARD_QUANTA'), 'the first declaration of the duplicate stands');
});

/** A domain `probe` in `root` holding a range, a sheet and a scalar: what a consumer reads besides words. */
function addProbeDomain(root) {
  mkdirSync(join(root, 'probe'), { recursive: true });
  writeFileSync(join(root, 'probe', 'probe.json'), `${JSON.stringify({
    $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://openmixer.org/contract/probe', 'x-omx-contract': '0.23',
    info: { title: 'A probe domain', version: '0.1.0', 'x-owner': 'omx-contract', 'x-stability': 'experimental' },
    components: { schemas: {
      PROBE_TRAVELS: { description: 'a probe range', 'x-since': '0.1.0', type: 'object', properties: {
        gainDb: { minimum: -12, maximum: 12, default: 0, 'x-unit': 'dB' }, timeMs: { minimum: 1, maximum: 500, 'x-unit': 'ms', 'x-scale': 'log' } } },
      PROBE_SHEET: { description: 'a probe sheet', 'x-since': '0.1.0', 'x-kind': 'sheet', 'x-file': 'probe.json', 'x-value': { bpmMin: 30, bpmMax: 300 } },
      PROBE_LIMIT: { description: 'a probe scalar', 'x-since': '0.1.0', 'x-kind': 'scalar', 'x-file': 'probe.json', 'x-unit': 'ms', 'x-value': 250 },
      PROBE_RUNTIME: { description: 'a run-time-only sheet: no x-file', 'x-since': '0.1.0', 'x-kind': 'sheet', 'x-value': { ANY_KEY: 1 } },
      PROBE_HEAD: { description: 'a sheet with an x-file and no data form (a list of words, as gestures holds)', 'x-since': '0.1.0', 'x-kind': 'sheet', 'x-file': 'probe.json', 'x-value': { inputs: ['tap', 'drag'] } },
    } },
  }, null, 2)}\n`);
}

test('the default read of a domain carries its range, sheet and scalar: the TS module a consumer imports exports them (min, max, default, unit)', async () => {
  const root = installed();
  addProbeDomain(root);
  const read = loadContractDir({ dir: root });
  assert.deepEqual(read.items.get('PROBE_TRAVELS')?.item.fields, {
    gainDb: { min: -12, max: 12, unit: 'dB', default: 0 }, timeMs: { min: 1, max: 500, unit: 'ms', scale: 'log' } });
  const out = mkdtempSync(join(SCRATCH, 'probe-ts-'));
  assert.equal(await main(['render', '--target', 'ts', '--contract-dir', root, '--out', out]), 0);
  const mod = await import(join(out, 'omx-contract.js'));
  assert.equal(mod.PROBE_TRAVELS.gainDb.min, -12, 'a consumer reads the range\'s min');
  assert.equal(mod.PROBE_TRAVELS.gainDb.max, 12);
  assert.equal(mod.PROBE_TRAVELS.gainDb.default, 0);
  assert.equal(mod.PROBE_TRAVELS.gainDb.unit, 'dB');
  assert.deepEqual(mod.PROBE_SHEET, { bpmMin: 30, bpmMax: 300 });
  assert.equal(mod.PROBE_LIMIT, 250);
  assert.equal(mod.PROBE_RUNTIME, undefined, 'a sheet with no x-file is read at run time only, never rendered');
  assert.equal(mod.PROBE_HEAD, undefined, 'a sheet with no data form is read at run time only, never rendered');
  assert.deepEqual(read.runtimeOnly.map((r) => r.entry), ['PROBE_HEAD'], 'and the read names it');
  assert.deepEqual(read.refusals, [], 'never refused');
  const json = mkdtempSync(join(SCRATCH, 'probe-json-'));
  assert.equal(await main(['render', '--target', 'json', '--contract-dir', root, '--out', json]), 0);
  assert.deepEqual(JSON.parse(readFileSync(join(json, 'omx-contract.json'), 'utf8')).items.PROBE_SHEET.value, { bpmMin: 30, bpmMax: 300 });
});

test('contract.item.duplicate: a domain sheet that a package also declares is refused, never declared twice', () => {
  const root = installed();
  addProbeDomain(root);
  addPackage(root, 'omx-dsp', { 'x.json': owned({ PROBE_LIMIT: scalar(250) }) });
  assert.equal(refusalOf({ dir: root }), CONTRACT_CODES.itemDuplicate);
});
