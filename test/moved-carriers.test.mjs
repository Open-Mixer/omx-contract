// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The carriers that follow a moved item to its owner (W12, owner ruling 2026-12-21, D1 and D2):
 *
 * D1, the rate tail (OMX_DECLARED_RATES, OMX_DECLARED_RATE_COUNT, omx_declared_rates_multiple_of) renders after the
 * owner header that holds STANDARD_SAMPLE_RATES, `render --package <owner>` (omx-dsp's definitions.h), naming the
 * owner's file; omx-contract's numbers.h carries it only while omx-contract's own read declares the rates.
 *
 * D2, the resource hint carriers render for the owner of the domain that declares the hints:
 * `render --target c --package plugin-hostd-protocol` writes <plugin-hostd-protocol/resource_hints.h>, the
 * CLAP draft and the domain's words as string defines (OMX_RESOURCE_{KINDS,UNITS,BASES,HINTS}_*), and `--target
 * lv2 --package plugin-hostd-protocol` omx-resource-hints.ttl; another package's render, and the whole read, write
 * neither. omx-contract's own read writes omx-contract/resource_hints.h only while it declares the hints itself.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadData, resolveData } from '../lib/data.mjs';
import { renderC } from '../render/c.mjs';
import { hintsHeader, renderHintsTurtle, renderLv2 } from '../render/hints.mjs';
import { itemBlock } from '../render/vocabulary.mjs';
import { installOmxContract, installTreeDomains, MOVED_RATES, ROOT, scratchDir, UNION } from './helpers.mjs';

const SH = join(ROOT, 'tools/install-contract-dir.sh');
const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), ...a], { encoding: 'utf8' });
const filesUnder = (d) => (existsSync(d) ? readdirSync(d, { recursive: true }).filter((f) => f.includes('.')).sort() : []);
/** The rate tail as the renderer writes it, after a header's include guard: from its prose to its own #endif. */
const tailOf = (text) => {
  const at = text.indexOf('#ifndef OMX_DECLARED_RATE_COUNT');
  return at < 0 ? undefined : text.slice(text.lastIndexOf('/*', at), text.indexOf('#endif', at) + '#endif'.length);
};

/** A contract directory holding omx-contract as it installs since W12, its domains, and `extra(root)`. */
function contractDir(extra) {
  const root = join(scratchDir('omx-moved-carriers-'), 'cd');
  installOmxContract(root);
  installTreeDomains(root);
  extra?.(root);
  return root;
}

/** omx-dsp as it installs since W12: the rates file and the render word of its definitions header (a fixture of both). */
function installDsp(root) {
  const data = join(scratchDir('omx-moved-dsp-'), 'data');
  mkdirSync(join(data, 'primitives'), { recursive: true });
  cpSync(MOVED_RATES, join(data, 'primitives/rates.json'));
  writeFileSync(join(data, 'render.json'), `${JSON.stringify({
    $schema: '../schema/omx-contract.schema.json',
    render: { c: [{ header: 'omx-dsp/definitions.h', project: 'omx-dsp', banner: ['The definitions omx-dsp implements.'], brief: 'The definitions omx-dsp implements.', includes: ['math.h', 'omx-contract/numbers.h'], scope: 'package', limits: {} }] },
  }, null, 2)}\n`);
  execFileSync('sh', [SH, 'omx-dsp', '1.0.0', data, root, 'data'], { stdio: 'ignore' });
}

/** plugin-hostd-protocol's resource domain as it installs it since W12 (the document a fixture), and the owner's manifest. */
function installProtocol(root) {
  execFileSync('sh', [SH, '--domain', join(ROOT, 'test/fixtures/resource-domain/contract.d/resource'), root, 'plugin-hostd-protocol'], { stdio: 'ignore' });
  execFileSync('sh', [SH, '--owner', 'plugin-hostd-protocol', '0.1.4', root, 'resource'], { stdio: 'ignore' });
}

function render(root, target, ...more) {
  const out = join(scratchDir('omx-moved-out-'), 'out');
  const r = cli('render', '--target', target, '--out', out, '--contract-dir', root, ...more);
  assert.equal(r.status, 0, r.stderr);
  return out;
}

test('D1: omx-dsp\'s definitions header carries the rate tail, after its guard, naming omx-dsp\'s rates file', () => {
  const out = render(contractDir(installDsp), 'c', '--package', 'omx-dsp');
  const h = readFileSync(join(out, 'omx-dsp/definitions.h'), 'utf8');
  const tail = tailOf(h);
  assert.ok(tail, 'the header carries the rate tail');
  assert.ok(h.indexOf('#endif /* OMX_DSP_DEFINITIONS_H */') < h.indexOf(tail), 'outside the include guard, as numbers.h carried it');
  assert.match(tail, /STANDARD_SAMPLE_RATES, declared in omx-dsp's primitives\/rates\.json/);
  assert.match(tail, /^#define OMX_DECLARED_RATE_COUNT 6u$/m);
  assert.match(tail, /^static inline int omx_declared_rates_multiple_of\(unsigned base, int \*out, int cap\) \{$/m);
  assert.equal(h.split('#ifndef OMX_DECLARED_RATE_COUNT').length, 2, 'once');
});

test('D1: the tail compiles beside omx-contract\'s numbers.h, and the header holds the rates it counts', () => {
  const out = render(contractDir(installDsp), 'c', '--package', 'omx-dsp');
  const dir = scratchDir('omx-moved-cc-');
  writeFileSync(join(dir, 't.c'), '#include <omx-dsp/definitions.h>\n_Static_assert(OMX_DECLARED_RATE_COUNT == OMX_STANDARD_SAMPLE_RATES_COUNT, "count");\nint main(void) { int r[8]; return omx_declared_rates_multiple_of(48000, r, 8) == 3 ? 0 : 1; }\n');
  execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', `-I${out}`, `-I${join(ROOT, 'include')}`, join(dir, 't.c'), '-o', join(dir, 't'), '-lm']);
  execFileSync(join(dir, 't'));
});

test('D1: a base of 0 and an absent array are refused by name, never a division by zero or a write through NULL', () => {
  const out = render(contractDir(installDsp), 'c', '--package', 'omx-dsp');
  const dir = scratchDir('omx-moved-pre-');
  writeFileSync(join(dir, 't.c'), '#include <omx-dsp/definitions.h>\nint main(int argc, char **argv) { int r[8]; (void)argv; return argc > 1 ? omx_declared_rates_multiple_of(48000, 0, 8) : omx_declared_rates_multiple_of(0, r, 8); }\n');
  execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', `-I${out}`, `-I${join(ROOT, 'include')}`, join(dir, 't.c'), '-o', join(dir, 't'), '-lm']);
  for (const [args, want] of [[[], /base > 0u/], [['null'], /cap <= 0 \|\| out/]]) {
    const r = spawnSync(join(dir, 't'), args, { encoding: 'utf8' });
    assert.equal(r.signal, 'SIGABRT', r.stderr);
    assert.match(r.stderr, want);
  }
});

test('D1: omx-contract\'s numbers.h carries no tail since the rates left; a read whose own data declares them still does', () => {
  assert.equal(tailOf(readFileSync(join(ROOT, 'include/omx-contract/numbers.h'), 'utf8')), undefined);
  assert.equal(tailOf(renderC(resolveData(loadData(join(ROOT, 'data'))))[0].text), undefined);
  // positive control: the test union holds data/rates.json as omx-contract 0.29.4 did, and its numbers.h names that file
  assert.match(tailOf(renderC(resolveData(loadData(UNION)))[0].text), /STANDARD_SAMPLE_RATES, declared in omx-contract's rates\.json/);
  // and a package whose headers hold no rates gets none
  const out = render(contractDir((root) => { installDsp(root); installProtocol(root); }), 'c', '--package', 'plugin-hostd-protocol');
  for (const f of filesUnder(out)) assert.equal(tailOf(readFileSync(join(out, f), 'utf8')), undefined, f);
});

test('D2: render --package plugin-hostd-protocol writes <plugin-hostd-protocol/resource_hints.h> and the Turtle', () => {
  const root = contractDir(installProtocol);
  const c = render(root, 'c', '--package', 'plugin-hostd-protocol');
  const h = readFileSync(join(c, 'plugin-hostd-protocol/resource_hints.h'), 'utf8');
  assert.match(h, /^#ifndef PLUGIN_HOSTD_PROTOCOL_RESOURCE_HINTS_H$/m);
  assert.match(h, /render --target c --package plugin-hostd-protocol/);
  assert.match(h, /from RESOURCE_HINTS \(contract\.d\/resource\/resource\.json/);
  assert.ok(!existsSync(join(c, 'omx-contract/resource_hints.h')), 'never under omx-contract');
  assert.equal(hintsHeader('plugin-hostd-protocol'), 'plugin-hostd-protocol/resource_hints.h');
  assert.equal(hintsHeader(undefined), 'omx-contract/resource_hints.h');
  // the same declaration as the test union renders it: every line but the guard and the banner's provenance
  const union = renderC(resolveData(loadData(UNION))).find((f) => f.path === 'omx-contract/resource_hints.h').text;
  const body = (t) => t.slice(t.indexOf('#include <stdbool.h>'));
  assert.equal(`${body(h).slice(0, body(h).indexOf('/* RESOURCE_KINDS ('))}#endif /* G */\n`, body(union).replace(/OMX_CONTRACT_RESOURCE_HINTS_H/g, 'G'));
  const l = render(root, 'lv2', '--package', 'plugin-hostd-protocol');
  assert.deepEqual(filesUnder(l), ['omx-resource-hints.ttl']);
  const ttl = readFileSync(join(l, 'omx-resource-hints.ttl'), 'utf8');
  for (const [target, dir] of [['c', c], ['lv2', l]]) {
    const r = cli('render', '--target', target, '--out', dir, '--contract-dir', root, '--package', 'plugin-hostd-protocol', '--check');
    assert.equal(r.status, 0, `${target} --check: ${r.stderr}`);
  }
  assert.match(ttl, /render --target lv2 --package plugin-hostd-protocol/);
  const prefixes = (t) => t.slice(t.indexOf('@prefix'));
  assert.equal(prefixes(ttl), prefixes(renderLv2(resolveData(loadData(UNION)))[0].text));
});

