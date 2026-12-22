#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/*
 * check-ownership.mjs — what data/ and the schemas declare against ownership/owned.txt, ownership/moving-out.txt and
 * ownership/words.json (docs/contract-dir.md "What omx-contract owns"): an item in neither list, a word the item's
 * word set lacks, a name or word added to what is moving out, a moving-out name moved back to owned, a duplicate or
 * junk line and a listed item the data no longer holds are each a finding, named. ownership/grow-exceptions.txt lets a
 * moving-out item grow by the words a ruling names, and by no other: GROW_RULED below is the whole of what a ruling has
 * allowed, an entry beyond it (another item, another word), an entry with no ruling text and an entry for an item no
 * longer moving out (it moved: the file is then empty) are each refused by name.
 *
 *   node tools/check-ownership.mjs [--root <repo>] [--base <ref>] [--update]
 *   node tools/check-ownership.mjs --domains <contract.d>
 *
 * One owner per word item (W5): every domain document of the tree's contract.d/ is read too, and a
 * words item that restates another domain's item is a finding: every word `x-from` one and the same item of another
 * domain, or a description saying it is `the words of <owner>'s <ITEM>` for another owner. `--domains` runs that rule
 * alone over any tree's contract directory (a consumer's), since the lists are omx-contract's own.
 *
 * The base is origin/main unless named; a ref git cannot read is a refusal. A base that predates the gate (it holds no
 * tools/check-ownership.mjs) is passed once, with a message; a base with the gate and no lists is a refusal.
 * `--update` rewrites ownership/words.json from the tree. Exit 0 clean; 1 a finding; 2 the check could not run.
 */
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entriesOf, loadData } from '../lib/data.mjs';
import { domainDataFiles } from '../lib/domain.mjs';
import { isMain } from '../lib/entry.mjs';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCHEMAS = ['schema/omx-contract.schema.json', 'shapes/travel.schema.json'];
/**
 * The growth the coordinator ruled for a moving-out item. Empty: the one ruled growth (OMX_PARAM_CONTRACT_UNITS,
 * 2026-11-21) went with the item, which moved to omx-clap (V23d). Nothing may grow a moving-out item.
 */
export const GROW_RULED = new Map();
/**
 * The items that moved out of omx-contract, each with the owner that declares it now: never declared here again, never
 * listed as owned or as moving out (W12, owner ruling 2026-12-21: the last six of
 * #81). A name on this map comes back only by a ruling that edits it.
 */
export const MOVED_OUT = new Map([
  ['STANDARD_SAMPLE_RATES', 'omx-dsp'], ['STANDARD_QUANTA', 'omx-dsp'],
  ['RESOURCE_KINDS', 'plugin-hostd-protocol'], ['RESOURCE_UNITS', 'plugin-hostd-protocol'],
  ['RESOURCE_BASES', 'plugin-hostd-protocol'], ['RESOURCE_HINTS', 'plugin-hostd-protocol'],
]);
const NAME = /^([A-Z][A-Za-z0-9_]*|[a-z][a-z0-9/.-]*\.json#(\/[^\s#]*)?)$/;

/** The words of an item: the keys of what it enumerates, or the members of its list. */
export function wordsOf(item) {
  for (const k of ['words', 'codes', 'terms', 'value']) {
    if (item[k] && typeof item[k] === 'object' && !Array.isArray(item[k])) return Object.keys(item[k]);
  }
  for (const k of ['ids', 'values']) if (Array.isArray(item[k])) return item[k].map(String);
  return [];
}

/** Every item and enum under `root`: name to `{ file, words }`. The data through the loader, the codes of the contract domain, the schemas' enums. */
export function declared(root) {
  const out = new Map();
  const add = (name, file, words) => { if (!out.has(name)) out.set(name, { file, words: [...new Set(words)].sort() }); };
  for (const { name, rel, item } of loadData(join(root, 'data')).items.values()) add(name, rel, wordsOf(item));
  const domain = 'contract.d/contract/contract.json';
  for (const [name, item] of entriesOf('codes.json', JSON.parse(domainDataFiles('contract', JSON.parse(readFileSync(join(root, domain), 'utf8')))['codes.json']))) add(name, domain, wordsOf(item));
  for (const file of SCHEMAS) {
    const walk = (node, ptr) => {
      if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${ptr}/${i}`));
      if (!node || typeof node !== 'object') return;
      for (const [k, v] of Object.entries(node)) {
        if (k === 'enum' && Array.isArray(v)) add(`${file}#${ptr}/enum`, file, v.map(String));
        else walk(v, `${ptr}/${k}`);
      }
    };
    walk(JSON.parse(readFileSync(join(root, file), 'utf8')), '');
  }
  return out;
}

