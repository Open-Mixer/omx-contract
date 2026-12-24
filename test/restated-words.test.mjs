// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The restated-words gate (docs/restated-words.md, lib/restated-words.mjs, `omx-contract restated-words`): a domain's
// word list written again in a consumer is refused, a word used alone is not. Arms: the rules over TS, C, Python and
// JSON; uses that are no restatement; the CLI over a scratch git tree, red then green; and the sabotage: a copy of the
// detector with its list rule broken misses the planted list this test refuses.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { domainDocs } from '../tools/unit-enum.mjs';
import { markedEnums, withoutRenders } from '../lib/word-marks.mjs';
import { allWordItems, isDeclarationOrRender, respellings, restatedFindings, restatedFindingsOf, wordItems } from '../lib/restated-words.mjs';
import { ROOT } from './helpers.mjs';

const METER = JSON.parse(readFileSync(join(ROOT, 'contract.d/meter/meter.json'), 'utf8'));
const ITEMS = wordItems([METER], ['METER_KINDS', 'METER_MEASUREMENTS']);
const rules = (file, text) => restatedFindings(file, text, ITEMS).map((f) => `${f.line}:${f.rule}`);

test('wordItems reads the items named from the documents, and refuses a name none holds', () => {
  assert.deepEqual(ITEMS.map((i) => i.item), ['METER_KINDS', 'METER_MEASUREMENTS']);
  assert.deepEqual(ITEMS[1].words.slice(0, 2), [{ word: 'peak', title: 'peak' }, { word: 'true-peak', title: 'truePeak' }]);
  assert.throws(() => wordItems([METER], ['METER_NOPE']), /METER_NOPE/);
});

test('respellings: the underscore spelling of each hyphenated word, never the title', () => {
  const r = respellings(ITEMS[1]);
  assert.equal(r.get('true_peak'), 'true-peak');
  assert.equal(r.get('lufs_m'), 'lufs-m');
  assert.equal(r.get('gain_reduction'), 'gain-reduction');
  assert.ok(!r.has('truePeak') && !r.has('peak'), 'a title and an unhyphenated word are no respelling');
});

test('a restated list is found in TS, C, Python and JSON, as an array, a set, a tuple, an enum or a map keyed by the words', () => {
  assert.deepEqual(rules('a.ts', "export const LEVEL = ['peak', 'rms', 'vu', 'ppm', 'lufs'] as const;\n"), ['1:restated-list']);
  assert.deepEqual(rules('a.ts', "const P = new Set(['peak', 'true-peak']);\n"), ['1:restated-list']);
  assert.deepEqual(rules('a.c', 'static const char *k[] = {\n  "level",\n  "gain-reduction",\n};\n'), ['2:restated-list']);
  assert.deepEqual(rules('a.py', "KINDS = ('level', 'gain-reduction')\n"), ['1:restated-list']);
  assert.deepEqual(rules('a.json', '{ "enum": ["gain-reduction", "level"] }\n'), ['1:restated-list']);
  assert.deepEqual(rules('a.ts', "const UNIT = { 'true-peak': 'dBTP', 'lufs-m': 'LUFS' };\n"), ['1:restated-list']);
  // the ids as titles are the same list
  assert.deepEqual(rules('a.ts', "export const METER_KINDS = ['level', 'gainReduction'] as const;\n"), ['1:restated-list']);
});

test('a respelt word is found; a use of a word, a value after a key, a case label, a comment span and one word are not', () => {
  assert.deepEqual(rules('a.json', '{ "kind": "gain_reduction" }\n'), ['1:respelt-word']);
  // a map keyed by the underscore spelling, its values the words (a respelling table): the key is the finding
  assert.deepEqual(rules('a.mjs', "const W = { gain_reduction: 'gain-reduction', level: 'level' };\n"), ['1:respelt-word']);
  assert.deepEqual(rules('a.mjs', "const s = 'x gain_reduction: y';\n"), [], 'inside a string it is no key');
  // a descriptor's meters: each word is the value of its key, a use the schema validates
  assert.deepEqual(rules('d.json', '{ "meters": [\n { "kind": "level", "measurement": "peak" },\n { "kind": "gain-reduction", "measurement": "gain-reduction" }\n] }\n'), []);
  assert.deepEqual(rules('a.ts', "switch (k) { case 'level': return 1; case 'gain-reduction': return 2; }\n"), []);
  assert.deepEqual(rules('a.ts', '// a `level` meter in dBFS, a `gain-reduction` meter in dB\n'), []);
  assert.deepEqual(rules('a.ts', "if (m.kind === 'gain-reduction') x(['peak']);\n"), []);
  assert.deepEqual(rules('a.ts', "type F = Pick<S, 'meters' | 'level' | 'gainReduction'>;\n"), []);
});

