#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// Every enum of schema/*.json and shapes/*.json that is a render of a domain's words: each carries its mark beside it,
// `"$comment": "words of <ITEM>[, group <word>][, and <word>]"` (src/lib/word-marks.mts, docs/restated-words.md), and
// this tool writes its list from contract.d. No enum is named here: a new one is a mark in the schema.
// The id (a word's const) is the wire word; its `x-symbol` is its display rendering and never enters a schema (C2,
// plugin-hostd#215 D1/D2).
// `--write` rewrites the schemas; `--check` exits 1 naming each enum that differs. `--root <dir>` reads another tree
// (the tests' scratch copies).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from '../lib/entry.mjs';
import { renderMarked } from '../lib/word-marks.mjs';

/** The directories of the tree's JSON schemas. */
const SCHEMA_DIRS = ['schema', 'shapes'];

/**
 * The tree's own domain documents.
 * PRE: `root` is a tree with a contract.d.
 * POST: at least one parsed document, each with its items.
 */
export function domainDocs(root) {
  assert.ok(typeof root === 'string' && root !== '', 'domainDocs: PRE broken: a tree is named');
  const dir = join(root, 'contract.d');
  const docs = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.json')).sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))).filter((d) => d.components?.schemas);
  assert.ok(docs.length > 0, `domainDocs: POST broken: ${dir} holds no domain document`);
  return docs;
}

/**
 * The marked enums of a parsed schema, by their path (`$defs.unit`, `$defs.descriptorUnit.anyOf[1]`).
 * PRE: `schema` is a parsed JSON document.
 * POST: one `[path, mark, enum]` per marked enum, in the document's order.
 */
function marksOf(schema, at = '') {
  assert.ok(schema !== undefined, 'marksOf: PRE broken: a document');
  if (typeof schema !== 'object' || schema === null) return [];
  const own = typeof schema.$comment === 'string' && schema.$comment.startsWith('words of ') ? [[at, schema.$comment, schema.enum]] : [];
  const out = [...own, ...Object.entries(schema).flatMap(([k, v]) => marksOf(v, Array.isArray(schema) ? `${at}[${k}]` : at ? `${at}.${k}` : k))];
  assert.ok(out.every(([, mark]) => mark.startsWith('words of ')), 'marksOf: POST broken: each is marked');
  return out;
}

/**
 * Each schema of the tree with the text its marks give.
 * PRE: `root` is a tree; every mark of its schemas names words of its contract.d (one that does not throws, naming the file).
 * POST: `[{ file, text, next }]`, the texts equal where the schema is in step; at least one schema carries a mark.
 */
export function renderTree(root) {
  const docs = domainDocs(root);
  const out = SCHEMA_DIRS.filter((d) => existsSync(join(root, d))).flatMap((d) => readdirSync(join(root, d)).filter((f) => f.endsWith('.json')).sort().map((f) => `${d}/${f}`)).map((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    try { return { file, text, next: renderMarked(text, docs) }; } catch (e) { throw new Error(`${file}: ${e.message}`, { cause: e }); }
  });
  assert.ok(out.some(({ next }) => marksOf(JSON.parse(next)).length > 0), 'renderTree: POST broken: no schema carries a mark');
  return out;
}

if (isMain(import.meta.url)) {
  const argv = process.argv.slice(2);
  const i = argv.indexOf('--root');
  const root = resolve(i >= 0 ? argv[i + 1] : join(import.meta.dirname, '..'));
  if (argv.includes('--write')) {
    for (const { file, text, next } of renderTree(root)) if (next !== text) writeFileSync(join(root, file), next);
  } else if (argv.includes('--check')) {
    const stale = renderTree(root).filter(({ text, next }) => next !== text).flatMap(({ file, text, next }) => {
      const want = marksOf(JSON.parse(next));
      return marksOf(JSON.parse(text)).flatMap(([at, mark, words], n) => (JSON.stringify(words) === JSON.stringify(want[n][2]) ? [] : [`${file}: ${at} is ${JSON.stringify(words)}; its ${mark} are ${JSON.stringify(want[n][2])}`]))
        .concat(JSON.stringify(JSON.parse(text)) === JSON.stringify(JSON.parse(next)) ? [`${file}: a marked enum is not written on one line, its words separated by ", "`] : []);
    });
    for (const s of stale) console.error(`unit-enum: ${s}`);
    if (stale.length) { console.error('unit-enum: run tools/unit-enum.mjs --write'); process.exit(1); }
  } else {
    console.error('usage: unit-enum.mjs --check|--write [--root <dir>]');
    process.exit(2);
  }
}
