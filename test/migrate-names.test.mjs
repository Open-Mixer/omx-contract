// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// `omx-contract migrate-names [--check] <repo dir>` (omx-contract#290): the naming standard's renames, read from the
// table check-names reads, applied in one pass. A tree with the old names, migrated, passes check-names; a second run
// changes nothing; --check is red before and green after; a row dropped from the table leaves its name behind.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { migrateTableProblems } from '../lib/naming-migrate.mjs';
import { ROOT } from './helpers.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-migrate-names-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const omx = (cmd, ...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), cmd, ...a], { encoding: 'utf8' });
const git = (root, ...a) => execFileSync('git', ['-C', root, '-c', 'commit.gpgsign=false', '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
let n = 0;

/** The table: the base and omx-dsp, each with the renames the standard makes to it, and one renamed package. */
const TABLE = {
  modules: [
    {
      module: 'omx-contract', repo: 'omx-contract', base: true, pc: ['omx-contract', 'omx-contract-domain'], contractDirs: ['omx-contract'],
      migrate: {
        headers: [{ from: 'include/omxcontract/omx_domain.h', to: 'include/omx_domain.h' }],
        pc: [{ from: 'libomx-domain.pc.in', to: 'omx-contract-domain.pc.in', was: 'libomx-domain', is: 'omx-contract-domain' }],
        dirs: [{ was: 'omxcontract', is: '', glob: 'omx_*.h' }],
        words: [{ was: 'contract.d/3/', is: 'contract.d/' }],
      },
    },
    {
      module: 'omx-dsp', repo: 'omx-dsp', pc: ['omx-dsp'], contractDirs: ['omx-dsp'],
      migrate: {
        headers: [
          { from: 'include/omxdsp/omx_align.h', to: 'include/omx-dsp/align.h' },
          { from: 'include/omxdsp/omx_contract.h', to: 'include/omx-dsp/laws.h' },
          { from: 'src/omx_tap.h', to: 'include/omx-dsp/tap.h', was: ['omxdsp-host/omx_tap.h'] },
        ],
        pc: [{ from: 'omxdsp.pc.in', to: 'omx-dsp.pc.in', was: 'omxdsp', is: 'omx-dsp' }],
        dirs: [{ was: 'omxdsp', is: 'omx-dsp' }],
        // the command and its packages, renamed with the package (a stem: omx-dsp-store-write too)
        words: [{ was: 'omx-dsp-store', is: 'omx-dsp-db', stem: true }],
      },
    },
  ],
  renames: { packages: [
    { module: 'omx-dsp', kind: 'rpm', old: 'omx-dsp-store', new: 'omx-dsp-db' },
    { module: 'omx-dsp', kind: 'deb', old: 'omx-dsp-store', new: 'omx-dsp-db' },
  ] },
  keep: ['naming/modules.json', 'CHANGELOG.md'],
};

/** omx-dsp before the standard: its headers under omxdsp/, the base's shared guard, a pc named omxdsp, a package to rename. */
const OLD = {
  'include/omxdsp/omx_align.h': '#ifndef OMXDSP_ALIGN_H\n#define OMXDSP_ALIGN_H\n#include "omx_contract.h"\n#include <omxdsp/omx_contract.h>\n#endif /* OMXDSP_ALIGN_H */\n',
  'include/omxdsp/omx_contract.h': '#ifndef OMX_CONTRACT_H\n#define OMX_CONTRACT_H\n#include <omxcontract/omx_domain.h>\n#endif /* OMX_CONTRACT_H */\n',
  'src/omx_tap.h': '#ifndef OMX_TAP_H\n#define OMX_TAP_H\n#endif\n',
  'src/align.c': '#include "omx_align.h"\n#include <omxdsp/omx_align.h>\n#include "omx_tap.h"\n#include "local.h"\n/* <omxdsp/omx_align.h> holds the fit */\n',
  'src/local.h': '/* not a header of the standard\'s: never renamed */\n',
  'omxdsp.pc.in': 'Name: omxdsp\nRequires: omx-contract, libomx-domain\nCflags: -I${includedir}/omxdsp\n',
  Makefile: 'CFLAGS += $(shell pkg-config --cflags omxdsp libomx-domain)\nHEADERS = include/omxdsp/omx_align.h include/omxdsp/omx_contract.h src/omx_tap.h\ninstall:\n\tinstall -d $(DESTDIR)$(INCLUDEDIR)/omxdsp\n\tinstall -m 644 omxdsp.pc $(DESTDIR)$(PCDIR)/omxdsp.pc\n\tcp -r contract.d/3/omx-dsp $(DESTDIR)$(DATADIR)/omx-contract/contract.d/3/\n\t# the loader is $(LIBDIR)/libomx-domain.so.0 and libomxdsp.a stays\n',
  'packaging/omx-dsp.spec': 'Name: omx-dsp\nSummary: dsp\n%package -n omx-dsp-store\nSummary: the store\nRequires: omx-dsp\n%description -n omx-dsp-store\nthe store\n%files devel\n%{_includedir}/omxdsp/\n%{_libdir}/pkgconfig/omxdsp.pc\n%files -n omx-dsp-store\n%{_bindir}/omx-dsp-store\n%{_bindir}/omx-dsp-store-write\n%changelog\n- omxdsp/omx_align.h was added\n',
  'debian/control': 'Source: omx-dsp\n\nPackage: omx-dsp-store\nArchitecture: any\nDepends: omx-dsp\nDescription: the store\n the store, long\n\nPackage: omx-dsp\nArchitecture: any\nRecommends: omx-dsp-store\nDescription: dsp\n dsp, long\n',
  'debian/omx-dsp-store.install': 'usr/bin/omx-dsp-store\n',
  'debian/omx-dsp.install': 'usr/include/omxdsp\n',
  'debian/changelog': 'omx-dsp (0.1.0) unstable; urgency=medium\n\n  * omxdsp/omx_align.h, as it was\n',
  'CHANGELOG.md': '- the header omxdsp/omx_align.h\n',
  'contract.d/omx-dsp/omx-dsp.json': '{}\n',
};

/** A git work tree named omx-dsp holding `files`, committed, with the table beside it; its root and the table. */
function tree(files = OLD, table = TABLE) {
  const root = join(SCRATCH, `t-${n++}`, 'omx-dsp');
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'before the standard');
  const t = join(root, '..', 'modules.json');
  writeFileSync(t, JSON.stringify(table));
  return { root, table: t };
}

/** Every tracked file's bytes, hashed: what a second run must leave unchanged. */
const fingerprint = (root) => {
  const h = createHash('sha256');
  for (const f of git(root, 'ls-files', '-co', '--exclude-standard').split('\n').filter(Boolean).sort()) h.update(`${f}\0`).update(readFileSync(join(root, f))).update('\0');
  return h.digest('hex');
};
const read = (root, p) => readFileSync(join(root, p), 'utf8');

test('the old tree is off the standard, and --check lists every rename it would make without writing one', () => {
  const t = tree();
  assert.equal(omx('check-names', t.root, '--table', t.table).status, 1, 'the fixture is red before the migration');
  const before = fingerprint(t.root);
  const r = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /include\/omxdsp\/omx_align\.h: move: -> include\/omx-dsp\/align\.h/);
  assert.match(r.stderr, /omxdsp\.pc\.in: move: -> omx-dsp\.pc\.in/);
  assert.match(r.stderr, /debian\/omx-dsp-store\.install: move: -> debian\/omx-dsp-db\.install/);
  assert.match(r.stderr, /omx-dsp: \d+ renames left \(move 5,/);
  assert.equal(fingerprint(t.root), before, '--check writes nothing');
});

test('migrated, the tree passes check-names, its moves are git renames, and each name is the standard one', () => {
  const t = tree();
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 0, r.stderr);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.equal(names.status, 0, names.stderr);
  const st = git(t.root, 'status', '--porcelain');
  for (const [from, to] of [['include/omxdsp/omx_align.h', 'include/omx-dsp/align.h'], ['include/omxdsp/omx_contract.h', 'include/omx-dsp/laws.h'], ['src/omx_tap.h', 'include/omx-dsp/tap.h'], ['omxdsp.pc.in', 'omx-dsp.pc.in'], ['debian/omx-dsp-store.install', 'debian/omx-dsp-db.install']]) assert.match(st, new RegExp(`^R. ${from} -> ${to}$`, 'm'));
  // includes: the own tree's quoted and relative names, the old spellings, a foreign module's; a local header untouched
  assert.equal(read(t.root, 'src/align.c'), '#include <omx-dsp/align.h>\n#include <omx-dsp/align.h>\n#include <omx-dsp/tap.h>\n#include "local.h"\n/* <omx-dsp/align.h> holds the fit */\n');
  // the guard is the path (rule 3): the shared OMX_CONTRACT_H of omx-dsp's old header is gone, the base's include root
  assert.equal(read(t.root, 'include/omx-dsp/laws.h'), '#ifndef OMX_DSP_LAWS_H\n#define OMX_DSP_LAWS_H\n#include <omx_domain.h>\n#endif /* OMX_DSP_LAWS_H */\n');
  assert.equal(read(t.root, 'include/omx-dsp/align.h'), '#ifndef OMX_DSP_ALIGN_H\n#define OMX_DSP_ALIGN_H\n#include <omx-dsp/laws.h>\n#include <omx-dsp/laws.h>\n#endif /* OMX_DSP_ALIGN_H */\n');
  // pkg-config: the name where it is asked for, the Cflags at the include root (rule 1), never a library file
  assert.equal(read(t.root, 'omx-dsp.pc.in'), 'Name: omx-dsp\nRequires: omx-contract, omx-contract-domain\nCflags: -I${includedir}\n');
  assert.equal(read(t.root, 'Makefile'), 'CFLAGS += $(shell pkg-config --cflags omx-dsp omx-contract-domain)\nHEADERS = include/omx-dsp/align.h include/omx-dsp/laws.h include/omx-dsp/tap.h\ninstall:\n\tinstall -d $(DESTDIR)$(INCLUDEDIR)/omx-dsp\n\tinstall -m 644 omx-dsp.pc $(DESTDIR)$(PCDIR)/omx-dsp.pc\n\tcp -r contract.d/omx-dsp $(DESTDIR)$(DATADIR)/omx-contract/contract.d/\n\t# the loader is $(LIBDIR)/libomx-domain.so.0 and libomxdsp.a stays\n');
  // the renamed package carries its upgrade path (rule 6); the spec's %changelog and debian/changelog's prose are history
  const spec = read(t.root, 'packaging/omx-dsp.spec');
  assert.match(spec, /^%package -n omx-dsp-db\nSummary: the store\n# the upgrade path from omx-dsp-store .*\nObsoletes: omx-dsp-store < %\{version\}-%\{release\}\nProvides: omx-dsp-store = %\{version\}-%\{release\}\n/m);
  assert.match(spec, /^%files -n omx-dsp-db\n%\{_bindir\}\/omx-dsp-db\n%\{_bindir\}\/omx-dsp-db-write$/m);
  assert.match(spec, /^%\{_includedir\}\/omx-dsp\/$/m);
  assert.match(spec, /^- omxdsp\/omx_align\.h was added$/m);
  const control = read(t.root, 'debian/control');
  assert.match(control, /^Package: omx-dsp-db\nArchitecture: any\nDepends: omx-dsp\n# the upgrade path .*\nReplaces: omx-dsp-store \(<< \$\{binary:Version\}\)\nBreaks: omx-dsp-store \(<< \$\{binary:Version\}\)\nDescription: the store$/m);
  assert.match(control, /^Recommends: omx-dsp-db$/m);
  assert.equal(read(t.root, 'debian/omx-dsp.install'), 'usr/include/omx-dsp\n');
  assert.equal(read(t.root, 'debian/changelog'), OLD['debian/changelog']);
  assert.equal(read(t.root, 'CHANGELOG.md'), OLD['CHANGELOG.md'], 'a kept file is never edited');
});

test('a second run changes nothing, and --check is green on the migrated tree', () => {
  const t = tree();
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  const once = fingerprint(t.root);
  const again = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /0 renames made/);
  assert.equal(fingerprint(t.root), once, 'the second run wrote nothing');
  const chk = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(chk.status, 0, chk.stderr);
  assert.match(chk.stdout, /nothing left to rename/);
});

test('sabotage: a header row dropped from the table leaves its old name, and check-names names it', () => {
  const table = structuredClone(TABLE);
  table.modules[1].migrate.headers = table.modules[1].migrate.headers.filter((h) => h.from !== 'include/omxdsp/omx_contract.h');
  const t = tree(OLD, table);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.equal(names.status, 1);
  assert.match(names.stderr, /include\/omxdsp\/omx_contract\.h: naming\.header\.place/);
});

test('sabotage: a pc row dropped leaves omxdsp.pc, which check-names refuses', () => {
  const table = structuredClone(TABLE);
  delete table.modules[1].migrate.pc;
  const t = tree(OLD, table);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.equal(names.status, 1);
  assert.match(names.stderr, /omxdsp\.pc\.in: naming\.pc/);
});

test('a table whose migration is not idempotent, or spells one old include for two modules, is refused before any write', () => {
  assert.deepEqual(migrateTableProblems(TABLE), []);
  const loop = structuredClone(TABLE);
  loop.modules[1].migrate.words = [{ was: 'omx-dsp', is: 'omx-dsp-new' }];
  assert.match(migrateTableProblems(loop).map((p) => p.message).join('\n'), /omx-dsp-new contains omx-dsp, a name a migration replaces/);
  const twice = structuredClone(TABLE);
  twice.modules[0].migrate.headers.push({ was: ['omxdsp/omx_align.h'], is: 'omx_align.h' });
  assert.match(migrateTableProblems(twice).map((p) => p.message).join('\n'), /omxdsp\/omx_align\.h is replaced by omx-contract and by omx-dsp/);
  const t = tree(OLD, loop);
  const before = fingerprint(t.root);
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /nothing migrated/);
  assert.equal(fingerprint(t.root), before);
});

