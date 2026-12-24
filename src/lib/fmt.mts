// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The one formatting of a data file: two-space indent, one key per line, keys in schema
 * order, a trailing newline. Names (items, fields, sheet keys) keep the order the author gave them:
 * a travels table's field order is its C block order. A kernel file's sections come in their order (controls,
 * readouts, tables, aggregates, constants), its controls and readouts in the author's order, each one's keys in
 * schema order.
 *
 * A domain document (docs/contract-dir.md, "Domains") has the same one rule: two-space indent, one key per line, keys in
 * the order of the domain document schema, a trailing newline; the names of its schemas, the words of a `oneOf` (their
 * order is their `x-code`) and the entries of an `x-from` keep the order the author gave them.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FILE_KEYS } from './data.mjs';

const DEFS = JSON.parse(readFileSync(new URL('../schema/omx-contract.schema.json', import.meta.url), 'utf8')).$defs;

/**
 * The keys of a `$defs` entry of the data file schema, in the order it declares them.
 * PRE: `def` is an entry with `properties`.
 * POST: at least one key.
 */
function keysOf(def: string): string[] {
  assert.ok(DEFS[def]?.properties !== undefined, `keysOf: PRE broken: the schema's $defs.${def} declares no properties`);
  const keys = Object.keys(DEFS[def].properties);
  assert.ok(keys.length > 0, 'keysOf: POST broken: no key');
  return keys;
}

/**
 * An item's keys in the order the schema's entry of its kind declares them.
 * PRE: `kind` is what the item states, whatever it is (validate refuses a wrong one).
 * POST: the keys; none for a kind the schema does not know, whose keys keep the author's order.
 */
function itemKeys(kind: unknown): string[] {
  const kinds: string[] = DEFS.item.properties.kind.enum;
  assert.ok(kinds.length > 0, 'itemKeys: PRE broken: the schema names no kind of item');
  const keys = kinds.includes(kind as string) ? keysOf(kind as string) : [];
  assert.ok(keys.length === 0 || keys[0] === 'kind', 'itemKeys: POST broken: an item starts with its kind');
  return keys;
}

const ORDER = {
  control: ['name', 'kind', 'global', 'table', 'rearms', 'since', 'source', 'doc', 'why', 'unit', 'ids', 'default', 'labels', 'travel', 'c'],
  sections: ['controls', 'readouts', 'tables', 'aggregates', 'constants'],
  readout: keysOf('readout'),
  word: ['word', 'symbol', 'dimension', 'group', 'valueUnit', 'param', 'x', 'y', 'unit', 'scale', 'figureUnit', 'basis', 'from', 'doc', 'text', 'args'],
  verb: keysOf('verb'),
  row: keysOf('formatMapRow'),
  rowWord: ['word', 'transform', 'values', 'factor'],
  term: keysOf('term'),
  travel: keysOf('travel'),
  c: ['render'],
  number: ['ref', 'derive', 'of', 'order'],
  source: keysOf('source'),
  renderHeader: ['header', 'guard', 'project', 'banner', 'brief', 'includes', 'scope', 'numbers', 'codes', 'strings', 'scalars', 'limits'],
  renderSection: ['comment', 'prefix', 'omit', 'levels', 'table'],
};

function ordered(obj, order) {
  const known = order.filter((k) => k in obj);
  const rest = Object.keys(obj).filter((k) => !order.includes(k));
  return Object.fromEntries([...known, ...rest].map((k) => [k, obj[k]]));
}

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function number(v) {
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.entries(ordered(v, ORDER.number)).map(([k, x]) => [k, number(x)]));
}

function sheet(v) {
  if (!isObj(v) || 'ref' in v || 'derive' in v) return number(v);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sheet(x)]));
}

function travel(t) {
  const o = ordered(t, ORDER.travel);
  for (const k of ['min', 'max', 'step', 'default']) if (k in o) o[k] = number(o[k]);
  if (isObj(o.byKind)) o.byKind = Object.fromEntries(Object.entries(o.byKind).map(([k, x]) => [k, number(x)]));
  return o;
}

/**
 * One item with its keys, and those of the objects in it, in the schema's order.
 * PRE: none: what is no object is returned as it is.
 * POST: the item has the keys it had.
 */
