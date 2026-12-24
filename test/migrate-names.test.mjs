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
import { mainSpec, migrateTableProblems, planMigration, rowProblems, sourceSpec } from '../lib/naming-migrate.mjs';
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
      module: 'omx-contract', repo: 'omx-contract', pc: ['omx-contract', 'omx-contract-domain'], contractDirs: ['omx-contract'],
      migrate: {
        headers: [{ from: 'include/omxcontract/omx_domain.h', to: 'include/omx-contract/domain.h', was: ['omx_domain.h'] }],
        pc: [{ from: 'libomx-domain.pc.in', to: 'omx-contract-domain.pc.in', was: 'libomx-domain', is: 'omx-contract-domain' }],
        dirs: [{ was: 'omxcontract', is: 'omx-contract' }],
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
  // the guard is the path (rule 3): the shared OMX_CONTRACT_H of omx-dsp's old header is gone; omx-contract's header under omx-contract/
  assert.equal(read(t.root, 'include/omx-dsp/laws.h'), '#ifndef OMX_DSP_LAWS_H\n#define OMX_DSP_LAWS_H\n#include <omx-contract/domain.h>\n#endif /* OMX_DSP_LAWS_H */\n');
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

test('rule 1 has no exception: a migration that installs at the include root, or turns a directory into it, is refused', () => {
  const root = structuredClone(TABLE);
  root.modules[0].migrate.headers.push({ from: 'include/omxcontract/omx_check.h', to: 'include/omx_check.h' });
  root.modules[0].migrate.dirs = [{ was: 'omxcontract', is: '', glob: 'omx_*.h' }];
  const msgs = migrateTableProblems(root).map((p) => p.message).join('\n');
  assert.match(msgs, /omx-contract: the header row include\/omxcontract\/omx_check\.h installs <omx_check\.h>, off the place rule/);
  assert.match(msgs, /omx-contract: the dirs row omxcontract renames it to the include root: no module installs there \(rule 1\)/);
  root.modules[0].base = true;
  assert.match(migrateTableProblems(root).map((p) => p.message).join('\n'), /off the place rule/, 'a base key buys no exception');
});

test('the shipped table moves a consumer of omx-contract from both old layouts, the include root (0.28.0) and omxcontract/, to include/omx-contract/', () => {
  const root = join(SCRATCH, `c-${n++}`, 'a-consumer');
  const files = {
    'src/main.c': '#include <omx_contract.h>\n#include <omx_vocabulary.h>\n#include "omx_contract_codes.h"\n#include <omxcontract/omx_domain.h>\n#include <omxcontract/omx_contract.h>\n#include "omxcontract/omx_check.h"\n#include <omx_json_write.h>\n#include <omx_resource_hints.h>\n#include <omxcontract/omx_travel_shape.h>\n',
    'Makefile': 'CFLAGS += -I$(INCLUDEDIR)/omxcontract\n',
    'packaging/a-consumer.spec': 'Name: a-consumer\n%files devel\n%{_includedir}/omxcontract/\n%{_includedir}/omx_domain.h\n',
  };
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text); }
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'c');
  const r = omx('migrate-names', root);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(root, 'src/main.c'), ['numbers', 'vocabulary', 'codes', 'domain', 'numbers', 'check', 'json_write', 'resource_hints', 'travel_shape'].map((h) => `#include <omx-contract/${h}.h>\n`).join(''));
  assert.equal(read(root, 'Makefile'), 'CFLAGS += -I$(INCLUDEDIR)/omx-contract\n');
  assert.equal(read(root, 'packaging/a-consumer.spec'), 'Name: a-consumer\n%files devel\n%{_includedir}/omx-contract/\n%{_includedir}/omx-contract/domain.h\n');
  const again = omx('migrate-names', '--check', root);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /nothing left to rename/);
});

test('the shipped table moves omx-contract\'s own 0.28.0 tree: its headers into include/omx-contract/, guards from the path', () => {
  const root = join(SCRATCH, `old-${n++}`, 'omx-contract');
  const files = {
    'include/omx_contract.h': '#ifndef OMX_CONTRACT_H\n#define OMX_CONTRACT_H\n#endif /* OMX_CONTRACT_H */\n',
    'include/omx_domain.h': '#ifndef OMX_DOMAIN_H\n#define OMX_DOMAIN_H\n#include "omx_contract_codes.h"\n#endif\n',
    'include/omx_contract_codes.h': '#ifndef OMX_CONTRACT_CODES_H\n#define OMX_CONTRACT_CODES_H\n#endif\n',
    'src/c/omx_domain.c': '#include "omx_domain.h"\n#include "../../include/omx_contract_codes.h"\n',
    'omx-contract-domain.pc.in': 'Name: omx-contract-domain\nCflags: -I${includedir}\n',
  };
  for (const [p, text] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), text); }
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'old');
  assert.equal(omx('check-names', root).status, 1, 'the 0.28.0 layout is off the rule');
  const r = omx('migrate-names', root);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(root, 'include/omx-contract/numbers.h'), '#ifndef OMX_CONTRACT_NUMBERS_H\n#define OMX_CONTRACT_NUMBERS_H\n#endif /* OMX_CONTRACT_NUMBERS_H */\n');
  assert.equal(read(root, 'include/omx-contract/domain.h'), '#ifndef OMX_CONTRACT_DOMAIN_H\n#define OMX_CONTRACT_DOMAIN_H\n#include <omx-contract/codes.h>\n#endif\n');
  assert.equal(read(root, 'src/c/omx_domain.c'), '#include <omx-contract/domain.h>\n#include <omx-contract/codes.h>\n');
  // every header name follows the standard now (the fixture holds no packaging: its package rows stay off)
  const names = omx('check-names', root);
  assert.doesNotMatch(names.stderr, /naming\.header/, names.stderr);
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
  assert.equal(read(root, 'src/main.c'), '#include <omx-dsp/align.h>\n#include <omx-contract/domain.h>\n#include "omx_tap.h"\n', 'a quoted name is the consumer\'s own file');
  assert.equal(read(root, 'consumer.spec'), 'BuildRequires: pkgconfig(omx-dsp)\nRequires: omx-dsp-db\n');
});

