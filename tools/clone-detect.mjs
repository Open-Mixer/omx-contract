#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
//
// omx-clone-detect: the code a repository holds more than once. A clone is a run of 30 or more equal tokens at two
// places. Without a mode it lists the clones by the code a cure removes; with --check it holds them to the repository's
// clone-baseline.json, which only shrinks. docs/clone-detect.md is the contract.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from '../lib/entry.mjs';
import { changedLines, isGenerated, languageOf, NOT_SHIPPED, TEST_FILE, toolVersion, walk } from './contract-ratchet.mjs';
import { artifactOf } from './clone-detect/artifacts.mjs';
import { selfTest } from './clone-detect/self-test.mjs';
import { isRead, isVueFile, tokensOf, VUE } from './clone-detect/tokens.mjs';

const USAGE = `omx-clone-detect [<dir>] [options]
  (no mode)              list the clones, the one whose cure removes the most first
  --check                hold them to the baseline: a clone outside it fails, and so does a row that holds no more
  --package <dir>        --check, for the clones with a side in <dir>
  --changed <ref>        fail on a clone outside the baseline with a side on a line added since <ref>
  --cut <path>           write a first baseline; refused when the file is there
  --drain                take the rows that hold no more out of the baseline; refused while a clone is outside it
  --across <dir>...      list the clones two of the repositories <dir>... share
  --self-test            plant clones and near misses in a scratch repository, and judge them
  --baseline <path>      the baseline to use (default clone-baseline.json at the top; naming one implies --check)
  --src <glob>           read only these paths (more than once)
  --exclude <glob>       leave these paths out (more than once)
  --tests                read the test files, and only them
  --within-file          pair two places of one file as well
  --min-tokens <n>       the shortest run that counts (default 30)
  --json                 the list as JSON
  --version, --help`;

const BASELINE = 'clone-baseline.json';
const MIN_TOKENS = 30;
/** Languages whose clones are listed and fail nothing. */
const REPORT_ONLY = new Set(['py', 'shell', 'awk']);
/** Trees that hold what another program, another project or a hand note wrote, beside those nobody ships. */
const NOT_OURS = /(^|\/)(generated|goldens?|oracles?|upstream|notes|vectors)\/|\.fixture\.[a-z]+$/;
/** A stand-in for a module, which only tests load, and a test script by its name (`relay-test.sh`, `test-relay.sh`). */
const TEST_NAME = /\.fake\.[a-z]+$|[-_]test\.[a-z]+$|(^|\/)test-[^/]*\.[a-z]+$/;

/**
 * What a repository declares in its baseline, and what a call adds to it.
 * @typedef {{ minTokens: number, scanned: string[], exclude: string[], tests: boolean, withinFile: boolean,
 *   sharedComponents?: { folder: string, among: string, spec?: string } }} Facts
 * @typedef {{ path: string, tree: string, reportOnly: boolean, tokens: string[], lines: number[] }} Source
 * @typedef {{ fileA: string, lineA: [number, number], fileB: string, lineB: [number, number], tokens: number, contentHash: string, reportOnly: boolean }} Clone
 * @typedef {{ fileA: string, lineA: [number, number], fileB: string, lineB: [number, number], tokens: number, contentHash: string, verdict: string, reason: string }} Row
 */

/**
 * The pattern a glob stands for: `*` within one folder's name, `**` across folders; a folder means all it holds.
 * PRE: `glob` is not empty (refused by a throw). POST: the pattern is anchored at both ends.
 * @param {string} glob
 * @returns {RegExp}
 */
export function globPattern(glob) {
  if (typeof glob !== 'string' || glob === '') throw new TypeError('a path pattern is a string with something in it');
  const body = glob.replace(/\/+$/, '').split(/(\*\*\/?|\*)/).map((part) => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '**') return '.*';
    return part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  const pattern = new RegExp(`^${body}(?:/.*)?$`);
  if (!pattern.source.startsWith('^') || !pattern.source.endsWith('$')) throw new Error('globPattern: not anchored');
  return pattern;
}

