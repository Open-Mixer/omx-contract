// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The kinds and the status of a format's term are words of the `term` domain (contract.d/term/term.json, owner
// omx-contract), and the schema's $defs.term states those words: one list, rendered (tools/unit-enum.mjs), so an owner
// of a format's terms (plugin-db's `format`) takes its words from here and never lists them again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TREE_DOMAINS } from '../lib/data.mjs';
import { renderMarked } from '../lib/word-marks.mjs';
import { domainDocs, renderTree } from '../tools/unit-enum.mjs';
import { ROOT } from './helpers.mjs';

const SCHEMA = readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8');
const items = JSON.parse(readFileSync(join(ROOT, 'contract.d/term/term.json'), 'utf8')).components.schemas;
const DOCS = domainDocs(ROOT);
const enums = (text) => { const p = JSON.parse(text).$defs.term.properties; return { kinds: p.kind.enum, statuses: p.status.enum }; };

test('TERM_KINDS and TERM_STATUSES are words items, and $defs.term states their words in their order', () => {
  assert.ok(TREE_DOMAINS.includes('term'), 'the data read takes the term domain beside data/');
  assert.deepEqual(Object.keys(items), ['TERM_KINDS', 'TERM_STATUSES']);
  for (const it of Object.values(items)) assert.equal(it['x-kind'], 'words');
  const words = { kinds: items.TERM_KINDS.oneOf.map((w) => w.const), statuses: items.TERM_STATUSES.oneOf.map((w) => w.const) };
  assert.ok(words.kinds.length > 20 && words.statuses.length === 3, `${words.kinds.length} kinds, ${words.statuses.length} statuses`);
  assert.deepEqual(enums(SCHEMA), words);
});

test('a word added to an item reaches the schema by the render, and by nothing else', () => {
  const schemas = structuredClone(DOCS.reduce((all, d) => ({ ...all, ...d.components.schemas }), {}));
  schemas.TERM_KINDS.oneOf.push({ const: 'planted', title: 'planted' });
  const out = renderMarked(SCHEMA, [{ components: { schemas } }]);
  assert.deepEqual(enums(out), { ...enums(SCHEMA), kinds: [...enums(SCHEMA).kinds, 'planted'] });
  assert.equal(renderMarked(out, DOCS), SCHEMA, 'every other byte as it was');
  assert.throws(() => renderMarked(SCHEMA, []), /no domain document read holds these words/);
});

test('the render of the tree gives every schema as it is committed', () => {
  const files = renderTree(ROOT);
  assert.ok(files.some(({ file }) => file === 'schema/omx-contract.schema.json'));
  for (const { file, text, next } of files) assert.equal(next, text, file);
});
