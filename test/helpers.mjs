// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { domainDataFiles } from '../lib/domain.mjs';
import { controlGlobal, isKernelFile, isUse, loadData, packageVersion, resolveData, TREE_DOMAINS } from '../lib/data.mjs';
import { renderC } from '../render/c.mjs';
import { renderJson } from '../render/json.mjs';
import { renderTs } from '../render/ts.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** omx-contract's own data: the schema's shared facts, what the committed renders are rendered from. */
export const DATA = join(ROOT, 'data');

/** CONTRACT_CODES in its data form (`{ CONTRACT_CODES: { kind, since, doc, codes } }`), rebuilt from the `contract` domain. */
export const contractCodesDoc = () => ({ $schema: '../../schema/omx-contract.schema.json', ...JSON.parse(domainDataFiles('contract', JSON.parse(readFileSync(join(ROOT, 'contract.d/contract/contract.json'), 'utf8')))['codes.json']) });

/** The kinds of the vocabulary (docs/data-layout.md): hosting codes, words and a format's mapped terms. */
export const VOCABULARY_KINDS = ['codes', 'words', 'terms'];

/** The names of data/'s vocabulary items, which 2.14.0's union did not hold. */
export const VOCABULARY = new Set([...loadData(DATA).items.values()].filter(({ item }) => VOCABULARY_KINDS.includes(item.kind)).map(({ name }) => name));

/** How many items data/ declares. */
export const DATA_ITEMS = loadData(DATA).items.size;

/**
 * The invented kernels and primitives of test/fixtures/tool-kernels/: the shapes the tool's tests read and break, no owner's values.
 * The definitions themselves are held by their owners' own CI (omx-dsp's `make contract-proof` and contract tests).
 */
export const TOOL_KERNELS = join(ROOT, 'test/fixtures/tool-kernels');

/**
 * A hosting file shaped like omx-clap-core's (a sheet of stage limits, a codes item, its own render word), for the tool's
 * own tests: the owner's real file is held by omx-clap-core's CI (make test-contract), not frozen here.
 */
export const HOSTING = join(TOOL_KERNELS, 'hosting.json');
/** The LV2 terms as omx-contract's lv2 formats directory held them before plugin-db's `lv2` domain took them (V27a): a fixture. */
export const LV2_TERMS = join(ROOT, 'test/fixtures/lv2-terms');
/** data/rates.json as omx-contract 0.29.4 held it, before omx-dsp took its items (W12): a fixture. */
export const MOVED_RATES = join(ROOT, 'test/fixtures/moved-words/rates.json');
/** data/resource-profile.json as omx-contract 0.29.4 held it, before plugin-hostd-protocol's resource domain took it (W12): a fixture. */
export const MOVED_RESOURCES = join(ROOT, 'test/fixtures/moved-words/resource-profile.json');
/** The CLAP terms as data/formats/clap held them before omx-clap's `clap` domain took them (V27b): a fixture. */
export const CLAP_TERMS = join(ROOT, 'test/fixtures/clap-terms');

const scratch = [];
process.on('exit', () => { for (const d of scratch) rmSync(d, { recursive: true, force: true }); });

/** A scratch directory in TMPDIR, removed when the test process exits: a test never leaves one behind (#169). */
export function scratchDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  scratch.push(dir);
  return dir;
}

/** A scratch data directory holding data/, the tool kernels in kernels/ and the tool hosting file (schema/ beside it). */
export function scratchUnion() {
  const dir = scratchDir('omx-contract-union-');
  cpSync(DATA, join(dir, 'data'), { recursive: true });
  for (const d of ['kernels', 'primitives']) cpSync(join(TOOL_KERNELS, d), join(dir, 'data', d), { recursive: true });
  cpSync(HOSTING, join(dir, 'data/hosting.json'));
  // the measurement words are plugin-qualify's domain now (omx-contract#81); the tests that read a words item with
  // groups, text and args take this copy of them as their fixture
  cpSync(join(ROOT, 'test/fixtures/moved-words/measurement.json'), join(dir, 'data/measurement.json'));
  // the rates are omx-dsp's and the resource profile plugin-hostd-protocol's now (W12); the tests of the
  // list, set, words and hint machinery take these copies, as data/ held them at 0.29.4, as their fixture
  cpSync(MOVED_RATES, join(dir, 'data/rates.json'));
  cpSync(MOVED_RESOURCES, join(dir, 'data/resource-profile.json'));
  // the LV2 terms are plugin-db's `lv2` domain now (sorting pass V27a); the tests of the terms, formatMap and formats
  // machinery take this copy of them, as the lv2 formats directory held them, as their fixture
  cpSync(LV2_TERMS, join(dir, 'data', 'formats', 'lv2'), { recursive: true });
  // and the CLAP terms, omx-clap's `clap` domain now (V27b), as data/formats/clap held them
  cpSync(CLAP_TERMS, join(dir, 'data/formats/clap'), { recursive: true });
  cpSync(join(ROOT, 'schema'), join(dir, 'schema'), { recursive: true });
  // omx-contract's own domains read beside data/ (lib/data.mjs TREE_DOMAINS): `param` the standard parameter words, `law` the law vocabulary, `tempo` the console BPM clock, `rme` the TotalMix scale, `graph` the profile window, `oracle` the proof tone, `engine` the native engine's limits, `console` the console server's cadences and limits
  for (const d of TREE_DOMAINS) cpSync(join(ROOT, 'contract.d', d), join(dir, 'contract.d', d), { recursive: true });
  return join(dir, 'data');
}

