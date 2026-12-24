// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * A sentence's `{name}` placeholders: what a code's or a word's source sentence and each catalog entry are held to
 * against the code's `args` (docs/data-layout.md). Its own module so the catalog reader carries no validator.
 */
import assert from 'node:assert/strict';

/** The names of `sentence`'s `{name}` placeholders. */
export function placeholdersOf(sentence: unknown): Set<string> {
  return new Set([...String(sentence ?? '').matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] as string));
}

/** How a sentence's placeholders differ from what it is held to: names it has and may not, names it lost. */
export interface PlaceholderMismatch {
  readonly stray: readonly string[];
  readonly lost: readonly string[];
}

/**
 * The one placeholder rule (omx-contract#66): `text`'s placeholders against the key's `args` and, when given, its source
 * sentence `source`. A name is stray when it is not one of `args`, or not in `source`; a name of `source` that `text`
 * lacks is lost. Without `source` only the args hold (`catalog-placeholders`); a lost placeholder renders raw the same.
 * PRE: `args` are bare names (no braces), as a code's `args` and `placeholdersOf` give them.
 * POST: both lists empty exactly when `text` may stand for the key; every stray name is one of `text`'s, no lost one is.
 */
export function placeholderMismatch(text: string, args: readonly string[], source?: string): PlaceholderMismatch {
  assert.ok(args.every((a) => typeof a === 'string' && !/[{}]/.test(a)), 'placeholderMismatch: args are bare names');
  const got = placeholdersOf(text);
  const need = source === undefined ? undefined : placeholdersOf(source);
  const out = {
    stray: [...got].filter((n) => !args.includes(n) || (need !== undefined && !need.has(n))),
    lost: need === undefined ? [] : [...need].filter((n) => !got.has(n)),
  };
  assert.ok(out.stray.every((n) => got.has(n)) && out.lost.every((n) => !got.has(n)), 'placeholderMismatch: stray names are the text\'s, lost ones are not');
  return out;
}

/**
 * A mismatch said in one line (`placeholders not in the source: {a}; lost: {b}`), or `undefined` when there is none.
 * PRE: `stray` and `lost` are lists of names, as `placeholderMismatch` gives them.
 * POST: `undefined` exactly when both lists are empty; otherwise the line names every stray and lost name in braces.
 */
export function mismatchText({ stray, lost }: PlaceholderMismatch): string | undefined {
  assert.ok(Array.isArray(stray) && Array.isArray(lost), 'mismatchText: two lists of names');
  if (!stray.length && !lost.length) return undefined;
  const list = (xs: readonly string[]) => xs.map((x) => `{${x}}`).join(', ');
  const line = `placeholders ${[stray.length ? `not in the source: ${list(stray)}` : '', lost.length ? `lost: ${list(lost)}` : ''].filter(Boolean).join('; ')}`;
  assert.ok([...stray, ...lost].every((n) => line.includes(`{${n}}`)), 'mismatchText: the line names every name');
  return line;
}
