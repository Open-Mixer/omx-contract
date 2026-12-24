// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The naming standard (docs/naming.md, owner ruling 2026-11-28) and its checker, `omx-contract check-names <repo dir>`:
// a tree that follows every rule passes, and each rule broken once (a sabotage per rule) is refused by its name.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { checkNames, guardOf, headerGuard, headerProblems, hyphenatedFile, moduleOfTree, renameProblems, repeatedWord, tableProblems, upgradeFields } from '../lib/naming.mjs';
import { migrateTableProblems } from '../lib/naming-migrate.mjs';
import { ROOT } from './helpers.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-check-names-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), 'check-names', ...a], { encoding: 'utf8' });
let n = 0;

const TABLE = {
  modules: [
    { module: 'omx-contract', repo: 'omx-contract', pc: ['omx-contract', 'omx-contract-domain'], contractDirs: ['omx-contract', 'contract'] },
    { module: 'omx-dsp', repo: 'omx-dsp', pc: ['omx-dsp', 'omx-dsp-tsan'], contractDirs: ['omx-dsp'] },
  ],
};

const headerGuardOf = (path) => headerGuard(readFileSync(path, 'utf8'));
const guarded = (inc) => `#ifndef ${guardOf(inc)}\n#define ${guardOf(inc)}\n#endif\n`;

/** A tree (no git: every file is read) holding `files` ({ path: text }), with the table beside it; its root. */
function tree(files, table = TABLE) {
  const root = join(SCRATCH, `t-${n++}`, 'omx-dsp');
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  const t = join(root, '..', 'modules.json');
  writeFileSync(t, JSON.stringify(table));
  return { root, table: t };
}

/** The good omx-dsp tree: a header in include/omx-dsp/ guarded by its path, a registered pc, its own contract dir. */
const GOOD = {
  'include/omx-dsp/laws.h': guarded('omx-dsp/laws.h'),
  'include/omx-dsp/fx/face.h': guarded('omx-dsp/fx/face.h'),
  'omx-dsp.pc.in': 'Name: omx-dsp\n',
  'contract.d/omx-dsp/omx-dsp.json': '{}\n',
  'packaging/omx-dsp.spec': '%description\nheaders in %{_includedir}/omxdsp, named in prose\n%files devel\n%{_includedir}/omx-dsp/\n%{_libdir}/pkgconfig/omx-dsp.pc\n%{omx_contract_dir}/omx-dsp/\n',
  'test/fixtures/include/stray.h': 'a test header is never installed\n',
};

const run = (files, ...extra) => {
  const t = tree(files);
  return cli(t.root, '--table', t.table, ...extra);
};

test('the guard is the include path uppercased, every other character an underscore', () => {
  assert.equal(guardOf('omx_contract.h'), 'OMX_CONTRACT_H');
  assert.equal(guardOf('omx-dsp/laws.h'), 'OMX_DSP_LAWS_H');
  assert.equal(guardOf('plugin-hostd-protocol/host_verbs.h'), 'PLUGIN_HOSTD_PROTOCOL_HOST_VERBS_H');
});

test('a repeated word: seen before, a plural of one seen, or two seen run together', () => {
  assert.equal(repeatedWord('omx-dsp/laws.h'), undefined);
  assert.equal(repeatedWord('omx_contract_codes.h'), undefined);
  assert.equal(repeatedWord('omx-dsp/omx_dsp_laws.h'), 'omx');
  assert.equal(repeatedWord('omx-contract/omx_contract.h'), 'omx');
  assert.equal(repeatedWord('omx-plugins/plugin_param.h'), 'plugin');
  assert.equal(repeatedWord('omx-dsp/omxdsp.h'), 'omxdsp');
  assert.equal(repeatedWord('omx-dsp/fx/fx_face.h'), 'fx');
  assert.equal(repeatedWord('omx-panel/codes.h'), undefined);
});

