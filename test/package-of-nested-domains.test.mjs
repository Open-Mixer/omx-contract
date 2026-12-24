// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// A package whose domains are all nested (docs/contract-dir.md, "Packages"): plugin-hostd's <contractdir>/plugin-hostd/ holds
// the domains plugin-hostd/grouping and plugin-hostd/history, and the package owns none at the top of the contract directory. A
// manifest lists top-level domains only, so its list is empty: `install-contract-dir.sh --owner <package> <version>
// <contractdir>` with no domain writes "domains": [], and the reader takes it when a nested domain is there. A package of no
// file and no domain at all is a package of nothing: the installer and the reader both refuse it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CONTRACT_FORMAT, loadContractDir } from '../lib/contract-dir.mjs';
import { ROOT } from './helpers.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-nested-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
const SH = join(ROOT, 'tools/install-contract-dir.sh');
const CLI = join(ROOT, 'bin/omx-contract.mjs');
let n = 0;

/** The nested domain `name` (nest/words, nest/deep/words), owned by the package nest. */
const words = (name) => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: `https://openmixer.org/contract/${name}`, 'x-omx-contract': CONTRACT_FORMAT,
  info: { title: 'The nested words', version: '0.1.0', 'x-owner': 'nest', 'x-stability': 'experimental' },
  components: { schemas: { [`${name.replaceAll('/', '_').toUpperCase()}_MODES`]: { description: 'The modes.', 'x-since': '0.1.0', 'x-kind': 'words', oneOf: [{ const: 'one', title: 'one', description: 'One.', 'x-code': 0 }] } } },
});

/** An empty contract directory; its root. */
function emptyDir() {
  const root = join(SCRATCH, `cd-${n++}`);
  mkdirSync(root);
  return root;
}
/** A contract directory holding the nested domain `name`, installed by --domain, and no manifest; its root. */
function withNested(name = 'nest/words') {
  const root = emptyDir();
  const src = join(SCRATCH, `src-${n++}`, 'contract.d', name);
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, 'words.json'), `${JSON.stringify(words(name), null, 2)}\n`);
  execFileSync('sh', [SH, '--domain', src, root, 'nest'], { stdio: 'ignore' });
  return root;
}
/** A contract directory holding the package nest with one data file of its own, kernels/kernels.json; its root. */
function withOwnFile() {
  const root = emptyDir();
  const src = join(SCRATCH, `data-${n++}`);
  mkdirSync(join(src, 'kernels'), { recursive: true });
  writeFileSync(join(src, 'kernels/kernels.json'), '{ "$schema": "../../schema/omx-contract.schema.json" }\n');
  execFileSync('sh', [SH, 'nest', '0.9.0', src, root], { stdio: 'ignore' });
  return root;
}
/** The manifest of the package nest 1.0.0 with the `domains` given and no file, or the `files` given, written by hand under `root`. */
function writeManifest(root, domains, files = {}) {
  mkdirSync(join(root, 'nest'), { recursive: true });
  writeFileSync(join(root, 'nest/MANIFEST.json'), JSON.stringify({ package: 'nest', version: '1.0.0', 'x-omx-contract': CONTRACT_FORMAT, files, domains }));
}
const manifest = (root) => JSON.parse(readFileSync(join(root, 'nest/MANIFEST.json'), 'utf8'));
const owner = (root, ...domains) => spawnSync('sh', [SH, '--owner', 'nest', '1.0.0', root, ...domains], { encoding: 'utf8' });
const validate = (root, ...args) => spawnSync(process.execPath, [CLI, 'validate', '--contract-dir', root, ...args], { encoding: 'utf8' });

test('install-contract-dir.sh --owner with no domain writes the manifest of a package whose domains are all nested', () => {
  const root = withNested();
  const r = owner(root);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(manifest(root), { package: 'nest', version: '1.0.0', 'x-omx-contract': CONTRACT_FORMAT, files: {}, domains: [] });
  assert.ok(existsSync(join(root, 'nest/words/words.json')), 'its nested domain stays');
});

test('the reader takes that manifest: the package is in the read, at its version', () => {
  const root = withNested();
  assert.equal(owner(root).status, 0);
  assert.equal(loadContractDir({ dir: root }).packages.get('nest').manifest.version, '1.0.0');
  const r = validate(root, '--needs', 'nest@>= 1.0.0');
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});

test('a domain nested deeper is a nested domain too, for both', () => {
  const root = withNested('nest/deep/words');
  const r = owner(root);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(loadContractDir({ dir: root }).packages.get('nest').manifest.version, '1.0.0');
});

test('--owner with no domain where no nested domain is installed is refused, and nothing is written', () => {
  const root = emptyDir();
  const r = owner(root);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /no nested domain/);
  assert.ok(!existsSync(join(root, 'nest')), 'no package of nothing is left behind');
});

test('a file the package itself lists is no nested domain, whatever its name: both refuse, and the installed package stays', () => {
  const root = withOwnFile();
  const { files } = manifest(root);
  assert.deepEqual(Object.keys(files), ['kernels/kernels.json']);
  const r = owner(root);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /no nested domain/);
  assert.equal(manifest(root).version, '0.9.0', 'the package that was there is untouched');
  assert.ok(existsSync(join(root, 'nest/kernels/kernels.json')));
  writeManifest(root, [], files);
  const v = validate(root);
  assert.equal(v.status, 1, v.stdout);
  assert.match(v.stderr, /contract\.manifest\.invalid.*no nested domain/s);
});

test('the reader refuses an empty list where no nested domain is installed', () => {
  const root = emptyDir();
  writeManifest(root, []);
  const r = validate(root);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /contract\.manifest\.invalid.*no nested domain/s);
});

test('the reader refuses a manifest that lists a nested domain', () => {
  const root = withNested();
  writeManifest(root, ['nest/words']);
  const r = validate(root);
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /contract\.manifest\.invalid.*nest\/words/s);
});
