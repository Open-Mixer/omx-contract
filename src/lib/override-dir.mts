// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The override directories (docs/overrides.md "The directories"): where
 * override files live, the order their layers apply in, and the one read, write and removal every consumer (the console's
 * override module, a command) makes, so none resolves a path or a layer order of its own.
 *
 * Layers, lowest first: the starter set a package installs (`/usr/share/omx/overrides`, read only), the system's
 * (`/etc/omx/overrides`), then the user's (`$XDG_CONFIG_HOME/omx/overrides`, else `~/.config/omx/overrides`). A
 * configured `override_dir` (a flag, then a config key, then the default) replaces the writable directory of its scope
 * and is the top layer. One file per plugin: `<format>/<id, URI-encoded>.json`.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyOverride, overrideSchemaProblems, type OverrideResult } from './descriptor.mjs';
import type { Json } from './json.mjs';

/** The starter set's directory: what a package installs, the lowest layer, never written by the module. */
export const OVERRIDE_STARTER_DIR = '/usr/share/omx/overrides';
/** The system's directory: the writable one of a system service. */
export const OVERRIDE_SYSTEM_DIR = '/etc/omx/overrides';

export interface OverridePlugin { id: string; format: string }
export interface OverrideDirs { layers: string[]; writable: string }
export interface OverrideLayer { dir: string; file: string; doc?: unknown; error?: string }

/** The layers, lowest first, and the writable directory of a user or a system service. */
export function overrideDirs(opts: { scope: 'user' | 'system'; env?: Record<string, string | undefined>; home?: string; overrideDir?: string }): OverrideDirs {
  const env = opts.env ?? process.env;
  const home = opts.home ?? env.HOME ?? '';
  const base = [OVERRIDE_STARTER_DIR, OVERRIDE_SYSTEM_DIR];
  if (opts.scope === 'system') {
    const writable = opts.overrideDir ?? OVERRIDE_SYSTEM_DIR;
    return { layers: writable === OVERRIDE_SYSTEM_DIR ? base : [...base, writable], writable };
  }
  const user = opts.overrideDir ?? join(env.XDG_CONFIG_HOME || join(home, '.config'), 'omx', 'overrides');
  return { layers: [...base, user], writable: user };
}

const FORMAT = /^[a-z][a-z0-9]*$/;

/** The file of a plugin's override, relative to an override directory. */
export function overrideFile(plugin: OverridePlugin): string {
  if (!plugin || typeof plugin.id !== 'string' || plugin.id === '') throw new Error('override-dir: a plugin needs an id');
  if (typeof plugin.format !== 'string' || !FORMAT.test(plugin.format)) throw new Error(`override-dir: '${String(plugin.format)}' is no plugin format`);
  return join(plugin.format, `${encodeURIComponent(plugin.id)}.json`);
}

/** The plugin's override file in each directory that has one, lowest first; one that does not parse carries its error. */
export function readOverrideLayers(plugin: OverridePlugin, dirs: readonly string[]): OverrideLayer[] {
  const out: OverrideLayer[] = [];
  for (const dir of dirs) {
    const file = join(dir, overrideFile(plugin));
    if (!existsSync(file)) continue;
    try {
      out.push({ dir, file, doc: JSON.parse(readFileSync(file, 'utf8')) });
    } catch (err) {
      out.push({ dir, file, error: (err as Error).message });
    }
  }
  return out;
}

/**
 * applyOverride over the plugin's layers in `dirs`, with the files they came from (`sources`). A layer that does not parse
 * is passed on as it is read (no object), so applyOverride refuses it whole (contract.file.invalid) and the rest apply.
 */
export function resolveOverride<D extends object>(descriptor: D, plugin: OverridePlugin, dirs: readonly string[], opts: { paramsFingerprint?: string } = {}): OverrideResult<D> & { sources: string[] } {
  const layers = readOverrideLayers(plugin, dirs);
  const r = applyOverride(descriptor, layers.map((l) => (l.error === undefined ? l.doc : l.error)), opts);
  return { ...r, sources: layers.map((l) => l.file) };
}

/**
 * Write (or rewrite: an edit is a write) the override file `doc` into `dir`: refused whole with the schema's problems and
 * nothing written when it fails the schema; the directory is made 0700 when missing; the file is replaced in one rename.
 */
export function writeOverride(dir: string, doc: Json): { written: string | null; problems: { path: string; message: string }[] } {
  const problems = overrideSchemaProblems(doc);
  if (problems.length) return { written: null, problems };
  const plugin = (doc as { plugin: OverridePlugin }).plugin;
  const file = join(dir, overrideFile(plugin));
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  mkdirSync(join(dir, plugin.format), { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmp, file);
  return { written: file, problems: [] };
}

/** Remove the plugin's override file from `dir`; false when there was none. */
export function removeOverride(dir: string, plugin: OverridePlugin): boolean {
  const file = join(dir, overrideFile(plugin));
  if (!existsSync(file)) return false;
  rmSync(file);
  return true;
}
