// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The DESCRIPTION GRAMMAR of a domain document (W4, owner ruling 2026-12-21; docs/description-grammar.md). A
 * `description` is prose meaning only. The facts a reader decides on are fields:
 *
 * - a unit is `x-unit` (a PARAM_UNITS id), never text: a unit's id or symbol where only a unit can stand (`dBFS`, `Hz`,
 *   `%`, `dB/oct`), a number with a unit (`400 ms`, `6 dB`, `48 kHz`, `3 seconds`), or a quantity stated in a unit
 *   (`in dBFS`, `in milliseconds`, `per beat`) is refused, rule `description-unit`;
 * - a parameter is `x-param`, never text: a phrase that says what a word takes or carries after it (`a parameter after`,
 *   `takes an integer`, `carries the number`, `carries the probe signal word`, `where the kind takes one`) is refused, rule
 *   `description-param`;
 * - another word is named in ONE marked form, `{ITEM.word}` (`{PARAM_UNITS.dBFS}`, `{METER_KINDS.level}`): the item an
 *   item of a domain of the read and the word one of its words (by const or title). Any other brace, and a reference
 *   that names none, is refused, rule `description-ref`. A marked reference is the one place a unit's id may stand in a description.
 *
 * The units are omx-contract's own PARAM_UNITS (their ids, their symbols, and the name each one's English sentence
 * opens with): the one list, so a unit added there is refused in prose at once. Every description of a document is
 * read: an item's, a word's, a range parameter's, a term's and a map row's. The grammar names what it refuses by rule,
 * item and the text that broke it; it never rewrites a description.
 */
import { readFileSync } from 'node:fs';
import type { JsonObject } from './json.mjs';
import { textForm } from './text-form.mjs';

/** One refusal of the grammar: the document, the item, the rule and what broke it. */
export interface GrammarProblem { readonly file: string; readonly item: string; readonly rule: 'description-unit' | 'description-param' | 'description-ref'; readonly message: string }

/** One domain document of a read: its name (the `$id`'s path) and its document. */
export interface GrammarDomain { readonly name: string; readonly rel: string; readonly doc: JsonObject }

interface Unit { readonly id: string; readonly symbol: string; readonly name: string | undefined }

/**
 * The units of omx-contract's own param domain, PARAM_UNITS, each its id, its symbol and the name its sentence opens with.
 * PRE: none (the param domain is this package's own file; an unreadable one throws).
 * POST: one unit per PARAM_UNITS word, at least one.
 */
function paramUnits(): Unit[] {
  const doc = JSON.parse(readFileSync(new URL('../contract.d/param/param.json', import.meta.url), 'utf8')) as JsonObject;
  const words = ((doc.components as JsonObject).schemas as Record<string, JsonObject>).PARAM_UNITS!.oneOf as JsonObject[];
  const units = words.map((w) => {
    // the name a unit's sentence opens with (Milliseconds., Hertz, a frequency.), when that word is the unit's own
    // name; a sentence that opens on an article or a plain word ("A ratio n:1", "No unit", "Audio frames") names none
    const first = String(w['x-text'] ?? '').split(/[\s,.]/)[0]!.toLowerCase();
    const name = /^(a|an|no|audio|the)$/.test(first) || first.length < 3 ? undefined : first;
    return { id: String(w.const), symbol: String(w['x-symbol'] ?? ''), name };
  });
  ensure(units.length > 0, 'paramUnits: PARAM_UNITS holds a unit');
  return units;
}

/**
 * A string as a regular expression's literal.
 * PRE: none.
 * POST: a pattern that matches `s` and only `s`.
 */
const esc = (s: string): string => {
  const out = s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  if (!new RegExp(`^${out}$`).test(s)) throw new Error(`esc: ${JSON.stringify(s)} does not match itself`);
  return out;
};
/**
 * The alternation of some literals, longest first, so a longer unit wins over its prefix (dBFS before dB).
 * PRE: none (an empty string is left out).
 * POST: a `|`-separated pattern of every distinct non-empty literal.
 */
const alternation = (xs: Iterable<string>): string => {
  const list = [...new Set(xs)].filter((x) => x !== '').sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  if (!list.length) throw new Error('alternation: no literal to alternate');
  return list.map(esc).join('|');
};

/** The grammar's patterns, built once from PARAM_UNITS. */
interface Patterns { readonly strong: RegExp; readonly number: RegExp; readonly stated: RegExp; readonly param: RegExp }
let built: Patterns | undefined;
/**
 * The grammar's patterns, built from PARAM_UNITS once and kept.
 * PRE: none.
 * POST: the four patterns, each global (the unit forms) or case-blind and global (the parameter phrase).
 */
