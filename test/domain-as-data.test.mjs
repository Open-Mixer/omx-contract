// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// A domain renders as its data form does (docs/render.md, omx-contract#139): omx-clap-core's hosting data, converted
// into a domain, rendered through `render --with-domain` beside the files still in data/ (verbs.json, and the hosts its
// verbs name, hosting/verb-hosts.json), gives the five files of the pure data render byte for byte but for the
// provenance of a rebuilt file's items, which names the domain document, never the data/<x-file> (omx-contract#241).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import test from 'node:test';
import { ROOT, VERB_HOSTS_FIXTURE, provenanceNaming, provenanceTo } from './helpers.mjs';
import { CONTRACT_FORMAT } from '../lib/contract-dir.mjs';

const FIX = join(ROOT, 'test/fixtures/hosting-data');
const CLI = join(ROOT, 'bin/omx-contract.mjs');
const OUTPUTS = { c: ['omx-clap/host_limits.h', 'omx-clap/hosted_stage_limits.h', 'omx-clap/vocabulary.h'], ts: ['omx-clap-hosting.js', 'omx-clap-hosting.d.ts', 'omx-clap-vocabulary.js', 'omx-clap-vocabulary.d.ts'] };

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

/** The hosting data files of `dir` as one domain document, every item carrying the file it came from. */
function toDomain(dir) {
  const schemas = {};
  let render, renderFile;
  for (const p of walk(dir).filter((f) => /^hosting(\.json|\/)/.test(relative(dir, f))).sort()) {
    const rel = relative(dir, p);
    const doc = JSON.parse(readFileSync(p, 'utf8'));
    if (doc.render) { render = doc.render; renderFile = rel; }
    for (const [name, it] of Object.entries(doc)) {
      if (typeof it !== 'object' || it === null || !('kind' in it)) continue;
      const s = { description: it.doc, 'x-since': it.since, 'x-file': rel, 'x-kind': it.kind, ...(it.source === undefined ? {} : { 'x-source': it.source }) };
      if (it.kind === 'sheet') Object.assign(s, { 'x-value': it.value, 'x-docs': it.docs });
      else s.oneOf = Object.entries(it.codes).map(([key, c], i) => ({ const: c.code, title: key, ...(c.doc === undefined ? {} : { description: c.doc }), 'x-code': i, ...(c.text?.en === undefined ? {} : { 'x-text': c.text.en }), 'x-name': key }));
      schemas[name] = s;
    }
  }
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'https://openmixer.org/contract/hosting', 'x-omx-contract': CONTRACT_FORMAT, info: { title: 'The hosting codes', version: '0.33.1', 'x-owner': 'omx-clap', 'x-stability': 'experimental' }, 'x-render': render, 'x-file': renderFile, components: { schemas } };
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'domain-as-data-'));
  // the pure render reads the fixture under the name the owner's tree gives it, data/, as the comments name it
  cpSync(FIX, join(dir, 'pure', 'data'), { recursive: true });
  const data = join(dir, 'data');
  mkdirSync(data);
  cpSync(join(FIX, 'verbs.json'), join(data, 'verbs.json'));
  // the hosts the verbs name (V29), in both reads: omx-clap's hosting/verb-hosts.json
  for (const d of [join(dir, 'pure', 'data'), data]) cpSync(join(VERB_HOSTS_FIXTURE, 'hosting'), join(d, 'hosting'), { recursive: true });
  const dom = join(dir, 'hosting');
  mkdirSync(dom);
  return { dir, data, dom };
}

const render = (target, args, out) => spawnSync(process.execPath, [CLI, 'render', '--target', target, '--package', 'omx-clap', ...args, '--out', out], { encoding: 'utf8' });

/** The domain document a rebuilt file's provenance names: the domain directory is `hosting`, under no contract.d/. */
const DOC = 'contract.d/hosting/hosting.json';

