// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The one domain check (omx-contract#124): `omx-contract domain check <new> <committed>` refuses by name a document
// whose words moved without a version, or whose codes moved at all; `omx-contract validate` refuses an item whose
// x-since is missing, not a version, or above the document's own info.version (docs/contract-dir.md, "Domains").
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { CONTRACT_FORMAT, loadContractDir } from '../lib/contract-dir.mjs';
import { TEXT_FORMS } from '../lib/text-form.mjs';
import { ROOT } from './helpers.mjs';

const SCRATCH = mkdtempSync(join(tmpdir(), 'omx-domain-check-'));
after(() => rmSync(SCRATCH, { recursive: true, force: true }));
let n = 0;

const cli = (...a) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), ...a], { encoding: 'utf8' });
const word = (c, i) => ({ const: c, title: c, description: `The ${c}.`, 'x-code': i });

/** A domain document of the domain `pad`: two words items, versioned `version`. */
function doc(version = '1.2.0', over = {}) {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://openmixer.org/contract/pad', 'x-omx-contract': CONTRACT_FORMAT,
    info: { title: 'The pad vocabulary', version, 'x-owner': 'omx-pad', 'x-stability': 'experimental' },
    components: {
      schemas: {
        PAD_KINDS: { description: 'The kinds.', 'x-since': '1.0.0', oneOf: [word('alpha', 0), word('beta', 1)] },
        PAD_MODES: { description: 'The modes.', 'x-since': '1.1.0', oneOf: [word('on', 0), word('off', 1)] },
        ...over,
      },
    },
  };
}

function write(d) {
  const p = join(SCRATCH, `f-${n++}.json`);
  writeFileSync(p, `${JSON.stringify(d, null, 2)}\n`);
  return p;
}

const check = (next, committed) => cli('domain', 'check', write(next), write(committed));

/** A contract directory holding `d` as pad/pad.json. */
function dirWith(d) {
  const root = join(SCRATCH, `d-${n++}`);
  mkdirSync(join(root, 'pad'), { recursive: true });
  writeFileSync(join(root, 'pad', 'pad.json'), `${JSON.stringify(d, null, 2)}\n`);
  return root;
}

test('domain check: an unchanged document passes with one PASS line', () => {
  const r = check(doc(), doc());
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim().split('\n').length, 1);
  assert.match(r.stdout, /PASS/);
});

test('domain check: a word appended with a new version passes', () => {
  const next = doc('1.3.0');
  next.components.schemas.PAD_KINDS.oneOf.push(word('gamma', 2));
  assert.equal(check(next, doc()).status, 0);
});

test('domain check: a word added at the same version is refused by domain, item and word', () => {
  const next = doc();
  next.components.schemas.PAD_KINDS.oneOf.push(word('gamma', 2));
  const r = check(next, doc());
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad.*PAD_KINDS.*gamma/);
});

test('domain check: a word removed at the same version is refused by name', () => {
  const next = doc();
  next.components.schemas.PAD_MODES.oneOf.pop();
  const r = check(next, doc());
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad.*PAD_MODES.*off/);
});

test('domain check: an item added or removed at the same version is refused by name', () => {
  const added = check(doc('1.2.0', { PAD_NEW: { description: 'New.', 'x-since': '1.2.0', oneOf: [word('x', 0)] } }), doc());
  assert.equal(added.status, 1);
  assert.match(added.stderr, /pad.*PAD_NEW/);
  const gone = doc();
  delete gone.components.schemas.PAD_MODES;
  const removed = check(gone, doc());
  assert.equal(removed.status, 1);
  assert.match(removed.stderr, /pad.*PAD_MODES/);
});

test('domain check: an item added with a new version passes', () => {
  assert.equal(check(doc('1.3.0', { PAD_NEW: { description: 'New.', 'x-since': '1.3.0', oneOf: [word('x', 0)] } }), doc()).status, 0);
});

test('domain check: a word whose x-code moved is refused at the same version and at a new one', () => {
  for (const version of ['1.2.0', '1.3.0']) {
    const next = doc(version);
    const [a, b] = next.components.schemas.PAD_KINDS.oneOf;
    next.components.schemas.PAD_KINDS.oneOf = [{ ...b, 'x-code': 0 }, { ...a, 'x-code': 1 }];
    const r = check(next, doc());
    assert.equal(r.status, 1, version);
    assert.match(r.stderr, /pad.*PAD_KINDS.*alpha/, version);
  }
});