/**
 * The files of a repository this call reads, by path from its top.
 * PRE: each pattern of `facts` is of use: one that matches no file is refused by a throw, since it reads as a rule and does nothing.
 * POST: at least one file, all of one population: the product, or with `facts.tests` its tests (a throw otherwise).
 * @param {string} root
 * @param {Facts} facts
 * @returns {string[]}
 */
export function filesOf(root, { scanned, exclude, tests }) {
  const all = walk(root, (rel) => lstatSync(join(root, rel), { throwIfNoEntry: false })?.isFile() === true);
  const patterns = (/** @type {string[]} */ globs, /** @type {string} */ what) => globs.map((glob) => {
    const pattern = globPattern(glob);
    if (!all.some((rel) => pattern.test(rel))) throw new Error(`${what} ${glob} matches no file of ${root}`);
    return pattern;
  });
  const inside = patterns(scanned, '--src');
  const out = patterns(exclude, '--exclude');
  const isTest = (/** @type {string} */ rel) => TEST_FILE.test(rel) || TEST_NAME.test(rel);
  const files = all.filter((rel) => isTest(rel) === tests && !NOT_SHIPPED.test(rel) && !NOT_OURS.test(rel)
    && (inside.length === 0 || inside.some((p) => p.test(rel))) && !out.some((p) => p.test(rel))).sort();
  if (files.length === 0) throw new Error(`no ${tests ? 'test' : 'source'} file to read in ${root}`);
  if (files.some((rel) => isTest(rel) !== tests)) throw new Error('filesOf: two populations');
  return files;
}

/**
 * The tokens of every file of a repository in a language this tool reads, generated ones left out.
 * PRE: `filesOf`. POST: at least one source, a line for each of its tokens (a throw otherwise).
 * @param {string} root
 * @param {Facts} facts
 * @param {string} tree the name the paths carry before them, or '' for one repository
 * @returns {Source[]}
 */
function sourcesOf(root, facts, tree = '') {
  /** @type {Source[]} */
  const sources = [];
  for (const rel of filesOf(root, facts)) {
    if (languageOf(rel) === null && /\.[^/]+$/.test(rel)) continue;
    const text = readFileSync(join(root, rel), 'utf8');
    const language = languageOf(rel, text.slice(0, 200).split('\n', 1)[0]);
    if (!isRead(language) || isGenerated(text)) continue;
    sources.push({ path: tree ? `${tree}/${rel}` : rel, tree, reportOnly: REPORT_ONLY.has(language ?? ''), ...tokensOf(rel, text, language ?? '') });
  }
  if (sources.length === 0) throw new Error(`no file in a language this tool reads, in ${root}`);
  if (sources.some((s) => s.tokens.length !== s.lines.length)) throw new Error('sourcesOf: a token without its line');
  return sources;
}

/** Two primes below 2^26: a product of two residues, and the pair of them, stay exact in a double. */
const [P, Q] = [67108859, 67108837];

/**
 * Every longest run of `min` or more equal tokens at two places, each told once.
 * A window's hash only proposes: the run is compared token by token.
 * PRE: `min` is a whole number of at least 2 (refused by a throw).
 * POST: `visit` had each run longest at both ends and at least `min` long (a throw otherwise).
 * @param {Source[]} sources
 * @param {number} min
 * @param {(a: Source, b: Source) => boolean} pairs which two files are compared; one file with itself is asked too
 * @param {(a: number, startA: number, b: number, startB: number, length: number) => void} visit
 */