function compare(domain) {
  // the files the domain rebuilds, as the data form names them
  const rebuilt = [...new Set([domain['x-file'], ...Object.values(domain.components.schemas).map((x) => x['x-file'])])].map((f) => `data/${f}`);
  const s = scratch();
  try {
    writeFileSync(join(s.dom, 'hosting.json'), JSON.stringify(domain, null, 2));
    const diffs = [];
    let named = 0;
    for (const [target, files] of Object.entries(OUTPUTS)) {
      const pure = render(target, ['--data', join(s.dir, 'pure', 'data')], join(s.dir, `pure-${target}`));
      assert.equal(pure.status, 0, pure.stderr);
      const both = render(target, ['--data', s.data, '--with-domain', s.dom], join(s.dir, `both-${target}`));
      if (both.status !== 0) return [`${target}: ${both.stderr.trim()}`];
      for (const f of files) {
        const got = readFileSync(join(s.dir, `both-${target}`, f), 'utf8');
        // a rebuilt file's provenance lines name the domain document, never the data/<x-file> the rebuild writes
        // (omx-contract#241); every other line, the owner's own words among them, is the data form's, byte for byte
        if (provenanceTo(readFileSync(join(s.dir, `pure-${target}`, f), 'utf8'), rebuilt, DOC) !== got) diffs.push(f);
        else if (provenanceNaming(got, rebuilt).length) diffs.push(`${f}: names a data/<x-file> rebuilt from the domain`);
        named += provenanceNaming(got, [DOC]).length;
      }
    }
    // the positive control: the provenance lines are there to be read, and name the domain document
    if (!named) diffs.push(`no provenance line names ${DOC}`);
    return diffs;
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
}

test('the hosting domain beside data/verbs.json renders the five files of the data form, byte for byte but for the provenance, which names the domain document (omx-contract#241)', () => {
  assert.deepEqual(compare(toDomain(FIX)), []);
});

test('sabotage: one x-text, one x-value and one x-file changed are each red', () => {
  const text = toDomain(FIX);
  const word = Object.values(text.components.schemas).find((s) => s.oneOf?.some((w) => w['x-text'])).oneOf.find((w) => w['x-text']);
  word['x-text'] += ' Changed.';
  assert.notDeepEqual(compare(text), []);
  const value = toDomain(FIX);
  const sheet = Object.values(value.components.schemas).find((s) => s['x-kind'] === 'sheet');
  const k = Object.keys(sheet['x-value'])[0];
  sheet['x-value'][k] = typeof sheet['x-value'][k] === 'number' ? sheet['x-value'][k] + 1 : sheet['x-value'][k];
  assert.notDeepEqual(compare(value), []);
  const file = toDomain(FIX);
  const moved = Object.values(file.components.schemas).find((s) => s['x-file'] !== file['x-file']);
  moved['x-file'] = file['x-file'];
  assert.notDeepEqual(compare(file), []);
});

test('a file both in data/ and rebuilt from the domain is refused by name', () => {
  const s = scratch();
  try {
    writeFileSync(join(s.dom, 'hosting.json'), JSON.stringify(toDomain(FIX), null, 2));
    cpSync(join(FIX, 'hosting.json'), join(s.data, 'hosting.json'));
    const r = render('c', ['--data', s.data, '--with-domain', s.dom], join(s.dir, 'out'));
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /hosting\.json/);
  } finally {
    rmSync(s.dir, { recursive: true, force: true });
  }
});

test('an x-file that leaves the data directory is refused by name', () => {
  for (const bad of ['../x.json', '/abs.json', 'a/../../b.json', './hosting.json', 'hosting//clap.json', 'hosting\\clap.json']) {
    const dom = toDomain(FIX);
    const [name, item] = Object.entries(dom.components.schemas).find(([, s]) => s['x-file'] !== dom['x-file']);
    item['x-file'] = bad;
    const s = scratch();
    try {
      writeFileSync(join(s.dom, 'hosting.json'), JSON.stringify(dom, null, 2));
      const r = render('c', ['--data', s.data, '--with-domain', s.dom], join(s.dir, 'out'));
      assert.notEqual(r.status, 0, bad);
      assert.ok(r.stderr.includes(`${name}.x-file ${JSON.stringify(bad)} leaves the data directory`), `${bad}: ${r.stderr}`);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  }
});