function patterns(): Patterns {
  if (built) return built;
  const units = paramUnits();
  const all = alternation(units.flatMap((u) => [u.id, u.symbol, ...(u.name ? [u.name] : [])]).filter((x) => x !== 'none'));
  // a symbol or id only a unit can be: one with a capital, a "%" or a "/" (dB, dBFS, Hz, LUFS, %, dB/oct, ns/sample);
  // a lower-case one (ms, s, min, bar, frames) is an English word as often, and is refused in the two forms below only
  const strong = alternation(units.flatMap((u) => [u.id, u.symbol]).filter((x) => /[A-Z%/]/.test(x)));
  built = {
    // a URI's fragment or a CURIE's local part (units#dBFS, units:db) names a term, never a unit stated in prose
    strong: new RegExp(`(?<![\\w/{.#:])(?:${strong})(?![\\w/}])`, 'g'),
    number: new RegExp(`(?<![\\w.])\\d+(?:[.,]\\d+)?\\s?(?:${all})(?![\\w/])`, 'g'),
    stated: new RegExp(`\\b(?:in|per)\\s(?:${all})(?![\\w/])`, 'g'),
    param: /\bparameter after\b|\b(?:takes|carries) (?:an?|the) (?:[a-z]+ ){0,2}(?:integer|number|word|parameter|status|value)\b|\bwhere the kind takes one\b/gi,
  };
  if (!built.strong.global || !built.number.global || !built.stated.global || !built.param.global) throw new Error('patterns: every pattern is global');
  return built;
}

/**
 * A POST check: throws, naming the condition, when it does not hold.
 * PRE: none.
 * POST: returns only when `holds` is true.
 */
function ensure(holds: boolean, what: string): void {
  if (!holds) throw new Error(`POST broken: ${what}`);
}

/** A marked reference, `{ITEM.word}`. */
const MARKED = textForm('marked-ref');
/** Every brace of a description: closed, or alone. */
const BRACE = /\{[^{}]*\}|[{}]/g;

/**
 * Every description of a document, each with the item it belongs to and where in it.
 * PRE: `doc` is an object (a domain document); one with no components.schemas has no description.
 * POST: one entry per `description` string under the items, a sheet's or a scalar's value and docs left out.
 */
function* descriptions(doc: JsonObject): Generator<{ item: string; at: string; text: string }> {
  if (typeof doc !== 'object' || doc === null) throw new TypeError('descriptions: a domain document is an object');
  const schemas = ((doc.components as JsonObject | undefined)?.schemas ?? {}) as Record<string, JsonObject>;
  for (const [item, s] of Object.entries(schemas)) {
    const walk = function* (o: unknown, at: string): Generator<{ item: string; at: string; text: string }> {
      if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) yield* walk(o[i], `${at}[${i}]`); return; }
      if (typeof o !== 'object' || o === null) return;
      for (const [k, v] of Object.entries(o as JsonObject)) {
        // a sheet's or a scalar's value and docs are data, verbatim: no description lives there
        if (k === 'x-value' || k === 'x-docs' || k === 'x-term') continue;
        if (k === 'description' && typeof v === 'string') yield { item, at: at ? `${at}.description` : 'description', text: v };
        else yield* walk(v, at ? `${at}.${k}` : k);
      }
    };
    for (const d of walk(s, '')) {
      if (typeof d.text !== 'string') throw new Error('descriptions: a description is a string');
      yield d;
    }
  }
}

/**
 * The words of every words item of the read, by item: consts and titles both name a word.
 * PRE: every domain's `doc` is an object.
 * POST: one entry per item of the read; a words item's set holds its consts and titles, a range's its parameter names.
 */
function wordsByItem(domains: readonly GrammarDomain[]): Map<string, Set<string>> {
  if (!domains.every((d) => typeof d.doc === 'object' && d.doc !== null)) throw new TypeError('wordsByItem: a domain document is an object');
  const out = new Map<string, Set<string>>();
  for (const { doc } of domains) {
    for (const [item, s] of Object.entries((((doc.components as JsonObject | undefined)?.schemas ?? {}) as Record<string, JsonObject>))) {
      const set = out.get(item) ?? new Set<string>();
      for (const w of (Array.isArray(s.oneOf) ? s.oneOf : []) as JsonObject[]) { set.add(String(w.const)); set.add(String(w.title)); }
      for (const k of Object.keys((s.properties ?? {}) as JsonObject)) set.add(k);
      out.set(item, set);
    }
  }
  if (out.size < domains.length && domains.some((d) => Object.keys(((d.doc.components as JsonObject | undefined)?.schemas ?? {}) as JsonObject).length)) throw new Error('wordsByItem: every item of the read is known');
  return out;
}

