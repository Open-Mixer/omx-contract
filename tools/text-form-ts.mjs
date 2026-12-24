#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// text-form-ts.mjs — src/lib/text-form.mts, the patterns of grammar/contract.abnf, written from it so the two never
// differ (docs/grammar.md). Each production becomes one regular expression in the part of the syntax ECMAScript and
// POSIX extended expressions share, so a schema, a module and a shell script hold the same text.
//   text-form-ts.mjs          write it
//   text-form-ts.mjs --check  exit 1 when the file is not what the grammar gives
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../lib/entry.mjs';

/** The core rules of RFC 5234, appendix B.1, the grammar uses. */
const CORE = { ALPHA: '%x41-5A / %x61-7A', DIGIT: '%x30-39', SP: '%x20', VCHAR: '%x21-7E' };

/**
 * The rules of an ABNF text, in its order: a rule starts in the first column and goes on in the indented lines after it.
 * PRE: `text` is a string; a rule is defined once, with `=`.
 * POST: at least one rule, each its name and its elements with no comment.
 */
export function rulesOf(text) {
  assert.ok(typeof text === 'string', 'PRE rulesOf: the grammar is text');
  const rules = new Map();
  let last;
  for (const [i, raw] of text.split('\n').entries()) {
    // a comment ends the line; a ";" inside a quoted string is part of the string
    const line = /^(?:"[^"]*"|[^";])*/.exec(raw)[0].trimEnd();
    if (!line.trim()) continue;
    const head = /^([A-Za-z][A-Za-z0-9-]*)\s*=(?!\/)\s*(.*)$/.exec(line);
    if (head) {
      if (rules.has(head[1])) throw new Error(`grammar line ${i + 1}: ${head[1]} is defined twice`);
      last = head[1];
      rules.set(last, head[2]);
    } else if (last && /^\s/.test(line)) rules.set(last, `${rules.get(last)} ${line.trim()}`);
    else throw new Error(`grammar line ${i + 1} is no rule: ${raw}`);
  }
  assert.ok(rules.size > 0 && [...rules.values()].every((v) => v !== ''), 'POST rulesOf: every rule has elements');
  return rules;
}

/**
 * A set of characters as an expression: one character escaped, or a class with its ranges first and `-` last.
 * PRE: at least one range of printable ASCII, each [low, high].
 * POST: an expression that matches exactly one character.
 */
function classOf(ranges) {
  assert.ok(ranges.length > 0 && ranges.every(([a, b]) => a >= 0x20 && a <= b && b <= 0x7e), 'PRE classOf: printable ASCII ranges');
  const one = ranges.length === 1 && ranges[0][0] === ranges[0][1];
  const ch = (c) => String.fromCharCode(c);
  let out;
  if (one) out = ch(ranges[0][0]).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  else {
    const wide = ranges.filter(([a, b]) => b > a).sort((x, y) => (x[0] >= 0x41 ? 0 : 1) - (y[0] >= 0x41 ? 0 : 1) || x[0] - y[0]);
    const single = [...new Set(ranges.filter(([a, b]) => a === b).map(([a]) => a))].sort((x, y) => (x === 0x2d ? 1 : 0) - (y === 0x2d ? 1 : 0) || x - y);
    const esc = (c) => (/[\\\]^]/.test(ch(c)) ? `\\${ch(c)}` : ch(c));
    out = `[${wide.map(([a, b]) => `${esc(a)}-${esc(b)}`).join('')}${single.map(esc).join('')}]`;
  }
  assert.ok(new RegExp(`^${out}$`).test(ch(ranges[0][0])), 'POST classOf: the class matches its first character');
  return out;
}

/**
 * The expression of one production: a node `{ set }` for one character of a set, `{ text, atom, alt }` for any other.
 * PRE: `name` is a rule of `rules` or a core rule, and refers to no rule on `path` (ABNF recursion is no regular form).
 * POST: a node whose `src` is the expression, with every alternation in its group.
 */
