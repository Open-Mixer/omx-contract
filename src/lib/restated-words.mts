// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The restated-words gate (docs/restated-words.md): a closed word list a domain declares is written ONCE, in its
 * domain; a consumer reads the render or the installed document. This finds the two ways a consumer writes it again:
 *
 *  - `restated-list`: one bracketed group (`[...]`, `{...}`, `(...)`, at any depth) whose own members hold two or more
 *    distinct words of one item, each written as the word or as its title (`gainReduction`): a copy of the list, or of
 *    a part of it, as an array, a set, a tuple, an enum or a map keyed by the words, in code or data. A member is a
 *    string literal directly inside the group that is a list element (after `[`, `(`, `{` or `,`), or a key (before
 *    `:`) of a group whose every key is a word of that item: a map keyed by the words, in code. A record whose fields
 *    merely include two words (`{ name: ..., unit: ..., min: ... }`) is no map of the words, and neither is any object
 *    of a JSON document: its keys are the fields its schema validates;
 *  - `respelt-word`: a string literal, or a bare key of an object literal, that spells a hyphenated word with
 *    underscores (`gain_reduction`, `true_peak`): the word under another name, unless an item guarded declares that
 *    spelling as its own word (`x86_64`, a package arch beside the host class `x86-64`). Its lowerCamel title (`gainReduction`) is not a respelling: the title is
 *    the word's key, the name a render gives it, and code names fields and macros by it.
 *
 * A word written alone as a value (`"kind": "gain-reduction"` in a descriptor) is no finding: that is a use of the
 * word, which the schema the domain renders validates. A declaration (a domain document) and a render (a file that
 * says it is generated) are never read: they are where the words are written once, and what is made from it. An `enum` a
 * JSON schema marks as a render (word-marks.mts) is held to its mark: the words the mark gives are a render, any other
 * list is a `stale-render`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isGenerated } from './render-banner.mjs';
import { withoutRenders } from './word-marks.mjs';
import type { WordsDoc } from './word-marks.mjs';

/** One word of an item: the word as written and its lowerCamel title. */
export interface ItemWord { word: string; title: string }

/** One item to guard: its name and its words in order. */
export interface WordItem { item: string; words: readonly ItemWord[] }

/** One finding: the file, its 1-based line, the rule, the item and the message. */
export interface RestatedFinding { file: string; line: number; rule: 'restated-list' | 'respelt-word' | 'stale-render'; item: string; message: string }

/** The x-kinds of a words item (domain.mts WORDS_KINDS): a codes item (the default), a words item, a set and verbs. */
export const WORD_KINDS: readonly string[] = ['codes', 'words', 'set', 'verbs'];

/**
 * The items named, read from the domain documents given.
 * PRE: `docs` are parsed domain documents (`components.schemas`); every name of `names` is a words item of one of
 * them (a name none holds throws, naming it).
 * POST: returns one `WordItem` per name, in the order named, each word `{ word: const, title }` in x-code order.
 */
export function wordItems(docs: readonly WordsDoc[], names: readonly string[]): WordItem[] {
  if (!Array.isArray(docs) || !Array.isArray(names)) throw new Error('restated-words: wordItems takes the documents and the names');
  const out = names.map((item) => {
    const found = docs.map((d) => d.components?.schemas?.[item]).find((s) => Array.isArray(s?.oneOf));
    if (!found) throw new Error(`restated-words: no domain document read holds the words item ${item}`);
    return { item, words: found.oneOf!.map((w) => ({ word: w.const, title: w.title })) };
  });
  assert.ok(out.length === names.length && out.every((it, i) => it.item === names[i]), 'wordItems: one item per name, in the order named');
  return out;
}

/**
 * Every words item of the documents given: each item whose x-kind is a words kind (codes, words, set, verbs; absent is
 * codes), the format items (terms, maps) left out, as they name another format's words.
 * PRE: `docs` are parsed domain documents.
 * POST: returns one `WordItem` per item name, the first document holding a name winning, in document then item order;
 * every item returned has at least one word, each a string.
 */
