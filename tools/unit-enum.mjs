#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// The schema's $defs.unit enum and $defs.descriptorUnit's own enum, rendered from PARAM_UNITS (the `param` domain,
// contract.d/param/param.json): the ids (each word's const) of its `param` units, and of its `descriptor` units then
// `unknown`, in their declared order (docs/units.md: the scope split is kept, Q16). The id is the wire word; a word's
// `x-symbol` is its display rendering and never enters the schema (C2, plugin-hostd#215 D1/D2).
// And $defs.meaning's enum, a control's role, rendered from PARAM_MEANINGS of the same domain, its words in order
// (docs/descriptors.md, "Meanings", #61), and $defs.filterResponse's enum, a filter control's response, rendered from
// PARAM_FILTER_RESPONSES of the same domain, its words in order (docs/descriptors.md, "Filter responses", #208).
// And $defs.descriptorMeter's kind and measurement enums, rendered from METER_KINDS and METER_MEASUREMENTS of the `meter`
// domain (contract.d/meter/meter.json), their words in order: the ONE meter word list (operator ruling 2026-12-04).
// `--write` rewrites schema/omx-contract.schema.json; `--check` exits 1 naming what differs. `--root <dir>` reads
// another tree (the tests' scratch copies).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../lib/entry.mjs';

/** The words of the words item `name` in the `param` domain (contract.d/param/param.json), in declared order. */
function paramWords(root, name) {
  const item = JSON.parse(readFileSync(join(root, 'contract.d/param/param.json'), 'utf8')).components?.schemas?.[name];
  if (!Array.isArray(item?.oneOf)) throw new Error(`contract.d/param/param.json has no ${name} words item`);
  return item.oneOf;
}
const unitList = (root) => paramWords(root, 'PARAM_UNITS');

/** The words of PARAM_MEANINGS, a control's roles, in declared order: $defs.meaning's enum. */
export const meaningWords = (root) => paramWords(root, 'PARAM_MEANINGS').map((w) => w.const);

/** The words of PARAM_FILTER_RESPONSES, a filter control's responses, in declared order: $defs.filterResponse's enum. */
export const filterResponseWords = (root) => paramWords(root, 'PARAM_FILTER_RESPONSES').map((w) => w.const);

/** The ids (each word's const) of the units of scope `param` (its `x-group`), in declared order: $defs.unit. */
export function unitWords(root) {
  return unitList(root).filter((w) => w['x-group'] === 'param').map((w) => w.const);
}

/** The ids of the units of scope `descriptor`, in declared order, then `unknown`: $defs.descriptorUnit's own enum. */
export function descriptorUnitWords(root) {
  return [...unitList(root).filter((w) => w['x-group'] === 'descriptor').map((w) => w.const), 'unknown'];
}

/**
 * The words of the words item `name` in the `meter` domain (contract.d/meter/meter.json), in declared order.
 * PRE: `root` holds contract.d/meter/meter.json with a words item `name` (a missing item throws, naming it).
 * POST: returns one string per word, its `const`, in the item's declared order.
 */
function meterWordsOf(root, name) {
  const item = JSON.parse(readFileSync(join(root, 'contract.d/meter/meter.json'), 'utf8')).components?.schemas?.[name];
  if (!Array.isArray(item?.oneOf)) throw new Error(`contract.d/meter/meter.json has no ${name} words item`);
  const words = item.oneOf.map((w) => w.const);
  assert.ok(words.every((w) => typeof w === 'string' && w !== ''), `contract.d/meter/meter.json: ${name}: every word carries its const`);
  return words;
}

/**
 * The words of METER_KINDS and METER_MEASUREMENTS, in declared order: $defs.descriptorMeter's kind and measurement enums.
 * PRE: `root` is a tree root (a path; none throws) holding contract.d/meter/meter.json with both words items (a missing
 * item throws, naming it).
 * POST: returns `{ kinds, measurements }`, each the item's `const`s in their x-code order.
 */
export function meterWords(root) {
  if (typeof root !== 'string' || root === '') throw new Error('meterWords: no tree root named');
  const words = { kinds: meterWordsOf(root, 'METER_KINDS'), measurements: meterWordsOf(root, 'METER_MEASUREMENTS') };
  assert.ok(words.kinds.length > 0 && words.measurements.length > 0, 'meterWords: both meter word lists hold words');
  return words;
}

const enumOf = (words) => `[${words.map((w) => JSON.stringify(w)).join(', ')}]`;

