// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The mark of a word list rendered into a JSON schema (docs/restated-words.md, "A rendered enum"). A schema cannot read
 * a domain, so an `enum` of a domain's words is a render; the mark beside it says of what, in the keyword every JSON
 * Schema validator knows and none acts on:
 *
 *     { "$comment": "words of PARAM_UNITS, group descriptor, and unknown", "enum": ["dBTP", ..., "unknown"] }
 *
 * is the words of the item, in its order; only those of the `x-group` named, when one is; and one more word, when the
 * mark names it. `tools/unit-enum.mjs` writes every marked enum, and the restated-words gate takes an enum for a render
 * only when its words are exactly what the mark gives: a mark is a claim that is checked, never an exemption.
 */
import assert from 'node:assert/strict';
import { TEXT_FORMS } from './text-form.mjs';

/** A parsed domain document, as far as a mark reads it. */
export type WordsDoc = { components?: { schemas?: Record<string, { oneOf?: { const: string; title: string; 'x-group'?: string }[]; 'x-kind'?: string }> } };

/** One marked enum of a schema's text: what its mark says, its words as written, and the span of its list. */
export interface MarkedEnum { mark: string; item: string; group?: string; also?: string; words: unknown[]; start: number; end: number }

const MARK = new RegExp(`^words of (?<item>${TEXT_FORMS['item-name']})(?:, group (?<group>${TEXT_FORMS['word-id']}))?(?:, and (?<also>${TEXT_FORMS['word-id']}))?$`);
const MARKED = /"\$comment":\s*("words of [A-Z](?:[^"\\]|\\.)*")(?:,\s*"enum":\s*(\[[^\]]*\]))?/g;

/**
 * The marked enums of a schema's text, in text order.
 * PRE: `text` is the text of a JSON document.
 * POST: one entry per `$comment` that starts `words of` and a capital (an item's name), its span the enum's list; one that does not read as a mark, or
 * that no `enum` follows, throws, naming it.
 */
export function markedEnums(text: string): MarkedEnum[] {
  assert.ok(typeof text === 'string', 'markedEnums: PRE broken: a text');
  const out = [...text.matchAll(MARKED)].map((m): MarkedEnum => {
    const mark = JSON.parse(m[1]!) as string;
    const said = MARK.exec(mark)?.groups;
    if (said === undefined) throw new Error(`${JSON.stringify(mark)} is no mark of a rendered enum: "words of <ITEM>[, group <word>][, and <word>]"`);
    if (m[2] === undefined) throw new Error(`${JSON.stringify(mark)}: no "enum" follows the mark`);
    const end = m.index! + m[0].length;  // a match of matchAll has its index; older TypeScript libraries type it optional
    return { mark, item: said.item!, ...(said.group === undefined ? {} : { group: said.group }), ...(said.also === undefined ? {} : { also: said.also }), words: JSON.parse(m[2]) as unknown[], start: end - m[2].length, end };
  });
  assert.ok(out.every((e) => text[e.start] === '[' && text[e.end - 1] === ']'), 'markedEnums: POST broken: a span is a list');
  return out;
}

/**
 * The words a mark gives: the item's, in its order, of the group named, then the one more.
 * PRE: `docs` are parsed domain documents.
 * POST: the words, at least one; undefined when no document read holds the item, or no word of it is in the group.
 */
function wordsOfMark(mark: Pick<MarkedEnum, 'item' | 'group' | 'also'>, docs: readonly WordsDoc[]): string[] | undefined {
  assert.ok(Array.isArray(docs), 'wordsOfMark: PRE broken: the documents');
  const item = docs.map((d) => d.components?.schemas?.[mark.item]).find((s) => Array.isArray(s?.oneOf));
  const own = item?.oneOf!.filter((w) => mark.group === undefined || w['x-group'] === mark.group).map((w) => w.const) ?? [];
  if (!own.length) return undefined;
  const out = mark.also === undefined ? own : [...own, mark.also];
  assert.ok(out.every((w) => typeof w === 'string' && w !== ''), 'wordsOfMark: POST broken: a word is a string');
  return out;
}

/** A list of words as the schemas write it: on one line. PRE: none. POST: none: the text is JSON's own. */
const listText = (words: readonly unknown[]): string => `[${words.map((w) => JSON.stringify(w)).join(', ')}]`;

/**
 * The text with every marked enum written from the domains, every other byte as it was.
 * PRE: `text` is a schema's text, `docs` the domain documents its marks name; a mark naming no item of them throws.
 * POST: every marked enum of the text returned holds exactly the words its mark gives.
 */
export function renderMarked(text: string, docs: readonly WordsDoc[]): string {
  assert.ok(typeof text === 'string', 'renderMarked: PRE broken: a text');
  let out = text;
  for (const e of markedEnums(text).reverse()) {
    const words = wordsOfMark(e, docs);
    if (words === undefined) throw new Error(`${JSON.stringify(e.mark)}: no domain document read holds these words`);
    out = `${out.slice(0, e.start)}${listText(words)}${out.slice(e.end)}`;
  }
  assert.ok(markedEnums(out).every((e) => listText(e.words) === listText(wordsOfMark(e, docs)!)), 'renderMarked: POST broken: an enum is not its words');
  return out;
}

/** A marked enum that is not what its mark gives: where its list starts, the item its mark names, and why. */
export interface StaleEnum { start: number; item: string; message: string }

/**
 * A schema's text with its proven renders blanked, for the restated-words gate, and the marked enums that are none.
 * PRE: `text` is the text of a JSON document, `docs` parsed domain documents.
 * POST: `text` keeps its length and its lines; an enum is blanked only when it holds exactly its mark's words.
 */
export function withoutRenders(text: string, docs: readonly WordsDoc[]): { text: string; stale: StaleEnum[] } {
  assert.ok(typeof text === 'string', 'withoutRenders: PRE broken: a text');
  let out = text;
  const stale: StaleEnum[] = [];
  for (const e of markedEnums(text)) {
    const words = wordsOfMark(e, docs);
    if (words === undefined) stale.push({ start: e.start, item: e.item, message: `the mark ${JSON.stringify(e.mark)} names words no domain document read holds` });
    else if (listText(words) !== listText(e.words)) stale.push({ start: e.start, item: e.item, message: `the enum is not what its mark ${JSON.stringify(e.mark)} gives, ${listText(words)}: write it from the domain` });
    else out = `${out.slice(0, e.start)}${text.slice(e.start, e.end).replace(/[^\n]/g, ' ')}${out.slice(e.end)}`;
  }
  assert.ok(out.length === text.length, 'withoutRenders: POST broken: the text keeps its length');
  return { text: out, stale };
}
