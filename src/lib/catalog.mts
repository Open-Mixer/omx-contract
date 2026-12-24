// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * An owner's catalogs: its codes' and words' sentences in one language each (docs/data-layout.md, "Catalogs").
 * The contract holds the source sentence, in English, with its `args`; a translation is never contract data. An owner
 * ships `catalogs/<lang>.json`, installed to `/usr/share/<owner>/catalogs/<lang>.json` by its rpm and its deb alike:
 *
 *     { "kind": "catalog", "lang": "ca", "owner": "<package>", "messages": { "<key>": { "text": "<sentence with {args}>", "by": "human" } } }
 *
 * An entry is the sentence with how it was made (omx-contract#21): `{ text, by: 'human' }` is a
 * person's, `{ text, by: 'same', source }` is a sentence that is the same word as the English one (kept, never regenerated), and `{ text, by: 'machine', model, source }` was made by `model` from the source sentence whose
 * {@link sourceHash} is `source`. A model's entry whose source sentence no longer hashes to `source` is stale: the
 * lookup skips it and shows the source sentence, until `omx-contract translate` makes it again.
 *
 * A key is a code of the owner (`reply.plugin-hostd.no-param-contract`), or a word of the owner as `<ITEM>.<word>`
 * (`PLUGIN_DB_REASONS.no-cell`), since one word may belong to two items. In a domain's own catalogs
 * (`<domain>/catalogs/<lang>.json`) every key is `<ITEM>.<word>`, a reply code's too: the key the domain's readers look
 * up (`Domain.text`, `omx_domain_text`). Exported as `@openmixer/omx-contract/catalog`:
 * the checks (`catalogProblems`) and the one lookup a surface makes (`loadCatalog`, `sentenceOf`, `fill`): the catalog's
 * sentence for the key, else the source sentence, its placeholders filled.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { validate } from './schema-validate.mjs';
import { textForm } from './text-form.mjs';
import { placeholderMismatch } from './placeholders.mjs';
import type { Json, JsonObject } from './json.mjs';

/** A catalog entry made with its provenance: a person's, or a model's from a source sentence. */
export interface CatalogRecord {
  readonly text: string;
  readonly by: 'human' | 'same' | 'machine';
  readonly model?: string;
  readonly source?: string;
}

/** A catalog entry: the sentence with how it was made. */
export type CatalogEntry = CatalogRecord;

/** A catalog document: `{ kind: 'catalog', lang, owner, messages }`. */
export interface Catalog {
  readonly kind: 'catalog';
  readonly lang: string;
  readonly owner: string;
  readonly messages: Readonly<Record<string, CatalogEntry>>;
}

/** A catalog key's declaration: its `args` and its English source sentence. */
export interface CatalogKey {
  readonly args: readonly string[];
  readonly en: string | undefined;
}

/** One problem of a catalog. */
export interface CatalogProblem {
  readonly file: string;
  readonly item: string;
  readonly rule: 'catalog-schema' | 'catalog-key' | 'catalog-placeholders' | 'catalog-stale' | 'catalog-unreached';
  readonly message: string;
}

/** The resolved data `catalogKeys` reads (`resolveData`): its items by name, and the package of each when it names one. */
export type ResolvedItems = Iterable<[string, JsonObject]> & { readonly packageOf?: ReadonlyMap<string, string> };

/** Where an installed owner's catalogs live, the same for rpm and deb: `/usr/share/<owner>/catalogs`. */
export const CATALOG_SHARE_DIR = '/usr/share';
export const catalogDirOf = (owner: string, root: string = CATALOG_SHARE_DIR): string => join(root, owner, 'catalogs');
export const catalogPathOf = (owner: string, lang: string, root: string = CATALOG_SHARE_DIR): string => join(catalogDirOf(owner, root), `${lang}.json`);

let schemaOf: JsonObject | undefined;
const catalogSchema = (): JsonObject => {
  if (schemaOf) return schemaOf;
  const whole = JSON.parse(readFileSync(new URL('../schema/omx-contract.schema.json', import.meta.url), 'utf8'));
  schemaOf = { $schema: whole.$schema, $defs: whole.$defs, $ref: '#/$defs/catalog' };
  return schemaOf;
};

/** The sha256 of a source sentence, the lowercase hex of its UTF-8 bytes: what a model's entry records as `source`. */
export function sourceHash(sentence: string): string {
  return createHash('sha256').update(sentence, 'utf8').digest('hex');
}

/** An entry's sentence. */
export const entryText = (entry: CatalogEntry): string => entry.text;

/** Whether `entry` was made from another source sentence than `source`: a recorded hash `source` no longer has. */
export function isStale(entry: CatalogEntry, source: string): boolean {
  return entry.source !== undefined && entry.source !== sourceHash(source);
}

/** The key of a code (its code) or of a word (`<ITEM>.<word>`). */
export const codeKey = (code: string): string => code;
export const wordKey = (item: string, word: string): string => `${item}.${word}`;

/**
 * Every code and word an owner declares, by its catalog key: `Map<key, { args, en }>`. `resolved` is the resolved data
 * (`resolveData`), and `extra` more items as `[name, item]` (a tool's own table, data/codes.json); `owner`, when the
 * data names packages, keeps only that package's items; `ownerOf` maps a package to its owner (a domain's `info.x-owner`), the package itself when absent.
 * `domain` makes the keys of that domain's own catalogs instead: its items only, every key `<ITEM>.<word>`.
 * PRE: not both `owner` and `domain`.
 * POST: with `domain`, every key of the read names its item.
 */
export function catalogKeys(
  resolved: ResolvedItems,
  { owner, domain, extra = [], ownerOf }: { owner?: string; domain?: string; extra?: readonly [string, JsonObject][]; ownerOf?: ReadonlyMap<string, string> } = {},
): Map<string, CatalogKey> {
  assert.ok(owner === undefined || domain === undefined, 'catalogKeys: an owner\'s keys or a domain\'s, not both');
  const keys = new Map<string, CatalogKey>();
  const add = (name: string, kind: string, value: Json) => {
    for (const e of Object.values((value ?? {}) as Record<string, Json>)) {
      const key = kind !== 'codes' ? wordKey(name, e.word) : domain === undefined ? codeKey(e.code) : wordKey(name, e.code);
      keys.set(key, { args: e.args ?? [], en: e.text?.en });
    }
  };
  for (const [name, r] of resolved) {
    if (r.kind !== 'codes' && r.kind !== 'words') continue;
    if (domain !== undefined && resolved.packageOf?.get(name) !== domain) continue;
    if (owner !== undefined && resolved.packageOf?.get(name) !== undefined && (ownerOf?.get(resolved.packageOf.get(name)!) ?? resolved.packageOf.get(name)) !== owner) continue;
    add(name, r.kind, r.value);
  }
  if (domain === undefined) for (const [name, item] of extra) add(name, item.kind, item.kind === 'codes' ? item.codes : item.words);
  assert.ok(domain === undefined || [...keys.keys()].every((k) => k.indexOf('.') > 0), 'catalogKeys: a domain\'s key names its item');
  return keys;
}

/**
 * A catalog's problems, `[{ file, item, rule, message }]`: its schema (`catalog-schema`), a key that is no code or word
 * the owner declares (`catalog-key`; a bare code where the key names its item too is told the key), and a placeholder that
 * is not one of that entry's `args` (`catalog-placeholders`).
 * PRE: `rel` names the file.
 * POST: every problem is of that file and says why.
 */
export function catalogProblems(rel: string, catalog: Json, keys: ReadonlyMap<string, CatalogKey>): CatalogProblem[] {
  assert.ok(rel.length > 0, 'catalogProblems: a catalog has a file name');
  const problems: CatalogProblem[] = [];
  const say = (item: string, rule: CatalogProblem['rule'], message: string) => problems.push({ file: rel, item, rule, message });
  const v = validate(catalogSchema(), catalog);
  for (const e of v.errors) say('-', 'catalog-schema', `${e.path || '/'} ${e.message}`);
  if (!v.ok) return problems;
  for (const [key, entry] of Object.entries(catalog.messages as Record<string, CatalogEntry>)) {
    const known = keys.get(key);
    if (known === undefined) {
      const named = [...keys.keys()].filter((k) => k.endsWith(`.${key}`) && textForm('item-name').test(k.slice(0, -key.length - 1)));
      say(key, 'catalog-key', named.length ? `${key} is a word without its item: in a domain's catalog its key is ${named.join(' or ')}` : `${key} is no code or word ${catalog.owner} declares`);
      continue;
    }
    for (const n of placeholderMismatch(entryText(entry), known.args).stray) {
      say(key, 'catalog-placeholders', `${key}: {${n}} is not in its args (${known.args.map((a) => `{${a}}`).join(', ') || 'none'})`);
    }
  }
  assert.ok(problems.every((p) => p.file === rel && p.message.length > 0), 'catalogProblems: every problem says why');
  return problems;
}

/**
 * The catalog of `owner` in `lang`, or `undefined` when none is installed or it does not read: a surface then shows the
 * source sentence. `root` defaults to the share dir; a test or a build names its own.
 */
export function loadCatalog(owner: string, lang: string, root: string = CATALOG_SHARE_DIR): Catalog | undefined {
  let catalog: Json;
  try {
    catalog = JSON.parse(readFileSync(catalogPathOf(owner, lang, root), 'utf8'));
  } catch {
    return undefined;
  }
  return validate(catalogSchema(), catalog).ok && catalog.owner === owner && catalog.lang === lang ? catalog : undefined;
}

/**
 * The sentence a surface shows for `key`: the catalog's, else `source` (the code's or word's `text.en`). An entry made
 * from another source sentence than `source` is stale and skipped; with no `source` to compare, the entry is read.
 */
export function sentenceOf(catalog: Catalog | undefined, key: string, source: string): string;
export function sentenceOf(catalog: Catalog | undefined, key: string, source?: string): string | undefined;
export function sentenceOf(catalog: Catalog | undefined, key: string, source?: string): string | undefined {
  const entry = catalog?.messages?.[key];
  if (entry === undefined || (source !== undefined && isStale(entry, source))) return source;
  return entryText(entry);
}

/** `sentence` with each `{name}` replaced by `args[name]`; a placeholder with no value is left as written. */
export function fill(sentence: string, args: Readonly<Record<string, unknown>> = {}): string {
  return String(sentence).replace(/\{([^{}]*)\}/g, (m: string, n: string) => (Object.hasOwn(args, n) ? String(args[n]) : m));
}
