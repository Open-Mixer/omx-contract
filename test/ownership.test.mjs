// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The ownership gate (docs/contract-dir.md "What omx-contract owns"), through its command line on a scratch copy of the
 * repository whose HEAD is the base: clean on the committed tree, and red, by name, on a new item, a new word inside an
 * existing item, a schema enum word, a line added to moving-out, an item moved back to owned, a grow exception beyond
 * its ruling, a duplicate or junk line, and a base git cannot read.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { MOVED_RESOURCES, ROOT } from './helpers.mjs';
import { MOVED_OUT, domainDocuments, foreignWordProblems, ownershipProblems } from '../tools/check-ownership.mjs';

const TOOL = join(ROOT, 'tools', 'check-ownership.mjs');
let dir;
const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.org', '-c', 'commit.gpgsign=false', ...a], { stdio: 'ignore' });
const read = (rel) => readFileSync(join(dir, rel), 'utf8');
const write = (rel, text) => writeFileSync(join(dir, rel), text);
const editJson = (rel, f) => { const d = JSON.parse(read(rel)); f(d); write(rel, `${JSON.stringify(d, null, 2)}\n`); };
const editList = (rel, f) => write(rel, f(read(rel).split('\n')).join('\n'));
const run = (...extra) => {
  const r = spawnSync(process.execPath, [TOOL, '--root', dir, ...(extra.includes('--base') ? [] : ['--base', 'HEAD']), ...extra], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
};

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'ownership-'));
  for (const d of ['data', 'contract.d', 'schema', 'shapes', 'ownership', 'tools']) cpSync(join(ROOT, d), join(dir, d), { recursive: true });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
});
after(() => rmSync(dir, { recursive: true, force: true }));
// every case starts from the base
const reset = () => { git('checkout', '-q', '--', '.'); git('clean', '-qfd'); };

test('the committed tree is clean', () => {
  reset();
  const r = run();
  assert.equal(r.status, 0, r.out);
});

// data/ declares no item since W12: a new item is planted in a file of its own, a words item as
// data/resource-profile.json held one at 0.29.4 (the moved file, a fixture)
const plant = (items) => write('data/fake.json', `${JSON.stringify({ $schema: '../schema/omx-contract.schema.json', ...items }, null, 2)}\n`);
const KINDS = () => JSON.parse(readFileSync(MOVED_RESOURCES, 'utf8')).RESOURCE_KINDS;
// a word of a domain item: a oneOf entry, keyed in ownership/words.json by its title
const addWord = (domain, item, title) => editJson(`contract.d/${domain}/${domain}.json`, (d) => {
  const one = d.components.schemas[item].oneOf;
  one.push({ ...one[0], const: title.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), title, 'x-code': Math.max(...one.map((w) => w['x-code'])) + 1 });
});

test('a new item in neither list is red, named with its repository-relative file', () => {
  reset();
  plant({ FAKE_WORDS: KINDS() });
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /FAKE_WORDS \(data\/fake\.json\) is in neither/);
  assert.ok(!r.out.includes(dir), 'a message names a path relative to the repository');
});

test('a new word inside an existing item is red, named with the item and the word', () => {
  reset();
  addWord('law', 'LAW_KINDS', 'utilityX');
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /LAW_KINDS.*utilityX/);
  reset();
  addWord('meter', 'METER_KINDS', 'timeResponseX');
  r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /METER_KINDS.*timeResponseX/);
});

test('a new word in a schema enum is red, named by file and pointer', () => {
  reset();
  editJson('schema/omx-contract.schema.json', (d) => { d.$defs.meaning.enum.push('fake_meaning'); });
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /schema\/omx-contract\.schema\.json#.*meaning.*fake_meaning/);
  reset();
  editJson('shapes/travel.schema.json', (d) => { const find = (o) => { for (const v of Object.values(o)) { if (v && typeof v === 'object') { if (Array.isArray(v.enum)) { v.enum.push('fake_unit'); return true; } if (find(v)) return true; } } return false; }; assert.ok(find(d)); });
  r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /shapes\/travel\.schema\.json#.*fake_unit/);
});

test('the override family enum has left (Z1, #161), the side-file fields and render are on no list', () => {
  const moving = read('ownership/moving-out.txt');
  const owned = read('ownership/owned.txt');
  assert.doesNotMatch(owned + moving, /override.*family/, 'the families are omx-panel\'s: no enum of them here');
  assert.ok(!Object.keys(JSON.parse(read('ownership/words.json'))).some((k) => /override.*family/.test(k)), 'and no words of them');
  assert.doesNotMatch(moving, /^HOSTING_VERB_HOSTS$/m, 'the verb hosts left with V29: omx-clap\'s, on no list of omx-contract');
  for (const n of ['ulp', 'doc', 'laws', 'render']) {
    assert.ok(!new RegExp(`^${n}$`, 'm').test(owned + moving), `${n} is no item`);
  }
});