/** The union of data/, the tool kernels and the tool hosting file, read like a data directory. */
export const UNION = scratchUnion();

const unionItems = loadData(UNION).items;
/** The file of the union that declares item `name`, as a rel (`data/primitives/butterworth-q.json`). */
export function relOf(name) {
  const it = unionItems.get(name);
  if (!it) throw new Error(`the union declares no ${name}`);
  return it.rel;
}

/** A scratch copy of the union (and schema/ beside it), to perturb; returns its data directory. */
export const scratchData = scratchUnion;

/**
 * The renders of the union, laid out as this tree's (include/, share/omx-contract/, test/golden/ts/): what a
 * perturbed union's `render --check` is held against, as the committed renders hold data/.
 */
export const RENDERS = (() => {
  const dir = scratchDir('omx-contract-renders-');
  const resolved = resolveData(loadData(UNION));
  const files = [
    ...renderC(resolved).map((f) => ['include', f]),
    ...renderJson(resolved, packageVersion(ROOT)).map((f) => ['share/omx-contract', f]),
    ...renderTs(resolved).map((f) => ['test/golden/ts', f]),
  ];
  for (const [base, f] of files) {
    mkdirSync(dirname(join(dir, base, f.path)), { recursive: true });
    writeFileSync(join(dir, base, f.path), f.text);
  }
  return dir;
})();

/**
 * Where a data file writes the item `name`, to perturb in place. In a kernel file: the control whose item it is (its
 * `travel`, `ids`, `default`, `c` are the item's), the table's or the aggregate's own entry, or the constant; with
 * `TABLE.field`, that field control's travel. In rates.json and primitives.json, the item itself.
 * @throws when the file declares no such item, so a perturbation can never move nothing.
 */
export function declOf(rel, doc, name) {
  const found = (() => {
    if (!isKernelFile(rel)) return doc[name];
    const [head, field] = name.split('.');
    if (field !== undefined) return doc.controls?.find((c) => c.table === head && c.name === field)?.travel;
    return doc.controls?.find((c) => !c.table && !isUse(c) && controlGlobal(rel, c) === head) ?? doc.tables?.[head] ?? doc.aggregates?.[head] ?? doc.constants?.[head];
  })();
  if (found === undefined) throw new Error(`${rel} declares no ${name}`);
  return found;
}

/** Remove the declaration of item `name` from a kernel file (a control, a table with its controls, an aggregate, a constant). */
export function dropDecl(rel, doc, name) {
  declOf(rel, doc, name);
  if (!isKernelFile(rel)) { delete doc[name]; return; }
  doc.controls = (doc.controls ?? []).filter((c) => !(c.table === name || (!c.table && controlGlobal(rel, c) === name)));
  for (const s of ['tables', 'aggregates', 'constants']) if (doc[s]) delete doc[s][name];
}

/**
 * Edit one data file of a scratch copy in place: `fn(doc, at)` mutates the parsed document, `at(name)` being
 * declOf on it.
 */
export function editData(dataDir, rel, fn) {
  const p = join(dataDir, rel);
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  fn(doc, (name) => declOf(rel.startsWith('data/') ? rel : `data/${rel}`, doc, name));
  writeFileSync(p, `${JSON.stringify(doc, null, 2)}\n`);
}

/** The data as `{ rel: text }` with `fn(docsByRel, at)` applied, `at(rel, name)` being declOf, for loadData(null, texts). */
export function texts(fn) {
  const data = loadData(UNION);
  const docs = Object.fromEntries(data.files.map((f) => [f.rel, JSON.parse(f.text)]));
  fn?.(docs, (rel, name) => declOf(rel, docs[rel], name));
  return Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, JSON.stringify(v)]));
}

export const resolvedOf = (t) => resolveData(loadData(null, t));

/** A C render with its doxygen prose taken out (the blocks above a define, the trailing member lines), for a test of the declarations' adjacency. */
export const undocumented = (c) => c.replace(/^ *\/\*\*[\s\S]*?\*\/\n/gm, '').replace(/^\/\/\/ @[{}]\n/gm, '').replace(/ \/\/\/<.*$/gm, '');