export function eachMatch(sources, min, pairs, visit) {
  if (!Number.isInteger(min) || min < 2) throw new RangeError(`a run is 2 tokens or more, not ${min}`);
  const size = sources.reduce((n, s) => n + s.tokens.length + 1, 1);
  const ids = new Int32Array(size); // the files one after another; what stands between two is found nowhere else, so no run crosses it
  const owner = new Int32Array(size);
  const first = new Int32Array(sources.length);
  const hashes = new Float64Array(size).fill(-1);
  /** @type {Map<string, number>} */
  const names = new Map();
  let [topP, topQ] = [1, 1];
  for (let k = 1; k < min; k++) { topP = (topP * 7919) % P; topQ = (topQ * 104729) % Q; }
  let at = 0;
  ids[at++] = -1;
  sources.forEach(({ tokens }, f) => {
    first[f] = at;
    let [h, g] = [0, 0];
    tokens.forEach((token, i) => {
      let id = names.get(token);
      if (id === undefined) names.set(token, (id = names.size + 1));
      ids[at] = id;
      owner[at] = f;
      if (i >= min) {
        h = (h - ((ids[at - min] * topP) % P) + P) % P;
        g = (g - ((ids[at - min] * topQ) % Q) + Q) % Q;
      }
      h = (h * 7919 + id) % P;
      g = (g * 104729 + id) % Q;
      if (i >= min - 1) hashes[at - min + 1] = h * 67108864 + g;
      at++;
    });
    ids[at++] = -2 - f;
  });

  const sorted = hashes.slice().sort();
  /** @type {Map<number, number[]>} the places of each hash that stands twice or more */
  const places = new Map();
  for (let i = 1; i < size; i++) if (sorted[i] >= 0 && sorted[i] === sorted[i - 1]) places.set(sorted[i], []);
  hashes.forEach((hash, i) => places.get(hash)?.push(i));

  for (const group of places.values()) {
    // a run begins where the tokens before it differ: only places with different ones are paired, and each run is met once
    /** @type {Map<number, number[]>} */
    const before = new Map();
    for (const p of group) before.get(ids[p - 1])?.push(p) ?? before.set(ids[p - 1], [p]);
    const parts = [...before.values()];
    for (let x = 0; x < parts.length; x++) for (let y = x + 1; y < parts.length; y++) {
      for (const p of parts[x]) for (const q of parts[y]) {
        const [a, b] = p < q ? [p, q] : [q, p];
        if (!pairs(sources[owner[a]], sources[owner[b]])) continue;
        let length = 0;
        while (ids[a + length] === ids[b + length]) length++;
        if (length < min) continue; // two runs of one hash
        if (ids[a - 1] === ids[b - 1]) throw new Error('eachMatch: a run that begins too late');
        visit(owner[a], a - first[owner[a]], owner[b], b - first[owner[b]], length);
      }
    }
  }
}

/**
 * The names of the components many places share, as the repository declares them: the files of a folder, and the names
 * of the `shared-components` block of a page.
 * PRE: each name of the block has a file `among` the components (refused by a throw). POST: none without a declaration.
 * @param {string} root
 * @param {Facts['sharedComponents']} declared
 * @returns {Set<string>}
 */