/** A list's names: `#` lines and blanks left out; a junk line and a repeat are findings. */
export function parseList(text, file, problems) {
  const seen = new Set();
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    if (!NAME.test(l)) problems.push(`${file}: "${l}" is junk, not an item name or a schema enum pointer`);
    else if (seen.has(l)) problems.push(`${file}: ${l} is listed twice`);
    seen.add(l);
  }
  return seen;
}

/**
 * ownership/grow-exceptions.txt: `#` lines and blanks left out; an entry is `<item> | <word> <word>... | <ruling>`.
 * Returns item to its set of words; a malformed line, an entry with no ruling text and a repeat are findings.
 */
export function parseExceptions(text, file, problems) {
  const out = new Map();
  for (const raw of text.split('\n')) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const parts = l.split('|').map((x) => x.trim());
    if (parts.length < 3 || !NAME.test(parts[0]) || !parts[1]) { problems.push(`${file}: "${l}" is junk, not <item> | <words> | <ruling>`); continue; }
    const [name, words] = parts;
    const ruling = parts.slice(2).join('|').trim();
    if (!ruling) { problems.push(`${file}: ${name} names no ruling: an exception carries the ruling that allows it`); continue; }
    if (out.has(name)) { problems.push(`${file}: ${name} is listed twice`); continue; }
    out.set(name, new Set(words.split(/\s+/)));
  }
  return out;
}

/**
 * The findings. `decl` is declared(); `lists` and `base` are `{ owned, moving, words }` (sets and the words object), `base`
 * null when the base predates the gate.
 * PRE: `decl` is a Map, `lists.owned` and `lists.moving` are Sets, `lists.words` an object.
 * POST: one message per finding, empty when the tree is clean: among them every name on the moving-out list (it stays
 * empty, W12) and every MOVED_OUT item declared or listed here, named with its owner; nothing is changed.
 */
export function ownershipProblems(decl, lists, base) {
  if (!(decl instanceof Map) || !(lists?.owned instanceof Set) || !(lists?.moving instanceof Set)) throw new TypeError('ownershipProblems: decl is a Map, lists.owned and lists.moving are Sets');
  const problems = [];
  const { owned, moving, words } = lists;
  const grow = new Map();
  for (const [name, ws] of lists.exceptions ?? new Map()) {
    const ruled = GROW_RULED.get(name);
    if (!moving.has(name)) { problems.push(`ownership/grow-exceptions.txt: ${name} is not on ownership/moving-out.txt: once an item has moved its exception goes, and the file is empty`); continue; }
    if (!ruled) { problems.push(`ownership/grow-exceptions.txt: ${name} has no ruled growth: a moving-out item grows only by a ruling's words`); continue; }
    const bad = [...ws].filter((w) => !ruled.has(w));
    for (const w of bad) problems.push(`ownership/grow-exceptions.txt: ${name}: the word "${w}" is no word its ruling names`);
    if (!bad.length) grow.set(name, ws);
  }
  // every move of #81 is done (W12): the list stays empty, and a moved item is refused wherever it comes back
  for (const name of moving) problems.push(`ownership/moving-out.txt: ${name}: the list stays empty: every move of omx-contract#81 is done, and a vocabulary that leaves goes to its owner in one change`);
  for (const [rel, names] of [['ownership/owned.txt', owned], ['ownership/moving-out.txt', moving]]) {
    for (const name of names) if (MOVED_OUT.has(name)) problems.push(`${rel}: ${name} moved to ${MOVED_OUT.get(name)}: an item moves out, never back`);
  }
  for (const [name, { file }] of decl) {
    if (MOVED_OUT.has(name)) { problems.push(`${name} (${file}) moved to ${MOVED_OUT.get(name)}: it is declared there, never here again`); continue; }
    if (!owned.has(name) && !moving.has(name)) problems.push(`${name} (${file}) is in neither ownership/owned.txt nor ownership/moving-out.txt: a new vocabulary lives with its owner, not here`);
  }
  for (const name of [...owned, ...moving]) {
    if (!decl.has(name)) problems.push(`${name} is listed but nothing declares it: a moved item leaves its line and its words in the same change`);
  }
  for (const name of owned) if (moving.has(name)) problems.push(`${name} is on both lists`);
  for (const [name, { file, words: have }] of decl) {
    const held = new Set(words[name] ?? []);
    for (const w of have) if (!held.has(w)) problems.push(`${name} (${file}): the word "${w}" is in the data and not in ownership/words.json; a new word is the owner's vocabulary, not omx-contract's`);
    for (const w of held) if (!have.includes(w)) problems.push(`${name} (${file}): ownership/words.json holds the word "${w}", which the data no longer has`);
  }
  for (const name of Object.keys(words)) if (!decl.has(name)) problems.push(`ownership/words.json holds ${name}, which nothing declares`);
  if (base) {
    for (const name of moving) if (!base.moving.has(name)) problems.push(`${name} is added to ownership/moving-out.txt: the list only shrinks (omx-contract#81)`);
    for (const name of owned) if (base.moving.has(name)) problems.push(`${name} stood on ownership/moving-out.txt at the base and now stands on ownership/owned.txt: an item moves out, never back`);
    for (const name of moving) {
      const was = new Set(base.words[name] ?? []);
      for (const w of words[name] ?? []) if (base.moving.has(name) && !was.has(w) && !grow.get(name)?.has(w)) problems.push(`${name}: the word "${w}" is added to a moving out item in ownership/words.json: it only shrinks`);
    }
  }
  if (!problems.every((m) => typeof m === 'string')) throw new Error('ownershipProblems: POST: every finding is a message');
  return problems;
}

