// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The rules of a plugin descriptor (docs/descriptors.md) that the schema cannot state. Each problem carries the
 * CONTRACT_CODES code it is refused with; nothing classifies a problem by its text. The schema holds the words, so
 * these run on a descriptor the schema has passed.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTRACT_CODES } from './codes.mjs';
import { validate as validateSchema } from './schema-validate.mjs';
import type { Json } from './json.mjs';

/** The ids of PARAM_SCALES, the scales a travel may name, read from omx-contract's own `param` domain (contract.d/param/param.json): its words in order. */
export const PARAM_SCALE_IDS: readonly string[] = (JSON.parse(readFileSync(new URL('../contract.d/param/param.json', import.meta.url), 'utf8')).components.schemas.PARAM_SCALES.oneOf as { const: string }[]).map((w) => w.const);

/** The PARAM_UNITS words of omx-contract's own `param` domain, each `{ id, symbol }`: what a descriptor's own unit may not repeat (N1). */
const PARAM_UNIT_WORDS: readonly { id: string; symbol: string }[] = (JSON.parse(readFileSync(new URL('../contract.d/param/param.json', import.meta.url), 'utf8')).components.schemas.PARAM_UNITS.oneOf as { const: string; 'x-symbol': string }[]).map((w) => ({ id: w.const, symbol: w['x-symbol'] }));

/**
 * The meter domain's measurements (contract.d/meter/meter.json, METER_MEASUREMENTS), each `{ word, kind, unit }`: the kind
 * its METER_KINDS group (x-group), the unit its x-unit, a PARAM_UNITS id (W4, owner ruling 2026-12-21). A word with no
 * x-unit is refused here, at load, by name: the domain states every measurement's unit.
 */
const METER_MEASUREMENT_WORDS: readonly { word: string; kind: string; unit: string }[] = (JSON.parse(readFileSync(new URL('../contract.d/meter/meter.json', import.meta.url), 'utf8')).components.schemas.METER_MEASUREMENTS.oneOf as { const: string; 'x-group': string; 'x-unit'?: string }[]).map((w) => {
  if (typeof w['x-unit'] !== 'string') throw new Error(`METER_MEASUREMENTS: the word ${JSON.stringify(w.const)} has no x-unit`);
  return { word: w.const, kind: w['x-group'], unit: w['x-unit'] };
});

/**
 * The unit a meter measurement's value is in: the validator's rule, READ from the meter domain's x-unit of each word,
 * never a table of this file (the copy it was went in W4). A PARAM_UNITS id each.
 */
export const METER_MEASURED_IN: Readonly<Record<string, readonly string[]>> = Object.freeze(Object.fromEntries(METER_MEASUREMENT_WORDS.map(({ word, unit }) => [word, Object.freeze([unit])])));

/** The kind (a METER_KINDS word) each meter measurement measures. */
const METER_KIND_OF: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(METER_MEASUREMENT_WORDS.map(({ word, kind }) => [word, kind])));

/** The units a meter of each kind may be in: the units of its kind's measurements, in the domain's order. */
const METER_KIND_UNITS: Readonly<Record<string, readonly string[]>> = Object.freeze(METER_MEASUREMENT_WORDS.reduce((acc, { word, kind }) => ({ ...acc, [kind]: [...new Set([...(acc[kind] ?? []), ...(METER_MEASURED_IN[word] ?? [])])] }), {} as Record<string, string[]>));

/** The value a descriptor writes for a unit, a scale or a meaning the plugin does not state. */
export const UNKNOWN = 'unknown' as const;

/**
 * The words a plugin's author may reach for that the contract does not take: one word per meaning, no synonyms
 * (FreeMixer/omx-contract#100). Each maps to the meaning that already says it; the validator names it.
 */
export const MEANING_SYNONYMS: Readonly<Record<string, string>> = Object.freeze({ on: 'enabled', speed: 'rate' });

/** The channel counts a layout admits. */
const LAYOUT_CHANNELS = { mono: (n) => n === 1, stereo: (n) => n === 2, surround: (n) => n > 2 };

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Every problem of descriptor `doc` (file `rel`) beyond the schema: `[{ file, item, rule, code, name, message }]`, `rule`
 * and `code` the CONTRACT_CODES code, `name` its key. `scales` are the ids a travel's scale may name besides unknown.
 */
/** One problem of a descriptor beyond the schema: `rule` and `code` the CONTRACT_CODES code, `name` its key. */
export interface DescriptorProblem {
  file: string;
  item: string;
  rule: string;
  code: string;
  name: string;
  message: string;
}