test('the table refuses a pc name off the rule, a contract directory of two modules and a base key (rule 1 has no exception)', () => {
  assert.deepEqual(tableProblems(TABLE), []);
  const bad = structuredClone(TABLE);
  bad.modules[1].pc.push('omxdsp');
  bad.modules[1].contractDirs.push('contract');
  bad.modules[0].base = true;
  const msgs = tableProblems(bad).map((p) => p.message).join('\n');
  assert.match(msgs, /omx-contract: the key base: no module installs into the include root, every module's headers sit under include\/<module>\//);
  assert.match(msgs, /the pkg-config name omxdsp is neither omx-dsp nor omx-dsp-<part>/);
  assert.match(msgs, /the contract directory contract\/ is owned by omx-contract and by omx-dsp/);
});

test('the shipped table follows its own rule', () => {
  assert.deepEqual(tableProblems(JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'))), []);
});

test('a tree that follows every rule passes', () => {
  const r = run(GOOD);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /omx-dsp: every header, pkg-config file and contract directory follows the naming standard/);
});

test('sabotage, rule 1: a header outside include/<module>/ is refused, in the tree and in the packaging', () => {
  const r = run({ ...GOOD, 'include/omxdsp/biquad.h': guarded('omxdsp/biquad.h'), 'include/flat.h': guarded('flat.h') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /include\/omxdsp\/biquad\.h: naming\.header\.place: <omxdsp\/biquad\.h>: omx-dsp installs its headers only under include\/omx-dsp\//);
  assert.match(r.stderr, /include\/flat\.h: naming\.header\.place: <flat\.h>/);
  const s = run({ ...GOOD, 'debian/libomx-dsp-dev.install': 'usr/include/omxdsp\n' });
  assert.match(s.stderr, /debian\/libomx-dsp-dev\.install:1: naming\.header\.place: installs usr\/include\/omxdsp/);
  const spec = run({ ...GOOD, 'packaging/omx-dsp.spec': `${GOOD['packaging/omx-dsp.spec']}%{_includedir}/omxdsp/\n` });
  assert.match(spec.stderr, /packaging\/omx-dsp\.spec:7: naming\.header\.place: installs %\{_includedir\}\/omxdsp\//);
  // another module's directory is named as that module's
  const other = run({ ...GOOD, 'include/omx-contract/x.h': guarded('omx-contract/x.h') });
  assert.match(other.stderr, /include\/omx-contract\/ is omx-contract's/);
});

test('sabotage, rule 1 without exceptions: omx-contract\'s headers at the include root or under omxcontract/ are refused, under include/omx-contract/ they pass', () => {
  const base = (files) => {
    const t = tree(files);
    return cli(t.root, '--table', t.table, '--module', 'omx-contract');
  };
  const good = {
    'include/omx-contract/numbers.h': guarded('omx-contract/numbers.h'),
    'include/omx-contract/domain.h': guarded('omx-contract/domain.h'),
    'omx-contract-domain.pc.in': '',
    'packaging/omx-contract.spec': '%files devel\n%{_includedir}/omx-contract/\n%exclude %{_includedir}/omx-contract/domain.h\n',
    'debian/libomx-contract-domain-dev.install': 'usr/include/omx-contract/domain.h\n',
  };
  const ok = base(good);
  assert.equal(ok.status, 0, ok.stderr);
  // the layout 0.28.0 shipped: every header at the include root
  const root = base({ 'include/omx_contract.h': guarded('omx_contract.h'), 'include/omx_domain.h': guarded('omx_domain.h') });
  assert.equal(root.status, 1);
  assert.match(root.stderr, /include\/omx_contract\.h: naming\.header\.place: <omx_contract\.h>: omx-contract installs its headers only under include\/omx-contract\//);
  assert.match(root.stderr, /include\/omx_domain\.h: naming\.header\.place: <omx_domain\.h>/);
  // the layout before the standard: omxcontract/
  const dir = base({ 'include/omxcontract/omx_contract.h': guarded('omxcontract/omx_contract.h') });
  assert.equal(dir.status, 1);
  assert.match(dir.stderr, /naming\.header\.place: <omxcontract\/omx_contract\.h>: omx-contract installs its headers only under include\/omx-contract\//);
  // and its packaging: a %files glob at the include root, a deb install line at the root
  const spec = base({ ...good, 'packaging/omx-contract.spec': '%files devel\n%{_includedir}/omx_*.h\n' });
  assert.match(spec.stderr, /packaging\/omx-contract\.spec:2: naming\.header\.place: installs %\{_includedir\}\/omx_\*\.h: omx-contract installs its headers only under include\/omx-contract\//);
  const deb = base({ ...good, 'debian/libomx-contract-domain-dev.install': 'usr/include/omx_domain.h\n' });
  assert.match(deb.stderr, /debian\/libomx-contract-domain-dev\.install:1: naming\.header\.place: installs usr\/include\/omx_domain\.h/);
  // the words of the directory are not repeated in the file (rule 2): <omx-contract/omx_contract_codes.h> is refused
  const word = base({ ...good, 'include/omx-contract/omx_contract_codes.h': guarded('omx-contract/omx_contract_codes.h') });
  assert.match(word.stderr, /naming\.header\.word: <omx-contract\/omx_contract_codes\.h> repeats the word omx/);
});

test('this repository follows its own standard: every installed header under include/omx-contract/, guarded by its path', () => {
  const r = cli(ROOT, '--module', 'omx-contract'); // the checkout directory and origin are the runner's (j1-7 in a preflight), never the module's name
  assert.equal(r.status, 0, r.stderr);
  const heads = readdirSync(join(ROOT, 'include'));
  assert.deepEqual(heads, ['omx-contract'], 'include/ holds the module directory and nothing else');
  for (const h of readdirSync(join(ROOT, 'include/omx-contract'))) {
    assert.match(h, /^[a-z0-9_]+\.h$/, `${h}: one word set joined by underscores (rule 9)`);
    assert.equal(repeatedWord(`omx-contract/${h}`), undefined, `${h} repeats no word of omx-contract/ (rule 2)`);
    assert.equal(headerGuardOf(join(ROOT, 'include/omx-contract', h)), guardOf(`omx-contract/${h}`));
  }
});

test('sabotage, rule 2: a header name repeating a word of its path is refused', () => {
  const r = run({ ...GOOD, 'include/omx-dsp/omx_biquad.h': guarded('omx-dsp/omx_biquad.h') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /include\/omx-dsp\/omx_biquad\.h: naming\.header\.word: <omx-dsp\/omx_biquad\.h> repeats the word omx/);
});

test('sabotage, rule 3: a guard that is not the path, #pragma once and no guard are refused', () => {
  const r = run({ ...GOOD, 'include/omx-dsp/laws.h': '#ifndef OMXDSP_LAWS_H\n#define OMXDSP_LAWS_H\n#endif\n', 'include/omx-dsp/once.h': '#pragma once\n', 'include/omx-dsp/bare.h': 'int x;\n' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /<omx-dsp\/laws\.h> is guarded by OMXDSP_LAWS_H, not OMX_DSP_LAWS_H, its path/);
  assert.match(r.stderr, /<omx-dsp\/once\.h> is guarded by #pragma once, not OMX_DSP_ONCE_H/);
  assert.match(r.stderr, /<omx-dsp\/bare\.h> is guarded by nothing, not OMX_DSP_BARE_H/);
});

test('sabotage, rule 4: a pc name off the rule, or one not registered, is refused', () => {
  const r = run({ ...GOOD, 'omxdsp.pc.in': '', 'omx-dsp-extra.pc.in': '' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /omxdsp\.pc\.in: naming\.pc: omxdsp\.pc is neither omx-dsp\.pc nor omx-dsp-<part>\.pc/);
  assert.match(r.stderr, /omx-dsp-extra\.pc\.in: naming\.pc: omx-dsp-extra\.pc is not registered to omx-dsp/);
  const spec = run({ ...GOOD, 'packaging/omx-dsp.spec': `${GOOD['packaging/omx-dsp.spec']}%{_libdir}/pkgconfig/omxdsp.pc\n` });
  assert.match(spec.stderr, /packaging\/omx-dsp\.spec:7: naming\.pc: omxdsp\.pc is neither/);
});

test('sabotage, rule 5: a contract directory owned by another module, or by none, is refused', () => {
  const r = run({ ...GOOD, 'contract.d/contract/contract.json': '{}', 'contract.d/stray/stray.json': '{}' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /contract\.d\/contract\/: naming\.contract-dir: the contract directory contract\/ is omx-contract's, not omx-dsp's/);
  assert.match(r.stderr, /contract\.d\/stray\/: naming\.contract-dir: the contract directory stray\/ is registered to no module/);
  const spec = run({ ...GOOD, 'packaging/omx-dsp.spec': `${GOOD['packaging/omx-dsp.spec']}%{omx_contract_dir}/stray/\n` });
  assert.match(spec.stderr, /packaging\/omx-dsp\.spec:7: naming\.contract-dir: the contract directory stray\/ is registered to no module/);
});

test('a contract directory committed as an input and never installed (base/contract.d/<x>/) is not judged; the installed ones are', () => {
  const r = run({ ...GOOD, 'base/contract.d/contract/contract.json': '{}', 'base/contract.d/stray/stray.json': '{}' });
  assert.equal(r.status, 0, r.stderr);
  const t = tree({ ...GOOD, 'base/contract.d/stray/stray.json': '{}' });
  assert.deepEqual(checkNames(t.root, TABLE, TABLE.modules[1]), [], 'checkNames, called alone, judges the installed directories only');
  assert.throws(() => checkNames(join(SCRATCH, 'missing'), TABLE, TABLE.modules[1]), /is not a directory/);
  const installed = run({ ...GOOD, 'base/contract.d/contract/contract.json': '{}', 'contract.d/stray/stray.json': '{}' });
  assert.equal(installed.status, 1);
  assert.match(installed.stderr, /^contract\.d\/stray\/: naming\.contract-dir/m);
  assert.doesNotMatch(installed.stderr, /base\/contract\.d/);
});

test('--installed holds a staged include root to the rule', () => {
  const t = tree(GOOD);
  const inc = join(SCRATCH, `inst-${n++}`);
  mkdirSync(join(inc, 'omx-dsp'), { recursive: true });
  writeFileSync(join(inc, 'omx-dsp/vocabulary.h'), guarded('omx-dsp/vocabulary.h'));
  assert.equal(cli(t.root, '--table', t.table, '--installed', inc).status, 0);
  writeFileSync(join(inc, 'omx-dsp/omx_dsp_vocabulary.h'), guarded('omx_dsp_vocabulary.h'));
  const r = cli(t.root, '--table', t.table, '--installed', inc);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /naming\.header\.word: <omx-dsp\/omx_dsp_vocabulary\.h> repeats the word omx/);
  assert.match(r.stderr, /naming\.header\.guard: <omx-dsp\/omx_dsp_vocabulary\.h> is guarded by OMX_DSP_VOCABULARY_H, not OMX_DSP_OMX_DSP_VOCABULARY_H/);
});

test('a tree that is no module of the table is refused, and a usage error exits 2', () => {
  const t = tree(GOOD);
  assert.equal(cli(t.root, '--table', t.table, '--module', 'nobody').status, 1);
  assert.equal(cli().status, 2);
  assert.equal(cli(join(SCRATCH, 'missing')).status, 2);
});

test('sabotage, rule 6: a renamed package without its upgrade path is refused, rpm and deb', () => {
  const table = { ...TABLE, renames: { packages: [
    { module: 'omx-dsp', kind: 'rpm', old: 'omx-dsp-old', new: 'omx-dsp-new' },
    { module: 'omx-dsp', kind: 'deb', old: 'libomx-dsp-old0', new: 'libomx-dsp-new0' },
  ] } };
  const spec = (extra) => `Name: omx-dsp\nSummary: s\n%package -n omx-dsp-new\nSummary: t\n${extra}%description -n omx-dsp-new\nx\n%files\n%{_includedir}/omx-dsp/\n`;
  const control = (extra) => `Source: omx-dsp\n\nPackage: libomx-dsp-new0\nArchitecture: any\n${extra}Description: d\n x\n`;
  const good = { ...GOOD, 'packaging/omx-dsp.spec': spec('Obsoletes: omx-dsp-old < %{version}-%{release}\nProvides: omx-dsp-old = %{version}-%{release}\n'),
    'debian/control': control('Breaks: other (<< 1), libomx-dsp-old0 (<< ${binary:Version})\nReplaces: libomx-dsp-old0 (<< ${binary:Version})\n') };
  const t = tree(good, table);
  assert.equal(cli(t.root, '--table', t.table).status, 0, cli(t.root, '--table', t.table).stderr);
  const bad = tree({ ...good, 'packaging/omx-dsp.spec': spec('Provides: omx-dsp-old = %{version}-%{release}\n'), 'debian/control': control('Replaces: libomx-dsp-old0 (<< ${binary:Version})\n') }, table);
  const r = cli(bad.root, '--table', bad.table);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /packaging\/omx-dsp\.spec: naming\.package-rename: omx-dsp-new \(was omx-dsp-old\) declares no Obsoletes: omx-dsp-old/);
  assert.match(r.stderr, /debian\/control: naming\.package-rename: libomx-dsp-new0 \(was libomx-dsp-old0\) declares no Breaks: libomx-dsp-old0/);
  // a package the table names that the packaging lacks is refused too
  const none = tree({ ...GOOD }, table);
  assert.match(cli(none.root, '--table', none.table).stderr, /no rpm package omx-dsp-new, the new name of omx-dsp-old/);
});

test('rule 7: a C library keeps the distribution\'s package names; anything else is refused (sabotage)', () => {
  const table = { modules: [...TABLE.modules, { module: 'mackie', repo: 'libmackie', library: true, pc: ['mackie'], contractDirs: [] }] };
  const files = (spec, control) => ({ 'include/mackie/codec.h': guarded('mackie/codec.h'), 'mackie.pc.in': '', 'packaging/libmackie.spec': spec, 'debian/control': control });
  const spec = 'Name: libmackie\nSummary: s\n%package devel\nSummary: d\n%package -n mackie-tools\nSummary: t\n%files\n';
  const control = 'Source: libmackie\n\nPackage: libmackie0\nDescription: x\n\nPackage: libmackie-dev\nDescription: x\n\nPackage: mackie-tools\nDescription: x\n';
  const good = tree(files(spec, control), table);
  const g = cli(good.root, '--table', good.table, '--module', 'mackie');
  assert.equal(g.status, 0, g.stderr);
  const bad = tree(files(spec.replace('%package -n mackie-tools', '%package -n tools-mackie'), control.replace('Package: libmackie-dev', 'Package: mackie-dev')), table);
  const r = cli(bad.root, '--table', bad.table, '--module', 'mackie');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /packaging\/libmackie\.spec:5: naming\.package: the rpm package tools-mackie: a package of the C library mackie is libmackie\[-<part>\], libmackie\[-<part>\]-devel or mackie-<what>/);
  assert.match(r.stderr, /debian\/control:\d+: naming\.package: the deb package mackie-dev/);
});

/**
 * The owner's naming review as rows (omx-contract#336): a repository, a library, a source package and a tool renamed. A tree
 * that still spells an old name is refused by the row's rule, each named once.
 */
const ROWS = {
  forges: ['Open-Mixer'],
  modules: [
    TABLE.modules[0],
    { ...TABLE.modules[1], migrate: {
      repo: { was: 'omx-dsp-core', is: 'omx-dsp' },
      libs: [{ was: 'libomxdsp-view', is: 'libomx-dsp-view' }],
      tools: [{ was: 'omx-rt-gate', is: 'omx-dsp-rt-gate' }],
      source: { was: 'omx-dsp-host', is: 'omx-dsp' },
    } },
  ],
};

test('sabotage, the review rows: an old repository, library, source package or tool name is refused by its rule', () => {
  const t = tree({ ...GOOD,
    'debian/control': 'Source: omx-dsp-host\nHomepage: https://forge.example/Open-Mixer/omx-dsp-core\n\nPackage: libomxdsp-view0\nDescription: the view\n x\n\nPackage: omx-rt-gate\nDescription: the gate\n x\n',
  }, ROWS);
  const r = cli(t.root, '--table', t.table);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /debian\/control:1: naming\.source: the source package omx-dsp-host -> omx-dsp/);
  assert.match(r.stderr, /debian\/control:2: naming\.repo: Open-Mixer\/omx-dsp-core -> Open-Mixer\/omx-dsp/);
  assert.match(r.stderr, /debian\/control:4: naming\.library: libomxdsp-view -> libomx-dsp-view/);
  assert.match(r.stderr, /debian\/control:8: naming\.tool: omx-rt-gate -> omx-dsp-rt-gate/);
  // the new names pass, and a name the rows only start (a helper called omx-dsp-core.sh) is not a repository
  const ok = tree({ ...GOOD, 'debian/control': 'Source: omx-dsp\nHomepage: https://forge.example/Open-Mixer/omx-dsp\n# tools/omx-dsp-core.sh\n\nPackage: libomx-dsp-view0\nDescription: the view\n x\n' }, ROWS);
  const g = cli(ok.root, '--table', ok.table);
  assert.equal(g.status, 0, g.stderr);
});

test('the review rows follow the rules they declare: a repository carries the module name, a library, tool and source package the module\'s', () => {
  assert.deepEqual(tableProblems(ROWS), []);
  const bad = structuredClone(ROWS);
  bad.modules[1].repo = 'dsp';
  assert.match(tableProblems(bad).map((p) => p.message).join('\n'), /omx-dsp: the repository dsp carries the module name: omx-dsp/);
  const lib = structuredClone(ROWS);
  lib.modules.push({ module: 'mackie', repo: 'libmackie', library: true, pc: [], contractDirs: [] });
  assert.deepEqual(tableProblems(lib), [], 'a C library\'s repository may keep its lib<module> name');
  const rows = structuredClone(ROWS);
  rows.modules[1].migrate.libs[0].is = 'libdsp-view';
  rows.modules[1].migrate.tools[0].is = 'rt-gate';
  rows.modules[1].migrate.source.is = 'omx-dsp-src';
  rows.modules[1].migrate.repo.is = 'omx-dsp-x';
  const msgs = migrateTableProblems(rows).map((p) => p.message).join('\n');
  assert.match(msgs, /omx-dsp: the library libdsp-view is neither libomx-dsp nor libomx-dsp-<part>/);
  assert.match(msgs, /omx-dsp: the tool rt-gate is not omx-dsp-<what>/);
  assert.match(msgs, /omx-dsp: the source package omx-dsp-src is not the module's name/);
  assert.match(msgs, /omx-dsp: the repository row renames to omx-dsp-x, not the module's repository omx-dsp/);
});

test('the shipped table declares the owner\'s naming review of omx-contract#336', () => {
  const t = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const mod = (name) => t.modules.find((m) => m.module === name);
  assert.deepEqual(mod('omx-clap').migrate.repo, { was: 'omx-clap-core', is: 'omx-clap' });
  assert.equal(mod('omx-clap').repo, 'omx-clap');
  assert.deepEqual(mod('plugin-qualification').migrate.repo, { was: 'plugin-qualify', is: 'plugin-qualification' });
  assert.deepEqual(mod('plugin-qualification-db').migrate.repo, { was: 'plugin-db-qualification', is: 'plugin-qualification-db' });
  assert.deepEqual(mod('omx-dsp').migrate.libs, [{ was: 'libomxdsp-view', is: 'libomx-dsp-view' }]);
  assert.deepEqual(mod('omx-contract').migrate.libs, [{ was: 'libomx-domain', is: 'libomx-contract-domain' }]);
  assert.deepEqual(mod('omx-clap').migrate.source, { was: 'omx-clap-host', is: 'omx-clap' });
  assert.deepEqual(mod('omx-dsp').migrate.tools, [{ was: 'omx-rt-gate', is: 'omx-dsp-rt-gate' }, { was: 'omx-rta-read', is: 'omx-dsp-rta-read' }]);
  const to = Object.fromEntries(mod('plugin-hostd-protocol').migrate.headers.map((h) => [h.from, h.to]));
  for (const f of ['backend', 'dispatch', 'errors', 'scenario']) assert.equal(to[`include/host-${f}.h`], `include/plugin-hostd-protocol/${f}.h`);
  assert.equal(to['include/plugin-hostd/plugin_hostd_protocol_host_verbs.h'], 'include/plugin-hostd-protocol/verbs.h');
  for (const m of t.modules) assert.ok(m.repo === m.module || (m.library && m.repo === `lib${m.module}`), `${m.module}: its repository ${m.repo}`);
});

test('sabotage, rule 9: an installed header whose file name joins words with a hyphen is refused, tracked and installed', () => {
  const r = run({ ...GOOD, 'include/omx-dsp/meter-view.h': guarded('omx-dsp/meter-view.h') });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /include\/omx-dsp\/meter-view\.h: naming\.header\.underscore: <omx-dsp\/meter-view\.h>: the file name meter-view\.h joins words with a hyphen: meter_view\.h/);
  // the module's directory is the package name and keeps its hyphen; an underscored file name passes
  assert.equal(run({ ...GOOD, 'include/omx-dsp/meter_view.h': guarded('omx-dsp/meter_view.h') }).status, 0);
  const t = tree(GOOD);
  const inc = join(SCRATCH, `inst-${n++}`);
  mkdirSync(join(inc, 'omx-dsp'), { recursive: true });
  writeFileSync(join(inc, 'omx-dsp/host-errors.h'), guarded('omx-dsp/host-errors.h'));
  assert.match(cli(t.root, '--table', t.table, '--installed', inc).stderr, /naming\.header\.underscore: <omx-dsp\/host-errors\.h>/);
});

test('a header row that installs a hyphenated file name is refused by the table', () => {
  const rows = structuredClone(ROWS);
  rows.modules[1].migrate.headers = [{ from: 'include/x.h', to: 'include/omx-dsp/mod-host.h' }];
  assert.match(migrateTableProblems(rows).map((p) => p.message).join('\n'), /omx-dsp: the header row include\/x\.h installs <omx-dsp\/mod-host\.h>, a file name with a hyphen \(rule 9\)/);
  const t = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const to = Object.fromEntries(t.modules.find((m) => m.module === 'plugin-hostd-protocol').migrate.headers.map((h) => [h.from, h.to]));
  assert.equal(to['include/mod-host.h'], 'include/plugin-hostd-protocol/mod_host.h');
});

test('moduleOfTree, headerProblems and hyphenatedFile, called alone', () => {
  assert.equal(moduleOfTree(join(SCRATCH, 'omx-dsp-core'), ROWS)?.module, 'omx-dsp', 'a tree under the repository the row renamed is the module');
  assert.equal(moduleOfTree(join(SCRATCH, 'nobody'), ROWS), undefined);
  // a runner's checkout directory is no repository's name (j1-7): the origin says which module it is
  const checkout = join(SCRATCH, 'j1-7');
  for (const args of [['init', '-q', checkout], ['-C', checkout, 'remote', 'add', 'origin', 'https://forge.example/Open-Mixer/omx-dsp.git']]) {
    const r = spawnSync('git', args, { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  }
  assert.equal(moduleOfTree(checkout, ROWS)?.module, 'omx-dsp', 'the origin names the module when the directory does not');
  assert.equal(hyphenatedFile('omx-dsp/meter-view.h'), 'meter-view.h');
  assert.equal(hyphenatedFile('plugin-hostd-protocol/mod_host.h'), undefined);
  const m = ROWS.modules[1];
  assert.deepEqual(headerProblems(m, 'f', 'omx-dsp/laws.h', guarded('omx-dsp/laws.h')), []);
  assert.deepEqual(headerProblems(m, 'f', 'omx-dsp/a-b.h', guarded('omx-dsp/a-b.h')).map((p) => p.rule), ['naming.header.underscore']);
});

test('sabotage, rule 6 for a tool: a renamed tool package carries Obsoletes only, never Provides of the old name', () => {
  const table = { ...TABLE, renames: { packages: [
    { module: 'omx-dsp', kind: 'rpm', old: 'omx-rt-gate', new: 'omx-dsp-rt-gate', provides: false },
    { module: 'omx-dsp', kind: 'deb', old: 'omx-rt-gate', new: 'omx-dsp-rt-gate', provides: false },
  ] } };
  const spec = (extra) => `Name: omx-dsp\nSummary: s\n%package -n omx-dsp-rt-gate\nSummary: t\n${extra}%description -n omx-dsp-rt-gate\nx\n%files\n%{_includedir}/omx-dsp/\n`;
  const control = 'Source: omx-dsp\n\nPackage: omx-dsp-rt-gate\nReplaces: omx-rt-gate (<< ${binary:Version})\nBreaks: omx-rt-gate (<< ${binary:Version})\nDescription: d\n x\n';
  const good = tree({ ...GOOD, 'packaging/omx-dsp.spec': spec('Obsoletes: omx-rt-gate < %{version}-%{release}\n'), 'debian/control': control }, table);
  const g = cli(good.root, '--table', good.table);
  assert.equal(g.status, 0, g.stderr);
  const alias = tree({ ...GOOD, 'packaging/omx-dsp.spec': spec('Obsoletes: omx-rt-gate < %{version}-%{release}\nProvides: omx-rt-gate = %{version}-%{release}\n'), 'debian/control': control.replace('Description', 'Provides: omx-rt-gate\nDescription') }, table);
  const r = cli(alias.root, '--table', alias.table);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /packaging\/omx-dsp\.spec: naming\.package-rename: omx-dsp-rt-gate \(was omx-rt-gate\) declares Provides: omx-rt-gate: a renamed tool provides no old name/);
  assert.match(r.stderr, /debian\/control: naming\.package-rename: omx-dsp-rt-gate \(was omx-rt-gate\) declares Provides: omx-rt-gate/);
  const none = tree({ ...GOOD, 'packaging/omx-dsp.spec': spec(''), 'debian/control': control }, table);
  assert.match(cli(none.root, '--table', none.table).stderr, /omx-dsp-rt-gate \(was omx-rt-gate\) declares no Obsoletes: omx-rt-gate/);
});

test('the shipped table carries the upgrade path of the renamed library and tool packages', () => {
  const t = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const key = (r) => `${r.module} ${r.kind} ${r.old} ${r.new}${r.provides === false ? ' no-provides' : ''}`;
  const have = new Set(t.renames.packages.map(key));
  for (const want of [
    'omx-contract rpm libomx-domain libomx-contract-domain', 'omx-contract rpm libomx-domain-devel libomx-contract-domain-devel',
    'omx-contract deb libomx-domain0 libomx-contract-domain0', 'omx-contract deb libomx-domain-dev libomx-contract-domain-dev',
    'omx-dsp deb libomxdsp-view0 libomx-dsp-view0',
    'omx-dsp rpm omx-rt-gate omx-dsp-rt-gate no-provides', 'omx-dsp deb omx-rt-gate omx-dsp-rt-gate no-provides',
    'omx-dsp rpm omx-rta-read omx-dsp-rta-read no-provides', 'omx-dsp deb omx-rta-read omx-dsp-rta-read no-provides',
  ]) assert.ok(have.has(want), want);
});

test('upgradeFields and renameProblems, called alone', () => {
  assert.deepEqual(upgradeFields({ module: 'm', kind: 'rpm', old: 'a', new: 'b' }), ['Obsoletes', 'Provides']);
  assert.deepEqual(upgradeFields({ module: 'm', kind: 'rpm', old: 'a', new: 'b', provides: false }), ['Obsoletes']);
  assert.deepEqual(upgradeFields({ module: 'm', kind: 'deb', old: 'a', new: 'b', provides: false }), ['Replaces', 'Breaks']);
  const table = { ...TABLE, renames: { packages: [{ module: 'omx-dsp', kind: 'rpm', old: 'omx-rt-gate', new: 'omx-dsp-rt-gate', provides: false }] } };
  const t = tree({ 'packaging/omx-dsp.spec': 'Name: omx-dsp\nSummary: s\n%package -n omx-dsp-rt-gate\nSummary: t\nObsoletes: omx-rt-gate < 1\n%description -n omx-dsp-rt-gate\nx\n' }, table);
  assert.deepEqual(renameProblems(t.root, table, table.modules[1], ['packaging/omx-dsp.spec']), []);
});
