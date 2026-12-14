// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// `translate --owner <tree>` (docs/data-layout.md "Catalogs"): a tree whose files name packages in `requires` reads
// them through $OMX_CONTRACT_PATH, then the installed directory, or is refused by name (contract.requires.unresolved);
// a tree that declares its codes outside data/ (schema/codes.json) has them read, or is refused by name
// (contract.owner.codes-unlocated). Neither ever reports a reference or a key undeclared that the tree declares.
// The fixtures are modelled on Open-Mixer/plugin-hostd-protocol (a verb refers to omx-clap-core's HOST_REPLY_CODES)
// and Open-Mixer/plugin-qualification (its codes are the bare item file schema/codes.json).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { CONTRACT_CODES } from '../lib/codes.mjs';
import { CONTRACT_FORMAT, SCHEMA_MAJOR, installedSchemaUrl, sha256 } from '../lib/contract-dir.mjs';
import { packageVersion } from '../lib/data.mjs';
import { DATA, installTreeDomains, ROOT } from './helpers.mjs';

const CLI = join(ROOT, 'bin', 'omx-contract.mjs');
const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-owner-requires-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
let n = 0;
const fresh = (what) => join(SCRATCH, `${what}-${n++}`);
const write = (root, rel, doc) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
};

/** A contract directory holding omx-contract's data and `omx-clap` 0.30.5 with HOST_REPLY_CODES, as an install writes them. */
function contractDir({ clapCore = true } = {}) {
  const root = fresh('contract');
  execFileSync('sh', [join(ROOT, 'tools/install-contract-dir.sh'), '-x', 'scale-vectors.json', 'omx-contract', packageVersion(ROOT), DATA, root, 'data'], { stdio: 'ignore' });
  installTreeDomains(root);
  if (!clapCore) return root;
  const pdir = join(root, 'omx-clap');
  write(pdir, 'verbs.json', {
    $schema: installedSchemaUrl(SCHEMA_MAJOR),
    HOST_REPLY_CODES: {
      kind: 'codes', since: '0.22.0', doc: 'The refusals the verbs of this package answer.',
      codes: {
        memoryAllocation: { code: 'reply.host.memory-allocation', resp: -4, doc: 'out of memory', text: { en: 'The host ran out of memory. Free some and try again.' } },
        invalidOperation: { code: 'reply.host.invalid-operation', resp: -5, doc: 'not valid here', text: { en: 'That operation is not valid here. Use another.' } },
      },
    },
  });
  const files = {};
  for (const f of readdirSync(pdir)) files[f] = sha256(readFileSync(join(pdir, f)));
  write(pdir, 'MANIFEST.json', { package: 'omx-clap', version: '0.30.5', 'x-omx-contract': CONTRACT_FORMAT, files });
  return root;
}

const placement = { code: 'reply.fixture.placement-invalid', resp: -501, doc: 'not a placement', text: { en: 'The plugin cannot be placed there; choose another place for it.' }, args: [] };

/** A tree modelled on plugin-hostd-protocol: its verbs refer to a code of a package its `requires` names. */
function hostdTree() {
  const tree = fresh('hostd');
  write(tree, 'data/verbs.json', {
    $schema: '../schema/omx-contract.schema.json',
    requires: ['omx-clap'],
    FIXTURE_REPLY_CODES: { kind: 'codes', since: '0.1.0', doc: 'the fixture codes', codes: { placementInvalid: placement } },
    FIXTURE_VERBS: {
      kind: 'verbs', since: '0.1.0', doc: 'the fixture verbs',
      verbs: {
        workerList: {
          verb: 'worker_list', format: 'worker_list', reply: 'resp <n>',
          codes: [{ ref: 'HOST_REPLY_CODES.memoryAllocation' }, { ref: 'HOST_REPLY_CODES.invalidOperation' }],
          implementedBy: { 'plugin-hostd': 'required' }, doc: 'the workers',
        },
      },
    },
  });
  write(tree, 'catalogs/ca.json', { $schema: '../schema/omx-contract.schema.json#/$defs/catalog', kind: 'catalog', lang: 'ca', owner: 'fixture', messages: { 'reply.fixture.placement-invalid': { text: 'El plugin no es pot col·locar allà; trieu-ne un altre lloc.', by: 'human' } } });
  return tree;
}