/** A refused file or a warning of one layer; a dropped entry names its control too. */
export interface OverrideNote {
  layer: number;
  code: string;
  name: string;
  message: string;
}

/** The effective descriptor under the override layers, and what each layer answered, dropped, warned or refused. */
export interface OverrideResult<D> {
  descriptor: D;
  family: string | undefined;
  answered: Record<string, number>;
  dropped: (OverrideNote & { control: string })[];
  warnings: OverrideNote[];
  refused: OverrideNote[];
}

/**
 * Every problem of descriptor `doc` (file `rel`) beyond the schema, each with the CONTRACT_CODES code it is refused with;
 * a meter's kind and unit are judged by the meter domain's words (METER_MEASUREMENTS' kind, METER_MEASURED_IN's unit).
 * PRE: none (a doc the schema refused still yields its problems; a missing list reads as empty).
 * POST: returns `[{ file, item, rule, code, name, message }]`, empty when the descriptor keeps every rule; reads no file.
 */
export function descriptorProblems(rel: string, doc: Json, { scales = PARAM_SCALE_IDS }: { scales?: readonly string[] } = {}): DescriptorProblem[] {
  const out: Json[] = [];
  const say = (name, item, message) => out.push({ file: rel, item, rule: CONTRACT_CODES[name], code: CONTRACT_CODES[name], name, message });
  const controls = doc.controls ?? [];
  const ports = doc.ports ?? [];
  const at = (i, c) => `controls[${i}] ${c.name}`;

  // The links an origin needs: an authored file names the code that implements it; a built or scanned one says, for
  // every control, where the scan read it.
  if (doc.origin === 'authored') {
    const impl = doc.source?.impl ?? controls.find((c) => c.source?.impl)?.source.impl ?? ports.find((p) => p.source?.impl)?.source.impl;
    if (!impl) say('descriptorOriginSource', '-', 'an authored descriptor carries no impl link, on the file or on a control');
  } else if (!doc.source?.from) {
    if (!controls.length) say('descriptorOriginSource', '-', `a ${doc.origin} descriptor carries no from link`);
    controls.forEach((c, i) => { if (!c.source?.from) say('descriptorOriginSource', at(i, c), `a ${doc.origin} control with no from link, its own or the file's`); });
  }

  // A sweep of two integers of frames is in order; refs are resolved, and held to the same order, by the reader of the
  // contract directory, which knows the items they name.
  const sweep = doc.latency?.sweep;
  if (isNum(sweep?.min) && isNum(sweep?.max) && sweep.min > sweep.max) say('descriptorLatency', 'latency', `sweep min ${sweep.min} is above max ${sweep.max}`);

  // The Easy face names controls by the key a session and a layout name them by; a scan has nothing to read it from.
  if (doc.easy !== undefined) {
    if (doc.origin === 'scanned') say('descriptorEasy', 'easy', 'a scanned descriptor states no easy list: a scan has nothing to read it from');
    const seen = new Set();
    for (const key of doc.easy) {
      const c = controls.find((x) => (x.symbol ?? x.id) === key);
      if (!c) say('descriptorEasy', 'easy', `${JSON.stringify(key)} names no control`);
      else if (c.hidden || c.readonly) say('descriptorEasy', 'easy', `${JSON.stringify(key)} is ${c.hidden ? 'hidden' : 'read-only'}: no face draws it`);
      if (seen.has(key)) say('descriptorEasy', 'easy', `${JSON.stringify(key)} is named twice`);
      seen.add(key);
    }
  }

  // choiceUnits names choice controls by name: a key that names no control, or one that is not a choice, has no value to type.
  for (const key of Object.keys(doc.choiceUnits ?? {})) {
    const c = controls.find((x) => x.name === key);
    if (!c) say('descriptorChoice', 'choiceUnits', `${JSON.stringify(key)} names no control`);
    else if (c.kind !== 'choice') say('descriptorChoice', 'choiceUnits', `${JSON.stringify(key)} is not a choice`);
  }

  // A unit of its own is its own (N1, docs/units.md "Plugin particulars"): its id and its symbol are no standard
  // unit's, and no other own unit's.
  const unitIds = new Map(PARAM_UNIT_WORDS.map((u) => [u.id, `the standard unit ${u.id}`]));
  const unitSymbols = new Map(PARAM_UNIT_WORDS.map((u) => [u.symbol, `the standard unit ${u.id}`]));
  (Array.isArray(doc.units) ? doc.units : []).forEach((u, i) => {
    const where = `units[${i}] (${u.id})`;
    if (unitIds.has(u.id)) say('descriptorUnitDuplicate', where, `id ${JSON.stringify(u.id)} repeats the id of ${unitIds.get(u.id)}`);
    else unitIds.set(u.id, `units[${i}]`);
    if (unitSymbols.has(u.symbol)) say('descriptorUnitDuplicate', where, `symbol ${JSON.stringify(u.symbol)} repeats the symbol of ${unitSymbols.get(u.symbol)}`);
    else unitSymbols.set(u.symbol, `units[${i}]`);
  });

  const ids = new Map();
  const names = new Map();
  const symbols = new Map();
  controls.forEach((c, i) => {
    const key = JSON.stringify(c.id);
    if (ids.has(key)) say('descriptorControlDuplicate', at(i, c), `id ${key} is also the id of ${ids.get(key)}`);
    else ids.set(key, at(i, c));
    if (names.has(c.name)) say('descriptorControlDuplicate', at(i, c), `name ${JSON.stringify(c.name)} is also the name of ${names.get(c.name)}`);
    else names.set(c.name, at(i, c));
    if (c.symbol !== undefined) {
      if (symbols.has(c.symbol)) say('descriptorControlDuplicate', at(i, c), `symbol ${JSON.stringify(c.symbol)} is also the symbol of ${symbols.get(c.symbol)}`);
      else symbols.set(c.symbol, at(i, c));
    }

    const t = c.travel;
    if (doc.origin === 'authored') {
      for (const [word, v] of [['travel.unit', t?.unit], ['travel.scale', t?.scale], ['meaning', c.meaning]]) {
        if (v === UNKNOWN) say('descriptorUnknownAuthored', at(i, c), `${word} is unknown: an authored descriptor states what its author declared`);
      }
    }
    if (t) {
      if (t.scale !== UNKNOWN && !scales.includes(t.scale)) say('descriptorScale', at(i, c), `scale ${JSON.stringify(t.scale)} is neither an id of PARAM_SCALES (${scales.join(', ')}) nor unknown`);
      if (isNum(t.min) && isNum(t.max) && t.min > t.max) say('descriptorRange', at(i, c), `min ${t.min} is above max ${t.max}`);
      if (isNum(t.step) && t.step < 0) say('descriptorRange', at(i, c), `step ${t.step} is negative`);
      if (isNum(t.default) && ((isNum(t.min) && t.default < t.min) || (isNum(t.max) && t.default > t.max))) say('descriptorRange', at(i, c), `default ${t.default} lies outside [${t.min}, ${t.max}]`);
    }
    if (c.kind === 'choice') {
      if (c.default !== undefined && !c.ids.includes(c.default)) say('descriptorChoice', at(i, c), `default ${JSON.stringify(c.default)} is not one of ${JSON.stringify(c.ids)}`);
      for (const k of ['labels', 'values']) if (c[k] && c[k].length !== c.ids.length) say('descriptorChoice', at(i, c), `${c[k].length} ${k} for ${c.ids.length} ids`);
    }
  });

  controls.forEach((c, i) => {
    if (!c.when) return;
    const chooser = controls.find((x) => x !== c && x.name === c.when.control);
    if (!chooser || chooser.kind !== 'choice') say('descriptorWhen', at(i, c), `when.control ${JSON.stringify(c.when.control)} names no choice of this descriptor`);
    else if (!chooser.ids.includes(c.when.is)) say('descriptorWhen', at(i, c), `when.is ${JSON.stringify(c.when.is)} is not an id of ${chooser.name}`);
  });

  const portIds = new Map();
  ports.forEach((p, i) => {
    const where = `ports[${i}] ${p.id}`;
    // CLAP numbers its audio and note ports apart, inputs apart from outputs: an id is one port's within its kind and direction.
    const key = `${p.kind} ${p.direction} ${JSON.stringify(p.id)}`;
    if (portIds.has(key)) say('descriptorPortDuplicate', where, `the ${p.kind} ${p.direction}put id ${JSON.stringify(p.id)} is also the id of ${portIds.get(key)}`);
    else portIds.set(key, where);
    if (p.kind !== 'audio') for (const k of ['role', 'channels', 'layout']) if (k in p) say('descriptorPortWords', where, `${k} on a ${p.kind} port: only an audio port has a layout`);
    if (p.kind === 'note' && !p.dialects) say('descriptorPortWords', where, 'a note port states the dialects it accepts or emits');
    if (p.kind !== 'note' && p.dialects) say('descriptorPortWords', where, `dialects on a ${p.kind} port: only a note port has them`);
    if (p.kind === 'audio' && p.layout && p.channels !== undefined && !LAYOUT_CHANNELS[p.layout](p.channels)) say('descriptorPortWords', where, `layout ${p.layout} with ${p.channels} channels`);
  });

  // integrity names the source the file was generated from: its version is the plugin's own, which the plugin states.
  if (doc.integrity && doc.integrity.version !== doc.plugin?.version) {
    say('descriptorIntegrity', 'integrity', doc.plugin?.version === undefined
      ? `version ${JSON.stringify(doc.integrity.version)} on a plugin that states no version`
      : `version ${JSON.stringify(doc.integrity.version)} is not the plugin's, ${JSON.stringify(doc.plugin.version)}`);
  }

  // A meter is read by its output symbol: one per channel, <symbol>_<channel> from 0 past the first channel. No
  // two meters share an id or a symbol, and none answers to a symbol a control answers to.
  const meterIds = new Map();
  const outSymbols = new Map([...symbols].map(([s, where]) => [s, where]));
  controls.forEach((c, i) => { if (typeof c.id === 'string' && !outSymbols.has(c.id)) outSymbols.set(c.id, at(i, c)); });
  (doc.meters ?? []).forEach((m, i) => {
    const where = `meters[${i}] ${m.symbol}`;
    const key = JSON.stringify(m.id);
    if (meterIds.has(key)) say('descriptorMeter', where, `id ${key} is also the id of ${meterIds.get(key)}`);
    else meterIds.set(key, where);
    const outs = m.channels > 1 ? Array.from({ length: m.channels }, (_, k) => `${m.symbol}_${k}`) : [m.symbol];
    for (const s of outs) {
      if (outSymbols.has(s)) say('descriptorMeter', where, `symbol ${JSON.stringify(s)} is also the symbol of ${outSymbols.get(s)}`);
      else outSymbols.set(s, where);
    }
    if (isNum(m.min) && isNum(m.max) && !(m.min < m.max)) say('descriptorMeter', where, `min ${m.min} is not below max ${m.max}`);
    // The kinds are what is measured: a level in dBFS, dBTP, LUFS or LU, a gain reduction in dB. A clip word is a digital
    // over, so only a level in dBFS or dBTP says true, and a gain reduction has none.
    const kindUnits = METER_KIND_UNITS[m.kind] ?? [];
    if (!kindUnits.includes(m.unit)) say('descriptorMeter', where, kindUnits.length > 1 ? `a ${m.kind} meter in ${JSON.stringify(m.unit)}: its unit is one of ${kindUnits.join(', ')}` : `a ${m.kind} meter in ${JSON.stringify(m.unit)}: its unit is ${kindUnits.join(', ')}`);
    if (m.kind === 'gain-reduction' && 'clip' in m) say('descriptorMeter', where, 'a clip word on a gain-reduction meter: only a level meter has one');
    if (m.measurement !== undefined && METER_MEASURED_IN[m.measurement]) {
      if (METER_KIND_OF[m.measurement] !== m.kind) say('descriptorMeter', where, `measurement ${m.measurement} on a ${m.kind} meter: it measures a ${METER_KIND_OF[m.measurement]}`);
      if (!METER_MEASURED_IN[m.measurement].includes(m.unit)) say('descriptorMeter', where, `measurement ${m.measurement} in ${JSON.stringify(m.unit)}: its unit is ${METER_MEASURED_IN[m.measurement].join(', ')}`);
    }
    if (m.kind === 'level' && m.clip === true && m.unit !== 'dBFS' && m.unit !== 'dBTP') say('descriptorMeter', where, `clip true on a level in ${m.unit}: only dBFS and dBTP can clip`);
    if (!scales.includes(m.scale)) say('descriptorMeter', where, `scale ${JSON.stringify(m.scale)} is no id of PARAM_SCALES (${scales.join(', ')})`);
  });

  const isInstrument = doc.plugin?.features?.includes('instrument') ?? false;
  if (isInstrument && !doc.instrument) say('descriptorInstrument', '-', 'the instrument feature without an instrument block');
  if (!isInstrument && doc.instrument) say('descriptorInstrument', '-', 'an instrument block without the instrument feature');
  if (isInstrument) {
    if (!ports.some((p) => (p.kind === 'note' || p.kind === 'midi') && p.direction === 'in')) say('descriptorInstrument', '-', 'an instrument with no note or MIDI input');
    if (!ports.some((p) => p.kind === 'audio' && p.direction === 'out')) say('descriptorInstrument', '-', 'an instrument with no audio output');
  }
  assert.ok(out.every((p) => p.file === rel && typeof p.code === 'string'), `descriptorProblems: ${rel}: every problem names its file and a CONTRACT_CODES code`);
  return out;
}