/**
 * The schema text with $defs.unit.enum set to `words`, $defs.descriptorUnit's own enum to `own`, $defs.meaning's
 * enum to `meanings`, $defs.filterResponse's enum to `responses` and $defs.descriptorMeter's kind and measurement enums
 * to `meter.kinds` and `meter.measurements`, every other byte as it was.
 * PRE: `text` holds each enum line it is asked to set (a missing one throws, naming the $defs entry); an argument left
 * undefined leaves that enum and every later one as they are.
 * POST: returns the rewritten text; `text` itself is not modified.
 */
export function renderSchema(text, words, own, meanings, responses, meter) {
  const re = /("unit": \{\n\s+"description": [^\n]*\n\s+"enum": )\[[^\]\n]*\]/;
  if (!re.test(text)) throw new Error('schema/omx-contract.schema.json has no $defs.unit enum line');
  const out = text.replace(re, (_, head) => `${head}${enumOf(words)}`);
  if (own === undefined) return out;
  const ro = /("descriptorUnit": \{\n\s+"description": [^\n]*\n\s+"anyOf": \[\{ "\$ref": "#\/\$defs\/unit" \}, \{ "enum": )\[[^\]\n]*\]/;
  if (!ro.test(out)) throw new Error('schema/omx-contract.schema.json has no $defs.descriptorUnit enum line');
  const withOwn = out.replace(ro, (_, head) => `${head}${enumOf(own)}`);
  if (meanings === undefined) return withOwn;
  const rm = /("meaning": \{\n\s+"description": [^\n]*\n\s+"enum": )\[[^\]\n]*\]/;
  if (!rm.test(withOwn)) throw new Error('schema/omx-contract.schema.json has no $defs.meaning enum line');
  const withMeanings = withOwn.replace(rm, (_, head) => `${head}${enumOf(meanings)}`);
  if (responses === undefined) return withMeanings;
  const rr = /("filterResponse": \{\n\s+"description": [^\n]*\n\s+"enum": )\[[^\]\n]*\]/;
  if (!rr.test(withMeanings)) throw new Error('schema/omx-contract.schema.json has no $defs.filterResponse enum line');
  const withResponses = withMeanings.replace(rr, (_, head) => `${head}${enumOf(responses)}`);
  if (meter === undefined) return withResponses;
  const rk = /("descriptorMeter": \{\n(?:[^\n]*\n)*?\s+"kind": \{ "enum": )\[[^\]\n]*\]/;
  if (!rk.test(withResponses)) throw new Error('schema/omx-contract.schema.json has no $defs.descriptorMeter kind enum line');
  const withKinds = withResponses.replace(rk, (_, head) => `${head}${enumOf(meter.kinds)}`);
  const rs = /("descriptorMeter": \{\n(?:[^\n]*\n)*?\s+"measurement": \{ "enum": )\[[^\]\n]*\]/;
  if (!rs.test(withKinds)) throw new Error('schema/omx-contract.schema.json has no $defs.descriptorMeter measurement enum line');
  return withKinds.replace(rs, (_, head) => `${head}${enumOf(meter.measurements)}`);
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--root');
  const root = resolve(i >= 0 ? argv[i + 1] : join(import.meta.dirname, '..'));
  const file = join(root, 'schema/omx-contract.schema.json');
  const text = readFileSync(file, 'utf8');
  const words = unitWords(root);
  const own = descriptorUnitWords(root);
  const meanings = meaningWords(root);
  const responses = filterResponseWords(root);
  const meter = meterWords(root);
  const next = renderSchema(text, words, own, meanings, responses, meter);
  if (argv.includes('--write')) {
    if (next !== text) writeFileSync(file, next);
  } else if (argv.includes('--check')) {
    if (next !== text) {
      const defs = JSON.parse(text).$defs;
      console.error(`unit-enum: schema/omx-contract.schema.json $defs.unit is ${JSON.stringify(defs.unit.enum)} and $defs.descriptorUnit's own ${JSON.stringify(defs.descriptorUnit.anyOf[1]?.enum)}, $defs.meaning ${JSON.stringify(defs.meaning.enum)}, $defs.filterResponse ${JSON.stringify(defs.filterResponse?.enum)}; PARAM_UNITS renders ${JSON.stringify(words)} and ${JSON.stringify(own)}, PARAM_MEANINGS ${JSON.stringify(meanings)}, PARAM_FILTER_RESPONSES ${JSON.stringify(responses)}; $defs.descriptorMeter kind ${JSON.stringify(defs.descriptorMeter?.properties?.kind?.enum)} and measurement ${JSON.stringify(defs.descriptorMeter?.properties?.measurement?.enum)}, METER_KINDS renders ${JSON.stringify(meter.kinds)} and METER_MEASUREMENTS ${JSON.stringify(meter.measurements)}: run tools/unit-enum.mjs --write`);
      process.exit(1);
    }
  } else {
    console.error('usage: unit-enum.mjs --check|--write [--root <dir>]');
    process.exit(2);
  }
}