/** `<ITEM>` of `the words of <owner>'s <ITEM>`, the sentence an item restating another domain's words carries. */
const SAYS_FOREIGN = /\bwords of ([a-z0-9][a-z0-9-]*)'s ([A-Z][A-Z0-9_]+)\b/;

/**
 * The domain documents of a contract directory: `<dir>/<d>/<d>.json` for each `<d>`, with their path relative to `dir`.
 * PRE: `dir` is a directory (else thrown by name); a `<d>/<d>.json` that is not JSON throws, naming it.
 * POST: returns one `{ rel, doc }` per domain document, sorted by `rel`; every `doc` is an object.
 */
export function domainDocuments(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`${dir} holds no domain document: not a directory`);
  const out = [];
  for (const d of readdirSync(dir).sort()) {
    const rel = `${d}/${d}.json`;
    if (!existsSync(join(dir, rel))) continue;
    let doc;
    try { doc = JSON.parse(readFileSync(join(dir, rel), 'utf8')); } catch (e) { throw new Error(`${rel} is not JSON: ${e.message}`); }
    out.push({ rel, doc });
  }
  assert.ok(out.every((x) => x.doc && typeof x.doc === 'object'), 'domainDocuments: every document is an object');
  return out;
}

/**
 * The items that declare another domain's words again (W5): per words item of each document, a finding when every word
 * carries an `x-from` naming one and the same words item of a domain other than the document's `$id`, and one when its
 * description says it is `the words of <owner>'s <ITEM>` with an owner other than its `info.x-owner`. A word taken from a
 * word, an item taking some words elsewhere and an item built from its own domain's items are not findings.
 * PRE: `docs` is an array of `{ rel, doc }` (domainDocuments); `prefix` is prepended to each `rel` in a message.
 * POST: returns one message per finding, naming the item, its file and the item it restates; empty when none.
 */
export function foreignWordProblems(docs, prefix = '') {
  assert.ok(Array.isArray(docs), 'foreignWordProblems: docs is an array of { rel, doc }');
  const out = [];
  for (const { rel, doc } of docs) {
    const own = doc.$id;
    const owner = doc.info?.['x-owner'];
    for (const [name, item] of Object.entries(doc.components?.schemas ?? {})) {
      if (!Array.isArray(item?.oneOf) || item.oneOf.length === 0) continue;
      const foreign = item.oneOf.map((w) => new Set((w['x-from'] ?? []).map((f) => f?.$ref).filter((r) => typeof r === 'string' && r.split('#')[0] !== own)));
      const common = [...foreign[0]].filter((r) => foreign.every((s) => s.has(r)));
      for (const ref of common) {
        const [base, ptr] = ref.split('#');
        out.push(`${name} (${prefix}${rel}) restates ${base.split('/').pop()}'s ${ptr.split('/').pop()}: every word is x-from it; an item has one owner, and a consumer reads the owner's domain, never a copy in its own`);
      }
      const said = SAYS_FOREIGN.exec(item.description ?? '');
      if (said && said[1] !== owner) out.push(`${name} (${prefix}${rel}): its description says it is ${said[1]}'s ${said[2]}: an item has one owner, and a consumer reads the owner's domain, never a copy in its own`);
    }
  }
  assert.ok(out.every((m) => typeof m === 'string'), 'foreignWordProblems: every finding is a message');
  return out;
}