/* ---- The override module, step O1 (docs/overrides.md) ---- */

const OVERRIDE_SCHEMA = JSON.parse(readFileSync(new URL('../schema/omx-contract.schema.json', import.meta.url), 'utf8'));

/** The meanings an EQ band control may carry. */
const EQ_MEANINGS = ['frequency', 'gain', 'q', 'slope', 'enabled'];

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The schema's problems of an override file `doc`: `[{ path, message }]`, none when it is well formed. */
export function overrideSchemaProblems(doc: Json): { path: string; message: string }[] {
  const wrapper = { $schema: 'https://json-schema.org/draft/2020-12/schema', $defs: OVERRIDE_SCHEMA.$defs, $ref: '#/$defs/override' };
  const { errors } = validateSchema(wrapper, doc);
  return errors.map((e) => ({ path: e.path || '/', message: `${e.path || '/'} ${e.message}` }));
}

/** The problems one override entry `e` has against its control `c`, `[{ name, message }]`; `family` is the file's effective family. */
function entryProblems(e, c, family) {
  const out: Json[] = [];
  const say = (name, message) => out.push({ name, message });
  const t = c.travel;
  const hasTravel = c.kind === 'travel' && isObject(t);
  if ((e.travel || e.map) && !hasTravel) say('overrideKindMismatch', `${e.travel ? 'travel' : 'map'} on a ${c.kind} control`);
  if (e.band !== undefined) {
    const meaning = e.meaning ?? c.meaning;
    if (family !== 'eq') say('overrideKindMismatch', `band ${e.band} without family eq`);
    else if (!EQ_MEANINGS.includes(meaning)) say('overrideKindMismatch', `band ${e.band} on a control of meaning ${meaning ?? 'unknown'}, not an EQ one`);
  }
  if ((e.basis === 'measured') !== (e.evidence !== undefined)) {
    say('overrideBasisEvidence', e.basis === 'measured' ? 'basis measured without evidence' : `evidence with basis ${e.basis}`);
  }
  if (hasTravel) {
    const min = e.travel?.min ?? t.min;
    const max = e.travel?.max ?? t.max;
    const dflt = e.travel?.default ?? t.default;
    if (isNum(e.travel?.min) && isNum(t.min) && e.travel.min < t.min) say('overrideWidens', `min ${e.travel.min} is below the plugin's ${t.min}`);
    if (isNum(e.travel?.max) && isNum(t.max) && e.travel.max > t.max) say('overrideWidens', `max ${e.travel.max} is above the plugin's ${t.max}`);
    if (isNum(min) && isNum(max) && min > max) say('overrideWidens', `min ${min} is above max ${max}`);
    if (e.travel?.default !== undefined && ((isNum(min) && dflt < min) || (isNum(max) && dflt > max))) say('overrideWidens', `default ${dflt} lies outside [${min}, ${max}]`);
    const scale = e.travel?.scale ?? t.scale;
    if (scale === 'log' && e.travel !== undefined && !(isNum(min) && min > 0)) say('overrideScaleFloor', `a log scale over a floor of ${min}`);
  }
  if (e.map && hasTravel) {
    const pts = e.map.points;
    const plain = pts.map((p) => p[0]);
    const quantity = pts.map((p) => p[1]);
    const strictly = (xs) => xs.every((x, i) => i === 0 || x > xs[i - 1]);
    const monotonic = strictly(plain) && (strictly(quantity) || strictly(quantity.map((x) => -x)));
    const lo = e.travel?.min ?? t.min;
    const hi = e.travel?.max ?? t.max;
    if (!monotonic) say('overrideMapInvalid', 'the points are not strictly monotonic');
    else if (plain[0] !== t.min || plain[plain.length - 1] !== t.max) say('overrideMapInvalid', `the points run from ${plain[0]} to ${plain[plain.length - 1]}, not the plugin's ${t.min} to ${t.max}`);
    else if (plain.some((x) => x < Math.min(lo, t.min) || x > Math.max(hi, t.max))) say('overrideMapInvalid', 'a point lies outside the plugin\'s ends');
    if (e.map.scale === 'log' && quantity.some((x) => !(x > 0))) say('overrideScaleFloor', 'a log map over a quantity that is not positive');
  }
  return out;
}

