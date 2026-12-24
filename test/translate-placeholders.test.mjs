// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The release gate compares each entry's placeholders with its source sentence (omx-contract#66): a renamed, a blanked
// and a stray placeholder render raw on a surface just as a missing entry falls back, so `translate --check` is red for
// each, a person's entry as much as a model's. `admit` and `releaseProblems` hold one rule (placeholderMismatch).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, scratchDir } from './helpers.mjs';
import { mismatchText, placeholderMismatch } from '../lib/placeholders.mjs';
import { admit, releaseProblems } from '../lib/translate.mjs';

const CLI = join(ROOT, 'bin', 'omx-contract.mjs');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

const SOURCE = {
  'T.wait': { text: 'Wait {minutes} minutes', args: ['minutes'] },
  'T.count': { text: '{count} items', args: ['count'] },
  'T.left': { text: '{n} left', args: ['n', 'total'] },
  'T.save': { text: 'Save', args: [] },
  'T.gone': { text: 'Gone {n}', args: ['n'] },
  'T.bare': { text: 'Page {page}' },
};
const KEYS = new Map(Object.entries(SOURCE).map(([k, v]) => [k, { args: v.args ?? ['page'], en: v.text }]));
const MESSAGES = {
  'T.wait': { text: 'Espera {minuts} minutos', by: 'human' },
  'T.count': { text: 'elementos', by: 'human' },
  'T.left': { text: 'quedan {n} de {total}', by: 'machine', model: 'm', source: sha('{n} left') },
  'T.save': { text: 'Guardar', by: 'human' },
  'T.bare': { text: 'Página {page}', by: 'human' },
};
const catalog = (messages) => ({ kind: 'catalog', lang: 'es', owner: 'web-ui', messages });

const WANT = [
  ['T.wait', 'placeholders not in the source: {minuts}; lost: {minutes}'],
  ['T.count', 'placeholders lost: {count}'],
  ['T.left', 'placeholders not in the source: {total}'],
  ['T.gone', 'missing: the source sentence has no entry'],
];

test('releaseProblems names a renamed, a blanked and a stray placeholder against the source sentence, beside the missing entry', () => {
  const got = releaseProblems(KEYS, ['es'], new Map([['es', catalog(MESSAGES)]]), (l) => `catalogs/${l}.json`);
  assert.deepEqual(got.map((p) => [p.key, p.message]).sort(), [...WANT].sort());
  assert.ok(got.every((p) => p.file === 'catalogs/es.json'));
});

test('releaseProblems is silent for entries whose placeholders are the source sentence\'s, and for a stale one it already names', () => {
  const whole = { ...MESSAGES, 'T.wait': { text: 'Espera {minutes} minutos', by: 'human' }, 'T.count': { text: '{count} elementos', by: 'human' },
    'T.left': { text: 'quedan {n}', by: 'machine', model: 'm', source: sha('{n} left') }, 'T.gone': { text: 'Fuera {n}', by: 'human' } };
  assert.deepEqual(releaseProblems(KEYS, ['es'], new Map([['es', catalog(whole)]]), () => 'es.json'), []);
  const stale = { ...whole, 'T.left': { text: 'otro', by: 'machine', model: 'm', source: sha('older') } };
  assert.deepEqual(releaseProblems(KEYS, ['es'], new Map([['es', catalog(stale)]]), () => 'es.json').map((p) => p.message), ['stale: made from another source sentence']);
});

test('admit refuses a model\'s answer by the same rule: renamed, blanked, stray in the args but not in the source', () => {
  const want = (k) => ({ text: SOURCE[k].text, args: SOURCE[k].args });
  assert.deepEqual(admit(want('T.wait'), 'Espera {minuts} minutos', 'm'), { refused: 'placeholders not in the source: {minuts}; lost: {minutes}' });
  assert.deepEqual(admit(want('T.count'), 'elementos', 'm'), { refused: 'placeholders lost: {count}' });
  assert.deepEqual(admit(want('T.left'), 'quedan {n} de {total}', 'm'), { refused: 'placeholders not in the source: {total}' });
  assert.ok('entry' in admit(want('T.wait'), 'Espera {minutes} minutos', 'm'));
});

test('mismatchText says nothing for no mismatch and names each stray and lost placeholder in braces otherwise', () => {
  assert.equal(mismatchText({ stray: [], lost: [] }), undefined);
  assert.equal(mismatchText(placeholderMismatch('quedan {n} de {total}', ['n', 'total'], 'left {n}')), 'placeholders not in the source: {total}');
  assert.equal(mismatchText({ stray: ['a', 'b'], lost: ['c'] }), 'placeholders not in the source: {a}, {b}; lost: {c}');
  assert.equal(mismatchText({ stray: [], lost: ['count'] }), 'placeholders lost: {count}');
});

test('translate --check --source is red for each placeholder that differs from the source sentence, end to end', () => {
  const dir = scratchDir('omx-translate-placeholders-');
  writeFileSync(join(dir, 'source.json'), JSON.stringify(SOURCE));
  mkdirSync(join(dir, 'catalogs'));
  writeFileSync(join(dir, 'catalogs', 'es.json'), JSON.stringify(catalog(MESSAGES)));
  const r = spawnSync(process.execPath, [CLI, 'translate', '--check', '--source', join(dir, 'source.json'), '--catalogs', join(dir, 'catalogs'), '--package', 'web-ui', '--lang', 'es'], { encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  for (const [key, message] of WANT) assert.ok(r.stderr.includes(`es.json: ${key}: ${message}\n`), `${key}: ${message}\n${r.stderr}`);
  for (const key of ['T.save', 'T.bare']) assert.ok(!r.stderr.includes(`: ${key}: `), `${key} is whole\n${r.stderr}`);
  assert.doesNotMatch(r.stdout, /whole/);
});