test('a name added to moving-out is red, against the base', () => {
  reset();
  plant({ NEW_THING: KINDS() });
  editList('ownership/moving-out.txt', (l) => [...l, 'NEW_THING']);
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /NEW_THING is added to ownership\/moving-out\.txt/);
});

// The moving-out list is empty since W12 and refused when it is not (the W12 tests below): no item stands on it to
// move back to owned, to grow a word or to leave with its words. An item that has moved is MOVED_OUT's, refused by its
// owner's name wherever it comes back.

// ownership/grow-exceptions.txt: a moving-out item grows only by the words a ruling names (GROW_RULED). The one ruled
// growth, OMX_PARAM_CONTRACT_UNITS (coordinator 2026-11-21), went with the item when it moved to omx-clap (V23d), so
// GROW_RULED is empty and so is the file: any entry is refused by name.
const EXC = 'ownership/grow-exceptions.txt';
const MOVED = 'OMX_PARAM_CONTRACT_UNITS | dbPerOct dbPerS dbtp lu | coordinator 2026-11-21: V23d not in this pass; vendor codes 260-263 so the clap layer compiles';

test('grow exception: an entry is refused by name, no item standing on the moving-out list', () => {
  reset();
  write(EXC, 'LAW_KINDS | utility_x | coordinator 2026-11-21: planted\n');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /grow-exceptions\.txt: LAW_KINDS is not on ownership\/moving-out\.txt/);
});

test('grow exception: an entry with no ruling text is refused', () => {
  reset();
  write(EXC, 'RESOURCE_KINDS | utility_x |\n');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /grow-exceptions\.txt: RESOURCE_KINDS names no ruling/);
});

test('grow exception: the moved units sheet\'s leftover entry is refused, and the empty file is green', () => {
  reset();
  write(EXC, `${MOVED}\n`);
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /grow-exceptions\.txt: OMX_PARAM_CONTRACT_UNITS is not on ownership\/moving-out\.txt: .*the file is empty/);
  write(EXC, '');
  r = run();
  assert.equal(r.status, 0, r.out);
});

test('a duplicate line and a junk line are red', () => {
  reset();
  editList('ownership/owned.txt', (l) => [...l, 'CONTRACT_CODES']);
  let r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /CONTRACT_CODES is listed twice/);
  reset();
  editList('ownership/owned.txt', (l) => [...l, 'not a name!']);
  r = run();
  assert.equal(r.status, 1);
  assert.match(r.out, /junk/);
});

test('a base git cannot read is a refusal by name', () => {
  reset();
  const r = spawnSync(process.execPath, [TOOL, '--root', dir, '--base', 'no-such-ref'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no-such-ref is no commit git can read/);
});

test('a base that predates the gate passes once; a base with the gate but no lists is a refusal', () => {
  reset();
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  git('rm', '-q', '-r', 'tools/check-ownership.mjs', 'ownership');
  git('commit', '-q', '-m', 'before the gate');
  git('tag', 'pre');
  git('checkout', '-q', head, '--', 'tools/check-ownership.mjs', 'ownership');
  let r = run('--base', 'pre');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /pre predates the ownership gate/);
  git('rm', '-q', '-r', '-f', 'ownership');
  git('commit', '-q', '-m', 'the tool without its lists');
  git('tag', 'toolonly');
  git('checkout', '-q', head, '--', 'ownership');
  r = run('--base', 'toolonly');
  assert.equal(r.status, 2);
  assert.match(r.out, /toolonly carries the gate but no ownership\/moving-out\.txt/);
});

