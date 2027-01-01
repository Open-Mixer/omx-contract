// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The runs of equal tokens that are no copy of any code, each class with its own check. docs/clone-detect.md
// tells each one's case. A class answers for one match: the same run at two places.
import { isVueFile, KEY, NAME, NUMBER, STRING } from './tokens.mjs';

/**
 * One side of a match: the run of `length` tokens at `start` of a file.
 * @typedef {{ path: string, tokens: string[], start: number, length: number }} Side
 */

/**
 * Hold a side's own bounds.
 * PRE: a run of at least one token, inside its file (anything else is refused by a throw). POST: none: the sum just judged.
 * @param {Side} side
 * @returns {number}
 */
function endOf({ path, tokens, start, length }) {
  const end = start + length;
  if (!(start >= 0 && length > 0 && end <= tokens.length)) throw new RangeError(`a run ${start}+${length} is outside ${path}`);
  return end;
}

/**
 * How many tokens of `head` stand at `at`: all of them, or, where the run ends first, those before `end`; 0 when one differs.
 * PRE: `at` is not after `end` (anything else is refused by a throw). POST: none: the count stops at `head.length`.
 * @param {(string | null)[]} head a null stands for any name
 * @param {string[]} tokens
 * @param {number} at
 * @param {number} end
 * @returns {number}
 */
function standsAt(head, tokens, at, end) {
  if (at > end) throw new RangeError('standsAt: past the run');
  let k = 0;
  for (; k < head.length && at + k < end; k++) {
    if (head[k] === null ? !NAME.test(tokens[at + k]) : head[k] !== tokens[at + k]) return 0;
  }
  return k;
}

const LITERAL_WORDS = new Set([...'true false null undefined as satisfies const export let { } [ ] , : ; ='.split(' '), STRING, NUMBER]);
/** `type Element = (typeof LIST)[number]`: the type of the table above it; `_` stands for a name. A run may stop inside it. */
const ELEMENT_TYPE = 'type _ = ( typeof _ ) [ number ]'.split(' ').map((t) => (t === '_' ? null : t));
/** A table whose type is written out and whose contents are all literal. */
const SET_HEAD = [':', 'ReadonlySet', '<', 'string', '>', '=', 'new', 'Set', '(', '['];
const MAP_HEAD = [':', 'Readonly', '<', 'Record', '<', 'string', ',', 'string', '>', '>', '='];

/**
 * A table of literals: no call, no operator, no name as a value.
 * PRE: none: `endOf` refuses a run outside its file. POST: none: every token was asked.
 * @param {Side} side
 * @returns {boolean}
 */
function isLiteralTable(side) {
  const { tokens, start } = side;
  const end = endOf(side);
  let openSets = 0;
  for (let i = start; i < end; i++) {
    const t = tokens[i];
    const type = standsAt(ELEMENT_TYPE, tokens, i, end);
    if (type > 0) { i += type - 1; continue; }
    if (standsAt(SET_HEAD, tokens, i, end) === SET_HEAD.length) { i += SET_HEAD.length - 1; openSets++; continue; }
    if (standsAt(MAP_HEAD, tokens, i, end) === MAP_HEAD.length) { i += MAP_HEAD.length - 1; continue; }
    if (t === ')' && tokens[i - 1] === ']' && openSets > 0) { openSets--; continue; }
    if (LITERAL_WORDS.has(t)) continue;
    if (t === '-' && tokens[i + 1] === NUMBER) continue;
    if (NAME.test(t) && (tokens[i + 1] === ':' || tokens[i + 1] === '=')) continue; // an entry's key, or the table's own name
    return false;
  }
  return true;
}

const DIRECTIVES = new Set(['include', 'ifndef', 'define', 'endif', 'pragma', 'once']);
const PATH_MARKS = new Set(['<', '>', '/', '.']);

/**
 * Whether the token at `at` lies between the `<` and the `>` of an `#include <…>`: there a `-` is part of a name.
 * PRE: none. POST: none: the walk back stops at the first token that is no part of a path.
 * @param {string[]} tokens
 * @param {number} at
 * @returns {boolean}
 */
function inInclude(tokens, at) {
  let k = at - 1;
  while (k >= 0 && (tokens[k] === '/' || tokens[k] === '.' || tokens[k] === '-' || NAME.test(tokens[k]))) k--;
  return tokens[k] === '<' && tokens[k - 1] === 'include';
}