test('the shipped table moves a consumer of omx-clap 0.39/0.40 from every header it installed under omx-clap-host/ and omx-clap-lv2/', () => {
  // the installed header list of omx-clap-devel and omx-clap-lv2-devel 0.39.0: a consumer spells each of them
  const host = ['abi_guard', 'clap_chain', 'clap_host', 'clap_host_extensions', 'clap_host_limits', 'clap_meters', 'clap_stage', 'fault_trap',
    'hosted_stage', 'hosted_stage_limits', 'omx_clap_ext', 'omx_clap_midi', 'omx_clap_raw', 'omx_clap_vocabulary', 'omx_msgring',
    'omx_param_scales', 'omx_param_unit_ids', 'omx_param_units'];
  const lv2 = ['abi_guard', 'omx_clap_lv2', 'omx_lv2_features'];
  const want = ['abi_guard', 'chain', 'host', 'host_extensions', 'host_limits', 'meters', 'stage', 'fault_trap', 'hosted_stage',
    'hosted_stage_limits', 'ext', 'midi', 'raw', 'vocabulary', 'msgring', 'param_scales', 'param_unit_ids', 'param_units'];
  const root = join(SCRATCH, `c-${n++}`, 'a-consumer');
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src/host.c'), host.map((h) => `#include <omx-clap-host/${h}.h>\n`).join(''));
  writeFileSync(join(root, 'src/lv2.c'), lv2.map((h) => `#include <omx-clap-lv2/${h}.h>\n`).join(''));
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'c');
  const r = omx('migrate-names', root);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(root, 'src/host.c'), want.map((h) => `#include <omx-clap/${h}.h>\n`).join(''));
  assert.equal(read(root, 'src/lv2.c'), ['abi_guard', 'lv2', 'lv2_features'].map((h) => `#include <omx-clap/${h}.h>\n`).join(''));
  const again = omx('migrate-names', '--check', root);
  assert.equal(again.status, 0, again.stderr);
});

test('naming/modules.json: every migrate row is well formed, idempotent and unambiguous', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  assert.deepEqual(migrateTableProblems(table), []);
  for (const k of ['naming/modules.json', 'test/check-names.test.mjs', 'test/migrate-names.test.mjs', 'docs/naming.md']) assert.ok(table.keep.includes(k), `${k} keeps the old names on purpose`);
});

test('omx-contract itself follows the naming standard: the table finds nothing left, and a run changes nothing', () => {
  const root = join(SCRATCH, `self-${n++}`, 'omx-contract');
  mkdirSync(root, { recursive: true });
  // the checkout's files as a copy: the suite never writes into the checkout it runs from
  execFileSync('sh', ['-c', 'git ls-files -z -co --exclude-standard | tar --null -T - -cf - | tar -x -C "$1"', 'sh', root], { cwd: ROOT });
  git(root, 'init', '-q'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'self');
  const clean = omx('migrate-names', '--check', root, '--module', 'omx-contract');
  assert.equal(clean.status, 0, clean.stderr);
  const r = omx('migrate-names', root, '--module', 'omx-contract');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(git(root, 'status', '--porcelain'), '', 'a run over a migrated tree changes nothing');
  const names = omx('check-names', root, '--module', 'omx-contract');
  assert.equal(names.status, 0, names.stderr);
  const chk = omx('migrate-names', '--check', root, '--module', 'omx-contract');
  assert.equal(chk.status, 0, chk.stderr);
});

/**
 * The owner's naming review as rows (omx-contract#336): a repository, a library, a source package and a tool renamed,
 * each read from the table by migrate-names as check-names reads it.
 */