function componentsOf(root, declared) {
  if (declared === undefined) return new Set();
  const { folder, among, spec } = declared;
  const names = (/** @type {string} */ dir) => walk(root, (rel) => rel.startsWith(`${dir}/`) && isVueFile(rel)).map((rel) => basename(rel, `.${VUE}`));
  const shared = new Set(names(folder));
  if (spec !== undefined) {
    const block = /```shared-components\n([\s\S]*?)```/.exec(readFileSync(join(root, spec), 'utf8'));
    if (!block) throw new Error(`${spec} has no shared-components block`);
    const known = new Set(names(among));
    for (const name of block[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
      if (!known.has(name)) throw new Error(`${spec} lists ${name}, and no file of that name is under ${among}`);
      shared.add(name);
    }
  }
  if (shared.size === 0) throw new Error(`${folder} holds no component`);
  return shared;
}

/**
 * The clones of a set of sources.
 * PRE: none: `eachMatch` refuses a limit under 2. POST: none: `eachMatch` compared both places token by token; `artifacts` counts each match left out by its class.
 * @param {Source[]} sources
 * @param {{ minTokens: number, withinFile: boolean, shared: Set<string>, across?: boolean }} how
 * @returns {{ clones: Clone[], artifacts: Record<string, number> }}
 */
export function clonesOf(sources, { minTokens, withinFile, shared, across = false }) {
  /** @type {Clone[]} */
  const clones = [];
  /** @type {Record<string, number>} */
  const artifacts = {};
  /** @type {Map<string, string>} */
  const known = new Map();
  const hashOf = (/** @type {number} */ f, /** @type {number} */ start, /** @type {number} */ length) => {
    const key = `${f} ${start} ${length}`;
    const hash = known.get(key) ?? createHash('sha1').update(sources[f].tokens.slice(start, start + length).join('\u0002'), 'utf8').digest('hex').slice(0, 16);
    known.set(key, hash);
    return hash;
  };
  const pairs = across ? (/** @type {Source} */ a, /** @type {Source} */ b) => a.tree !== b.tree : (/** @type {Source} */ a, /** @type {Source} */ b) => withinFile || a !== b;
  eachMatch(sources, minTokens, pairs, (f, startA, g, startB, length) => {
    const [a, b] = [sources[f], sources[g]];
    const artifact = artifactOf({ ...a, start: startA, length }, { ...b, start: startB, length }, shared);
    if (artifact !== null) { artifacts[artifact] = (artifacts[artifact] ?? 0) + 1; return; }
    clones.push({
      fileA: a.path, lineA: [a.lines[startA], a.lines[startA + length - 1]],
      fileB: b.path, lineB: [b.lines[startB], b.lines[startB + length - 1]],
      tokens: length, contentHash: hashOf(f, startA, length), reportOnly: a.reportOnly || b.reportOnly,
    });
    if (f !== g && known.size < 1000 && hashOf(g, startB, length) !== clones[clones.length - 1].contentHash) throw new Error('clonesOf: the two places differ');
  });
  clones.sort((x, y) => y.tokens - x.tokens);
  return { clones, artifacts };
}

/** A place as text. PRE: none. POST: none. */
const placeOf = (/** @type {string} */ file, /** @type {number[]} */ [from, to]) => `${file}:${from}-${to}`;

/**
 * One group per copied text, the one whose cure removes the most first: its tokens at every place but one.
 * PRE: none. POST: a group has two places or more, and `inner` counts the groups left out because each of their places lies inside a listed one.
 * @param {Clone[]} clones
 * @returns {{ groups: { tokens: number, removes: number, reportOnly: boolean, places: string[] }[], inner: number }}
 */
export function groupsOf(clones) {
  /** @type {Map<string, { tokens: number, reportOnly: boolean, places: Map<string, [string, number[]]> }>} */
  const byText = new Map();
  for (const c of clones) {
    const group = byText.get(c.contentHash) ?? { tokens: c.tokens, reportOnly: c.reportOnly, places: new Map() };
    byText.set(c.contentHash, group);
    group.places.set(placeOf(c.fileA, c.lineA), [c.fileA, c.lineA]).set(placeOf(c.fileB, c.lineB), [c.fileB, c.lineB]);
  }
  const removes = (/** @type {{ tokens: number, places: Map<string, unknown> }} */ g) => g.tokens * (g.places.size - 1);
  /** @type {Map<string, number[][]>} */
  const told = new Map();
  const groups = [];
  let inner = 0;
  for (const g of [...byText.values()].sort((x, y) => removes(y) - removes(x))) {
    const places = [...g.places.values()];
    if (places.every(([file, [from, to]]) => told.get(file)?.some(([f, t]) => f <= from && to <= t))) { inner++; continue; }
    for (const [file, lines] of places) told.get(file)?.push(lines) ?? told.set(file, [lines]);
    groups.push({ tokens: g.tokens, removes: removes(g), reportOnly: g.reportOnly, places: [...g.places.keys()].sort() });
  }
  if (groups.length + inner !== byText.size) throw new Error('groupsOf: a group is lost');
  return { groups, inner };
}

/** A clone's identity: its two files and its text. Its lines are a hint, so an edit above it changes nothing. PRE: none. POST: none. */
const identity = (/** @type {{ fileA: string, fileB: string, contentHash: string }} */ { fileA, fileB, contentHash }) => `${[fileA, fileB].sort().join('\n')}\n${contentHash}`;

/**
 * What a baseline does not hold, and what it holds for nothing.
 * PRE: every row has its hash (refused by a throw). POST: the rows left are each a live clone's.
 * @param {Clone[]} clones
 * @param {Row[]} rows
 * @returns {{ fresh: Clone[], stale: Set<Row> }}
 */
export function against(clones, rows) {
  const bad = rows.find((r) => typeof r.contentHash !== 'string' || !r.fileA || !r.fileB);
  if (bad) throw new TypeError(`a baseline row has fileA, fileB and contentHash: ${JSON.stringify(bad).slice(0, 200)}`);
  const held = new Set(rows.map(identity));
  const live = new Set(clones.map(identity));
  const stale = new Set(rows.filter((r) => !live.has(identity(r))));
  if (rows.length - stale.size > 0 && live.size === 0) throw new Error('against: a row with no clone was kept');
  return { fresh: clones.filter((c) => !c.reportOnly && !held.has(identity(c))), stale };
}

/** A clone's two places as text. PRE: none. POST: none. */
const pairOf = (/** @type {Clone | Row} */ c) => `${placeOf(c.fileA, c.lineA)} ~ ${placeOf(c.fileB, c.lineB)}`;
/** What a clone outside the baseline prints. PRE: none. POST: none. */
const freshLine = (/** @type {Clone} */ c) => `FAIL new clone, not in the baseline: ${pairOf(c)} (${c.tokens} tokens)`;

/**
 * Read a baseline.
 * PRE: the file is one JSON object with its rows in `regions` (refused by a throw). POST: its rows are an array.
 * @param {string} path
 * @returns {Partial<Facts> & { regions: Row[] }}
 */
function readBaseline(path) {
  const baseline = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(baseline?.regions)) throw new TypeError(`${path} is no baseline: it has no regions`);
  return baseline;
}