function item(it) {
  if (!isObj(it)) return it;
  const had = Object.keys(it).length;
  const o = ordered(it, itemKeys(it.kind));
  if (isObj(o.source)) o.source = ordered(o.source, ORDER.source);
  if ('value' in o) o.value = o.kind === 'sheet' ? sheet(o.value) : number(o.value);
  if (isObj(o.codes)) o.codes = Object.fromEntries(Object.entries(o.codes).map(([k, c]) => [k, ordered(c, ['code', 'resp', 'transient', 'leavesNoMark', 'doc'])]));
  // a package's verbs keep the order it declares them in, each verb's keys in schema order
  if (o.kind === 'verbs' && isObj(o.verbs)) o.verbs = Object.fromEntries(Object.entries(o.verbs).map(([k, v]) => [k, isObj(v) ? ordered(v, ORDER.verb) : v]));
  // a vocabulary's words keep their declared order, which is part of the contract (a rating's severity, a band's
  // ascent); a format's terms are sorted by name, the order a reviewer reads them against the format one at a time
  if (o.kind === 'words' && isObj(o.words)) o.words = Object.fromEntries(Object.entries(o.words).map(([k, w]) => [k, isObj(w) ? ordered(w, ORDER.word) : w]));
  if (o.kind === 'terms' && isObj(o.terms)) o.terms = Object.fromEntries(Object.keys(o.terms).sort().map((k) => [k, isObj(o.terms[k]) ? ordered(o.terms[k], ORDER.term) : o.terms[k]]));
  // a format map's rows are sorted by source field, as a format's terms are
  if (o.kind === 'formatMap' && isObj(o.rows)) {
    o.rows = Object.fromEntries(Object.keys(o.rows).sort().map((k) => {
      const row = isObj(o.rows[k]) ? ordered(o.rows[k], ORDER.row) : o.rows[k];
      if (isObj(row?.word)) row.word = ordered(row.word, ORDER.rowWord);
      return [k, row];
    }));
  }
  if (isObj(o.fields)) o.fields = Object.fromEntries(Object.entries(o.fields).map(([k, t]) => [k, isObj(t) ? travel(t) : t]));
  if (isObj(o.travel)) o.travel = travel(o.travel);
  if (isObj(o.c)) o.c = ordered(o.c, ORDER.c);
  assert.ok(Object.keys(o).length === had, 'item: POST broken: no key is lost or added');
  return o;
}

function control(c) {
  if (!isObj(c)) return c;
  const o = ordered(c, ORDER.control);
  if (isObj(o.source)) o.source = ordered(o.source, ORDER.source);
  if (isObj(o.travel)) o.travel = travel(o.travel);
  if (isObj(o.c)) o.c = item({ c: o.c }).c;
  return o;
}

function readout(r) {
  if (!isObj(r)) return r;
  const o = ordered(r, ORDER.readout);
  for (const k of ['min', 'max', 'rateHz']) if (k in o) o[k] = number(o[k]);
  return o;
}

function render(r) {
  if (!isObj(r)) return r;
  const out = ordered(r, ['c', 'ts']);
  if (Array.isArray(out.c)) {
    out.c = out.c.map((h) => {
      if (!isObj(h)) return h;
      const o = ordered(h, ORDER.renderHeader);
      for (const k of ['numbers', 'codes', 'strings', 'scalars', 'limits']) if (isObj(o[k])) o[k] = ordered(o[k], ORDER.renderSection);
      return o;
    });
  }
  return out;
}

const items = (m) => (isObj(m) ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, item(v)])) : m);

/** The canonical text of a parsed data file. */
export function formatDoc(doc) {
  const out = {};
  // the file keys first: $schema, then what the file requires and where its definitions come from
  for (const k of FILE_KEYS) if (k in doc) out[k] = k === 'source' && isObj(doc.source) ? ordered(doc.source, ORDER.source) : k === 'render' ? render(doc.render) : doc[k];
  if (ORDER.sections.some((k) => k in doc)) {
    for (const [k, v] of Object.entries(ordered(doc, ORDER.sections))) {
      if (FILE_KEYS.includes(k)) continue;
      if (k === 'controls' && Array.isArray(v)) out[k] = v.map(control);
      else if (k === 'readouts' && Array.isArray(v)) out[k] = v.map(readout);
      else out[k] = ORDER.sections.includes(k) ? items(v) : item(v);
    }
  } else {
    for (const [k, v] of Object.entries(doc)) if (!FILE_KEYS.includes(k)) out[k] = item(v);
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

const DOMAIN_ORDER = {
  file: ['$schema', '$id', 'x-omx-contract', 'info', 'components'],
  info: ['title', 'version', 'x-owner', 'x-stability'],
  schema: ['description', 'x-since', 'x-why', 'x-groups', 'x-units', 'x-bases', 'x-extension', 'x-c-codes', 'x-c-xmacro', 'oneOf'],
  word: ['const', 'title', 'description', 'x-code', 'x-text', 'x-group', 'x-unit', 'x-param', 'x-figure-unit', 'x-basis', 'x-from'],
  from: ['$ref', 'x-term'],
};

/** Whether a parsed document is a domain document (an `$id` and `components`) rather than a classic data file. */
export const isDomainDoc = (doc) => isObj(doc) && typeof doc.$id === 'string' && isObj(doc.components);

function domainSchema(s) {
  if (!isObj(s)) return s;
  const o = ordered(s, DOMAIN_ORDER.schema);
  if (Array.isArray(o.oneOf)) o.oneOf = o.oneOf.map((w) => {
    if (!isObj(w)) return w;
    const x = ordered(w, DOMAIN_ORDER.word);
    if (Array.isArray(x['x-from'])) x['x-from'] = x['x-from'].map((r) => (isObj(r) ? ordered(r, DOMAIN_ORDER.from) : r));
    return x;
  });
  return o;
}

/** The canonical text of a parsed domain document. */
export function formatDomain(doc) {
  const out = ordered(doc, DOMAIN_ORDER.file);
  if (isObj(out.info)) out.info = ordered(out.info, DOMAIN_ORDER.info);
  if (isObj(out.components)) {
    out.components = { ...out.components };
    if (isObj(out.components.schemas)) out.components.schemas = Object.fromEntries(Object.entries(out.components.schemas).map(([k, s]) => [k, domainSchema(s)]));
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** The canonical text of a loaded file: a domain document by the domain rule, any other by the classic one. */
export function formatFile(file) {
  const raw = JSON.parse(file.text);
  return isDomainDoc(raw) ? formatDomain(raw) : formatDoc(file.doc);
}