export function allWordItems(docs: readonly WordsDoc[]): WordItem[] {
  if (!Array.isArray(docs)) throw new Error('restated-words: allWordItems takes the documents');
  const seen = new Set<string>();
  const out: WordItem[] = [];
  for (const d of docs) for (const [item, s] of Object.entries(d.components?.schemas ?? {}) as [string, { oneOf?: { const: string; title: string }[]; 'x-kind'?: string }][]) {
    if (seen.has(item) || !Array.isArray(s?.oneOf) || !WORD_KINDS.includes(s['x-kind'] ?? 'codes')) continue;
    const words = s.oneOf.filter((w) => typeof w?.const === 'string').map((w) => ({ word: w.const, title: typeof w.title === 'string' ? w.title : w.const }));
    if (!words.length) continue;
    seen.add(item);
    out.push({ item, words });
  }
  assert.ok(out.every((it) => it.words.length > 0 && it.words.every((w) => typeof w.word === 'string')) && new Set(out.map((i) => i.item)).size === out.length, 'allWordItems: each item once, with its words');
  return out;
}

/**
 * The other spellings of an item's words, each mapped to the word it respells.
 * PRE: `it` is a WordItem (its words may be empty).
 * POST: returns a Map from each underscore spelling of a hyphenated word (that is not itself a word) to the word; a word
 * with no hyphen gives none.
 */
export function respellings(it: WordItem): Map<string, string> {
  if (!Array.isArray(it?.words)) throw new Error('respellings: no words');
  const own = new Set(it.words.map((w) => w.word));
  const out = new Map<string, string>();
  for (const { word } of it.words) {
    const snake = word.replace(/-/g, '_');
    if (snake !== word && !own.has(snake)) out.set(snake, word);
  }
  assert.ok([...out].every(([k, w]) => !own.has(k) && own.has(w)), 'respellings: each respelling is no word, and maps to a word');
  return out;
}

/**
 * Whether a file is where the words are declared or made from their declaration, and so is never read for them: a
 * domain document (JSON with an `$id` and `components`), a record a program wrote (JSON whose `schema` names its writer's
 * record format, `<writer>.<record>/<major>`: its words are values the writer took from the domain), the ownership gate's
 * record (`ownership/words.json`, which `check-ownership.mjs --update` writes from the tree), the JSON render of a contract
 * (`items`, each with its `kind` and `rel`), a `*.generated.*` file, or a text with a render's banner (render-banner.mts).
 * PRE: `file` is a path, `text` its text.
 * POST: returns true for a declaration or a render, false for any other file; nothing is written.
 */
export function isDeclarationOrRender(file: string, text: string): boolean {
  if (typeof file !== 'string' || typeof text !== 'string') throw new Error('isDeclarationOrRender: a file and its text');
  if (/\.generated\./.test(file)) return true;
  // the ownership gate's record (tools/check-ownership.mjs --update writes it from the tree): each item's word set, made
  // from the declaration, which every words item a domain adds must carry
  if (file === 'ownership/words.json' || file.endsWith('/ownership/words.json')) return true;
  if (file.endsWith('.json')) {
    let d: unknown;
    try { d = JSON.parse(text); } catch { d = undefined; }
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      const o = d as Record<string, unknown>;
      if (typeof o.$id === 'string' && o.components && typeof o.components === 'object') return true;
      // a record a program wrote names its writer's record format (`plugin-qualify.qualification-record/1`)
      if (typeof o.schema === 'string' && /^[\w-]+\.[\w-]+\/\d+$/.test(o.schema)) return true;
      const items = o.items as Record<string, { kind?: unknown; rel?: unknown }> | undefined;
      if (items && typeof items === 'object' && !Array.isArray(items)) {
        const all = Object.values(items);
        if (all.length && all.every((v) => v && typeof v === 'object' && typeof v.kind === 'string' && typeof v.rel === 'string')) return true;
      }
    }
  }
  return isGenerated(text);
}