/** The defines of one words item in a rendered header, its comment line left out: from `/* <ITEM> (` to the next item or the guard's end. */
const wordsBlockOf = (text, item) => {
  const at = text.indexOf(`/* ${item} (`);
  if (at < 0) return undefined;
  const from = text.indexOf('\n', at) + 1;
  return text.slice(from, text.slice(from).search(/^(\/\* [A-Z_]+ \(|#endif \/\* )/m) + from).trim();
};

test('D2: the header carries the words of the domain, OMX_RESOURCE_{KINDS,UNITS,BASES,HINTS}_*, as omx-contract\'s vocabulary.h did', () => {
  const h = readFileSync(join(render(contractDir(installProtocol), 'c', '--package', 'plugin-hostd-protocol'), 'plugin-hostd-protocol/resource_hints.h'), 'utf8');
  const union = renderC(resolveData(loadData(UNION)));
  const vocabulary = union.find((f) => f.path === 'omx-contract/vocabulary.h').text;
  for (const item of ['RESOURCE_KINDS', 'RESOURCE_UNITS', 'RESOURCE_BASES', 'RESOURCE_HINTS']) {
    const was = wordsBlockOf(vocabulary, item);
    assert.match(was ?? '', new RegExp(`^#define OMX_${item}_COUNT \\d+u$`, 'm'), `the positive control: vocabulary.h spelled ${item}`);
    assert.equal(wordsBlockOf(h, item), was, item);
    assert.equal(h.split(`#define OMX_${item}_COUNT `).length, 2, `${item} once`);
  }
  assert.match(h, /\/\* RESOURCE_KINDS \(contract\.d\/resource\/resource\.json/, 'naming the domain\'s file');
  // a read whose own data declares the hints spells the words in its vocabulary.h, never twice
  assert.ok(!union.find((f) => f.path === 'omx-contract/resource_hints.h').text.includes('OMX_RESOURCE_KINDS_COUNT'));
});

test('itemBlock is the block a vocabulary header holds, and refuses what is no codes or words item', () => {
  const resolved = resolveData(loadData(UNION));
  const block = itemBlock(resolved.get('RESOURCE_BASES'), resolved);
  assert.ok(block.startsWith('/* RESOURCE_BASES ('));
  assert.ok(renderC(resolved).find((f) => f.path === 'omx-contract/vocabulary.h').text.includes(`${block}\n`));
  assert.throws(() => itemBlock(resolved.get('STANDARD_SAMPLE_RATES'), resolved), /itemBlock: a codes or words item/);
  assert.throws(() => itemBlock(resolved.get('RESOURCE_BASES'), {}), /itemBlock: a codes or words item/);
});

test('D2: the header compiles, and no other package nor the whole read writes the carriers', () => {
  const root = contractDir((r) => { installDsp(r); installProtocol(r); });
  const c = render(root, 'c', '--package', 'plugin-hostd-protocol');
  const dir = scratchDir('omx-moved-cc-');
  writeFileSync(join(dir, 't.c'), '#include <plugin-hostd-protocol/resource_hints.h>\n_Static_assert(OMX_RESOURCE_HINT_COUNT == OMX_RESOURCE_HINTS_COUNT, "one bit per hint");\nstatic const char *const words[] = OMX_RESOURCE_HINTS_INIT;\nint main(void) { omx_resource_hints_t h = {0}; return (int)h.declared + (words[0][0] != OMX_RESOURCE_HINTS_FOOTPRINT_AT_REST[0]); }\n');
  execFileSync('cc', ['-std=c11', '-Wall', '-Wextra', '-Werror', `-I${c}`, join(dir, 't.c'), '-o', join(dir, 't')]);
  assert.ok(!filesUnder(render(root, 'c', '--package', 'omx-dsp')).some((f) => f.includes('resource_hints')), 'omx-dsp renders no hints');
  const r = cli('render', '--target', 'lv2', '--out', join(dir, 'lv2'), '--contract-dir', root, '--package', 'omx-dsp');
  assert.equal(r.status, 2, 'a package that owns no hints has no lv2 render');
  assert.ok(!filesUnder(render(root, 'c')).some((f) => f.includes('resource_hints')), 'the whole read: the hints are plugin-hostd-protocol\'s, read at run time');
  assert.deepEqual(filesUnder(render(root, 'lv2')), [], 'and no Turtle');
  assert.equal(renderHintsTurtle(resolveData(loadData(join(ROOT, 'data')))), undefined, 'omx-contract\'s own read owns no hints');
  assert.throws(() => renderHintsTurtle(null), /resolved is a resolved read/);
});