/** `doc(version)` with PAD_KINDS three words long, and `beta` removed when `drop`: `gamma`'s code shifts from 2 to 1. */
function shifted(version, mark, drop) {
  const d = doc(version);
  const item = d.components.schemas.PAD_KINDS;
  Object.assign(item, mark);
  item.oneOf = drop ? [word('alpha', 0), word('gamma', 1)] : [word('alpha', 0), word('beta', 1), word('gamma', 2)];
  return d;
}

test('domain check: a code shift in a words item WITHOUT x-c-codes passes, the shift named (omx-contract#167)', () => {
  const r = check(shifted('1.3.0', {}, true), shifted('1.2.0', {}, false));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /pad: PAD_KINDS: gamma: x-code shifted from 2 to 1/);
  assert.match(r.stdout, /no x-c-codes/);
  assert.match(r.stdout, /PASS/);
});

test('domain check: a code shift in a words item WITH x-c-codes stays refused, naming x-c-codes', () => {
  const r = check(shifted('1.3.0', { 'x-c-codes': true }, true), shifted('1.2.0', { 'x-c-codes': true }, false));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad: PAD_KINDS: gamma: x-code moved from 2 to 1/);
  assert.match(r.stderr, /x-c-codes/);
  const marked = check(shifted('1.3.0', {}, true), shifted('1.2.0', { 'x-c-codes': true }, false));
  assert.equal(marked.status, 1, 'the committed item carries x-c-codes: its codes are C constants');
});

test('domain check: a shift is no exemption from the version: a word removed at the same version is still refused', () => {
  const r = check(shifted('1.2.0', {}, true), shifted('1.2.0', {}, false));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad.*PAD_KINDS.*beta.*word removed/);
});

test('domain check: one line per problem', () => {
  const next = doc();
  next.components.schemas.PAD_KINDS.oneOf.push(word('gamma', 2));
  next.components.schemas.PAD_MODES.oneOf.pop();
  const lines = check(next, doc()).stderr.trim().split('\n');
  assert.equal(lines.length, 2);
});

test('domain check: an info.version going down is refused', () => {
  const r = check(doc('1.1.0'), doc());
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad.*1\.1\.0.*1\.2\.0/);
});

test('domain check: a usage error exits 2', () => {
  assert.equal(cli('domain').status, 2);
  assert.equal(cli('domain', 'check', write(doc())).status, 2);
  assert.equal(cli('domain', 'verify', write(doc()), write(doc())).status, 2);
});

test('validate: a domain whose items carry an x-since up to its version is valid', () => {
  const r = cli('validate', '--contract-dir', dirWith(doc()));
  assert.equal(r.status, 0, r.stderr);
});

test('validate: an item with no x-since is refused by name', () => {
  const d = doc();
  delete d.components.schemas.PAD_MODES['x-since'];
  const r = cli('validate', '--contract-dir', dirWith(d));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /PAD_MODES.*x-since/);
});

test('validate: an x-since that is not MAJOR.MINOR.PATCH is refused by name', () => {
  for (const bad of ['1.0', 'v1.0.0', '1.0.0-rc1', 3, '']) {
    const d = doc();
    d.components.schemas.PAD_KINDS['x-since'] = bad;
    const r = cli('validate', '--contract-dir', dirWith(d));
    assert.equal(r.status, 1, String(bad));
    assert.match(r.stderr, /PAD_KINDS.*since/, String(bad));
  }
});

test('validate: an x-since above the info.version is refused by name', () => {
  const d = doc('1.2.0');
  d.components.schemas.PAD_MODES['x-since'] = '1.3.0';
  const r = cli('validate', '--contract-dir', dirWith(d));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /PAD_MODES.*1\.3\.0.*1\.2\.0/);
});

test('validate: every bad item is one line, naming file, item and rule', () => {
  const d = doc('1.2.0');
  delete d.components.schemas.PAD_KINDS['x-since'];
  d.components.schemas.PAD_MODES['x-since'] = '1.3.0';
  const r = cli('validate', '--contract-dir', dirWith(d));
  assert.equal(r.status, 1);
  const lines = r.stderr.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /pad\/pad\.json: PAD_KINDS: domain-x-since/);
  assert.match(lines[1], /pad\/pad\.json: PAD_MODES: domain-x-since/);
});

