// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The override directories (docs/overrides.md "The directories"):
// the defaults as documented, the layer order starter < system < user, one file per plugin under <format>/, the
// resolve through applyOverride, and the write the override module makes (refused whole when the file fails the schema,
// nothing written), its edit and its removal.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { overrideDirs, overrideFile, readOverrideLayers, removeOverride, resolveOverride, writeOverride, OVERRIDE_STARTER_DIR, OVERRIDE_SYSTEM_DIR } from '../lib/override-dir.mjs';
import { ROOT } from './helpers.mjs';

const read = (rel) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
const good = () => read('test/fixtures/overrides/good.json');
const descriptor = () => read('examples/descriptors/scanned-clap-unknown.json');

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'omx-override-dir-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('the defaults are the documented ones: user under XDG_CONFIG_HOME else ~/.config, system /etc, starter /usr/share', () => {
  assert.equal(OVERRIDE_SYSTEM_DIR, '/etc/omx/overrides');
  assert.equal(OVERRIDE_STARTER_DIR, '/usr/share/omx/overrides');
  assert.deepEqual(overrideDirs({ scope: 'user', env: { XDG_CONFIG_HOME: '/x/cfg' }, home: '/h' }),
    { layers: ['/usr/share/omx/overrides', '/etc/omx/overrides', '/x/cfg/omx/overrides'], writable: '/x/cfg/omx/overrides' });
  assert.deepEqual(overrideDirs({ scope: 'user', env: {}, home: '/h' }).writable, '/h/.config/omx/overrides');
  assert.deepEqual(overrideDirs({ scope: 'system', env: { XDG_CONFIG_HOME: '/x/cfg' }, home: '/h' }),
    { layers: ['/usr/share/omx/overrides', '/etc/omx/overrides'], writable: '/etc/omx/overrides' });
  // the configured override_dir (a flag, a config key) replaces the writable default, and is the top layer
  assert.deepEqual(overrideDirs({ scope: 'user', env: {}, home: '/h', overrideDir: '/srv/ov' }),
    { layers: ['/usr/share/omx/overrides', '/etc/omx/overrides', '/srv/ov'], writable: '/srv/ov' });
  // the docs state the same defaults (the documented default equals the code's)
  const doc = readFileSync(join(ROOT, 'docs/overrides.md'), 'utf8');
  for (const d of ['/usr/share/omx/overrides', '/etc/omx/overrides', '$XDG_CONFIG_HOME/omx/overrides', '~/.config/omx/overrides']) assert.ok(doc.includes(d), d);
});

test('one file per plugin: <format>/<id, URI-encoded>.json, so an LV2 URI is one file name', () => {
  assert.equal(overrideFile({ id: 'com.example.vintage-eq', format: 'clap' }), join('clap', 'com.example.vintage-eq.json'));
  assert.equal(overrideFile({ id: 'http://lsp-plug.in/plugins/lv2/comp_mono', format: 'lv2' }), join('lv2', 'http%3A%2F%2Flsp-plug.in%2Fplugins%2Flv2%2Fcomp_mono.json'));
  assert.throws(() => overrideFile({ id: '', format: 'clap' }));
  assert.throws(() => overrideFile({ id: 'x', format: '../etc' }));
});

test('write, read back as the top layer, resolve through applyOverride; a lower layer loses to a higher one whole', (t) => {
  const root = scratch(t);
  const [starter, user] = [join(root, 'starter'), join(root, 'user')];
  const file = good();
  const plugin = file.plugin;
  const low = structuredClone(file);
  low.made = { ...low.made, by: 'starter' };
  for (const c of Object.values(low.controls)) c.basis = 'starter';
  assert.deepEqual(writeOverride(starter, low), { written: join(starter, overrideFile(plugin)), problems: [] });
  assert.equal(writeOverride(user, file).problems.length, 0);
  assert.equal(statSync(user).mode & 0o777, 0o700, 'a missing directory is made 0700');
  const layers = readOverrideLayers(plugin, [starter, join(root, 'absent'), user]);
  assert.deepEqual(layers.map((l) => l.dir), [starter, user], 'an absent directory is no layer');
  const r = resolveOverride(descriptor(), plugin, [starter, user], {});
  assert.deepEqual(r.sources, [join(starter, overrideFile(plugin)), join(user, overrideFile(plugin))]);
  assert.deepEqual(r.refused, []);
  const first = Object.keys(file.controls)[0];
  const eff = r.descriptor.controls.find((c) => String(c.id) === first);
  assert.equal(eff.basis, file.controls[first].basis, 'the user layer wins the control whole');
  assert.equal(eff.basis, 'person');
});

test('a file that fails the schema is refused whole and nothing is written; an unreadable layer is refused, not skipped', (t) => {
  const root = scratch(t);
  const bad = { ...good(), override: 2 };
  const w = writeOverride(join(root, 'u'), bad);
  assert.equal(w.written, null);
  assert.ok(w.problems.length > 0);
  assert.equal(existsSync(join(root, 'u', overrideFile(bad.plugin))), false);
  const plugin = good().plugin;
  mkdirSync(join(root, 'v', plugin.format), { recursive: true });
  writeFileSync(join(root, 'v', overrideFile(plugin)), '{ not json');
  const layers = readOverrideLayers(plugin, [join(root, 'v')]);
  assert.equal(layers.length, 1);
  assert.ok(layers[0].error, 'a layer that does not parse carries its error');
  const r = resolveOverride(descriptor(), plugin, [join(root, 'v')], {});
  assert.equal(r.refused.length, 1, 'the unreadable file is refused whole, the plugin drawn from its scan');
});

test('edit is a write over the same file; remove deletes it and only it', (t) => {
  const root = scratch(t);
  const file = good();
  writeOverride(root, file);
  const edited = structuredClone(file);
  const first = Object.keys(edited.controls)[0];
  edited.controls[first].label = 'Edited';
  writeOverride(root, edited);
  assert.equal(JSON.parse(readFileSync(join(root, overrideFile(file.plugin)), 'utf8')).controls[first].label, 'Edited');
  assert.equal(removeOverride(root, file.plugin), true);
  assert.equal(existsSync(join(root, overrideFile(file.plugin))), false);
  assert.equal(removeOverride(root, file.plugin), false, 'removing what is not there says so');
});