test('the CLI: a tree that writes the list again exits 1 naming file and line; the same tree reading it exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    writeFileSync(join(dir, 'm.ts'), "export const MEASUREMENTS = ['peak', 'true-peak', 'lufs-m'];\n");
    writeFileSync(join(dir, 'm.test.ts'), "const ORACLE = ['peak', 'true-peak'];\n");
    execFileSync('git', ['-C', dir, 'add', '.']);
    const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), 'restated-words', dir, '--item', 'METER_KINDS', '--item', 'METER_MEASUREMENTS', ...a], { encoding: 'utf8' });
    const red = cli();
    assert.equal(red.status, 1, red.stderr);
    assert.match(red.stderr, /^m\.ts:1: restated-list: 3 words of METER_MEASUREMENTS/m);
    assert.doesNotMatch(red.stderr, /m\.test\.ts/, 'a test file is not read');
    writeFileSync(join(dir, 'm.ts'), "import { METER_MEASUREMENTS_WORDS } from '@openmixer/omx-contract';\nexport const MEASUREMENTS = METER_MEASUREMENTS_WORDS;\n");
    const green = cli();
    assert.equal(green.status, 0, green.stderr);
    // an installed contract directory is read the same: the domain where make install puts it
    const installed = mkdtempSync(join(tmpdir(), 'restated-words-dir-'));
    try {
      execFileSync('sh', [join(ROOT, 'tools/install-contract-dir.sh'), '--domain', join(ROOT, 'contract.d/meter'), installed, 'omx-contract'], { stdio: 'ignore' });
      writeFileSync(join(dir, 'm.ts'), "export const K = ['level', 'gain-reduction'];\n");
      const again = cli('--contract-dir', installed);
      assert.equal(again.status, 1, again.stderr);
      assert.match(again.stderr, /m\.ts:1: restated-list: 2 words of METER_KINDS/);
    } finally {
      rmSync(installed, { recursive: true, force: true });
    }
    assert.equal(cli('--item').status, 2, 'an empty item name is a usage error');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sabotage: a copy of the detector whose list rule needs 99 words misses the list the arms above refuse', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-sabotage-'));
  try {
    const src = readFileSync(join(ROOT, 'lib/restated-words.mjs'), 'utf8');
    assert.match(src, /p\.words\.size >= 2/, 'positive control: the rule is where the sabotage aims');
    cpSync(join(ROOT, 'lib'), join(dir, 'lib'), { recursive: true });
    cpSync(join(ROOT, 'schema'), join(dir, 'schema'), { recursive: true });
    writeFileSync(join(dir, 'lib/restated-words.mjs'), src.replace('p.words.size >= 2', 'p.words.size >= 99'));
    const broken = await import(pathToFileURL(join(dir, 'lib/restated-words.mjs')).href);
    const text = "export const LEVEL = ['peak', 'rms', 'vu', 'ppm'] as const;\n";
    assert.equal(restatedFindings('a.ts', text, ITEMS).length, 1, 'the real detector refuses it');
    assert.equal(broken.restatedFindings('a.ts', text, ITEMS).length, 0, 'the broken one does not: the arm above would go red');
    writeFileSync(join(dir, 'f.ts'), text);
    assert.equal(restatedFindingsOf([join(dir, 'f.ts')], ITEMS).length, 1, 'read from disk the same');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// W1 (contract single-definition audit 2026-12-21, N8): the gate over every words item, a map told from a record, the
// declarations and renders left out, and the --known ratchet
const PLANTED = { $id: 'https://openmixer.org/contract/planted.json', components: { schemas: {
  PLANTED_SHAPES: { 'x-kind': 'words', oneOf: [{ const: 'low-shelf', title: 'lowShelf' }, { const: 'peaking', title: 'peaking' }, { const: 'high-shelf', title: 'highShelf' }] },
  PLANTED_CODES: { oneOf: [{ const: 'planted.absent', title: 'absent', 'x-resp': 404 }, { const: 'planted.busy', title: 'busy', 'x-resp': 409 }] },
  PLANTED_VERBS: { 'x-kind': 'verbs', oneOf: [{ const: 'planted-open', title: 'plantedOpen' }, { const: 'planted-close', title: 'plantedClose' }] },
  PLANTED_ARCHES: { 'x-kind': 'set', oneOf: [{ const: 'x86_64', title: 'x8664' }, { const: 'aarch64', title: 'aarch64' }] },
  PLANTED_CLASSES: { 'x-kind': 'words', oneOf: [{ const: 'x86-64', title: 'x8664' }, { const: 'rpi5', title: 'rpi5' }] },
  PLANTED_FIELDS: { 'x-kind': 'words', oneOf: [{ const: 'name', title: 'name' }, { const: 'unit', title: 'unit' }] },
  PLANTED_TERMS: { 'x-kind': 'terms', oneOf: [{ const: 'term-a', title: 'termA' }, { const: 'term-b', title: 'termB' }] },
} } };
const ALL = allWordItems([PLANTED, METER]);
const allRules = (file, text) => restatedFindings(file, text, ALL).map((f) => `${f.line}:${f.rule}:${f.item}`);

test('allWordItems: every codes, words, set and verbs item, each once; a format\'s terms are not its words', () => {
  const names = ALL.map((i) => i.item);
  for (const n of ['PLANTED_SHAPES', 'PLANTED_CODES', 'PLANTED_VERBS', 'PLANTED_ARCHES', 'METER_KINDS', 'METER_MEASUREMENTS']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('PLANTED_TERMS'), 'terms are left out');
  assert.equal(new Set(names).size, names.length, 'each item once');
  assert.equal(allWordItems([PLANTED, PLANTED]).length, allWordItems([PLANTED]).length, 'a name two documents hold is the first one');
});

test('every words kind is guarded: a list of words, of codes and of verbs is each a restatement', () => {
  assert.deepEqual(allRules('a.ts', "const S = ['low-shelf', 'peaking'];\n"), ['1:restated-list:PLANTED_SHAPES']);
  assert.deepEqual(allRules('a.py', "CODES = ('planted.absent', 'planted.busy')\n"), ['1:restated-list:PLANTED_CODES']);
  assert.deepEqual(allRules('a.c', 'static const char *v[] = { "planted-open", "planted-close" };\n'), ['1:restated-list:PLANTED_VERBS']);
  assert.deepEqual(allRules('a.ts', "const T = ['term-a', 'term-b'];\n"), [], 'a term list is no words item');
});

test('a map keyed by the words is a restatement; a record whose fields include two words is not, nor any JSON object', () => {
  assert.deepEqual(allRules('a.ts', "const GAIN = { 'low-shelf': 1, 'high-shelf': 2 };\n"), ['1:restated-list:PLANTED_SHAPES']);
  assert.deepEqual(allRules('a.ts', "const r = { 'name': 'x', 'unit': 'dB', 'min': 0 };\n"), [], 'a field beside them: a record');
  assert.deepEqual(allRules('a.ts', "const r = { 'name': 'x', 'unit': 'dB', min: 0 };\n"), [], 'a bare key beside them: a record');
  assert.deepEqual(allRules('a.json', '{ "name": "x", "unit": "dB" }\n'), [], 'a JSON object\'s keys are its fields');
  assert.deepEqual(allRules('a.json', '{ "required": ["name", "unit"] }\n'), ['1:restated-list:PLANTED_FIELDS'], 'a JSON list is still a copy');
});

test('an underscore spelling another item declares as its own word is that word, not a respelling', () => {
  assert.deepEqual(allRules('a.json', '{ "arch": "x86_64" }\n'), []);
  assert.deepEqual(rules('a.json', '{ "kind": "gain_reduction" }\n'), ['1:respelt-word'], 'positive control: a respelling no item declares');
});

// One list, several items that hold words of it (underOneItem): each `item:words` pair is an item of its own
const itemsOf = (spec) => Object.entries(spec).map(([item, words]) => ({ item, words: words.split(' ').map((w) => ({ word: w, title: w })) }));
const lines = (find, text, spec) => find('a.ts', text, itemsOf(spec)).map((f) => `${f.line}:${f.item}: ${f.message}`);
const UNITS = "const U = [\n  'hz',\n  'ms', 's',\n  'ratio',\n];\n";
const UNITS_OLD = { ITEM_ALL: 'hz ms s ratio' };
// a domain served later, as its words stand to the ones the list was found by: a part of them, the same, more of them
const LATER = { ITEM_PART: 'ms s bytes', ITEM_SAME: 'ratio s ms hz', ITEM_MORE: 'hz ms s ratio bytes' };

test('a list that is a part of another item\'s list is no second finding, and the line names it, its words and its place', () => {
  const read = 'read the list from the domain';
  assert.deepEqual(lines(restatedFindings, UNITS, { ITEM_PART: 'ms s bytes', ...UNITS_OLD }),
    [`2:ITEM_ALL: 4 words of ITEM_ALL written again (hz, ms, s, ratio): ${read}; the same list holds 2 words of ITEM_PART (ms, s; line 3)`]);
  assert.deepEqual(lines(restatedFindings, UNITS, { ITEM_PART: 'ms s', ...UNITS_OLD, ITEM_LAST: 's ratio' }),
    [`2:ITEM_ALL: 4 words of ITEM_ALL written again (hz, ms, s, ratio): ${read}; the same list holds 2 words of ITEM_PART (ms, s; line 3), 2 words of ITEM_LAST (s, ratio; line 3)`]);
});

test('two items that hold the same words of a list are one finding, under the first item given, and the line names both', () => {
  const two = [...wordItems([PLANTED], ['PLANTED_SHAPES']), { item: 'PLANTED_AGAIN', words: [{ word: 'peaking', title: 'peaking' }, { word: 'low-shelf', title: 'lowShelf' }] }];
  const found = restatedFindings('a.ts', "const S = ['low-shelf', 'peaking'];\n", two);
  assert.deepEqual(found.map((f) => f.item), ['PLANTED_SHAPES']);
  assert.match(found[0].message, /; the same list holds 2 words of PLANTED_AGAIN \(peaking, low-shelf; line 1\)$/);
});

test('two items that share words of a list and each have one of their own are both a finding', () => {
  const found = restatedFindings('a.ts', UNITS, itemsOf({ ITEM_LOW: 'hz ms s', ITEM_HIGH: 'ms s ratio' }));
  assert.deepEqual(found.map((f) => `${f.line}:${f.item}`), ['2:ITEM_LOW', '3:ITEM_HIGH']);
  assert.ok(found.every((f) => !f.message.includes('the same list holds')), 'neither covers the other');
});

test('a domain served later keeps the count of a tree nobody touched, whichever way its words stand to the list', () => {
  assert.equal(lines(restatedFindings, UNITS, UNITS_OLD).length, 1);
  for (const [item, words] of Object.entries(LATER)) for (const spec of [{ ...UNITS_OLD, [item]: words }, { [item]: words, ...UNITS_OLD }]) {
    const found = lines(restatedFindings, UNITS, spec);
    assert.equal(found.length, 1, `${Object.keys(spec)}: ${found}`);
    for (const name of Object.keys(spec)) assert.ok(found[0].includes(name), `${name} is named in ${found[0]}`);
  }
});

test('sabotage: each arm of underOneItem broken once turns the test of it red', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-sabotage-under-'));
  try {
    const src = readFileSync(join(ROOT, 'lib/restated-words.mjs'), 'utf8');
    cpSync(join(ROOT, 'lib'), join(dir, 'lib'), { recursive: true });
    cpSync(join(ROOT, 'schema'), join(dir, 'schema'), { recursive: true });
    const broken = async (name, from, to) => {
      assert.equal(src.split(from).length, 2, `positive control: ${from} is where the sabotage aims`);
      writeFileSync(join(dir, `lib/${name}.mjs`), src.replace(from, to));
      return (await import(pathToFileURL(join(dir, `lib/${name}.mjs`)).href)).restatedFindings;
    };
    const part = { ITEM_PART: LATER.ITEM_PART, ...UNITS_OLD };
    const noPart = await broken('no-part', 'sets[a].size < sets[b].size', 'false');
    assert.equal(lines(noPart, UNITS, part).length, 2, 'the part is counted again: the part arm and the arm of a domain served later go red');
    const same = { ...UNITS_OLD, ITEM_SAME: LATER.ITEM_SAME };
    const noSame = await broken('no-same', ' || b < a)', ')');
    assert.ok(!lines(noSame, UNITS, same).some((l) => l.includes('ITEM_SAME')), 'the second item disappears from the line: the same-words arm goes red');
    const shared = { ITEM_LOW: 'hz ms s', ITEM_HIGH: 'ms s ratio' };
    const anyWord = await broken('any-word', 'lists[a].words.every(', 'lists[a].words.some(');
    assert.equal(lines(anyWord, UNITS, shared).length, 1, 'a list with a word of its own is swallowed: the shared-words arm goes red');
    assert.equal(lines(restatedFindings, UNITS, shared).length, 2, 'the real detector tells both');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a declaration, a written record and a render are never read for their words', () => {
  assert.equal(isDeclarationOrRender('contract.d/meter/meter.json', JSON.stringify(METER)), true, 'a domain document');
  assert.equal(isDeclarationOrRender('share/x.json', JSON.stringify({ name: 'p', items: { A: { kind: 'set', rel: 'a/a.json', value: ['x', 'y'] } } })), true, 'a contract\'s JSON render');
  assert.equal(isDeclarationOrRender('records/r.json', JSON.stringify({ schema: 'plugin-qualify.qualification-record/1', hostings: ['isolated', 'in-process'] })), true, 'a record its writer wrote');
  assert.equal(isDeclarationOrRender('include/v.h', '// SPDX\n/*\n * GENERATED: DO NOT EDIT BY HAND.\n */\n'), true, 'a render\'s banner');
  assert.equal(isDeclarationOrRender('src/a.generated.ts', 'export const A = 1;\n'), true);
  // the ownership gate's own record: check-ownership.mjs --update writes each item's word set from the tree, so it is made
  // from the declaration like a render, and every words item added to a domain needs its line there
  assert.equal(isDeclarationOrRender('ownership/words.json', JSON.stringify({ METER_KINDS: ['gain-reduction', 'level'] })), true, 'the ownership record');
  assert.equal(isDeclarationOrRender('tools/ownership/words.json.bak', JSON.stringify({ METER_KINDS: ['gain-reduction', 'level'] })), false, 'positive control: another file of that shape is read');
  assert.equal(isDeclarationOrRender('src/a.ts', "export const K = ['level', 'gain-reduction'];\n"), false, 'positive control: a hand-kept file is read');
  assert.equal(isDeclarationOrRender('a.json', JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', enum: ['level', 'gain-reduction'] })), false, 'a JSON schema is read');
});

test('the CLI: --all guards every words item; --known is a ratchet that a new restatement and a fix each turn red', () => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-all-'));
  const cdir = mkdtempSync(join(tmpdir(), 'restated-words-cdir-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    writeFileSync(join(cdir, 'planted.json'), JSON.stringify(PLANTED));
    writeFileSync(join(dir, 'a.ts'), "export const S = ['low-shelf', 'peaking'];\n");
    writeFileSync(join(dir, 'b.py'), "CODES = ('planted.absent', 'planted.busy')\n");
    writeFileSync(join(dir, 'planted.json'), JSON.stringify(PLANTED));
    writeFileSync(join(dir, 'fixtures.json'), '[]');
    writeFileSync(join(dir, 'test_shapes.py'), "ORACLE = ('low-shelf', 'peaking')\n");
    execFileSync('sh', ['-c', `mkdir -p '${dir}/fixtures' && printf '["low-shelf", "peaking"]\\n' > '${dir}/fixtures/f.json'`]);
    execFileSync('git', ['-C', dir, 'add', '.']);
    const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), 'restated-words', dir, '--all', '--contract-dir', cdir, ...a], { encoding: 'utf8' });
    const red = cli();
    assert.equal(red.status, 1, red.stderr);
    assert.match(red.stderr, /^a\.ts:1: restated-list: 2 words of PLANTED_SHAPES/m);
    assert.match(red.stderr, /^b\.py:1: restated-list: 2 words of PLANTED_CODES/m);
    assert.doesNotMatch(red.stderr, /planted\.json|fixtures\/|test_shapes\.py/, 'the declaration, a fixture and a Python test are not read');
    const held = cli('--known', '2');
    assert.equal(held.status, 0, held.stderr);
    assert.match(held.stdout, /hold the 2 known restatements/);
    assert.match(held.stderr, /^a\.ts:1: restated-list/m, 'the known reds are still named');
    assert.equal(cli('--known', '1').status, 1, 'one more than known is red');
    const fixed = cli('--known', '3');
    assert.equal(fixed.status, 1, 'fewer than known is red: the count is lowered with the fix');
    assert.match(fixed.stderr, /lower --known to 2/);
    assert.equal(cli('--known', 'x').status, 2, 'a count is a whole number');
    const control = cli('--known', '2', '--sabotage');
    assert.equal(control.status, 0, control.stderr);
    assert.match(control.stdout, /--sabotage: a planted copy of PLANTED_SHAPES is seen/);
    // with nothing two words long to plant, the control cannot be taken, and that is red, never a pass
    writeFileSync(join(cdir, 'planted.json'), JSON.stringify({ $id: 'https://openmixer.org/contract/one.json', components: { schemas: { ONE: { 'x-kind': 'words', oneOf: [{ const: 'only', title: 'only' }] } } } }));
    const blind = cli('--sabotage');
    assert.equal(blind.status, 1, blind.stderr);
    assert.match(blind.stderr, /--sabotage: no item read has two words to plant/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cdir, { recursive: true, force: true });
  }
});