test('make ownership refuses when the base cannot be fetched', () => {
  const r = spawnSync('make', ['-C', ROOT, 'ownership', 'OWNERSHIP_REMOTE=/nonexistent-remote'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /ownership: fetching the base from \/nonexistent-remote main failed/);
});

// W12 (owner ruling 2026-12-21): the last six items of omx-contract#81 moved to their
// owners, so ownership/moving-out.txt is empty and stays empty, and a moved item never comes back: declared again here,
// listed as owned or listed as moving out, it is refused by name with the owner that holds it now (MOVED_OUT).
const W12 = { STANDARD_SAMPLE_RATES: 'omx-dsp', STANDARD_QUANTA: 'omx-dsp', RESOURCE_KINDS: 'plugin-hostd-protocol', RESOURCE_UNITS: 'plugin-hostd-protocol', RESOURCE_BASES: 'plugin-hostd-protocol', RESOURCE_HINTS: 'plugin-hostd-protocol' };
const RE_LIST = (rel) => readFileSync(join(ROOT, rel), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const PARAM_SCALES_DOC = () => JSON.parse(read('contract.d/param/param.json')).components.schemas.PARAM_SCALES;
// the scratch repository's first commit: a test above commits bases of its own, so HEAD is not the tree these start from
const first = () => execFileSync('git', ['-C', dir, 'rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).trim();
const resetFirst = () => { git('checkout', '-q', first(), '--', '.'); git('clean', '-qfd'); };
const runFirst = () => run('--base', first());

test('W12: the committed moving-out list is empty, and no moved item is declared or listed here', () => {
  assert.deepEqual(RE_LIST('ownership/moving-out.txt'), []);
  for (const n of Object.keys(W12)) assert.ok(!RE_LIST('ownership/owned.txt').includes(n), n);
});

test('W12: a moved item declared here again is refused, naming the owner that holds it', () => {
  resetFirst();
  write('data/rates.json', `${JSON.stringify({ $schema: '../schema/omx-contract.schema.json', STANDARD_QUANTA: { kind: 'list', doc: 'Back.', unit: 'none', values: [32, 64] } }, null, 2)}\n`);
  const r = runFirst();
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /STANDARD_QUANTA \(data\/rates\.json\) moved to omx-dsp/);
});

test('W12: a moved item listed as owned, or as moving out, is refused by name with its owner', () => {
  for (const rel of ['ownership/owned.txt', 'ownership/moving-out.txt']) {
    resetFirst();
    editList(rel, (l) => [...l, 'RESOURCE_HINTS']);
    const r = runFirst();
    assert.equal(r.status, 1, `${rel}: ${r.out}`);
    assert.match(r.out, new RegExp(`${rel.replace(/[./]/g, '\\$&')}: RESOURCE_HINTS moved to plugin-hostd-protocol`), rel);
  }
});

test('W12: any name on moving-out.txt is refused: every move of #81 is done and the list stays empty', () => {
  resetFirst();
  const s = PARAM_SCALES_DOC();
  assert.ok(s, 'PARAM_SCALES is in the param domain');
  editList('ownership/owned.txt', (l) => l.filter((n) => n !== 'PARAM_SCALES'));
  editList('ownership/moving-out.txt', (l) => [...l, 'PARAM_SCALES']);
  const r = runFirst();
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /ownership\/moving-out\.txt: PARAM_SCALES: the list stays empty/);
});

test('W12: ownershipProblems names a MOVED_OUT item declared or listed, with its owner, and any moving-out name', () => {
  const decl = new Map([['STANDARD_SAMPLE_RATES', { file: 'data/x.json', words: [] }]]);
  const p = ownershipProblems(decl, { owned: new Set(['RESOURCE_UNITS']), moving: new Set(['PARAM_SCALES']), words: {} }, null);
  assert.ok(p.some((m) => m === 'STANDARD_SAMPLE_RATES (data/x.json) moved to omx-dsp: it is declared there, never here again'), p.join('\n'));
  assert.ok(p.some((m) => m === 'ownership/owned.txt: RESOURCE_UNITS moved to plugin-hostd-protocol: an item moves out, never back'), p.join('\n'));
  assert.ok(p.some((m) => m.startsWith('ownership/moving-out.txt: PARAM_SCALES: the list stays empty')), p.join('\n'));
  assert.equal(MOVED_OUT.size, 6);
  assert.throws(() => ownershipProblems([], { owned: new Set(), moving: new Set(), words: {} }, null), /decl is a Map/);
});

// One owner per word item (W5): an item that declares another domain's words again is refused, by
// item and file; a word taken from a word, and an item built from its own domain's items, stay allowed.
const PIN = 'https://openmixer.org/contract/pin#/components/schemas/PIN_VERDICTS';
const restating = (description = 'The verdicts, ours.') => ({
  description,
  'x-since': '0.1.0',
  oneOf: [['in-process', 'inProcess'], ['isolated', 'isolated'], ['refused', 'refused']].map(([w, t], i) => ({ const: w, title: t, 'x-code': i, 'x-from': [{ $ref: PIN, 'x-term': t }] })),
});
const ownWords = (description) => ({ description, 'x-since': '0.1.0', oneOf: [{ const: 'a', title: 'a', 'x-code': 0 }, { const: 'b', title: 'b', 'x-code': 1 }] });
/** Lists the items the case adds as owned, and their words, so the only finding left is the one the case is about. */
const listed = (...names) => {
  editList('ownership/owned.txt', (l) => [...l.filter((x) => x !== ''), ...names, '']);
  execFileSync(process.execPath, [TOOL, '--root', dir, '--update']);
};
const otherTree = (schemas) => {
  const t = mkdtempSync(join(tmpdir(), 'ownership-domains-'));
  cpSync(join(dir, 'contract.d', 'meter'), join(t, 'xq'), { recursive: true });
  const doc = JSON.parse(readFileSync(join(t, 'xq', 'meter.json'), 'utf8'));
  rmSync(join(t, 'xq', 'meter.json'));
  writeFileSync(join(t, 'xq', 'xq.json'), `${JSON.stringify({ ...doc, $id: 'https://openmixer.org/contract/xq', info: { ...doc.info, 'x-owner': 'xq-owner' }, components: { schemas } }, null, 2)}\n`);
  return t;
};

test("an item of this tree's domains whose every word is x-from one item of another domain is red, named", () => {
  reset();
  editJson('contract.d/meter/meter.json', (d) => { d.components.schemas.METER_PIN_VERDICTS = restating(); });
  listed('METER_PIN_VERDICTS');
  const r = run('--base', first());
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /METER_PIN_VERDICTS \(contract\.d\/meter\/meter\.json\) restates pin's PIN_VERDICTS: every word is x-from it/);
});

test("an item whose description says it is another domain's words is red, named", () => {
  reset();
  editJson('contract.d/meter/meter.json', (d) => { d.components.schemas.METER_SAID = ownWords("The words of plugin-hostd-protocol's PIN_VERDICTS, which names them."); });
  listed('METER_SAID');
  const r = run('--base', first());
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /METER_SAID \(contract\.d\/meter\/meter\.json\): its description says it is plugin-hostd-protocol's PIN_VERDICTS/);
});

test('a word taken from a word, and an item of its own domain\'s words, stay green', () => {
  reset();
  editJson('contract.d/meter/meter.json', (d) => {
    const part = restating();
    part.oneOf.push({ const: 'ours', title: 'ours', 'x-code': 3 });
    d.components.schemas.METER_SOME_FROM = part;
    d.components.schemas.METER_OWN_WORDS = ownWords("The words of omx-contract's METER_KINDS that a bar shows.");
  });
  listed('METER_SOME_FROM', 'METER_OWN_WORDS');
  const r = run('--base', first());
  assert.equal(r.status, 0, r.out);
});

test("--domains checks another tree's contract.d alone: a restating item is red, its own words are green", () => {
  reset();
  let t = otherTree({ XQ_PIN_VERDICTS: restating("The verdict words of a pins file: the words of plugin-hostd-protocol's PIN_VERDICTS, which names them.") });
  let r = spawnSync(process.execPath, [TOOL, '--domains', t], { encoding: 'utf8' });
  rmSync(t, { recursive: true, force: true });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /XQ_PIN_VERDICTS \(xq\/xq\.json\) restates pin's PIN_VERDICTS/);
  assert.match(r.stderr, /XQ_PIN_VERDICTS \(xq\/xq\.json\): its description says it is plugin-hostd-protocol's PIN_VERDICTS/);
  t = otherTree({ XQ_OWN: ownWords('Words of xq alone.') });
  r = spawnSync(process.execPath, [TOOL, '--domains', t], { encoding: 'utf8' });
  rmSync(t, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /check-ownership: 1 domain, 1 item, none restates another domain's words/);
  r = spawnSync(process.execPath, [TOOL, '--domains', '/nonexistent-contract-d'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /\/nonexistent-contract-d holds no domain document/);
});

test('foreignWordProblems and domainDocuments, called: one finding per rule, none for the committed domains', () => {
  const doc = { $id: 'https://openmixer.org/contract/xq', info: { 'x-owner': 'xq-owner' }, components: { schemas: { XQ_V: restating("the words of plugin-hostd-protocol's PIN_VERDICTS") } } };
  const found = foreignWordProblems([{ rel: 'xq/xq.json', doc }]);
  assert.equal(found.length, 2, found.join('\n'));
  assert.deepEqual(foreignWordProblems(domainDocuments(join(ROOT, 'contract.d'))), []);
  assert.throws(() => domainDocuments('/nonexistent-contract-d'), /holds no domain document/);
});