/** A copy of control `c` with the winning entry `e` laid over it. */
function laidOver(c, e) {
  const out = structuredClone(c);
  for (const k of ['label', 'group', 'meaning', 'hidden', 'band', 'basis', 'evidence', 'map']) if (e[k] !== undefined) out[k] = structuredClone(e[k]);
  if (e.travel) {
    const corrected: Json[] = [];
    for (const k of ['unit', 'scale']) {
      if (e.travel[k] !== undefined && c.travel?.[k] !== undefined && c.travel[k] !== UNKNOWN && c.travel[k] !== e.travel[k]) corrected.push(k);
    }
    out.travel = { ...out.travel, ...e.travel };
    if (corrected.length) out.corrected = corrected;
  }
  return out;
}

/**
 * The effective descriptor of `descriptor` under the override files `layers`, lowest first (docs/overrides.md). For
 * each control id the highest layer's entry wins whole, and so does `family`; each winning entry is checked against
 * the descriptor, and an entry that fails is dropped with its code while the rest stands. A file that fails the schema
 * (`contract.file.invalid`) or names another plugin (`contract.override.plugin-mismatch`) is refused whole. A file
 * written against another `paramsFingerprint` than `opts.paramsFingerprint` (the scan's) is a warning, never a refusal.
 * An override never changes the scan's fingerprint, and never widens or changes a kind.
 *
 * @returns {{ descriptor: object, family: string|undefined, answered: Record<string, number>,
 *   dropped: {layer: number, control: string, code: string, name: string, message: string}[],
 *   warnings: {layer: number, code: string, name: string, message: string}[],
 *   refused: {layer: number, code: string, name: string, message: string}[] }}
 */