/**
 * A string literal of a source text: its value and its offset. Single and double quotes, no escapes decoded; a back
 * quote is a comment's code span far more often than a template, and is not read.
 */
const LITERAL = /(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g;
const IDENT_START = /[A-Za-z_$]/;
const IDENT = /[\w$]/;

/** The words of one item found in one bracketed group: the item, those words in its order, and the line of the first. */
interface FoundList { item: string; words: readonly string[]; line: number }

/**
 * The lists found in one group, each named once: a list whose words are all words found of another item is told with
 * that item's, never as a restatement of its own, so a domain that takes some of the words up later adds none.
 * PRE: `lists` are the lists of one group, in the order of the items given, each of two words or more.
 * POST: every list given is in the answer exactly once, as a `list` or in the `also` of one that holds all its words;
 * of two lists of the same words the first is the `list`; no `list` answered holds only words of another one, so lists
 * that share some words and each have one of their own are both a `list`.
 */
function underOneItem(lists: readonly FoundList[]): { list: FoundList; also: FoundList[] }[] {
  assert.ok(lists.every((l) => l.words.length >= 2), 'underOneItem: PRE broken: a list of fewer than two words');
  const sets = lists.map((l) => new Set(l.words));
  const within = (a: number, b: number) => a !== b && lists[a]!.words.every((w) => sets[b]!.has(w)) && (sets[a]!.size < sets[b]!.size || b < a);
  const tops = lists.flatMap((list, i) => lists.some((_, j) => within(i, j)) ? [] : [{ i, list, also: [] as FoundList[] }]);
  lists.forEach((l, i) => tops.find((t) => within(i, t.i))?.also.push(l));
  assert.ok(tops.reduce((n, t) => n + 1 + t.also.length, 0) === lists.length, 'underOneItem: POST broken: a list found is not named exactly once');
  return tops.map(({ list, also }) => ({ list, also }));
}

/**
 * The findings of one text against the items.
 * PRE: `text` is a file's text, `file` the name findings carry; `items` WordItems.
 * POST: returns every `restated-list` (once per group and item, at the line of that item's first member in the group)
 * and every `respelt-word` (once per literal), in text order; a list of an item that is a part of another item's, or the
 * same words, is named in that finding (underOneItem); a text with neither returns []. The text is walked once, whatever
 * the number of items.
 */
export function restatedFindings(file: string, text: string, items: readonly WordItem[]): RestatedFinding[] {
  if (typeof text !== 'string') throw new Error(`restated-words: ${file}: no text`);
  if (!Array.isArray(items)) throw new Error('restated-words: no items');
  // a JSON document's keys are its schema's fields, which the schema validates: in data only a list is a copy
  const isJson = file.endsWith('.json');
  const nl: number[] = [];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) nl.push(i);
  const lineAt = (at: number) => { let lo = 0, hi = nl.length; while (lo < hi) { const m = (lo + hi) >> 1; if (nl[m]! < at) lo = m + 1; else hi = m; } return lo + 1; };
  // every word and title, to the items holding it (as [item index, word]); every respelling, the same
  const owners = new Map<string, [number, string][]>();
  const respelt = new Map<string, [number, string][]>();
  const push = (m: Map<string, [number, string][]>, k: string, v: [number, string]) => { const l = m.get(k); if (!l) m.set(k, [v]); else if (!l.some(([i, w]) => i === v[0] && w === v[1])) l.push(v); };
  items.forEach((it, i) => {
    for (const w of it.words) { push(owners, w.word, [i, w.word]); push(owners, w.title, [i, w.word]); }
    for (const [snake, w] of respellings(it)) push(respelt, snake, [i, w]);
  });
  // an underscore spelling another item declares as its own word (`x86_64`, a package arch) is that word, no respelling
  for (const k of [...respelt.keys()]) if (owners.has(k)) respelt.delete(k);
  const lits: { value: string; at: number }[] = [];
  for (const m of text.matchAll(LITERAL)) lits.push({ value: m[2]!, at: m.index! });
  const litAt = new Map(lits.map((l) => [l.at, l]));
  const out: RestatedFinding[] = [];
  for (const l of lits) for (const [i, w] of respelt.get(l.value) ?? [])
    out.push({ file, line: lineAt(l.at), rule: 'respelt-word', item: items[i]!.item, message: `${JSON.stringify(l.value)} spells ${items[i]!.item}'s ${w} another way: write the word, read from the domain` });
  // a bare key of an object literal (an underscore spelling before a colon): the same respelling, unquoted
  if (respelt.size) {
    let li = 0;
    for (const m of text.matchAll(/(?<![\w.$'"])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\s*:(?!:)/g)) {
      const hits = respelt.get(m[1]!);
      if (!hits) continue;
      while (li < lits.length && lits[li]!.at + lits[li]!.value.length + 2 <= m.index!) li++;
      if (li < lits.length && m.index! > lits[li]!.at) continue; // inside a string it is no key
      for (const [i, w] of hits) out.push({ file, line: lineAt(m.index!), rule: 'respelt-word', item: items[i]!.item, message: `${m[1]} (a key) spells ${items[i]!.item}'s ${w} another way: write the word, read from the domain` });
    }
  }
  // the previous character that is not white space, before offset i; the next one from offset i
  const prevChar = (i: number) => { let j = i - 1; while (j >= 0 && /\s/.test(text[j]!)) j--; return j >= 0 ? { c: text[j]!, at: j } : { c: '', at: -1 }; };
  const nextAt = (i: number) => { let j = i; while (j < text.length && /\s/.test(text[j]!)) j++; return j; };
  // a key is followed by `:`, never by `::` (a C++ or TS scope)
  const isKeyEnd = (i: number) => { const j = nextAt(i); return text[j] === ':' && text[j + 1] !== ':'; };
  type Lit = { value: string; at: number };
  type Group = { elems: Lit[]; keys: Lit[]; bareKeys: number };
  const stack: Group[] = [];
  const close = (g: Group) => {
    // a key counts for an item only when every key of the group is one of its words: then the group is a map of them
    let keyItems: Set<number> | undefined;
    if (!isJson && g.keys.length && g.bareKeys === 0) {
      for (const k of g.keys) {
        const of = new Set((owners.get(k.value) ?? []).map(([i]) => i));
        keyItems = keyItems === undefined ? of : new Set([...keyItems].filter((i) => of.has(i)));
        if (!keyItems.size) break;
      }
    }
    const per = new Map<number, { words: Set<string>; at: number }>();
    const take = (l: Lit, only?: Set<number>) => {
      for (const [i, w] of owners.get(l.value) ?? []) {
        if (only && !only.has(i)) continue;
        const p = per.get(i);
        if (!p) per.set(i, { words: new Set([w]), at: l.at }); else { p.words.add(w); if (l.at < p.at) p.at = l.at; }
      }
    };
    for (const l of g.elems) take(l);
    if (keyItems?.size) for (const k of g.keys) take(k, keyItems);
    const lists = [...per].sort((a, b) => a[0] - b[0]).filter(([, p]) => p.words.size >= 2)
      .map(([i, p]): FoundList => ({ item: items[i]!.item, words: items[i]!.words.map((w) => w.word).filter((w) => p.words.has(w)), line: lineAt(p.at) }));
    for (const { list, also } of underOneItem(lists)) {
      const rest = also.map((a) => `${a.words.length} words of ${a.item} (${a.words.join(', ')}; line ${a.line})`).join(', ');
      out.push({ file, line: list.line, rule: 'restated-list', item: list.item, message: `${list.words.length} words of ${list.item} written again (${list.words.join(', ')}): read the list from the domain${rest && `; the same list holds ${rest}`}` });
    }
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'") {
      const lit = litAt.get(i);
      if (!lit) continue;
      const end = i + lit.value.length + 2;
      if (stack.length) {
        const p = prevChar(i);
        const isCase = p.at >= 3 && /\bcase$/.test(text.slice(Math.max(0, p.at - 5), p.at + 1));
        const g = stack[stack.length - 1]!;
        if (!isCase && isKeyEnd(end)) g.keys.push(lit);
        else if (!isCase && owners.has(lit.value) && (p.c === '[' || p.c === '(' || p.c === '{' || p.c === ',')) g.elems.push(lit);
      }
      i = end - 1;
      continue;
    }
    if (IDENT_START.test(c) && (i === 0 || !IDENT.test(text[i - 1]!))) {
      let j = i + 1;
      while (j < text.length && IDENT.test(text[j]!)) j++;
      if (stack.length) {
        const p = prevChar(i);
        if ((p.c === '{' || p.c === ',') && isKeyEnd(j)) stack[stack.length - 1]!.bareKeys++;
      }
      i = j - 1;
      continue;
    }
    if (c === '[' || c === '{' || c === '(') stack.push({ elems: [], keys: [], bareKeys: 0 });
    else if ((c === ']' || c === '}' || c === ')') && stack.length) close(stack.pop()!);
  }
  // a list two items both hold (gain-reduction) is one finding, under the first item given
  const once = new Set<string>();
  const found = out.sort((a, b) => a.line - b.line).filter((f) => { const k = `${f.line}\u0000${f.rule}\u0000${f.rule === 'restated-list' ? (/\(([^)]*)\)/.exec(f.message)?.[1] ?? '').split(', ').sort().join(',') : f.message.replace(/ spells \S+'s/, '')}`; if (once.has(k)) return false; once.add(k); return true; });
  assert.ok(found.every((f, i) => f.file === file && (i === 0 || found[i - 1]!.line <= f.line)), 'restatedFindings: the findings of this file, in text order');
  return found;
}

/**
 * The findings of one file's text: a JSON text's marked enums are held to their marks first (word-marks.mts), a proven
 * render is not read for the words, and one that is not what its mark gives is a `stale-render`.
 * PRE: `text` is the text of `file`, `docs` the domain documents a mark may name.
 * POST: returns the findings in text order; a mark in a file that is no JSON is no mark.
 */
function findingsOf(file: string, text: string, items: readonly WordItem[], docs: readonly WordsDoc[]): RestatedFinding[] {
  assert.ok(typeof text === 'string', `findingsOf: PRE broken: ${file}: no text`);
  if (!file.endsWith('.json')) return restatedFindings(file, text, items);
  let read: ReturnType<typeof withoutRenders>;
  try { read = withoutRenders(text, docs); } catch (e) { throw new Error(`restated-words: ${file}: ${(e as Error).message}`, { cause: e }); }
  const stale = read.stale.map((s): RestatedFinding => ({ file, line: text.slice(0, s.start).split('\n').length, rule: 'stale-render', item: s.item, message: s.message }));
  const out = [...stale, ...restatedFindings(file, read.text, items)].sort((a, b) => a.line - b.line);
  assert.ok(out.length >= stale.length, 'findingsOf: POST broken: a stale render is a finding');
  return out;
}

/**
 * The findings of files, read from disk; a declaration or a render (isDeclarationOrRender) is skipped.
 * PRE: every path of `files` is a readable file (an unreadable one throws); `docs` are the domain documents the marks of
 * rendered enums name.
 * POST: returns the findings of every file, in the order given; the files are not written.
 */
export function restatedFindingsOf(files: readonly string[], items: readonly WordItem[], nameOf: (f: string) => string = (f) => f, docs: readonly WordsDoc[] = []): RestatedFinding[] {
  if (!Array.isArray(files)) throw new Error('restated-words: no file list');
  const found = files.flatMap((f) => {
    const text = readFileSync(f, 'utf8');
    return isDeclarationOrRender(nameOf(f), text) ? [] : findingsOf(nameOf(f), text, items, docs);
  });
  const names = new Set(files.map(nameOf));
  assert.ok(found.every((f) => names.has(f.file)), 'restatedFindingsOf: every finding is of a file given');
  return found;
}