/**
 * Read the command line.
 * PRE: each option is known and has its value, and one mode is named at most (refused by a throw). POST: a mode is set.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const args = { mode: '', value: '', dirs: /** @type {string[]} */ ([]), baseline: '', src: /** @type {string[]} */ ([]), exclude: /** @type {string[]} */ ([]), tests: false, withinFile: false, minTokens: 0, json: false };
  const mode = (/** @type {string} */ name, value = '') => {
    if (args.mode !== '') throw new Error(`--${args.mode} and --${name} are two modes`);
    Object.assign(args, { mode: name, value });
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => { if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${arg} takes a value`); return argv[++i]; };
    if (!arg.startsWith('-')) args.dirs.push(arg);
    else if (['--check', '--drain', '--across', '--self-test', '--version', '--help'].includes(arg)) mode(arg.slice(2));
    else if (['--package', '--changed', '--cut'].includes(arg)) mode(arg.slice(2), value());
    else if (arg === '--baseline') args.baseline = value();
    else if (arg === '--src') args.src.push(value());
    else if (arg === '--exclude') args.exclude.push(value());
    else if (arg === '--tests') args.tests = true;
    else if (arg === '--within-file') args.withinFile = true;
    else if (arg === '--json') args.json = true;
    else if (arg === '--min-tokens') {
      args.minTokens = Number(value());
      if (!Number.isInteger(args.minTokens) || args.minTokens < 2) throw new Error('--min-tokens takes a whole number of at least 2');
    } else throw new Error(`unknown argument: ${arg}`);
  }
  if (args.mode === '') args.mode = args.baseline !== '' && !args.json ? 'check' : 'list';
  if (args.mode === 'across' ? args.dirs.length < 2 : args.dirs.length > 1) throw new Error(args.mode === 'across' ? '--across takes two directories or more' : 'one directory at most');
  return args;
}

/**
 * Print the clones as groups, or as JSON.
 * PRE: none. POST: none: `groupsOf` holds that no group is lost.
 * @param {{ clones: Clone[], artifacts: Record<string, number> }} found
 * @param {{ files: number, minTokens: number, json: boolean }} how
 */
function list({ clones, artifacts }, { files, minTokens, json }) {
  const { groups, inner } = groupsOf(clones);
  if (json) { console.log(JSON.stringify({ files, minTokens, artifacts, inner, groups })); return; }
  for (const g of groups) {
    console.log(`${g.removes} tokens to remove: ${g.tokens} tokens at ${g.places.length} places${g.reportOnly ? ' (report only)' : ''}`);
    for (const place of g.places.slice(0, 6)) console.log(`    ${place}`);
    if (g.places.length > 6) console.log(`    and ${g.places.length - 6} more`);
  }
  const left = Object.values(artifacts).reduce((n, c) => n + c, 0);
  console.log(`${groups.length} clone group(s) of ${minTokens} tokens or more in ${files} file(s); ${inner} more lie inside those, and ${left} match(es) are no copy of code`);
}

/**
 * Hold the clones to the baseline, those of one package or all.
 * PRE: none: `against` refuses a row without its three facts. POST: none: 0 with every row held and no clone outside, 1 otherwise.
 * @param {Clone[]} clones
 * @param {Row[]} rows
 * @param {string} prefix the package's folder and its `/`, or '' for all
 * @returns {number}
 */
function check(clones, rows, prefix) {
  const { fresh, stale } = against(clones, rows);
  const mine = (/** @type {{ fileA: string, fileB: string }} */ c) => c.fileA.startsWith(prefix) || c.fileB.startsWith(prefix);
  const [myRows, myFresh] = [rows.filter(mine), fresh.filter(mine)];
  for (const r of myRows) {
    console.log(stale.has(r) ? `FAIL stale baseline row: ${pairOf(r)} is a clone no more; take it out with --drain` : `ok  baseline row holds: ${pairOf(r)}`);
  }
  for (const c of myFresh) console.log(freshLine(c));
  const failed = myFresh.length + myRows.filter((r) => stale.has(r)).length;
  const elsewhere = fresh.length + stale.size - failed;
  console.log(`INTEGRATION-CHECKS ${myRows.length + myFresh.length}`);
  console.log(`(${failed} failed of ${myRows.length} baseline row(s) and ${myFresh.length} new clone(s)${prefix ? `; ${elsewhere} failure(s) have no side in ${prefix}` : ''}; ${groupsOf(clones.filter((c) => c.reportOnly)).groups.length} clone group(s) in report-only languages)`);
  if (elsewhere < 0) throw new Error('check: more failed than there are');
  return failed > 0 ? 1 : 0;
}

/**
 * Fail on each clone outside the baseline that a branch wrote: one with a side on a line it added.
 * PRE: git knows `ref` and HEAD has a commit in common with it (git's own error otherwise). POST: none: 1 when there is one, 0 otherwise.
 * @param {string} root
 * @param {string} ref
 * @param {Clone[]} clones
 * @param {Row[]} rows
 * @returns {number}
 */
function checkChanged(root, ref, clones, rows) {
  const git = (/** @type {string[]} */ ...argv) => execFileSync('git', ['-c', 'core.quotePath=false', ...argv], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const base = git('merge-base', '--end-of-options', ref, 'HEAD').trim();
  const added = changedLines(git('diff', '-U0', '-M', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', base));
  const { fresh } = against(clones, rows);
  const wrote = (/** @type {string} */ file, /** @type {[number, number]} */ [from, to]) => [...added.get(file) ?? []].some((n) => from <= n && n <= to);
  const mine = fresh.filter((c) => wrote(c.fileA, c.lineA) || wrote(c.fileB, c.lineB));
  for (const c of mine) console.log(freshLine(c));
  console.log(`(changed since ${ref}: ${added.size} file(s), ${mine.length} new clone(s) on their lines; ${fresh.length - mine.length} older one(s) outside the baseline)`);
  if (mine.length > fresh.length) throw new Error('checkChanged: a clone counted twice');
  return mine.length > 0 ? 1 : 0;
}

/**
 * Run one call.
 * PRE: `parseArgs`. POST: 0 or 1.
 * @param {string[]} argv
 * @returns {number}
 */
export function run(argv) {
  const args = parseArgs(argv);
  if (args.mode === 'help') { console.log(USAGE); return 0; }
  if (args.mode === 'version') { console.log(toolVersion()); return 0; }
  if (args.mode === 'self-test') return selfTest(run);
  const top = (/** @type {string} */ dir) => execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: resolve(dir), encoding: 'utf8' }).trim();
  const root = top(args.dirs[0] ?? '.');
  /** The facts of one repository: its baseline's, the call's over them. */
  const factsOf = (/** @type {Partial<Facts>} */ b) => ({
    minTokens: args.minTokens || b.minTokens || MIN_TOKENS, scanned: args.src.length > 0 ? args.src : b.scanned ?? [], exclude: [...b.exclude ?? [], ...args.exclude],
    tests: args.tests, withinFile: args.withinFile, sharedComponents: b.sharedComponents,
  });
  const baselineOf = (/** @type {string} */ at) => (existsSync(join(at, BASELINE)) ? readBaseline(join(at, BASELINE)) : { regions: [] });

  if (args.mode === 'across') {
    const trees = args.dirs.map(top);
    const names = trees.map((t) => basename(t));
    if (new Set(names).size !== names.length) throw new Error(`--across names each repository by its folder, and two are alike: ${names.join(', ')}`);
    const sources = trees.flatMap((t, i) => sourcesOf(t, factsOf(baselineOf(t)), names[i]));
    const minTokens = args.minTokens || MIN_TOKENS;
    list(clonesOf(sources, { minTokens, withinFile: false, shared: new Set(), across: true }), { files: sources.length, minTokens, json: args.json });
    return 0;
  }

  const path = args.baseline === '' ? join(root, BASELINE) : resolve(args.baseline);
  const needed = args.baseline !== '' || ['check', 'package', 'drain'].includes(args.mode);
  const baseline = needed ? readBaseline(path) : baselineOf(root);
  const facts = factsOf(baseline);
  const prefix = args.mode === 'package' ? `${relative(root, resolve(args.value))}/` : '';
  if (args.mode === 'package' && (prefix === '/' || prefix.startsWith('../') || !existsSync(join(root, prefix)))) throw new Error(`--package ${args.value} is no folder inside ${root}`);
  const sources = sourcesOf(root, facts);
  if (prefix && !sources.some((s) => s.path.startsWith(prefix))) { console.log(`NOT SCANNED: no file of ${prefix} is read, so no clone of it is judged`); return 0; }
  const found = clonesOf(sources, { ...facts, shared: componentsOf(root, facts.sharedComponents) });

  if (args.mode === 'list') { list(found, { files: sources.length, minTokens: facts.minTokens, json: args.json }); return 0; }
  if (args.mode === 'changed') return checkChanged(root, args.value, found.clones, baseline.regions);
  if (args.mode === 'cut') {
    const to = resolve(args.value);
    if (existsSync(to)) throw new Error(`${to} is there already: a baseline is cut once, and only shrinks after it (--drain)`);
    const rows = new Map(found.clones.filter((c) => !c.reportOnly).map(({ reportOnly, ...c }) => [identity(c), { ...c, verdict: 'CONFIRMED', reason: 'stood when the baseline was cut' }]));
    const { minTokens, scanned, exclude, sharedComponents } = facts;
    writeFileSync(to, `${JSON.stringify({ minTokens, scanned, exclude, sharedComponents, regions: [...rows.values()] }, null, 2)}\n`);
    console.log(`--cut: ${rows.size} row(s) written to ${to}`);
    return 0;
  }
  if (args.mode === 'drain') {
    const { fresh, stale } = against(found.clones, baseline.regions);
    for (const c of fresh) console.log(freshLine(c));
    if (fresh.length > 0) { console.log(`--drain: refused, ${fresh.length} clone(s) outside the baseline; nothing written`); return 1; }
    const regions = baseline.regions.filter((r) => !stale.has(r));
    writeFileSync(path, `${JSON.stringify({ ...baseline, regions }, null, 2)}\n`);
    console.log(`--drain: ${stale.size} row(s) taken out, ${regions.length} left`);
    return 0;
  }
  return check(found.clones, baseline.regions, prefix);
}

if (isMain(import.meta.url)) process.exitCode = run(process.argv.slice(2));