const ROWS = structuredClone(TABLE);
delete ROWS.renames;
ROWS.forges = ['Open-Mixer'];
ROWS.modules[0].migrate.libs = [{ was: 'libomx-domain', is: 'libomx-contract-domain' }];
Object.assign(ROWS.modules[1].migrate, {
  repo: { was: 'omx-dsp-core', is: 'omx-dsp' },
  libs: [{ was: 'libomxdsp-view', is: 'libomx-dsp-view' }],
  tools: [{ was: 'omx-rt-gate', is: 'omx-dsp-rt-gate' }],
  source: { was: 'omx-dsp-host', is: 'omx-dsp' },
});

/** omx-dsp before the review: its repository, its view library, its source package and its gate under the old names. */
const OLD_ROWS = {
  'packaging/omx-dsp-host.spec': [
    'Name: omx-dsp-host', 'Version: 1.0', 'Summary: the dsp host', 'License: GPL-3.0-or-later', 'URL: https://forge.example/Open-Mixer/omx-dsp-core',
    'Source0: %{name}-%{version}.tar.gz', 'Requires: libomxdsp-view%{?_isa} = %{version}-%{release}', 'BuildRequires: pkgconfig(libomx-domain)', '',
    '%description', 'the host', '',
    '%package tests', 'Summary: its tests', 'Requires: %{name} = %{version}-%{release}', '', '%description tests', 'tests', '',
    '%package -n libomxdsp-view', 'Summary: the view', '', '%description -n libomxdsp-view', 'the view', '',
    '%package -n omx-rt-gate', 'Summary: the gate', '', '%description -n omx-rt-gate', 'the gate', '',
    '%prep', '%autosetup -n %{name}-%{version}', '',
    '%files', '%{_bindir}/omx-dsp-host', '', '%files tests', '%{_datadir}/%{name}/tests', '',
    '%files -n libomxdsp-view', '%{_libdir}/libomxdsp-view.so.0', '',
    '%files -n omx-rt-gate', '%{_bindir}/omx-rt-gate', '%{_mandir}/man1/omx-rt-gate.1*', '',
    '%changelog', '- omx-rt-gate and libomxdsp-view, as they were', '',
  ].join('\n'),
  'debian/control': 'Source: omx-dsp-host\nHomepage: https://forge.example/Open-Mixer/omx-dsp-core\nBuild-Depends: libomx-domain-dev\n\nPackage: omx-dsp-host\nDepends: libomxdsp-view0 (= ${binary:Version})\nDescription: the host\n the host, long\n\nPackage: libomxdsp-view0\nDescription: the view\n libomxdsp-view.so.0 draws a meter\n\nPackage: omx-rt-gate\nDescription: the gate\n omx-rt-gate proves the real-time code\n',
  'debian/changelog': 'omx-dsp-host (1.0) unstable; urgency=medium\n\n  * omx-rt-gate, as it was\n',
  'debian/libomxdsp-view0.install': 'usr/lib/*/libomxdsp-view.so.0\n',
  'debian/omx-rt-gate.install': 'usr/bin/omx-rt-gate\n',
  'debian/rules': '%:\n\tdh $@\noverride_dh_install:\n\tdh_install -Nomx-rt-gate\n\tdh_install -pomx-rt-gate\n',
  'tools/omx-rt-gate/omx-rt-gate.c': '/* omx-rt-gate: the gate */\n',
  Makefile: 'view: door/view.c\n\t$(CC) -shared -Wl,-soname,libomxdsp-view.so.0 -o libomxdsp-view.so.0 door/view.c\ngate: tools/omx-rt-gate/omx-rt-gate.c\n\t$(CC) -o omx-rt-gate $< -lomxdsp-view $(shell pkg-config --libs libomx-domain) -lomx-domain\n# omx-dsp-core#12; the omx-dsp-core.sh helper is another name; libomx-domain.so.0 is the loader\nspec: packaging/omx-dsp-host.spec\n',
};

/** A git work tree called `name` holding `files`, with `table` beside it. */
function namedTree(name, files, table) {
  const t = tree(files, table);
  const root = join(dirname(t.root), name);
  execFileSync('mv', [t.root, root]);
  return { root, table: t.table };
}

test('the review rows: a tree named by its old repository is its module, and migrated it passes check-names', () => {
  const t = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
  const red = omx('check-names', t.root, '--table', t.table);
  assert.equal(red.status, 1, 'the old names are red');
  for (const rule of ['repo', 'library', 'source', 'tool']) assert.match(red.stderr, new RegExp(`naming\\.${rule}: `));
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 0, r.stderr);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.equal(names.status, 0, names.stderr);
  const st = git(t.root, 'status', '--porcelain');
  for (const [from, to] of [['packaging/omx-dsp-host.spec', 'packaging/omx-dsp.spec'], ['debian/libomxdsp-view0.install', 'debian/libomx-dsp-view0.install'], ['debian/omx-rt-gate.install', 'debian/omx-dsp-rt-gate.install'], ['tools/omx-rt-gate/omx-rt-gate.c', 'tools/omx-dsp-rt-gate/omx-dsp-rt-gate.c']]) assert.match(st, new RegExp(`^R. ${from} -> ${to}$`, 'm'));
});

