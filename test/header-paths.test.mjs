// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The include paths the renderers write (docs/naming.md): the base's at the include root, an owner's under <owner>/
// without the words its name already says, every header guarded by its path.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadData, resolveData } from '../lib/data.mjs';
import { guardOf } from '../lib/naming.mjs';
import { ownerHeaders, renderLimitsHeader } from '../render/c.mjs';
import { renderOwnerHeader } from '../render/c/owner-headers.mjs';
import { domainCodesHeader } from '../render/codes.mjs';
import { shapePath } from '../render/shapes.mjs';
import { packageVerbsC, verbsHeader } from '../render/verbs.mjs';
import { packageVocabularyC, renderVocabularyHeader, vocabularyHeader } from '../render/vocabulary.mjs';
import { DATA } from './helpers.mjs';

const resolved = resolveData(loadData(DATA));
const guarded = (text, path) => new RegExp(`^#ifndef ${guardOf(path)}\\n#define ${guardOf(path)}$`, 'm').test(text);

test('the base\'s headers sit at the include root, each guarded by its path', () => {
  assert.equal(verbsHeader(undefined), 'omx_host_verbs.h');
  assert.equal(vocabularyHeader(undefined), 'omx_vocabulary.h');
  assert.equal(vocabularyHeader('omx-contract'), 'omx_vocabulary.h');
  assert.equal(domainCodesHeader('contract'), 'omx_contract_codes.h');
  assert.equal(shapePath('c', 'travel'), 'omx_travel_shape.h');
  assert.throws(() => shapePath('rs', 'travel'), /no target rs/);
  assert.ok(guarded(renderLimitsHeader(resolved), 'omx_contract.h'), 'omx_contract.h is guarded by OMX_CONTRACT_H');
  assert.ok(guarded(renderVocabularyHeader(resolved), 'omx_vocabulary.h'));
  const vocabulary = packageVocabularyC(resolved, 'omx-contract');
  assert.deepEqual(vocabulary.map((f) => f.path), ['omx_vocabulary.h']);
  for (const f of packageVerbsC(resolved, 'omx-contract')) assert.ok(f.path === 'omx_host_verbs.h' && guarded(f.text, f.path), f.path);
  for (const h of ownerHeaders(resolved, { all: true })) assert.ok(guarded(h.text, h.path), `${h.path} is guarded by its path`);
});

test('an owner\'s headers sit under <owner>/, without the words its name already says', () => {
  assert.equal(verbsHeader('verbs-fixture'), 'verbs-fixture/host.h');
  assert.equal(vocabularyHeader('omx-dsp'), 'omx-dsp/vocabulary.h');
  assert.equal(domainCodesHeader('panel', 'omx-panel'), 'omx-panel/codes.h');
  assert.equal(domainCodesHeader('probe', 'plugin-hostd-protocol'), 'plugin-hostd-protocol/probe_codes.h');
  const spec = { header: 'acme/definitions.h', project: 'acme', banner: ['A test header.'], brief: 'The definitions of acme.', limits: {} };
  const text = renderOwnerHeader(spec, new Map(), { limits: () => '#define OMX_ACME_X 1u' });
  assert.ok(guarded(text, 'acme/definitions.h'), 'guarded by ACME_DEFINITIONS_H');
  assert.match(text, /^#endif \/\* ACME_DEFINITIONS_H \*\/$/m);
});