/**
 * The files `npm pack` lists for this package, from a staged copy of the tree: `npm pack` runs prepack (`npm run build`)
 * even with --ignore-scripts, and run in ROOT it rewrote lib/*.mjs while the suite's other files loaded them
 * (omx-contract#39).
 */
export function packedFiles() {
  const stage = scratchDir('omx-contract-pack-');
  cpSync(ROOT, stage, { recursive: true, filter: (src) => !/\/(node_modules|\.git)(\/|$)/.test(src) });
  const pkg = JSON.parse(readFileSync(join(stage, 'package.json'), 'utf8'));
  for (const k of ['prepare', 'prepack', 'postpack']) delete pkg.scripts?.[k];
  writeFileSync(join(stage, 'package.json'), JSON.stringify(pkg, null, 2));
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: stage, stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out)[0].files.map((f) => f.path);
}

/**
 * The package a domain directory names as its owner, its document's info.x-owner: the package install-contract-dir.sh
 * --domain installs it for (#88). Test plumbing for installs whose subject is not the binding itself.
 */
export const domainOwner = (dir) => JSON.parse(readFileSync(join(dir, `${dir.replace(/\/+$/, '').split('/').pop()}.json`), 'utf8')).info['x-owner'];

/**
 * omx-contract's own domains read beside data/ (lib/data.mjs TREE_DOMAINS: `param`, the standard parameter words, and
 * `law`, the law vocabulary) installed into the contract directory `root`, as `make install` does beside data/.
 * PRE: `root` is a path a contract directory may be written at; `tool` a checkout of this tool (this one by default).
 * POST: every TREE_DOMAINS domain of `tool` is installed under `root` as omx-contract's (install-contract-dir.sh --domain;
 * its non-zero exit throws).
 */
/**
 * Installs omx-contract into the contract directory `root` as its Makefile does (W12): data/ declares no item since its
 * last two files moved to their owners, so omx-contract is a package of domains only, its manifest naming its
 * TREE_DOMAINS (install-contract-dir.sh --owner). The domains themselves are installedTreeDomains' to install.
 */
export function installOmxContract(root, tool = ROOT) {
  execFileSync('sh', [join(tool, 'tools/install-contract-dir.sh'), '--owner', 'omx-contract', packageVersion(tool), root, ...TREE_DOMAINS], { stdio: 'ignore' });
}

export function installTreeDomains(root, tool = ROOT) {
  for (const d of TREE_DOMAINS) execFileSync('sh', [join(tool, 'tools/install-contract-dir.sh'), '--domain', join(tool, 'contract.d', d), root, 'omx-contract'], { stdio: 'ignore' });
}

/**
 * omx-clap's hosting/verb-hosts.json byte for byte (V29): HOSTING_VERB_HOSTS, the hosts a verb's implementedBy names.
 * A fixture, so omx-contract neither builds nor tests against omx-clap: a read with verbs needs it, and has no fallback.
 */
export const VERB_HOSTS_FIXTURE = join(ROOT, 'test/fixtures/hosting-verb-hosts');

/** Installs the verb hosts fixture into the contract directory `root` as omx-clap's, at 3/omx-clap/hosting/verb-hosts.json. */
export function installVerbHosts(root) {
  execFileSync('sh', [join(ROOT, 'tools/install-contract-dir.sh'), 'omx-clap', '0.34.0', VERB_HOSTS_FIXTURE, root, 'data'], { stdio: 'ignore' });
}

/**
 * A provenance line of a render: a ts module's GENERATED line and an item's `@see`, a C header's
 * `/* ITEM (<path>) *\/`. The one kind of line a render of a domain's data form may differ in from the data render
 * (docs/render.md, omx-contract#241).
 */
export const PROVENANCE = /^(\/\/ GENERATED by .* from .*, do not edit\.| \* @see \S+|\/\* [A-Z][A-Z0-9_]* \(\S+\) \*\/)$/;

/**
 * A data render as the render of the same files rebuilt from a domain reads: on every provenance line, each of `rels`
 * (the data/<x-file> paths the domain rebuilds; longest first, so no path replaces part of another) becomes `doc`,
 * the domain document. Every other line, the owner's own words among them, is left as it is.
 */
export const provenanceTo = (text, rels, doc) => {
  const order = [...rels].sort((a, b) => b.length - a.length);
  return text.split('\n').map((l) => (PROVENANCE.test(l) ? order.reduce((t, rel) => t.replaceAll(rel, doc), l) : l)).join('\n');
};

/** The provenance lines of a render that name one of `paths`. */
export const provenanceNaming = (text, paths) => text.split('\n').filter((l) => PROVENANCE.test(l) && paths.some((p) => l.includes(p)));