test('a source package renamed: the spec\'s Name and debian\'s Source, every binary package it builds keeping its name', () => {
  const t = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'packaging/omx-dsp.spec'), [
    'Name: omx-dsp', 'Version: 1.0', 'Summary: the dsp host', 'License: GPL-3.0-or-later', 'URL: https://forge.example/Open-Mixer/omx-dsp',
    'Source0: omx-dsp-host-%{version}.tar.gz', 'BuildRequires: pkgconfig(omx-contract-domain)', '',
    '%package -n omx-dsp-host', 'Summary: the dsp host', 'Requires: libomx-dsp-view%{?_isa} = %{version}-%{release}', '',
    '%description -n omx-dsp-host', 'the host', '',
    '%package -n omx-dsp-host-tests', 'Summary: its tests', 'Requires: omx-dsp-host = %{version}-%{release}', '', '%description -n omx-dsp-host-tests', 'tests', '',
    '%package -n libomx-dsp-view', 'Summary: the view', '', '%description -n libomx-dsp-view', 'the view', '',
    '%package -n omx-dsp-rt-gate', 'Summary: the gate', '', '%description -n omx-dsp-rt-gate', 'the gate', '',
    '%prep', '%autosetup -n omx-dsp-host-%{version}', '',
    '%files -n omx-dsp-host', '%{_bindir}/omx-dsp-host', '', '%files -n omx-dsp-host-tests', '%{_datadir}/omx-dsp-host/tests', '',
    '%files -n libomx-dsp-view', '%{_libdir}/libomx-dsp-view.so.0', '',
    '%files -n omx-dsp-rt-gate', '%{_bindir}/omx-dsp-rt-gate', '%{_mandir}/man1/omx-dsp-rt-gate.1*', '',
    '%changelog', '- omx-rt-gate and libomxdsp-view, as they were', '',
  ].join('\n'));
  assert.equal(read(t.root, 'debian/control'), 'Source: omx-dsp\nHomepage: https://forge.example/Open-Mixer/omx-dsp\nBuild-Depends: libomx-contract-domain-dev\n\nPackage: omx-dsp-host\nDepends: libomx-dsp-view0 (= ${binary:Version})\nDescription: the host\n the host, long\n\nPackage: libomx-dsp-view0\nDescription: the view\n libomx-dsp-view.so.0 draws a meter\n\nPackage: omx-dsp-rt-gate\nDescription: the gate\n omx-dsp-rt-gate proves the real-time code\n');
  assert.equal(read(t.root, 'debian/changelog'), 'omx-dsp (1.0) unstable; urgency=medium\n\n  * omx-rt-gate, as it was\n');
});

test('a library, a tool and a repository renamed: files, link flags, debhelper options and references; pkg-config names stay the pc row\'s', () => {
  const t = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'debian/libomx-dsp-view0.install'), 'usr/lib/*/libomx-dsp-view.so.0\n');
  assert.equal(read(t.root, 'debian/omx-dsp-rt-gate.install'), 'usr/bin/omx-dsp-rt-gate\n');
  assert.equal(read(t.root, 'debian/rules'), '%:\n\tdh $@\noverride_dh_install:\n\tdh_install -Nomx-dsp-rt-gate\n\tdh_install -pomx-dsp-rt-gate\n');
  assert.equal(read(t.root, 'tools/omx-dsp-rt-gate/omx-dsp-rt-gate.c'), '/* omx-dsp-rt-gate: the gate */\n');
  assert.equal(read(t.root, 'Makefile'), 'view: door/view.c\n\t$(CC) -shared -Wl,-soname,libomx-dsp-view.so.0 -o libomx-dsp-view.so.0 door/view.c\ngate: tools/omx-dsp-rt-gate/omx-dsp-rt-gate.c\n\t$(CC) -o omx-dsp-rt-gate $< -lomx-dsp-view $(shell pkg-config --libs omx-contract-domain) -lomx-contract-domain\n# omx-dsp#12; the omx-dsp-core.sh helper is another name; libomx-contract-domain.so.0 is the loader\nspec: packaging/omx-dsp.spec\n');
});

test('the review rows: a second run changes nothing, and a row dropped leaves its name for check-names (sabotage)', () => {
  const t = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  const once = fingerprint(t.root);
  const again = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(fingerprint(t.root), once);
  for (const row of ['repo', 'libs', 'tools', 'source']) {
    const table = structuredClone(ROWS);
    delete table.modules[1].migrate[row];
    const d = namedTree('omx-dsp-core', OLD_ROWS, table);
    assert.equal(omx('migrate-names', d.root, '--table', d.table).status, 0);
    const full = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
    assert.notEqual(fingerprint(d.root), (omx('migrate-names', full.root, '--table', full.table), fingerprint(full.root)), `the ${row} row renames something`);
    const names = omx('check-names', d.root, '--table', full.table);
    assert.equal(names.status, 1, `without the ${row} row an old name is left`);
  }
});