function nodeOf(rules, name, path = []) {
  const known = [...rules.keys(), ...Object.keys(CORE)].find((k) => k === name);
  assert.ok(known !== undefined, `PRE nodeOf: ${path.at(-1) ?? 'the grammar'} names ${name}, no production`);
  assert.ok(!path.includes(name), `PRE nodeOf: ${name} refers to itself`);
  const tokens = (rules.get(name) ?? CORE[name]).match(/%x[0-9A-F]+(?:-[0-9A-F]+)?|%[si]"[^"]*"|"[^"]*"|\d*\*\d*|[A-Za-z][A-Za-z0-9-]*|[()[\]/]|\S/g);
  let at = 0;
  const seq = (parts) => (parts.length === 1 ? parts[0] : { src: parts.map((p) => p.src).join('') });
  const single = (n) => n.set !== undefined || n.atom === true;
  const literal = (text, blind) => seq([...text].map((c) => {
    const set = blind && /[A-Za-z]/.test(c) ? [[c.toUpperCase().charCodeAt(0), c.toUpperCase().charCodeAt(0)], [c.toLowerCase().charCodeAt(0), c.toLowerCase().charCodeAt(0)]] : [[c.charCodeAt(0), c.charCodeAt(0)]];
    return { set, src: classOf(set) };
  }));
  /** One element with its repetition. PRE: a token is left. POST: its node. */
  const element = () => {
    assert.ok(at < tokens.length, `PRE element: ${name} ends too early`);
    let t = tokens[at++];
    const rep = /^(\d*)\*(\d*)$/.exec(t);
    if (rep) t = tokens[at++];
    let n;
    if (t === '(' || t === '[') {
      n = alternation(t === '(' ? ')' : ']');
      if (t === '[') n = { src: single(n) ? `${n.src}?` : `(${n.src})?` };
    } else if (t.startsWith('%x')) {
      const [a, b = a] = t.slice(2).split('-').map((h) => parseInt(h, 16));
      n = { set: [[a, b]], src: classOf([[a, b]]) };
    } else if (/^(%[si])?"/.test(t)) n = literal(t.replace(/^%[si]/, '').slice(1, -1), !t.startsWith('%s'));
    else n = nodeOf(rules, t, [...path, name]);
    if (rep) {
      const [min, max] = [rep[1] || '0', rep[2]];
      const count = max ? `{${min},${max}}` : { 0: '*', 1: '+' }[min] ?? `{${min},}`;
      n = { src: `${single(n) ? n.src : `(${n.src})`}${count}` };
    }
    assert.ok(typeof n.src === 'string' && n.src !== '', `POST element: ${name} has an expression`);
    return n;
  };
  /** Alternatives up to `end`. PRE: none. POST: one node; an alternation of single characters is their set. */
  const alternation = (end) => {
    const alts = [[]];
    while (at < tokens.length && tokens[at] !== end) {
      if (tokens[at] === '/') { at++; alts.push([]); } else alts.at(-1).push(element());
    }
    if (end !== undefined && tokens[at++] !== end) throw new Error(`${name}: ${end} is missing`);
    if (alts.some((a) => !a.length)) throw new Error(`${name}: an alternative is empty`);
    const nodes = alts.map(seq);
    let out = nodes[0];
    if (nodes.length > 1) {
      const set = nodes.every((n) => n.set) ? nodes.flatMap((n) => n.set) : undefined;
      out = set ? { set, src: classOf(set) } : { atom: true, src: `(${nodes.map((n) => n.src).join('|')})` };
    }
    assert.ok(typeof out.src === 'string', `POST alternation: ${name} has an expression`);
    return out;
  };
  const node = alternation(undefined);
  assert.ok(new RegExp(`^${node.src}$`) instanceof RegExp && !node.src.includes('(?'), `POST nodeOf: ${name} is an expression both syntaxes read`);
  return node;
}

/**
 * The expression of every production of a grammar, by name, in the grammar's order.
 * PRE: `text` is an ABNF text of regular productions.
 * POST: one unanchored expression per production.
 */
export function formsOf(text) {
  const rules = rulesOf(text);
  assert.ok([...rules.keys()].every((k) => CORE[k] === undefined), 'PRE formsOf: no production takes the name of a core rule');
  const forms = Object.fromEntries([...rules.keys()].map((k) => [k, nodeOf(rules, k).src]));
  assert.equal(Object.keys(forms).length, rules.size, 'POST formsOf: one expression per production');
  return forms;
}

/**
 * The module's text for a grammar.
 * PRE: `text` is an ABNF text of regular productions.
 * POST: the TypeScript of src/lib/text-form.mts, ending in a newline.
 */
export function moduleOf(text) {
  const forms = formsOf(text);
  assert.ok('domain-base' in forms, 'PRE moduleOf: the grammar states domain-base');
  const out = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// GENERATED by tools/text-form-ts.mjs from grammar/contract.abnf: do not edit.
/**
 * The text forms of the contract (docs/grammar.md): each production of grammar/contract.abnf as one regular expression,
 * unanchored, in the syntax ECMAScript and POSIX extended expressions share. A reader or a check takes its pattern from
 * here and never spells one.
 */
export const TEXT_FORMS = {
${Object.entries(forms).map(([k, v]) => `  ${/^[a-z]+$/.test(k) ? k : JSON.stringify(k).replaceAll('"', "'")}: ${JSON.stringify(v).replaceAll("'", "\\'").replace(/^"|"$/g, "'").replaceAll('\\"', '"')},`).join('\n')}
} as const;

/** The name of a production. */
export type TextForm = keyof typeof TEXT_FORMS;

/** What every domain's id starts with. */
export const DOMAIN_BASE = '${JSON.parse(/"[^"]*"/.exec(rulesOf(text).get('domain-base'))[0])}';

/**
 * The expression that matches a whole text of one production.
 * PRE: \`name\` is a production of the grammar.
 * POST: an expression anchored at both ends, with no flag.
 */
export function textForm(name: TextForm): RegExp {
  if (!Object.hasOwn(TEXT_FORMS, name)) throw new TypeError(\`textForm: \${String(name)} is no production of grammar/contract.abnf\`);
  const re = new RegExp(\`^\${TEXT_FORMS[name]}$\`);
  if (re.flags !== '') throw new Error('textForm: POST broken: the expression keeps no state');
  return re;
}
`;
  assert.ok(out.endsWith('}\n'), 'POST moduleOf: the module ends in a newline');
  return out;
}

/**
 * Write the module, or with --check say whether it is in step.
 * PRE: `argv` is a list.
 * POST: the exit status: 0, or 1 for a module --check finds out of step.
 */
function main(argv) {
  assert.ok(Array.isArray(argv), 'PRE main: argv is a list');
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const out = join(root, 'src/lib/text-form.mts');
  const text = moduleOf(readFileSync(join(root, 'grammar/contract.abnf'), 'utf8'));
  let status = 0;
  if (!argv.includes('--check')) writeFileSync(out, text);
  else {
    let have = '';
    try { have = readFileSync(out, 'utf8'); } catch { /* absent */ }
    if (have !== text) { console.error('src/lib/text-form.mts is not what grammar/contract.abnf gives: run node tools/text-form-ts.mjs'); status = 1; }
    else console.log('src/lib/text-form.mts is in step with grammar/contract.abnf');
  }
  assert.ok(status === 0 || status === 1, 'POST main: a status');
  return status;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