/**
 * The top of a C file: directives, and the paths and names they carry.
 * PRE: none: `endOf` refuses a run outside its file. POST: none: every token was asked, and one `include` at least was there.
 * @param {Side} side
 * @returns {boolean}
 */
function isIncludeBlock(side) {
  const { tokens, start } = side;
  const end = endOf(side);
  let includes = 0;
  for (let i = start; i < end; i++) {
    const t = tokens[i];
    if (t === 'include') includes++;
    if (t === '#' || t === STRING || PATH_MARKS.has(t) || DIRECTIVES.has(t)) continue;
    const before = tokens[i - 1];
    if (NAME.test(t) && (DIRECTIVES.has(before) || PATH_MARKS.has(before) || (before === '-' && inInclude(tokens, i)))) continue;
    if (t === '-' && inInclude(tokens, i)) continue;
    return false;
  }
  return includes > 0;
}

const ATTRIBUTE_MARKS = new Set([':', '@', '#', '.', '-', '=', '/', STRING]);

/**
 * Can `token` stand in a start tag after its element's name?
 * PRE: none. POST: none: the answer is the token's own.
 * @param {string} token
 * @returns {boolean}
 */
const isAttribute = (token) => ATTRIBUTE_MARKS.has(token) || token.startsWith(KEY) || NAME.test(token);

/**
 * A run inside the start tag of a shared component, or beginning in the plain elements that open straight onto it: two
 * places that use one component give it the same attributes.
 * PRE: none: `endOf` refuses a run outside its file. POST: none: false without a component of `shared`.
 * @param {Side} side
 * @param {ReadonlySet<string>} shared the names of the shared components
 * @returns {boolean}
 */
function isComponentCall(side, shared) {
  const { path, tokens, start } = side;
  const end = endOf(side);
  if (shared.size === 0 || !isVueFile(path)) return false;
  let open = tokens[start] === '>' ? start - 1 : start; // the `>` that closes a tag belongs to that tag
  while (open >= 0 && !(tokens[open] === '<' && /^[A-Za-z]/.test(tokens[open + 1] ?? ''))) {
    if (!isAttribute(tokens[open])) return false;
    open--;
  }
  while (open >= 0) {
    let close = open + 2;
    while (close < tokens.length && tokens[close] !== '>') {
      if (!isAttribute(tokens[close])) return false;
      close++;
    }
    if (close >= tokens.length) return false;
    // the `<` that opens whatever follows is a boundary, not content: a run may take it in
    if (/^[A-Z]/.test(tokens[open + 1])) return shared.has(tokens[open + 1]) && end <= close + (tokens[close + 1] === '<' ? 2 : 1);
    if (tokens[close + 1] !== '<' || !/^[A-Za-z]/.test(tokens[close + 2] ?? '')) return false;
    open = close + 1;
  }
  return false;
}

/**
 * Is the run one function's declarator, up to the `closer` that follows it?
 * PRE: none: `endOf` refuses a run outside its file. POST: none: true only with a parameter list, its parentheses closed.
 * @param {Side} side
 * @param {string} closer
 * @returns {boolean}
 */
function isDeclarator(side, closer) {
  const { tokens, start } = side;
  const end = endOf(side);
  if (tokens[end] !== closer) return false;
  let depth = 0;
  let lists = 0;
  for (let i = start; i < end; i++) {
    const t = tokens[i];
    if (t === ';' || t === '{' || t === '}' || t === '=' || t === '#') return false;
    if (t === '(') { depth++; lists++; } else if (t === ')' && --depth < 0) return false;
  }
  return lists > 0 && depth === 0;
}

/**
 * A C prototype and the definition it announces: `x.h` and `x.c` of one name.
 * PRE: none (`isDeclarator` holds each side). POST: none: the answer is both sides'.
 * @param {Side} a
 * @param {Side} b
 * @returns {boolean}
 */
function isPrototype(a, b) {
  const [h, c] = a.path.endsWith('.h') ? [a, b] : [b, a];
  return h.path.endsWith('.h') && c.path.endsWith('.c') && h.path.slice(0, -2) === c.path.slice(0, -2) && isDeclarator(h, ';') && isDeclarator(c, '{');
}

const REEXPORT = new Set(['export', 'from', ';', '*', '{', '}', ',', STRING]);