test('sourceSpec, planMigration and rowProblems, called alone: their PRE refused, their POST held', () => {
  assert.throws(() => sourceSpec('Name: a\n', 'a', 'a'), /not a rename of a package name/);
  const s = sourceSpec('Name: a\nSummary: s\nRequires: b\n\n%description\nx\n%files\n%changelog\n- %{name} as it was\n', 'a', 'z');
  assert.equal(s.text, 'Name: z\nSummary: s\n\n%package -n a\nSummary: s\nRequires: b\n\n%description -n a\nx\n%files -n a\n%changelog\n- %{name} as it was\n');
  assert.ok(s.changes.length >= 3);
  assert.throws(() => planMigration(join(SCRATCH, 'missing'), ROWS, ROWS.modules[1]), /is not a directory/);
  assert.throws(() => rowProblems(join(SCRATCH, 'missing'), ROWS, ROWS.modules[1]), /is not a directory/);
  const t = namedTree('omx-dsp-core', OLD_ROWS, ROWS);
  const before = fingerprint(t.root);
  const rules = new Set(rowProblems(t.root, ROWS, ROWS.modules[1]).map((p) => p.rule));
  assert.deepEqual([...rules].sort(), ['naming.library', 'naming.repo', 'naming.source', 'naming.tool']);
  assert.ok(planMigration(t.root, ROWS, ROWS.modules[1]).moves.length >= 4);
  assert.equal(fingerprint(t.root), before, 'planning writes nothing');
});

test('a renamed tool package gets Obsoletes only (deb Replaces and Breaks), a renamed library package the whole upgrade path', () => {
  const table = structuredClone(ROWS);
  table.renames = { packages: [
    { module: 'omx-dsp', kind: 'rpm', old: 'omx-rt-gate', new: 'omx-dsp-rt-gate', provides: false },
    { module: 'omx-dsp', kind: 'deb', old: 'omx-rt-gate', new: 'omx-dsp-rt-gate', provides: false },
    { module: 'omx-dsp', kind: 'rpm', old: 'libomxdsp-view', new: 'libomx-dsp-view' },
    { module: 'omx-dsp', kind: 'deb', old: 'libomxdsp-view0', new: 'libomx-dsp-view0' },
  ] };
  const t = namedTree('omx-dsp-core', OLD_ROWS, table);
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 0, r.stderr);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.equal(names.status, 0, names.stderr);
  const spec = read(t.root, 'packaging/omx-dsp.spec');
  assert.match(spec, /^%package -n omx-dsp-rt-gate\nSummary: the gate\n# the upgrade path from omx-rt-gate .*\nObsoletes: omx-rt-gate < %\{version\}-%\{release\}\n\n/m);
  assert.match(spec, /^%package -n libomx-dsp-view\nSummary: the view\n# the upgrade path .*\nObsoletes: libomxdsp-view < %\{version\}-%\{release\}\nProvides: libomxdsp-view = %\{version\}-%\{release\}\n/m);
  const control = read(t.root, 'debian/control');
  assert.match(control, /^Package: omx-dsp-rt-gate\n# the upgrade path .*\nReplaces: omx-rt-gate \(<< \$\{binary:Version\}\)\nBreaks: omx-rt-gate \(<< \$\{binary:Version\}\)\nDescription: the gate$/m);
  assert.match(control, /^Package: libomx-dsp-view0\n# the upgrade path .*\nReplaces: libomxdsp-view0 \(<< \$\{binary:Version\}\)\nBreaks: libomxdsp-view0 \(<< \$\{binary:Version\}\)\nDescription: the view$/m);
  assert.doesNotMatch(spec, /Provides: omx-rt-gate/);
});

/** The base, omx-dsp, a protocol module whose headers a consumer includes quoted, and a library module keeping its directory. */
const WIDE = structuredClone(TABLE);
WIDE.modules.push(
  {
    module: 'proto', repo: 'proto', pc: [], contractDirs: [],
    migrate: { headers: [{ from: 'include/host-dispatch.h', to: 'include/proto/dispatch.h' }, { from: 'include/utils.h', to: 'include/proto/utils.h' }] },
  },
  {
    module: 'diginet', repo: 'libdiginet', library: true, pc: ['diginet', 'diginet-transport'], contractDirs: [],
    migrate: {
      headers: [
        { from: 'include/diginet/diginet.h', to: 'include/diginet/frame.h' },
        { from: 'include/diginet/transport/diginet_io.h', to: 'include/diginet/transport/io.h' },
      ],
      pc: [
        { from: 'packaging/libdiginet.pc.in', to: 'packaging/diginet.pc.in', was: 'libdiginet', is: 'diginet' },
        { was: 'libdiginet-transport', is: 'diginet-transport' },
      ],
    },
  },
);

test('a quoted include of a renamed header the tree does not hold is the installed one: rewritten like an angle include', () => {
  const t = namedTree('a-consumer', {
    'src/main.c': '#include "host-dispatch.h"\n#include "utils.h"\n#include "local.h"\n',
    'src/utils.h': '/* the consumer\'s own utils.h: a quoted name it holds stays its own */\n',
    'src/local.h': '\n',
  }, WIDE);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'src/main.c'), '#include <proto/dispatch.h>\n#include "utils.h"\n#include "local.h"\n');
});

test('a rewrite never changes a token\'s syntax class: an identifier in code and an escaped form are left and reported as hand work', () => {
  const files = {
    ...OLD,
    'tools/meter.mjs': "const r = { omxdsp: execFileSync('pkg-config', ['--modversion', 'omxdsp']) };\n// pkg-config omxdsp in a comment\nconst s = `pkg-config omxdsp`;\n",
    'tools/check.mjs': 'const re = /include\\/omxcontract\\/omx_domain\\.h/;\n',
    'tools/notes.mk': '# an include directory (omxcontract/, omxdsp/omx_align.h) searched first; the headers in "omxcontract/"\n# -I$(INCLUDEDIR)/omxcontract and include/omxcontract/ are paths\n',
  };
  const t = tree(files);
  const chk = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.match(chk.stderr, /tools\/meter\.mjs:1: hand: omxdsp /);
  assert.match(chk.stderr, /tools\/check\.mjs:1: hand: \/omxcontract /);
  assert.doesNotMatch(chk.stderr, /tools\/notes\.mk:\d+: hand: /, 'a directory renamed to a directory leaves no path segment empty');
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /tools\/meter\.mjs:1: hand: /);
  // the identifier stays, the string, the comment and the template literal follow the rename
  assert.equal(read(t.root, 'tools/meter.mjs'), "const r = { omxdsp: execFileSync('pkg-config', ['--modversion', 'omx-dsp']) };\n// pkg-config omx-dsp in a comment\nconst s = `pkg-config omx-dsp`;\n");
  assert.equal(read(t.root, 'tools/check.mjs'), files['tools/check.mjs'], 'a regex-escaped form is never mangled');
  assert.equal(read(t.root, 'tools/notes.mk'), '# an include directory (omx-contract/, omx-dsp/align.h) searched first; the headers in "omx-contract/"\n# -I$(INCLUDEDIR)/omx-contract and include/omx-contract/ are paths\n');
  // hand work is reported, never counted as a rename left: --check on the migrated tree is green
  const after1 = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(after1.status, 0, after1.stderr);
  assert.match(after1.stderr, /hand: /);
  assert.match(after1.stdout, /nothing left to rename/);
});

