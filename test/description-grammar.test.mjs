// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The description grammar (W4, owner ruling 2026-12-21; docs/description-grammar.md): a description is prose meaning
 * only; a unit is x-unit, a parameter x-param, never text; another word is named as {ITEM.word}, which must resolve.
 * The grammar's own self-test, a planted violation of each rule through `omx-contract validate`, every domain of this
 * tree clean. The fields it moves facts into (x-unit, x-param) are domain-word-fields.test.mjs's.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { descriptionGrammarProblems, descriptionGrammarSelfTest } from '../lib/description-grammar.mjs';
import { ROOT, scratchDir } from './helpers.mjs';

const CD = join(ROOT, 'contract.d');
const treeDomains = () => readdirSync(CD).sort().map((name) => ({ name, rel: `${name}/${name}.json`, doc: JSON.parse(readFileSync(join(CD, name, `${name}.json`), 'utf8')) }));
/** `omx-contract validate` of the tree at `root`: its own command, so its contract.d/ is the one read. */
const validate = (root, ...args) => spawnSync(process.execPath, [join(root, 'bin/omx-contract.mjs'), 'validate', ...args], { cwd: root, encoding: 'utf8' });

test('(a) the self-test: each rule refuses its planted text, clean prose and a resolved reference pass', () => {
  assert.deepEqual(descriptionGrammarSelfTest(), []);
});

test('(b) every domain of this tree is prose meaning only, its references resolved', () => {
  const problems = descriptionGrammarProblems(treeDomains());
  assert.deepEqual(problems.map((p) => `${p.file}: ${p.item}: ${p.rule}: ${p.message}`), []);
  // positive control: the tree carries marked references, and each resolved
  const marked = treeDomains().flatMap(({ doc }) => JSON.stringify(doc).match(/\{[A-Z][A-Z0-9_]*\.[A-Za-z0-9][A-Za-z0-9._+-]*\}/g) ?? []);
  assert.ok(marked.length >= 10, `the tree names words as {ITEM.word} (${marked.length})`);
});

test('(c) a planted violation in a tree domain is refused by `omx-contract validate`, by rule, item and text', () => {
  const dir = scratchDir('grammar-');
  for (const d of ['bin', 'lib', 'render', 'tools', 'schema', 'data', 'contract.d', 'include', 'catalogs', 'share', 'shapes', 'package.json']) cpSync(join(ROOT, d), join(dir, d), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'));
  assert.equal(validate(dir).status, 0, 'the copy validates before the plant');
  const p = join(dir, 'contract.d/meter/meter.json');
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  const peak = doc.components.schemas.METER_MEASUREMENTS.oneOf[0];
  peak.description = `${peak.description} In dBFS, over 400 ms.`;
  const signal = doc.components.schemas.METER_KINDS.oneOf[0];
  signal.description = `${signal.description} It carries the number after a hyphen; see {METER_MEASUREMENTS.nope}.`;
  writeFileSync(p, JSON.stringify(doc, null, 2));
  const r = validate(dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /meter\/meter\.json: METER_MEASUREMENTS: description-unit: oneOf\[0\]\.description states a unit in its text \("400 ms", "In dBFS"|meter\/meter\.json: METER_MEASUREMENTS: description-unit: oneOf\[0\]\.description states a unit/);
  assert.match(r.stderr, /METER_KINDS: description-param: oneOf\[0\]\.description states a parameter in its text \("carries the number"\)/);
  assert.match(r.stderr, /METER_KINDS: description-ref: oneOf\[0\]\.description: \{METER_MEASUREMENTS\.nope\} names nope, no word of METER_MEASUREMENTS/);
});

test('(d) the grammar reads every description: an item\'s, a word\'s, a range parameter\'s', () => {
  const doc = { components: { schemas: {
    D_ITEM: { description: 'Held for 3 seconds.', oneOf: [{ const: 'a', title: 'a', 'x-code': 0, description: 'At 48 kHz.' }] },
    D_RANGE: { description: 'A range.', properties: { gain: { minimum: 0, maximum: 1, description: 'A gain in dB.' } } },
  } } };
  const got = descriptionGrammarProblems([{ name: 'd', rel: 'd/d.json', doc }]).map((p) => `${p.item}:${p.message.split(' ')[0]}`);
  assert.deepEqual(got, ['D_ITEM:description', 'D_ITEM:oneOf[0].description', 'D_RANGE:properties.gain.description']);
});

test('(d) the one brace of a description is {ITEM.word}: an argument, a bare item and a lone brace are refused', () => {
  const read = (description) => descriptionGrammarProblems([{ name: 'pad', rel: 'pad/pad.json', doc: { components: { schemas: { PAD_KINDS: { description: 'The kinds.', oneOf: [{ const: 'a', description }, { const: 'b', description: 'The other.' }] } } } } }]).map((p) => `${p.rule}: ${p.message}`);
  assert.deepEqual(read('As {PAD_KINDS.b}.'), []);
  for (const [text, brace] of [['The skin {skin} is unknown.', '{skin}'], ['One of {PAD_KINDS}.', '{PAD_KINDS}'], ['A { in prose.', '{']]) {
    const got = read(text);
    assert.equal(got.length, 1, `${text}: ${got}`);
    assert.ok(got[0].startsWith('description-ref: ') && got[0].includes(brace) && got[0].includes('is no {ITEM.word}'), got[0]);
  }
});