test('validate: a word may say when it came, and then by the item\'s rule', () => {
  // only a verb carries one, and a verb's hosts are the words of HOSTING_VERB_HOSTS
  const hosts = doc('1.0.0');
  Object.assign(hosts, { $id: 'https://openmixer.org/contract/hosting', components: { schemas: { HOSTING_VERB_HOSTS: { description: 'The hosts.', 'x-since': '1.0.0', 'x-kind': 'words', oneOf: [word('hostd', 0)] } } } });
  const at = (since) => {
    const d = doc('1.2.0');
    const verbs = d.components.schemas.PAD_KINDS;
    verbs['x-kind'] = 'verbs';
    for (const w of verbs.oneOf) Object.assign(w, { 'x-format': w.const, 'x-reply': 'resp 0', 'x-implemented-by': { hostd: 'required' } });
    if (since !== undefined) verbs.oneOf[1]['x-since'] = since;
    const root = dirWith(d);
    mkdirSync(join(root, 'hosting'));
    writeFileSync(join(root, 'hosting', 'hosting.json'), JSON.stringify(hosts));
    return cli('validate', '--contract-dir', root);
  };
  const plain = at(undefined);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(at('1.1.0').status, 0);
  const above = at('1.3.0');
  assert.equal(above.status, 1);
  assert.match(above.stderr, /PAD_KINDS: domain-x-since: the word "beta": x-since 1\.3\.0 is above the document's info\.version 1\.2\.0/);
});

test('validate: a word is written as the grammar says, by the x-kind of its item (docs/grammar.md)', () => {
  const at = (kind, bad) => { const d = doc('1.2.0'); const s = d.components.schemas.PAD_KINDS; if (kind) s['x-kind'] = kind; s.oneOf[1].const = bad; return cli('validate', '--contract-dir', dirWith(d)); };
  const code = at('codes', 'PAD_BUSY');
  assert.equal(code.status, 1, 'an upper-case code passed');
  assert.ok(code.stderr.includes('pad/pad.json: PAD_KINDS: text-form: the word "PAD_BUSY" is not written as code'), code.stderr);
  // any other word is refused earlier, by the same production in the schema
  const bare = at(undefined, '<1.5GHz');
  assert.equal(bare.status, 1);
  assert.ok(bare.stderr.includes(`/words/beta/word must match pattern "^${TEXT_FORMS['word-id']}$"`), bare.stderr);
  const ok = at(undefined, '1.5GHz');
  assert.equal(ok.status, 0, ok.stderr);
});

test('the reader opens a document whose x-since is above its info.version: only validate refuses it', () => {
  const d = doc('1.2.0');
  d.components.schemas.PAD_MODES['x-since'] = '9.0.0';
  delete d.components.schemas.PAD_KINDS['x-since'];
  assert.ok(loadContractDir({ dir: dirWith(d) }).packages.has('pad'));
});

/** The document `d` and the Spanish catalog `messages` as `<root>/pad/`, `root` a contract.d of its own beside an empty data/. */
function padTree(d, messages) {
  const tree = join(SCRATCH, `t-${n++}`);
  mkdirSync(join(tree, 'data'), { recursive: true });
  mkdirSync(join(tree, 'contract.d/pad/catalogs'), { recursive: true });
  writeFileSync(join(tree, 'contract.d/pad/pad.json'), JSON.stringify(d));
  writeFileSync(join(tree, 'contract.d/pad/catalogs/es.json'), JSON.stringify({ kind: 'catalog', lang: 'es', owner: 'omx-pad', messages }));
  return tree;
}

/** The three ways `validate` reads a domain: installed, named by --with-domain (over both kinds of read), and of the tree --data is in. */
const READS = {
  installed: (t) => ['--contract-dir', join(t, 'contract.d')],
  'the own tree': (t) => ['--data', join(t, 'data')],
  '--with-domain over a data directory': (t) => ['--data', join(padTree(doc(), {}), 'data'), '--with-domain', join(t, 'contract.d/pad')],
  '--with-domain over a contract directory': (t) => {
    const other = { ...doc(), $id: 'https://openmixer.org/contract/mat', components: { schemas: { MAT_KINDS: doc().components.schemas.PAD_KINDS } } };
    const root = join(SCRATCH, `c-${n++}`);
    mkdirSync(join(root, 'mat'), { recursive: true });
    writeFileSync(join(root, 'mat/mat.json'), JSON.stringify(other));
    return ['--contract-dir', root, '--with-domain', join(t, 'contract.d/pad')];
  },
};

test('validate: the rules of a domain and of its catalogs hold however the domain is read', () => {
  const codes = () => { const d = doc(); Object.assign(d.components.schemas.PAD_KINDS, { 'x-kind': 'codes', oneOf: [word('pad.busy', 0), word('pad.gone', 1)].map((w) => ({ ...w, title: w.const.replace('pad.', 'pad'), 'x-text': 'The pad.' })) }); return d; };
  const since = codes(); since.components.schemas.PAD_MODES['x-since'] = '9.0.0';
  const upper = codes(); upper.components.schemas.PAD_KINDS.oneOf[1].const = 'PAD_GONE';
  const say = (key) => ({ [key]: { text: 'El pad ocupado.', by: 'human' } });
  const cases = [
    ['good', codes(), say('PAD_KINDS.pad.busy'), null],
    ['a bare key', codes(), say('pad.busy'), /pad\/catalogs\/es\.json: pad\.busy: catalog-key: .*its key is PAD_KINDS\.pad\.busy$/m],
    ['an unknown word', codes(), say('PAD_KINDS.pad.nope'), /pad\/catalogs\/es\.json: PAD_KINDS\.pad\.nope: catalog-key: .*is no code or word/],
    ['a future x-since', since, {}, /pad\/pad\.json: PAD_MODES: domain-x-since: x-since 9\.0\.0 is above/],
    ['an upper-case code', upper, {}, /pad\/pad\.json: PAD_KINDS: text-form: the word "PAD_GONE"/],
  ];
  for (const [read, args] of Object.entries(READS)) {
    for (const [what, d, messages, refused] of cases) {
      const r = cli('validate', ...args(padTree(d, messages)));
      assert.equal(r.status, refused ? 1 : 0, `${read}: ${what}: ${r.stdout}${r.stderr}`);
      if (refused) assert.match(r.stderr, refused, `${read}: ${what}`);
    }
  }
});

/** `doc(version)` marked stable: the append-only ratchet of omx-contract#89 holds it. */
const stable = (version, over) => { const d = doc(version, over); d.info['x-stability'] = 'stable'; return d; };

test('domain check, stable: a word removed is refused unless the major rises, naming the major (#89)', () => {
  const minor = stable('1.3.0');
  minor.components.schemas.PAD_MODES.oneOf.pop();
  const r = check(minor, stable('1.2.0'));
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /pad: PAD_MODES: off: word removed in the stable major 1 \(1\.2\.0 to 1\.3\.0\): a stable domain is append-only within a major/);
  const major = stable('2.0.0');
  major.components.schemas.PAD_MODES.oneOf.pop();
  assert.equal(check(major, stable('1.2.0')).status, 0);
});