test('a library keeping its directory: a whole-directory install line stays whole, a repository path is no pc name, a shell list of pc names is renamed', () => {
  const t = namedTree('libdiginet', {
    'include/diginet/diginet.h': '#ifndef DIGINET_DIGINET_H\n#define DIGINET_DIGINET_H\n#endif\n',
    'include/diginet/transport/diginet_io.h': '#ifndef DIGINET_TRANSPORT_DIGINET_IO_H\n#define DIGINET_TRANSPORT_DIGINET_IO_H\n#endif\n',
    'include/diginet/testsupport/fake.h': '#ifndef DIGINET_TESTSUPPORT_FAKE_H\n#define DIGINET_TESTSUPPORT_FAKE_H\n#endif\n',
    'packaging/libdiginet.pc.in': 'Name: libdiginet\nCflags: -I${includedir}\n',
    'debian/libdiginet-dev.install': 'usr/include/diginet\nusr/lib/*/pkgconfig/libdiginet.pc\n',
    'packaging/libdiginet.spec': 'Name: libdiginet\nSummary: s\n%description\nx\n%files\n%{_includedir}/diginet/\n',
    'BUILDING.md': 'make DIGINET_SRC=../libdiginet   # a built tree instead of pkg-config libdiginet\n',
    'tests/test_install.sh': 'for pc in libdiginet libdiginet-transport; do\n\tpkg-config --exists "$pc" || exit 1\ndone\nPC_NAMES="libdiginet-transport"\n',
  }, WIDE);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'debian/libdiginet-dev.install'), 'usr/include/diginet\nusr/lib/*/pkgconfig/diginet.pc\n');
  assert.match(read(t.root, 'packaging/libdiginet.spec'), /^%\{_includedir\}\/diginet\/$/m);
  assert.equal(read(t.root, 'BUILDING.md'), 'make DIGINET_SRC=../libdiginet   # a built tree instead of pkg-config diginet\n');
  assert.equal(read(t.root, 'tests/test_install.sh'), 'for pc in diginet diginet-transport; do\n\tpkg-config --exists "$pc" || exit 1\ndone\nPC_NAMES="diginet-transport"\n');
});

test('a whole old directory whose headers move into another module\'s is every header it held, at any depth', () => {
  const table = structuredClone(WIDE);
  table.modules[1].migrate.headers.push({ from: 'include/omxdsp/fx/omx_gate.h', to: 'include/omx-dsp/fx/gate.h', was: ['oldfx/fx/omx_gate.h'] });
  table.modules[1].migrate.headers.push({ was: ['oldfx/omx_tap.h'], is: 'omx-dsp/tap.h' });
  const t = namedTree('a-consumer', { 'debian/x-dev.install': 'usr/include/oldfx\n' }, table);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'debian/x-dev.install'), 'usr/include/omx-dsp/fx/gate.h\nusr/include/omx-dsp/tap.h\n');
});