export function applyOverride<D extends object>(descriptor: D, layers: readonly unknown[], opts: { paramsFingerprint?: string } = {}): OverrideResult<D> {
  const result: OverrideResult<Json> = { descriptor: structuredClone(descriptor), family: undefined, answered: {}, dropped: [], warnings: [], refused: [] };
  const refuse = (layer: number, name: string, message: string) => result.refused.push({ layer, code: CONTRACT_CODES[name]!, name, message });
  const wins = new Map<string, { layer: number; entry: Json }>();
  layers.forEach((doc: Json, layer) => {
    const bad = overrideSchemaProblems(doc);
    if (bad.length) { refuse(layer, 'fileInvalid', bad.map((p) => p.message).join('; ')); return; }
    const d = descriptor as Json;
    if (doc.plugin.id !== d.plugin.id || doc.plugin.format !== d.plugin.format) {
      refuse(layer, 'overridePluginMismatch', `the file describes ${doc.plugin.format} ${doc.plugin.id}, the plugin is ${d.plugin.format} ${d.plugin.id}`);
      return;
    }
    if (opts.paramsFingerprint !== undefined && doc.against && doc.against.paramsFingerprint !== opts.paramsFingerprint) {
      result.warnings.push({ layer, code: CONTRACT_CODES['overrideFingerprintDiffers']!, name: 'overrideFingerprintDiffers', message: `written against ${doc.against.paramsFingerprint}, the plugin is ${opts.paramsFingerprint}` });
    }
    if (doc.family !== undefined) result.family = doc.family;
    for (const [id, entry] of Object.entries((doc.controls ?? {}) as Record<string, Json>)) wins.set(id, { layer, entry });
  });
  const byId = new Map<string, number>(result.descriptor.controls.map((c: Json, i: number) => [String(c.id), i]));
  for (const [id, { layer, entry }] of wins) {
    const drop = (name: string, message: string) => result.dropped.push({ layer, control: id, code: CONTRACT_CODES[name]!, name, message });
    if (!byId.has(id)) { drop('overrideControlAbsent', `the descriptor has no control ${id}`); continue; }
    const i = byId.get(id)!;
    const problems = entryProblems(entry, result.descriptor.controls[i], result.family);
    if (problems.length) { for (const p of problems) drop(p.name, p.message); continue; }
    result.descriptor.controls[i] = laidOver(result.descriptor.controls[i], entry);
    result.answered[id] = layer;
  }
  return result as OverrideResult<D>;
}