test('domain check, stable: an item removed and a code shifted are refused within the major (#89)', () => {
  const gone = stable('1.3.0');
  delete gone.components.schemas.PAD_MODES;
  assert.match(check(gone, stable('1.2.0')).stderr, /pad: PAD_MODES: item removed in the stable major 1/);
  const s = (v, drop) => { const d = shifted(v, {}, drop); d.info['x-stability'] = 'stable'; return d; };
  const r = check(s('1.3.0', true), s('1.2.0', false));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pad: PAD_KINDS: gamma: x-code shifted from 2 to 1 in the stable major 1/);
  assert.equal(check(s('2.0.0', true), s('1.2.0', false)).status, 0);
});

test('domain check, stable: a major going down is refused as that alone, whatever words went with it (#89)', () => {
  const below = stable('1.3.0');
  below.components.schemas.PAD_MODES.oneOf.pop();
  const r = check(below, stable('2.0.0'));
  assert.equal(r.status, 1, r.stdout);
  assert.equal(r.stderr, "pad: info.version: 1.3.0 is below 2.0.0, the committed version: a domain's version only rises\n");
});

test('domain check, stable: a word added needs a MINOR, a PATCH is refused (#89)', () => {
  const patch = stable('1.2.1');
  patch.components.schemas.PAD_KINDS.oneOf.push(word('gamma', 2));
  assert.match(check(patch, stable('1.2.0')).stderr, /pad: PAD_KINDS: gamma: word added at a PATCH \(1\.2\.0 to 1\.2\.1\): an addition is a MINOR/);
  const minor = stable('1.3.0');
  minor.components.schemas.PAD_KINDS.oneOf.push(word('gamma', 2));
  assert.equal(check(minor, stable('1.2.0')).status, 0);
});

test('domain check, experimental: a removal at a MINOR still passes (development phase) (#89)', () => {
  const next = doc('1.3.0');
  next.components.schemas.PAD_MODES.oneOf.pop();
  assert.equal(check(next, doc('1.2.0')).status, 0);
});