/**
 * The part of a run whose tokens `is` accepts.
 * PRE: none: `endOf` refuses a run outside its file. POST: from 0 to 1 (a throw otherwise).
 * @param {Side} side
 * @param {(token: string) => boolean} is
 * @returns {number}
 */
function share(side, is) {
  const end = endOf(side);
  let n = 0;
  for (let i = side.start; i < end; i++) if (is(side.tokens[i])) n++;
  if (n > side.length) throw new Error('share: more than the run');
  return n / side.length;
}

/**
 * Is the run one row of a table, which stands three times or more in its own file?
 * PRE: none: `endOf` refuses a run outside its file. POST: none: every place was compared.
 * @param {Side} side
 * @returns {boolean}
 */
function isTableRow(side) {
  const { tokens, start, length } = side;
  endOf(side);
  let seen = 0;
  for (let i = 0; i + length <= tokens.length && seen < 3; i++) {
    let k = 0;
    while (k < length && tokens[i + k] === tokens[start + k]) k++;
    if (k === length) seen++;
  }
  return seen >= 3;
}

/** @type {WeakMap<string[], [number, number][]>} */
const debtTables = new WeakMap();

/**
 * The declarations `const NAME: DebtEntry[] = […]` of a file, each from its `const` to its end.
 * PRE: none. POST: every range has its beginning before its end.
 * @param {string[]} tokens
 * @returns {[number, number][]}
 */
function debtTablesOf(tokens) {
  const known = debtTables.get(tokens);
  if (known) return known;
  /** @type {[number, number][]} */
  const ranges = [];
  for (let i = tokens.indexOf('const'); i >= 0; i = tokens.indexOf('const', i + 1)) {
    let open = tokens[i + 3] === 'readonly' ? i + 4 : i + 3;
    if (standsAt([null, ':'], tokens, Math.min(i + 1, tokens.length), tokens.length) !== 2) continue;
    if (standsAt(['DebtEntry', '[', ']', '=', '['], tokens, Math.min(open, tokens.length), tokens.length) !== 5) continue;
    open += 4;
    let depth = 0;
    let k = open;
    for (; k < tokens.length; k++) {
      if (tokens[k] === '[' || tokens[k] === '{' || tokens[k] === '(') depth++;
      else if ((tokens[k] === ']' || tokens[k] === '}' || tokens[k] === ')') && --depth === 0) break;
    }
    if (k < tokens.length) ranges.push([i, tokens[k + 1] === ';' ? k + 2 : k + 1]);
  }
  if (ranges.some(([from, to]) => from >= to)) throw new Error('debtTablesOf: an empty table');
  debtTables.set(tokens, ranges);
  return ranges;
}

/**
 * Is the run part of a table of recorded debts?
 * PRE: none: `endOf` refuses a run outside its file. POST: none: the ranges are `debtTablesOf`'s.
 * @param {Side} side
 * @returns {boolean}
 */
function isDebtTable(side) {
  const end = endOf(side);
  return debtTablesOf(side.tokens).some(([from, to]) => from <= side.start && end <= to);
}

/**
 * The class of a match that is no copy of code, or null for a clone.
 * PRE: both sides hold runs of one length (anything else is refused by a throw). POST: none: null, or one of the names below.
 * @param {Side} a
 * @param {Side} b
 * @param {ReadonlySet<string>} shared the names of the shared components
 * @returns {string | null}
 */
export function artifactOf(a, b, shared) {
  if (a.length !== b.length) throw new RangeError('artifactOf: a match is one run at two places');
  if (isLiteralTable(a) && isLiteralTable(b)) return 'literal-declaration';
  if (isIncludeBlock(a) && isIncludeBlock(b)) return 'c-preprocessor-preamble';
  if (isComponentCall(a, shared) && isComponentCall(b, shared)) return 'atom-call';
  if (isPrototype(a, b)) return 'prototype-echo';
  if (share(a, (t) => t === STRING || t === NUMBER) >= 0.5) return 'literal-heavy-enum-map';
  if ([a, b].every((s) => /(^|\/)index\.ts$/.test(s.path)) && share(a, (t) => REEXPORT.has(t)) >= 0.85) return 'barrel-reexport-list';
  if (a.path === b.path && isTableRow(a)) return 'declarative-table-adjacent-rows';
  if (isDebtTable(a) || isDebtTable(b)) return 'typed-debt-table';
  return null;
}
