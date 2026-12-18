// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The restated-words gate (docs/restated-words.md): a closed word list a domain declares is written ONCE, in its
 * domain; a consumer reads the render or the installed document. This finds the two ways a consumer writes it again:
 *
 *  - `restated-list`: one bracketed group (`[...]`, `{...}`, `(...)`, at any depth) whose own members (string literals
 *    directly inside it that are list elements or keys) hold two or more distinct words of one item, each written as
 *    the word or as its title (`gainReduction`): a copy of the list,
 *    or of a part of it, as an array, a set, a tuple, an enum or a map keyed by the words, in code or data;
 *  - `respelt-word`: a string literal, or a bare key of an object literal, that spells a hyphenated word with
 *    underscores (`gain_reduction`, `true_peak`): the word under another name. Its lowerCamel title (`gainReduction`) is not a respelling: the title is
 *    the word's key, the name a render gives it, and code names fields and macros by it.
 *
 * A word written alone as a value (`"kind": "gain-reduction"` in a descriptor) is no finding: that is a use of the
 * word, which the schema the domain renders validates.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** One word of an item: the word as written and its lowerCamel title. */
export interface ItemWord { word: string; title: string }

/** One item to guard: its name and its words in order. */
export interface WordItem { item: string; words: readonly ItemWord[] }

/** One finding: the file, its 1-based line, the rule, the item and the message. */
export interface RestatedFinding { file: string; line: number; rule: 'restated-list' | 'respelt-word'; item: string; message: string }

/**
 * The items named, read from the domain documents given.
 * PRE: `docs` are parsed domain documents (`components.schemas`); every name of `names` is a words item of one of
 * them (a name none holds throws, naming it).
 * POST: returns one `WordItem` per name, in the order named, each word `{ word: const, title }` in x-code order.
 */
export function wordItems(docs: readonly { components?: { schemas?: Record<string, { oneOf?: { const: string; title: string }[] }> } }[], names: readonly string[]): WordItem[] {
  const out = names.map((item) => {
    const found = docs.map((d) => d.components?.schemas?.[item]).find((s) => Array.isArray(s?.oneOf));
    if (!found) throw new Error(`restated-words: no domain document read holds the words item ${item}`);
    return { item, words: found.oneOf!.map((w) => ({ word: w.const, title: w.title })) };
  });
  assert.ok(out.length === names.length && out.every((it, i) => it.item === names[i]), 'wordItems: one item per name, in the order named');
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
 * A string literal of a source text: its value and its offset. Single and double quotes, no escapes decoded; a back
 * quote is a comment's code span far more often than a template, and is not read.
 */
const LITERAL = /(["'])((?:\\.|(?!\1)[^\\\n])*)\1/g;

/**
 * The findings of one text against the items.
 * PRE: `text` is a file's text, `file` the name findings carry; `items` WordItems.
 * POST: returns every `restated-list` (once per group and item, at the group's first member's line) and every
 * `respelt-word` (once per literal), in text order; a text with neither returns [].
 */
export function restatedFindings(file: string, text: string, items: readonly WordItem[]): RestatedFinding[] {
  if (typeof text !== 'string') throw new Error(`restated-words: ${file}: no text`);
  const lineAt = (i: number) => text.slice(0, i).split('\n').length;
  const lits: { value: string; at: number }[] = [];
  for (const m of text.matchAll(LITERAL)) lits.push({ value: m[2]!, at: m.index! });
  const litAt = new Map(lits.map((l) => [l.at, l]));
  const out: RestatedFinding[] = [];
  for (const it of items) {
    // a member is a word, or a word's title (an id list spelt by the keys: ['level', 'gainReduction']), counted as its word
    const wordOf = new Map<string, string>([...it.words.map((w) => [w.title, w.word] as [string, string]), ...it.words.map((w) => [w.word, w.word] as [string, string])]);
    const other = respellings(it);
    for (const l of lits) {
      const w = other.get(l.value);
      if (w !== undefined) out.push({ file, line: lineAt(l.at), rule: 'respelt-word', item: it.item, message: `${JSON.stringify(l.value)} spells ${it.item}'s ${w} another way: write the word, read from the domain` });
    }
    // and a bare key of an object literal (`{ gain_reduction: ... }`): the same respelling, unquoted
    for (const m of text.matchAll(/(?<![\w.$'"])([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\s*:(?!:)/g)) {
      const w = other.get(m[1]!);
      if (w !== undefined && !lits.some((l) => m.index! > l.at && m.index! < l.at + l.value.length + 2)) out.push({ file, line: lineAt(m.index!), rule: 'respelt-word', item: it.item, message: `${m[1]} (a key) spells ${it.item}'s ${w} another way: write the word, read from the domain` });
    }
    // every bracketed group: its OWN members (literals directly inside it, not in a nested group) that are list
    // elements (after `[`, `(`, `{` or `,`) or keys (before `:`); a value after `:` or `=` is a use, never a member
    const stack: { at: number; members: { value: string; at: number }[] }[] = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"' || c === "'") {
        const lit = litAt.get(i);
        if (!lit) continue;
        const end = i + lit.value.length + 2;
        const before = text.slice(0, i).trimEnd();
        const prev = before.slice(-1);
        const next = text.slice(end).trimStart()[0];
        const isCase = /\bcase$/.test(before);
        if (stack.length && wordOf.has(lit.value) && !isCase && (next === ':' || prev === '[' || prev === '(' || prev === '{' || prev === ',')) stack[stack.length - 1]!.members.push(lit);
        i = end - 1;
        continue;
      }
      if (c === '[' || c === '{' || c === '(') stack.push({ at: i, members: [] });
      else if ((c === ']' || c === '}' || c === ')') && stack.length) {
        const g = stack.pop()!;
        const distinct = [...new Set(g.members.map((l) => wordOf.get(l.value)!))];
        if (distinct.length >= 2) out.push({ file, line: lineAt(g.members[0]!.at), rule: 'restated-list', item: it.item, message: `${distinct.length} words of ${it.item} written again (${distinct.join(', ')}): read the list from the domain` });
      }
    }
  }
  // a literal both items hold (gain-reduction) is one finding, under the first item named
  const once = new Set<string>();
  const found = out.sort((a, b) => a.line - b.line).filter((f) => { const k = `${f.line}\u0000${f.rule}\u0000${f.message.replace(/ of \S+ written| spells \S+'s/, '')}`; if (once.has(k)) return false; once.add(k); return true; });
  assert.ok(found.every((f, i) => f.file === file && (i === 0 || found[i - 1]!.line <= f.line)), 'restatedFindings: the findings of this file, in text order');
  return found;
}

/**
 * The findings of files, read from disk.
 * PRE: every path of `files` is a readable file (an unreadable one throws).
 * POST: returns the findings of every file, in the order given; the files are not written.
 */
export function restatedFindingsOf(files: readonly string[], items: readonly WordItem[], nameOf: (f: string) => string = (f) => f): RestatedFinding[] {
  if (!Array.isArray(files)) throw new Error('restated-words: no file list');
  const found = files.flatMap((f) => restatedFindings(nameOf(f), readFileSync(f, 'utf8'), items));
  const names = new Set(files.map(nameOf));
  assert.ok(found.every((f) => names.has(f.file)), 'restatedFindingsOf: every finding is of a file given');
  return found;
}