test('a tree that is no module of the table is a consumer: it renames what it spells of the others', () => {
  const root = join(SCRATCH, `c-${n++}`, 'a-consumer');
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src/main.c'), '#include <omxdsp/omx_align.h>\n#include <omxcontract/omx_domain.h>\n#include "omx_tap.h"\n');
  writeFileSync(join(root, 'consumer.spec'), 'BuildRequires: pkgconfig(omxdsp)\nRequires: omx-dsp-store\n');
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'c');
  const t = join(root, '..', 'modules.json');
  writeFileSync(t, JSON.stringify(TABLE));
  assert.equal(omx('migrate-names', root, '--table', t).status, 0);
  assert.equal(read(root, 'src/main.c'), '#include <omx-dsp/align.h>\n#include <omx_domain.h>\n#include "omx_tap.h"\n', 'a quoted name is the consumer\'s own file');
  assert.equal(read(root, 'consumer.spec'), 'BuildRequires: pkgconfig(omx-dsp)\nRequires: omx-dsp-db\n');
});

test('naming/modules.json: every migrate row is well formed, idempotent and unambiguous', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  assert.deepEqual(migrateTableProblems(table), []);
  for (const k of ['naming/modules.json', 'test/check-names.test.mjs', 'test/migrate-names.test.mjs', 'docs/naming.md']) assert.ok(table.keep.includes(k), `${k} keeps the old names on purpose`);
});

test('omx-contract itself, migrated by the table, follows the naming standard, and a second run changes nothing', () => {
  const root = join(SCRATCH, `self-${n++}`, 'omx-contract');
  mkdirSync(root, { recursive: true });
  // the checkout's files as a copy: the suite never writes into the checkout it runs from
  execFileSync('sh', ['-c', 'git ls-files -z -co --exclude-standard | tar --null -T - -cf - | tar -x -C "$1"', 'sh', root], { cwd: ROOT });
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'self');
  const red = omx('migrate-names', '--check', root, '--module', 'omx-contract');
  assert.equal(red.status, 1, 'omx-contract at this commit still carries the old names');
  const r = omx('migrate-names', root, '--module', 'omx-contract');
  assert.equal(r.status, 0, r.stderr);
  const names = omx('check-names', root, '--module', 'omx-contract');
  assert.equal(names.status, 0, names.stderr);
  const chk = omx('migrate-names', '--check', root, '--module', 'omx-contract');
  assert.equal(chk.status, 0, chk.stderr);
});
