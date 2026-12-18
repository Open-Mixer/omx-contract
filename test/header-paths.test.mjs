// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The include paths the renderers write (docs/naming.md): every module's under <module>/, omx-contract's too,
// without the words its name already says, every header guarded by its path.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadData, resolveData } from '../lib/data.mjs';
import { assertHeaderPath, guardOf, headerPath, placeOk } from '../lib/naming.mjs';
import { limitsSections, ownerHeaders, renderC, renderLimitsHeader } from '../render/c.mjs';
import { CONTRACT_HEADER } from '../render/c/contract-limits-split.mjs';
import { HINTS_HEADER, renderHintsHeader } from '../render/hints.mjs';
import { renderOwnerHeader } from '../render/c/owner-headers.mjs';
import { domainCodesHeader } from '../render/codes.mjs';
import { shapePath } from '../render/shapes.mjs';
import { packageVerbsC, verbsHeader } from '../render/verbs.mjs';
import { packageVocabularyC, renderVocabularyHeader, vocabularyHeader, vocabularyStem } from '../render/vocabulary.mjs';
import { DATA } from './helpers.mjs';

const resolved = resolveData(loadData(DATA));
const guarded = (text, path) => new RegExp(`^#ifndef ${guardOf(path)}\\n#define ${guardOf(path)}$`, 'm').test(text);

test('omx-contract\'s headers sit under omx-contract/ like every module\'s, without the words its name already says, each guarded by its path', () => {
  assert.equal(verbsHeader(undefined), 'omx-contract/host_verbs.h');
  assert.equal(vocabularyHeader(undefined), 'omx-contract/vocabulary.h');
  assert.equal(vocabularyHeader('omx-contract'), 'omx-contract/vocabulary.h');
  assert.equal(domainCodesHeader('contract'), 'omx-contract/codes.h');
  assert.equal(shapePath('c', 'travel'), 'omx-contract/travel_shape.h');
  assert.equal(CONTRACT_HEADER, 'omx-contract/numbers.h');
  assert.equal(HINTS_HEADER, 'omx-contract/resource_hints.h');
  assert.throws(() => shapePath('rs', 'travel'), /no target rs/);
  assert.ok(guarded(renderLimitsHeader(resolved), 'omx-contract/numbers.h'), 'numbers.h is guarded by OMX_CONTRACT_NUMBERS_H');
  assert.ok(guarded(renderVocabularyHeader(resolved), 'omx-contract/vocabulary.h'));
  const vocabulary = packageVocabularyC(resolved, 'omx-contract');
  assert.deepEqual(vocabulary.map((f) => f.path), ['omx-contract/vocabulary.h']);
  for (const f of packageVerbsC(resolved, 'omx-contract')) assert.ok(f.path === 'omx-contract/host_verbs.h' && guarded(f.text, f.path), f.path);
  for (const h of ownerHeaders(resolved, { all: true })) assert.ok(guarded(h.text, h.path), `${h.path} is guarded by its path`);
  // the whole c render writes nothing at the include root
  for (const f of renderC(resolved)) assert.ok(f.path.includes('/'), `${f.path} sits under a module directory`);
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

test('headerPath, assertHeaderPath and placeOk hold omx-contract to rule 1 like any module: no name of the include root', () => {
  assert.equal(headerPath('omx-contract', ['omx', 'contract', 'codes']), 'omx-contract/codes.h');
  assert.equal(headerPath('omx-contract', ['numbers']), 'omx-contract/numbers.h');
  assert.equal(headerPath('plugin-hostd', ['plugin', 'hostd', 'vocabulary']), 'plugin-hostd/vocabulary.h');
  assert.throws(() => headerPath('omx-contract', ['omx', 'contract']), /says nothing omx-contract\/ does not/);
  assert.throws(() => headerPath('', ['x']), /is no module name/);
  assert.doesNotThrow(() => assertHeaderPath(undefined, 'omx-contract/numbers.h'));
  assert.throws(() => assertHeaderPath(undefined, 'omx_contract.h'), /omx-contract installs its headers only under omx-contract\//);
  assert.throws(() => assertHeaderPath('omx-contract', 'omx-contract/omx_codes.h'), /repeats the word omx/);
  assert.throws(() => assertHeaderPath('omx-dsp', 3), TypeError);
  const base = { module: 'omx-contract', repo: 'omx-contract', pc: [], contractDirs: [] };
  assert.equal(placeOk(base, 'omx-contract/numbers.h'), true);
  assert.equal(placeOk(base, 'omx_contract.h'), false, 'the include root is no place, the base\'s neither');
  assert.equal(placeOk(base, 'omx-contract/'), false, 'a directory alone names no file');
  assert.throws(() => placeOk({}, 'x/y.h'), /a module has a name/);
});

test('the renderers keep their contracts: limitsSections, renderHintsHeader and vocabularyStem refuse what is no read or name', () => {
  assert.equal(typeof limitsSections(resolved), 'string');
  assert.ok(renderLimitsHeader(resolved).includes(limitsSections(resolved)), 'the numbers header holds the sections');
  assert.throws(() => limitsSections(null), TypeError);
  const hints = renderHintsHeader(resolved);
  assert.ok(hints === undefined || guarded(hints, HINTS_HEADER), 'the hints header is guarded by its path');
  assert.throws(() => renderHintsHeader(undefined), TypeError);
  assert.equal(vocabularyStem('omx-contract'), 'omx');
  assert.equal(vocabularyStem('omx-dsp'), 'omx-dsp');
  assert.throws(() => vocabularyStem(''), TypeError);
});
