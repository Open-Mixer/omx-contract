// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * A word's x-unit and x-param (W4, owner ruling 2026-12-21; docs/description-grammar.md): the fields a unit and a
 * parameter are stated in, never the description. The domain reader takes them into the data form and refuses a unit
 * that is no PARAM_UNITS id, a parameter that is neither an integer nor a words item, and a words item of an undeclared
 * domain.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { paramUnitIds, readDomain } from '../lib/domain.mjs';

/** A one-item domain whose one word carries `extra`, read by the domain reader. */
const readWith = (extra, requires) => readDomain('demo', {
  $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://openmixer.org/contract/demo', 'x-omx-contract': '0.23',
  info: { title: 'Demo', version: '0.1.0', 'x-owner': 'omx-fixture', 'x-stability': 'experimental', ...(requires ? { 'x-requires': requires } : {}) },
  components: { schemas: {
    DEMO_KINDS: { description: 'Kinds.', oneOf: [{ const: 'resp', title: 'resp', 'x-code': 0, ...extra }] },
    DEMO_SIGNALS: { description: 'Signals.', oneOf: [{ const: 'SIGSEGV', title: 'sigsegv', 'x-code': 0 }] },
  } },
}, 'https://openmixer.org/schema/omx-contract/v0/omx-contract.schema.json', 0);

test('x-unit is a PARAM_UNITS id and x-param an integer or a words item, carried into the data form', () => {
  assert.ok(['dBFS', 'dBTP', 'LUFS', 'LU', 'dB', 'ms'].every((u) => paramUnitIds().has(u)), 'paramUnitIds reads PARAM_UNITS');
  assert.equal(readWith({ 'x-unit': 'dBFS' }).doc.DEMO_KINDS.words.resp.valueUnit, 'dBFS');
  assert.deepEqual(readWith({ 'x-param': { type: 'integer' } }).doc.DEMO_KINDS.words.resp.param, { type: 'integer' });
  assert.deepEqual(readWith({ 'x-param': { $ref: 'https://openmixer.org/contract/demo#/components/schemas/DEMO_SIGNALS' } }).doc.DEMO_KINDS.words.resp.param, { type: 'words', domain: 'demo', item: 'DEMO_SIGNALS' });
  assert.deepEqual(readWith({ 'x-param': { $ref: 'https://openmixer.org/contract/probe#/components/schemas/PROBE_SIGNALS' } }, ['probe']).doc.DEMO_KINDS.words.resp.param, { type: 'words', domain: 'probe', item: 'PROBE_SIGNALS' });
  assert.throws(() => readWith({ 'x-unit': 'dBZ' }), /x-unit "dBZ" is no PARAM_UNITS id/);
  assert.throws(() => readWith({ 'x-param': { type: 'string' } }), /x-param\.type "string" is not integer/);
  assert.throws(() => readWith({ 'x-param': { $ref: 'https://openmixer.org/contract/demo#/components/schemas/NO_SUCH' } }), /names NO_SUCH, no words item/);
  assert.throws(() => readWith({ 'x-param': { $ref: 'https://openmixer.org/contract/probe#/components/schemas/PROBE_SIGNALS' } }), /domain probe, which info\.x-requires does not declare/);
});