test('sabotage: a copy of the detector whose map rule takes any key misses no record, and the record arm above would go red', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-sabotage-keys-'));
  try {
    const src = readFileSync(join(ROOT, 'lib/restated-words.mjs'), 'utf8');
    assert.match(src, /!isJson && g\.keys\.length && g\.bareKeys === 0/, 'positive control: the map rule is where the sabotage aims');
    cpSync(join(ROOT, 'lib'), join(dir, 'lib'), { recursive: true });
    cpSync(join(ROOT, 'schema'), join(dir, 'schema'), { recursive: true });
    writeFileSync(join(dir, 'lib/restated-words.mjs'), src.replace('!isJson && g.keys.length && g.bareKeys === 0', 'g.keys.length').replace(/keyItems = keyItems === undefined \? of : [^;]*;/, 'keyItems = new Set([...(keyItems ?? []), ...of]);').replace('if (!keyItems.size) break;', ''));
    const broken = await import(pathToFileURL(join(dir, 'lib/restated-words.mjs')).href);
    const text = '{ "name": "x", "unit": "dB", "min": 0 }\n';
    assert.equal(restatedFindings('a.json', text, ALL).length, 0, 'the real detector reads a record');
    assert.ok(broken.restatedFindings('a.json', text, ALL).length > 0, 'the broken one calls it a copy: the arm above would go red');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A rendered enum: the mark says of which words, and the gate believes the words, never the mark
const MARK_DOCS = [{ components: { schemas: { WAVES: { oneOf: [{ const: 'sine', title: 'sine', 'x-group': 'smooth' }, { const: 'triangle', title: 'triangle', 'x-group': 'smooth' }, { const: 'saw-up', title: 'sawUp', 'x-group': 'sharp' }] } } } }];
/** The rules found in a schema whose one enum is `words` under the mark `mark`. */
const marked = (mark, words) => {
  const dir = mkdtempSync(join(tmpdir(), 'restated-words-mark-'));
  try {
    writeFileSync(join(dir, 's.json'), `{\n  "$defs": { "wave": { ${mark === undefined ? '' : `"$comment": ${JSON.stringify(mark)}, `}"enum": ${JSON.stringify(words)} } }\n}\n`);
    return restatedFindingsOf([join(dir, 's.json')], allWordItems(MARK_DOCS), () => 's.json', MARK_DOCS).map((f) => `${f.line}:${f.rule}:${f.item}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
};

test('an enum that is exactly the words of its mark is a render; unmarked it is a copy', () => {
  assert.deepEqual(marked('words of WAVES', ['sine', 'triangle', 'saw-up']), []);
  assert.deepEqual(marked('words of WAVES, group smooth, and unknown', ['sine', 'triangle', 'unknown']), []);
  assert.deepEqual(marked(undefined, ['sine', 'triangle', 'saw-up']), ['2:restated-list:WAVES']);
});

test('a mark exempts nothing it does not prove: a word lost, reordered or of an item not read is stale-render, and still a copy', () => {
  for (const [mark, words] of [['words of WAVES', ['sine', 'triangle']], ['words of WAVES', ['triangle', 'sine', 'saw-up']], ['words of WAVES, group sharp', ['sine', 'saw-up']], ['words of PLANTED', ['sine', 'triangle']]])
    assert.deepEqual(marked(mark, words).sort(), [`2:restated-list:WAVES`, `2:stale-render:${mark.includes('PLANTED') ? 'PLANTED' : 'WAVES'}`], mark);
  assert.throws(() => marked('words of WAVES, or so', ['sine', 'triangle']), /s\.json: .*no mark of a rendered enum/);
});

test('this tree: a word edited in a rendered enum of the schema is red in the gate', () => {
  const docs = domainDocs(ROOT);
  const text = readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8');
  assert.equal(withoutRenders(text, docs).stale.length, 0);
  assert.ok(markedEnums(text).length >= 10, 'positive control: the marks are read');
  assert.match(withoutRenders(text.replace('"enum": ["used"', '"enum": ["used-again"'), docs).stale[0].message, /TERM_STATUSES/);
});
