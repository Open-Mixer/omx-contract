// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The restated-words gate (docs/restated-words.md, lib/restated-words.mjs, `omx-contract restated-words`): a domain's
// word list written again in a consumer is refused, a word used alone is not. Arms: the rules over TS, C, Python and
// JSON; uses that are no restatement; the CLI over a scratch git tree, red then green; and the sabotage: a copy of the
// detector with its list rule broken misses the planted list this test refuses.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { respellings, restatedFindings, restatedFindingsOf, wordItems } from '../lib/restated-words.mjs';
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
    assert.match(src, /distinct\.length >= 2/, 'positive control: the rule is where the sabotage aims');
    writeFileSync(join(dir, 'restated-words.mjs'), src.replace('distinct.length >= 2', 'distinct.length >= 99'));
    const broken = await import(pathToFileURL(join(dir, 'restated-words.mjs')).href);
    const text = "export const LEVEL = ['peak', 'rms', 'vu', 'ppm'] as const;\n";
    assert.equal(restatedFindings('a.ts', text, ITEMS).length, 1, 'the real detector refuses it');
    assert.equal(broken.restatedFindings('a.ts', text, ITEMS).length, 0, 'the broken one does not: the arm above would go red');
    copyFileSync(join(ROOT, 'lib/restated-words.mjs'), join(dir, 'ok.mjs'));
    writeFileSync(join(dir, 'f.ts'), text);
    assert.equal(restatedFindingsOf([join(dir, 'f.ts')], ITEMS).length, 1, 'read from disk the same');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