/** A tree modelled on plugin-qualify: its codes are the bare item file schema/codes.json, none in data/. */
function qualifyTree({ codes = true } = {}) {
  const tree = fresh('qualify');
  write(tree, 'package.json', { name: '@openmixer/fixture-qualify' });
  write(tree, 'data/formats/x.json', { $schema: '../../schema/omx-contract.schema.json', FIXTURE_SCALAR: { kind: 'scalar', doc: 'a scalar', unit: 'none', value: 1 } });
  if (codes) write(tree, 'schema/codes.json', { kind: 'codes', doc: 'the fixture codes', codes: { descriptorDuplicateSymbol: { code: 'qualify.descriptor.duplicate-symbol', doc: 'a symbol twice', text: { en: 'The plugin declares a symbol twice.' }, args: [] } } });
  write(tree, 'catalogs/ca.json', { $schema: '../schema/omx-contract.schema.json#/$defs/catalog', kind: 'catalog', lang: 'ca', owner: 'fixture-qualify', messages: { 'qualify.descriptor.duplicate-symbol': { text: 'El plugin declara un símbol dues vegades.', by: 'human' } } });
  return tree;
}

// pkg-config sees only an empty directory: the host's installed contract directory is never read (the test above)
const NO_PKG_CONFIG = fresh('no-pkg-config');
mkdirSync(NO_PKG_CONFIG, { recursive: true });

const run = (tree, env = {}) => {
  const e = { ...process.env, PKG_CONFIG_PATH: NO_PKG_CONFIG, PKG_CONFIG_LIBDIR: NO_PKG_CONFIG, OMX_CONTRACT_PATH: '', ...env };
  if (!env.OMX_CONTRACT_PATH) delete e.OMX_CONTRACT_PATH;
  return spawnSync(process.execPath, [CLI, 'translate', '--check', '--owner', tree, '--lang', 'ca', '--package', tree.includes('hostd') ? 'fixture' : 'fixture-qualify'], { env: e, encoding: 'utf8' });
};