test('a renamed package whose new name is the spec\'s Name becomes the main package: its stanza merged, its sections unnamed', () => {
  const table = structuredClone(ROWS);
  table.renames = { packages: [{ module: 'omx-dsp', kind: 'rpm', old: 'omx-dsp-libs', new: 'omx-dsp' }] };
  const spec = [
    'Name: omx-dsp-host', 'Version: 1.0', 'Summary: the dsp host', 'License: GPL-3.0-or-later', 'Requires: omx-dsp-libs%{?_isa} = %{version}-%{release}', '',
    '%description', 'the host', '',
    '%package -n omx-dsp-libs', 'Summary: the dsp libraries', 'Requires: omx-contract', '', '%description -n omx-dsp-libs', 'the libraries', '',
    '%prep', '%autosetup', '',
    '%files', '%{_bindir}/omx-dsp-host', '', '%files -n omx-dsp-libs', '%{_libdir}/libomx-dsp.so.0', '',
    '%changelog', '- omx-dsp-libs, as it was', '',
  ].join('\n');
  // mainSpec alone: a spec with no such subpackage is answered unchanged, the history after %changelog never edited
  assert.deepEqual(mainSpec(spec, 'omx-dsp-none'), { text: spec, changes: [] });
  const alone = mainSpec(spec, 'omx-dsp-libs');
  assert.match(alone.text, /^%description\nthe libraries$/m);
  assert.ok(alone.text.endsWith(spec.slice(spec.indexOf('%changelog'))));
  assert.ok(alone.changes.length >= 3);
  const t = namedTree('omx-dsp-core', { 'packaging/omx-dsp-host.spec': spec }, table);
  const r = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(r.status, 0, r.stderr);
  const out = read(t.root, 'packaging/omx-dsp.spec');
  const pre = out.split(/^%/m)[0];
  assert.match(pre, /^Name: omx-dsp$/m);
  assert.match(pre, /^Summary: the dsp libraries$/m);
  assert.match(pre, /^Requires: omx-contract$/m);
  assert.match(pre, /^Obsoletes: omx-dsp-libs < %\{version\}-%\{release\}\nProvides: omx-dsp-libs = %\{version\}-%\{release\}$/m);
  assert.match(out, /^%package -n omx-dsp-host\nSummary: the dsp host\nRequires: omx-dsp%\{\?_isa\} = %\{version\}-%\{release\}$/m);
  assert.match(out, /^%description\nthe libraries$/m);
  assert.match(out, /^%files\n%\{_libdir\}\/libomx-dsp\.so\.0$/m);
  assert.doesNotMatch(out.split(/^%changelog/m)[0], /-n omx-dsp-libs|%package -n omx-dsp\s*$/m);
  assert.match(out, /^- omx-dsp-libs, as it was$/m);
  const names = omx('check-names', t.root, '--table', t.table);
  assert.doesNotMatch(names.stderr, /naming\.package-rename/);
  const once = fingerprint(t.root);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(fingerprint(t.root), once, 'a second run changes nothing');
});

test('naming/modules.json: the rows of the n23 review (fault_trap.h, look, omx-plugins new headers, omx-clap-libs)', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const mod = (name) => table.modules.find((m) => m.module === name);
  assert.ok(mod('omx-clap').migrate.headers.some((h) => h.from === 'src/fault_trap.h' && h.to === 'include/omx-clap/fault_trap.h'));
  assert.ok(mod('omx-panel').contractDirs.includes('look'));
  // omx-plugins' headers new since the table was written, moved as omx-plugins#303 moved them
  const moved = Object.fromEntries(mod('omx-plugins').migrate.headers.map((h) => [h.from, h.to]));
  for (const f of ['clap_rows', 'eq_family_core', 'live_clap_face', 'live_face']) assert.equal(moved[`include/omx_${f}.h`], `include/omx-plugins/${f}.h`);
  for (const [dir, f] of [['omx-fbs/generated', 'fbs_face'], ['omx-hrp/generated', 'hrp_face'], ['omx-leveler/generated', 'leveler_params'], ['omx-leveler', 'leveler_core']]) assert.equal(moved[`plugins/${dir}/omx_${f}.h`], `plugins/${dir}/${f}.h`);
  const r = table.renames.packages.find((x) => x.old === 'omx-clap-libs');
  assert.deepEqual(r, { module: 'omx-clap', kind: 'rpm', old: 'omx-clap-libs', new: 'omx-clap' }, 'a library: Obsoletes and Provides for one release');
});

test('a path built in pieces (os.path.join, path.join) that names an old spelling is reported as hand work, never edited', () => {
  const files = {
    ...OLD,
    'tools/gen.py': 'H = os.path.join(ROOT, "include", "omxdsp", "omx_align.h")\nG = os.path.join(ROOT, "include", "omx-dsp", "align.h")\n',
    'tools/gen.mjs': "const h = join(root, 'include', 'omxdsp', 'omx_align.h');\n",
  };
  const t = tree(files);
  const chk = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.match(chk.stderr, /tools\/gen\.py:1: hand: include\/omxdsp\/omx_align\.h: a path built in pieces names (include\/)?omxdsp\/omx_align\.h, left for hand work/);
  assert.match(chk.stderr, /tools\/gen\.mjs:1: hand: include\/omxdsp\/omx_align\.h: a path built in pieces/);
  assert.doesNotMatch(chk.stderr, /tools\/gen\.py:2: hand/);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'tools/gen.py'), files['tools/gen.py']);
});