const sortedWords = (decl) => Object.fromEntries([...decl].sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, { words }]) => [n, words]));

/**
 * The command line: the lists and the foreign-words rule over this tree, or (`--domains`) the rule alone over another's.
 * PRE: `argv` is the arguments after the script (an unknown one is a usage refusal, exit 2).
 * POST: returns 0 clean, 1 a finding (each printed on stderr), 2 the check could not run.
 */
function main(argv) {
  const opt = { root: HERE, base: 'origin/main' };
  let update = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--update') update = true;
    else if ((argv[i] === '--root' || argv[i] === '--base' || argv[i] === '--domains') && argv[i + 1]) { opt[argv[i].slice(2)] = argv[i + 1]; i += 1; } else { console.error('usage: check-ownership.mjs [--root <repo>] [--base <ref>] [--update] | --domains <contract.d>'); return 2; }
  }
  if (opt.domains) {
    let docs;
    try { docs = domainDocuments(opt.domains); } catch (e) { console.error(`check-ownership: ${e.message}`); return 2; }
    if (!docs.length) { console.error(`check-ownership: ${opt.domains} holds no domain document`); return 2; }
    const found = foreignWordProblems(docs);
    for (const p of found) console.error(`check-ownership: ${p}`);
    const items = docs.reduce((n, { doc }) => n + Object.keys(doc.components?.schemas ?? {}).length, 0);
    if (!found.length) console.log(`check-ownership: ${docs.length} domain${docs.length === 1 ? '' : 's'}, ${items} item${items === 1 ? '' : 's'}, none restates another domain's words`);
    assert.ok(Number.isInteger(items) && items >= 0, 'main: the items were counted');
    return found.length ? 1 : 0;
  }
  const git = (...a) => execFileSync('git', ['-C', opt.root, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  let decl;
  try { decl = declared(opt.root); } catch (e) { console.error(`check-ownership: ${e.message.split(opt.root).join('.')}`); return 1; }
  if (update) { writeFileSync(join(opt.root, 'ownership/words.json'), `${JSON.stringify(sortedWords(decl), null, 2)}\n`); return 0; }
  try { git('rev-parse', '-q', '--verify', `${opt.base}^{commit}`); } catch {
    console.error(`check-ownership: ${opt.base} is no commit git can read here; fetch it, the shrink check needs it`);
    return 2;
  }
  const problems = [];
  const lists = {
    owned: parseList(readFileSync(join(opt.root, 'ownership/owned.txt'), 'utf8'), 'ownership/owned.txt', problems),
    moving: parseList(readFileSync(join(opt.root, 'ownership/moving-out.txt'), 'utf8'), 'ownership/moving-out.txt', problems),
    words: JSON.parse(readFileSync(join(opt.root, 'ownership/words.json'), 'utf8')),
  };
  const exc = join(opt.root, 'ownership/grow-exceptions.txt');
  lists.exceptions = existsSync(exc) ? parseExceptions(readFileSync(exc, 'utf8'), 'ownership/grow-exceptions.txt', problems) : new Map();
  let base = null;
  const at = (rel) => { try { return git('show', `${opt.base}:${rel}`); } catch { return null; } };
  if (at('tools/check-ownership.mjs') === null) {
    console.log(`check-ownership: ${opt.base} predates the ownership gate; the shrink checks start with the change that lands it`);
  } else {
    const mv = at('ownership/moving-out.txt');
    const wd = at('ownership/words.json');
    if (mv === null || wd === null) { console.error(`check-ownership: ${opt.base} carries the gate but no ownership/moving-out.txt or ownership/words.json: a base without its lists is a refusal, not a pass`); return 2; }
    base = { moving: parseList(mv, `${opt.base}:ownership/moving-out.txt`, []), words: JSON.parse(wd) };
  }
  problems.push(...ownershipProblems(decl, lists, base));
  problems.push(...foreignWordProblems(domainDocuments(join(opt.root, 'contract.d')), 'contract.d/'));
  for (const p of problems) console.error(`check-ownership: ${p}`);
  if (!problems.length) console.log(`check-ownership: ${decl.size} items, ${lists.owned.size} owned, ${lists.moving.size} moving out`);
  return problems.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