/**
 * The grammar's refusals over the domain documents of a read: every description of every domain, its marked references
 * resolved against every words item of the read and of omx-contract's own param domain.
 * PRE: each domain's `doc` is a domain document readDomain() has read (an object with components.schemas).
 * POST: one problem per broken form in a description, in document order; none when every description is prose meaning.
 */
export function descriptionGrammarProblems(domains: readonly GrammarDomain[]): GrammarProblem[] {
  const p = patterns();
  const own = { name: 'param', rel: 'param/param.json', doc: JSON.parse(readFileSync(new URL('../contract.d/param/param.json', import.meta.url), 'utf8')) as JsonObject };
  const known = wordsByItem([...domains, own]);
  const out: GrammarProblem[] = [];
  for (const { rel, doc } of domains) {
    for (const { item, at, text } of descriptions(doc)) {
      for (const [brace] of text.matchAll(BRACE)) {
        if (!MARKED.test(brace)) { out.push({ file: rel, item, rule: 'description-ref', message: `${at}: ${brace} is no {ITEM.word}, the one brace a description holds` }); continue; }
        const [name, word] = [brace.slice(1, brace.indexOf('.')), brace.slice(brace.indexOf('.') + 1, -1)];
        const words = known.get(name);
        if (words === undefined) out.push({ file: rel, item, rule: 'description-ref', message: `${at}: ${brace} names ${name}, no item of a domain of the read` });
        else if (!words.has(word)) out.push({ file: rel, item, rule: 'description-ref', message: `${at}: ${brace} names ${word}, no word of ${name}` });
      }
      const prose = text.replace(BRACE, (brace) => (MARKED.test(brace) ? ' ' : brace));
      const units = [...new Set([...prose.matchAll(p.number), ...prose.matchAll(p.stated), ...prose.matchAll(p.strong)].map((m) => m[0]))];
      if (units.length) out.push({ file: rel, item, rule: 'description-unit', message: `${at} states a unit in its text (${units.map((u) => JSON.stringify(u)).join(', ')}): a unit is the word's x-unit, and another word is named as {ITEM.word}` });
      const params = [...new Set([...prose.matchAll(p.param)].map((m) => m[0]))];
      if (params.length) out.push({ file: rel, item, rule: 'description-param', message: `${at} states a parameter in its text (${params.map((u) => JSON.stringify(u)).join(', ')}): a parameter is the word's x-param` });
    }
  }
  ensure(out.every((x) => x.file !== '' && x.item !== ''), 'descriptionGrammarProblems: a problem names its document and its item');
  return out;
}

/**
 * The grammar's self-test: a planted violation of each rule must be refused by that rule, and a clean description and a
 * resolved marked reference must pass. Returns the arms that did not behave, empty when the grammar can report.
 * PRE: none.
 * POST: an empty list when each rule refuses its planted text and passes the clean one; else one line per arm.
 */
export function descriptionGrammarSelfTest(): string[] {
  const doc = (description: string): JsonObject => ({ components: { schemas: { DEMO_WORDS: { description: 'Demo words.', oneOf: [{ const: 'a', title: 'a', 'x-code': 0, description }] } } } });
  const run = (d: string) => descriptionGrammarProblems([{ name: 'demo', rel: 'demo/demo.json', doc: doc(d) }]).map((x) => x.rule);
  const arms: [string, string, string[]][] = [
    ['clean prose', 'The largest sample magnitude since the last read.', []],
    ['a resolved reference', 'A level in {PARAM_UNITS.dBFS}, as {DEMO_WORDS.a} reads it.', []],
    ['a unit id', 'A peak in dBFS.', ['description-unit']],
    ['a number with a unit', 'Integrated over 400 ms.', ['description-unit']],
    ['a spelled unit with a number', 'Held for 3 seconds.', ['description-unit']],
    ['a symbol', 'A slope of the tilt, dB/oct.', ['description-unit']],
    ['a parameter phrase', 'The code carries the number, as resp-102.', ['description-param']],
    ['a parameter phrase with words between', 'The code carries the probe signal word.', ['description-param']],
    ['an unknown reference', 'A level in {PARAM_UNITS.dBZ}.', ['description-ref']],
    ['an unknown item', 'See {NO_SUCH_ITEM.x}.', ['description-ref']],
    ['a brace of another form', 'The skin {skin} is unknown.', ['description-ref']],
    ['a brace left open', 'See {DEMO_WORDS.a now.', ['description-ref']],
    ['a URI fragment is a term, not a unit', 'urn:openmixer:unit#dBFS is {PARAM_UNITS.dBFS}.', []],
  ];
  const bad: string[] = [];
  for (const [name, text, want] of arms) {
    const got = run(text);
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${name}: ${JSON.stringify(text)} gave ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  }
  ensure(bad.every((b) => typeof b === 'string'), 'descriptionGrammarSelfTest: one line per arm that did not behave');
  return bad;
}