// The tests read only the contract directories they build: the machine's own installed one (pkg-config's contractdir,
// which `requirementPlaces` looks in after $OMX_CONTRACT_PATH) holds whatever the host installed, and a package there
// whose refs this fixture does not carry (plugin-hostd 0.20.7's verbs, on a desk) turned the three tests below red on
// that host and green in CI. A host directory that breaks the read stands in for it here.
test('the host\'s installed contract directory never reaches these tests', () => {
  const host = fresh('host');
  const pdir = join(host, 'host-package');
  write(pdir, 'verbs.json', {
    $schema: installedSchemaUrl(SCHEMA_MAJOR),
    HOST_PACKAGE_VERBS: {
      kind: 'verbs', since: '0.1.0', doc: 'a host package whose verb names a code no fixture carries',
      verbs: { hostOnly: { verb: 'host_only', format: 'host_only', reply: 'resp 0', codes: [{ ref: 'HOST_REPLY_CODES.nowhere' }], implementedBy: { 'plugin-hostd': 'required' }, doc: 'a host verb' } },
    },
  });
  write(pdir, 'MANIFEST.json', { package: 'host-package', version: '0.1.0', 'x-omx-contract': CONTRACT_FORMAT, files: { 'verbs.json': sha256(readFileSync(join(pdir, 'verbs.json'))) } });
  const pc = fresh('pc');
  write(pc, 'omx-contract.pc', `contractdir=${host}\n\nName: omx-contract\nDescription: a host's installed contract\nVersion: ${packageVersion(ROOT)}\n`);
  const saved = { PKG_CONFIG_PATH: process.env.PKG_CONFIG_PATH, PKG_CONFIG_LIBDIR: process.env.PKG_CONFIG_LIBDIR };
  process.env.PKG_CONFIG_PATH = pc;
  process.env.PKG_CONFIG_LIBDIR = pc;
  try {
    // positive control: this host's pkg-config names the directory, and a read that looks there reaches it: the host
    // package's bad entry is dropped and logged by name, and the rest load (owner ruling 2026-12-06, degrade per entry)
    assert.equal(execFileSync('pkg-config', ['--variable=contractdir', 'omx-contract'], { encoding: 'utf8' }).trim(), host);
    const tree = hostdTree();
    const dir = contractDir();
    const reached = /dropped host-package\/verbs\.json: HOST_PACKAGE_VERBS: contract\.ref\.undeclared/;
    const raw = spawnSync(process.execPath, [CLI, 'translate', '--check', '--owner', tree, '--lang', 'ca', '--package', 'fixture'], { env: { ...process.env, OMX_CONTRACT_PATH: dir }, encoding: 'utf8' });
    assert.match(raw.stderr, reached, 'positive control: a read that looks in the host directory drops its bad entry and logs it');
    assert.equal(raw.status, 0, `positive control: the rest load: ${raw.stderr}${raw.stdout}`);
    assert.match(raw.stdout, /whole and none stale/, 'positive control: the rest load');
    const r = run(tree, { OMX_CONTRACT_PATH: dir });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.doesNotMatch(r.stderr + r.stdout, reached, 'the tests\' read never looks in the host directory');
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

test('a tree whose refs point into a required package is green when OMX_CONTRACT_PATH holds it: no false undeclared', () => {
  const r = run(hostdTree(), { OMX_CONTRACT_PATH: contractDir() });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stderr + r.stdout, /no item|undeclared/);
});

test('a requirement found nowhere is refused by name: the requirement, every place looked, the --installed form', () => {
  const dir = contractDir({ clapCore: false });
  const r = run(hostdTree(), { OMX_CONTRACT_PATH: dir, PATH: process.env.PATH });
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.startsWith(`${CONTRACT_CODES.requiresUnresolved} `), r.stderr);
  assert.match(r.stderr, /omx-clap \(required by data\/verbs\.json\)/);
  assert.ok(r.stderr.includes(dir), 'OMX_CONTRACT_PATH is named as a place looked');
  assert.match(r.stderr, /pkg-config/);
  assert.match(r.stderr, /--installed/);
  assert.doesNotMatch(r.stderr, /no item|undeclared/, 'never the false report');
});

test('a requirement is a name: any installed version of it is read, no floor (the devel wave 2026-11-24)', () => {
  const dir = contractDir();
  const m = join(dir, 'omx-clap/MANIFEST.json');
  const doc = JSON.parse(readFileSync(m, 'utf8'));
  doc.version = '0.30.4';
  writeFileSync(m, JSON.stringify(doc));
  const r = run(hostdTree(), { OMX_CONTRACT_PATH: dir });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('a tree with no requires is read as before', () => {
  const r = run(qualifyTree());
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('codes declared in schema/codes.json are read by --owner: no key of its catalogs reported undeclared', () => {
  const r = run(qualifyTree());
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.doesNotMatch(r.stderr + r.stdout, /catalog-key|is no code or word/);
});

test('catalogs with keys and no declared code location are refused by name, never as undeclared keys', () => {
  const r = run(qualifyTree({ codes: false }));
  assert.equal(r.status, 1, r.stderr);
  assert.ok(r.stderr.startsWith(`${CONTRACT_CODES.ownerCodesUnlocated} `), r.stderr);
  assert.match(r.stderr, /schema\/codes\.json/);
  assert.doesNotMatch(r.stderr, /catalog-key|is no code or word/);
});