test('a repository named before a path (repo:path) follows the repository row; a repository followed by prose does not', () => {
  const t = namedTree('a-consumer', { 'docs/refs.json': '{"source": "omx-dsp-core:door/view.c", "note": "omx-dsp-core: a name in prose"}\n' }, ROWS);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'docs/refs.json'), '{"source": "omx-dsp:door/view.c", "note": "omx-dsp-core: a name in prose"}\n');
});

test('a whole include directory whose headers move out keeps the headers no row moves, by the names they kept', () => {
  const table = structuredClone(WIDE);
  table.modules[2].migrate.headers.push({ from: 'include/proto-old/x.h', to: 'include/proto/x.h' });
  const t = namedTree('proto', {
    'include/proto-old/x.h': '#ifndef PROTO_OLD_X_H\n#define PROTO_OLD_X_H\n#endif\n',
    'include/proto-old/kept.h': '#ifndef PROTO_OLD_KEPT_H\n#define PROTO_OLD_KEPT_H\n#endif\n',
    'debian/proto-dev.install': 'usr/include/proto-old\n',
  }, table);
  assert.equal(omx('migrate-names', t.root, '--table', t.table).status, 0);
  assert.equal(read(t.root, 'debian/proto-dev.install'), 'usr/include/proto-old/kept.h\nusr/include/proto/x.h\n');
});

test('naming/modules.json: plugin-hostd-protocol owns the identity and search-paths contract directories', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const dirs = table.modules.find((m) => m.module === 'plugin-hostd-protocol').contractDirs;
  for (const d of ['identity', 'search-paths']) assert.ok(dirs.includes(d), d);
});

test('naming/modules.json: plugin-qualification owns the qualification contract directory, plugin-hostd no longer', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const owners = table.modules.filter((m) => m.contractDirs.includes('qualification')).map((m) => m.module);
  assert.deepEqual(owners, ['plugin-qualification'], 'the qualification recut, wave 2: the judge owns its words');
  // and the package's own directory, where install-contract-dir.sh --owner writes the MANIFEST that names the domain
  assert.ok(table.modules.find((m) => m.module === 'plugin-qualification').contractDirs.includes('plugin-qualification'));
});

test('naming/modules.json: plugin-qualification owns the machine contract directory, plugin-hostd no longer', () => {
  const table = JSON.parse(readFileSync(join(ROOT, 'naming/modules.json'), 'utf8'));
  const owners = table.modules.filter((m) => m.contractDirs.includes('machine')).map((m) => m.module);
  assert.deepEqual(owners, ['plugin-qualification'], 'the words of a machine record: the qualification store reads them, with no plugin-hostd');
});

test('an old name left in a sed/grep pattern of a script is refused, escaped forms too, unless the file is kept (omx-contract#12)', () => {
  // omx-dsp's fastmath case: the header guard is renamed, the script's sed still anchors on the old one
  const files = {
    ...OLD,
    'tools/fastmath-vec-check.sh': "sed -n '/OMXDSP_ALIGN_H/,/endif/p' include/omx-dsp/align.h\ngrep -c 'OMXDSP\\_ALIGN\\_H' include/omx-dsp/align.h\nsed 's/OMX_DSP_ALIGN_H/X/' a\n",
    'tests/guard-note.sh': "# OMXDSP_ALIGN_H is the old guard\n",
  };
  const t = tree(files);
  const chk = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(chk.status, 1, chk.stderr);
  assert.match(chk.stderr, /tools\/fastmath-vec-check\.sh:1: old-name: OMXDSP_ALIGN_H still names OMXDSP_ALIGN_H \(renamed OMX_DSP_ALIGN_H\)/);
  assert.match(chk.stderr, /tools\/fastmath-vec-check\.sh:2: old-name: OMXDSP\\_ALIGN\\_H still names/);
  assert.doesNotMatch(chk.stderr, /fastmath-vec-check\.sh:3: old-name/, 'the new name is no hit');
  // the applying run refuses too, and says so in its exit
  const run = omx('migrate-names', t.root, '--table', t.table);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /tests\/guard-note\.sh:1: old-name/);
  // fixed by hand, the next run is clean; a kept file is the listed intended reference
  writeFileSync(join(t.root, 'tools/fastmath-vec-check.sh'), "sed -n '/OMX_DSP_ALIGN_H/,/endif/p' include/omx-dsp/align.h\n");
  const kept = JSON.parse(readFileSync(t.table, 'utf8'));
  kept.keep.push('tests/guard-note.sh');
  writeFileSync(t.table, JSON.stringify(kept));
  const again = omx('migrate-names', '--check', t.root, '--table', t.table);
  assert.equal(again.status, 0, again.stderr);
});
