#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * omx-contract — the declarations as data, validated and rendered.
 *
 * The subcommands and what each takes are lib/usage.mts, which prints them and holds every command line to them.
 *
 * <input> is `--data <dir>` (the bundled data/ by default), or a contract directory (docs/contract-dir.md):
 * `--contract-dir <dir>`, or `--installed` ($OMX_CONTRACT_PATH, else pkg-config), each with `--needs
 * <package>@'>= x.y.z'` repeatable. A refusal of the reader prints its CONTRACT_CODES code first on the line, and as
 * JSON on stdout with `--json`.
 *
 * Exit 0 is a pass, 1 a failure naming what failed, 2 a usage or environment error (never a pass).
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTRACT_CODES, ContractRefusal, refuse } from '../lib/codes.mjs';
import { SCHEMA_MAJOR, contractVersion, installedSchemaUrl, loadContractDir, runtimeOnlyFile } from '../lib/contract-dir.mjs';
import { FILE_KEYS, KERNEL_SECTIONS, entriesOf, SIDE_FILES, isKernelFile, kernelDocOf, loadData, packageVersion, resolveData, TREE_DOMAINS } from '../lib/data.mjs';
import { domainCheckReport } from '../lib/domain-check.mjs';
import { domainDataFiles, domainLeaf, domainPath, readDomain, requiresNames } from '../lib/domain.mjs';
import { checkLinks, linksOf, sourcesOf } from '../lib/links.mjs';
import { formatFile } from '../lib/fmt.mjs';
import { classify, classifySchema, refusal, schemaVersionProblem, sinceProblems } from '../lib/semver.mjs';
import { fileProblems, validateData } from '../lib/validate.mjs';
import { descriptionGrammarProblems } from '../lib/description-grammar.mjs';
import { lineFinder, unitGate, unitProblems } from '../lib/units.mjs';
import { catalogKeys, catalogProblems } from '../lib/catalog.mjs';
import { admit, catalogText, releaseProblems, toMake, unreachedProblems } from '../lib/translate.mjs';
import { placeholdersOf } from '../lib/placeholders.mjs';
import { BASE_MODULE, checkInstalled, checkNames, moduleOfTree, tableProblems } from '../lib/naming.mjs';
import { allWordItems, restatedFindingsOf, wordItems } from '../lib/restated-words.mjs';
import { migrateNames, migrateTableProblems, rowProblems } from '../lib/naming-migrate.mjs';
import { renderC } from '../render/c.mjs';
import { domainCodesC } from '../render/codes.mjs';
import { hintsHeader, renderHintsHeader, renderLv2 } from '../render/hints.mjs';
import { renderMd } from '../render/md.mjs';
import { renderJson } from '../render/json.mjs';
import { renderOwnerTs, renderTs } from '../render/ts.mjs';
import { renderShapes, shapePaths } from '../render/shapes.mjs';
import { USAGE, Usage, readArgs } from '../lib/usage.mjs';
import { isMain } from '../lib/entry.mjs';
import { DOMAIN_BASE, textForm } from '../lib/text-form.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function opt(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Usage(`${name} needs a value`);
  return argv[i + 1];
}

/** Every value of a repeatable option. */
function opts(argv, name) {
  const out = [];
  argv.forEach((a, i) => {
    if (a !== name) return;
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Usage(`${name} needs a value`);
    out.push(argv[i + 1]);
  });
  return out;
}

/**
 * The domain `--with-domain` names, a domain directory: its name, document, text and path. The name is the path after the
 * last `contract.d/`, as install-contract-dir.sh --domain names it (`contract.d/plugin-hostd/grouping` is the domain
 * plugin-hostd/grouping); a directory under no contract.d/ is named by its own name.
 * PRE: `withDomain` is the option's value (a directory with no such document is a Usage thrown).
 * POST: a DomainSource (lib/contract-dir.mjs), `doc` what `text` parses to.
 */
function domainArg(withDomain) {
  assert.ok(typeof withDomain === 'string' && withDomain !== '', 'domainArg: PRE broken: the option has a value');
  const ddir = resolve(withDomain);
  const at = ddir.lastIndexOf('/contract.d/');
  const name = at < 0 ? basename(ddir) : ddir.slice(at + '/contract.d/'.length);
  const path = join(ddir, `${domainLeaf(name)}.json`);
  if (!existsSync(path)) throw new Usage(`--with-domain ${withDomain}: no ${domainLeaf(name)}.json, the document of the domain ${name}`);
  const text = readFileSync(path, 'utf8');
  const doc = JSON.parse(text);
  assert.ok(doc && typeof doc === 'object', 'domainArg: POST broken: a domain document is an object');
  return { name, doc, text, path };
}

/**
 * The read of a data directory with the tool's own `contract` domain beside it (`contract.d/contract/contract.json`):
 * the domain's items but the table the tool reads raw, as ONE file `contract/contract.json`, the place and order an
 * installed tree reads it at, so the render of data/ and the render of the installed tree agree (docs/contract-dir.md).
 * PRE: `data` is the read of the data directory `dir`.
 * POST: `data` itself where the tree has no such item, else the read with that file in it and every item of `data`.
 */
function withToolDomain(data, dir) {
  assert.ok(Array.isArray(data?.files) && typeof dir === 'string', 'withToolDomain: PRE broken: a read and its directory');
  const path = join(dir, '..', 'contract.d/contract/contract.json');
  if (!existsSync(path)) return data;
  const { doc } = readDomain('contract', JSON.parse(readFileSync(path, 'utf8')), installedSchemaUrl(SCHEMA_MAJOR), SCHEMA_MAJOR);
  const { [TOOL_TABLE]: _table, ...rest } = doc;
  if (!Object.keys(rest).some((k) => !FILE_KEYS.includes(k))) return data;
  const rel = 'contract/contract.json';
  const files = [{ rel, text: JSON.stringify(rest), doc: rest, source: 'contract.d/contract/contract.json' }, ...data.files].sort((a, b) => (a.rel < b.rel ? -1 : 1));
  const items = new Map();
  for (const f of files) for (const [name, item] of entriesOf(f.rel, f.doc)) items.set(name, { name, rel: f.rel, item, ...(f.source === undefined ? {} : { source: f.source }) });
  assert.ok([...data.items.keys()].every((k) => items.has(k)), 'withToolDomain: POST broken: every item of the read stays');
  return { files, items, domains: data.domains };
}

/** Whether the input is a contract directory rather than a data directory. */
const fromContractDir = (argv) => argv.includes('--installed') || argv.includes('--contract-dir');

/**
 * A read as load() returns it, held to its POST.
 * PRE: none. POST: returns `read` itself when it holds `files` and `domains`, arrays, and `items`, a Map; an assertion error otherwise.
 */
function ensureRead(read) {
  assert.ok(Array.isArray(read?.files) && Array.isArray(read.domains) && read.items instanceof Map, 'load: a read holds its files and domains (arrays) and its items (a Map)');
  return read;
}

/**
 * The input of a command: an installed or named contract directory (`--installed`, `--contract-dir`, with `--needs` and
 * `--with-domain`), else the data directory (`--data`, else the tree's data/), its domains rebuilt beside it.
 * PRE: `argv` is the command's arguments; `--data` beside a contract directory, a malformed `--needs`, a missing data
 * directory and a file both in the data directory and rebuilt from a domain are refused by a Usage thrown.
 * POST: the read, `files` an array and `items` a Map (ensureRead); a contract directory's dropped entry refuses by its code.
 */
function load(argv) {
  if (fromContractDir(argv)) {
    if (opt(argv, '--data') !== undefined || (argv.includes('--installed') && argv.includes('--contract-dir'))) throw new Usage('--data, --contract-dir and --installed are three inputs: name one');
    const needs = {};
    for (const n of opts(argv, '--needs')) {
      const m = /^([^@]+)@(.+)$/.exec(n);
      if (!m || !textForm('name').test(m[1])) throw new Usage(`--needs ${n} is not <package>@'>= x.y.z'`);
      needs[m[1]] = m[2];
    }
    const dir = argv.includes('--installed') ? undefined : resolve(opt(argv, '--contract-dir'));
    // a domain in its data form, its rebuilt files joining the installed package its x-owner names (docs/render.md)
    const read = loadContractDir({ dir, needs, withDomains: opts(argv, '--with-domain').map(domainArg) });
    // A build tool never renders from a read that dropped something: the drop is a RUNTIME mercy (owner ruling 2026-12-06),
    // a gate refuses by the first dropped entry's code.
    for (const r of read.runtimeOnly) console.error(`omx-contract: ${r.file}: ${r.message}`);
    const [first] = read.refusals;
    if (first) { const name = Object.keys(CONTRACT_CODES).find((k) => CONTRACT_CODES[k] === first.rule); if (name) refuse(name, first.file, first.message); }
    return ensureRead(read);
  }
  if (argv.includes('--needs')) throw new Usage('--needs is a floor on an installed package: name --installed or --contract-dir');
  const dir = resolve(opt(argv, '--data') ?? join(ROOT, 'data'));
  if (!existsSync(dir)) throw new Usage(`no data directory ${dir}`);
  const withDomains = opts(argv, '--with-domain');
  if (!withDomains.length) return ensureRead(withToolDomain(loadData(dir), dir));
  // the data files the domains were made from, beside the files still in data/ (docs/render.md): one read, unchanged
  // renders; --with-domain repeats, so two domains of one owner (an item of one naming an item of the other) read as one
  const texts = Object.fromEntries(loadData(dir).files.map((f) => [f.rel, f.text]));
  // a rebuilt file's provenance is its domain's document, as the --installed form names it (omx-contract#241)
  const sources = {};
  const read = [];
  const named = withDomains.map(domainArg);
  for (const source of named) {
    const { name, doc: raw } = source;
    readDomain(name, raw, installedSchemaUrl(SCHEMA_MAJOR), SCHEMA_MAJOR);
    for (const [file, text] of Object.entries(domainDataFiles(name, raw))) {
      const rel = `${basename(dir)}/${file}`; // the place the file had in the data directory, as loadData names it
      if (rel in texts) throw new Usage(`${rel} is in ${dir} and rebuilt from the domain ${name}: one source per file`);
      texts[rel] = text;
      sources[rel] = `contract.d/${domainPath(name)}`;
    }
    const { file, left } = runtimeOnlyFile(source, raw.info['x-owner']);
    for (const l of left) console.error(`omx-contract: ${l.file}: ${l.message}`);
    // a tree domain beside the data directory (TREE_DOMAINS) is in the read already: the same document, or two sources
    if (file && !(file.rel in texts)) read.push(file);
    else if (file && join(dir, '..', file.source) !== source.path) throw new Usage(`${source.path} and ${join(dir, '..', file.source)} are two documents of the domain ${name}: one source per domain`);
  }
  // the documents judged as written: the ones named, and the tree's own but for those the options name
  const own = loadData(dir).domains.filter((d) => !named.some((w) => w.name === d.name));
  return ensureRead({ ...loadData(dir, texts, sources, read), domains: [...own, ...named.map(({ name, doc, path }) => ({ name, rel: domainPath(name), doc, path }))] });
}

/**
 * CONTRACT_CODES as a loaded file in its data form, rebuilt from the `contract` domain beside the data directory
 * (`contract.d/contract/contract.json`, the tree of omx-contract itself). A tree with no such domain has no table.
 */
function toolFiles(argv) {
  if (fromContractDir(argv)) return [];
  const dir = resolve(opt(argv, '--data') ?? join(ROOT, 'data'));
  const rel = 'contract.d/contract/contract.json';
  if (!existsSync(join(dir, '..', rel))) return [];
  const text = domainDataFiles('contract', JSON.parse(readFileSync(join(dir, '..', rel), 'utf8')))['codes.json'];
  return [{ rel, text, doc: { $schema: '../../schema/omx-contract.schema.json', ...JSON.parse(text) } }];
}

/** The owner's catalogs beside its data directory (`catalogs/<lang>.json`, lib/catalog.mjs), as loaded files. */
function catalogFiles(argv) {
  const named = opt(argv, '--catalogs');
  if (named === undefined && fromContractDir(argv)) return [];
  const dir = named !== undefined ? resolve(named) : join(resolve(opt(argv, '--data') ?? join(ROOT, 'data')), '..', 'catalogs');
  if (named !== undefined && !existsSync(dir)) throw new Usage(`no catalogs directory ${dir}`);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const text = readFileSync(join(dir, f), 'utf8');
    return { rel: relative(join(dir, '..'), join(dir, f)), doc: JSON.parse(text) };
  });
}

/**
 * The catalogs of the domains of a read, `<domain>/catalogs/<lang>.json` beside each document (docs/contract-dir.md,
 * "Domains"): installed, named by `--with-domain`, or of the tree's own contract.d/.
 * PRE: `data` is a read, its `domains` the documents.
 * POST: a list of { domain, domainDoc, owner, root, rel, doc }: the domain, its document, its info.x-owner and the
 * contract directory it was read from.
 */
function domainCatalogFiles(data) {
  assert.ok(Array.isArray(data?.domains), 'domainCatalogFiles: PRE broken: a read has its domains');
  const out = [];
  for (const { name, doc: domainDoc, path } of data.domains) {
    const dir = join(dirname(path), 'catalogs');
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) out.push({ domain: name, domainDoc, owner: domainDoc.info['x-owner'], root: rootOfDomain(dirname(path), name), rel: `${name}/catalogs/${f}`, doc: JSON.parse(readFileSync(join(dir, f), 'utf8')) });
  }
  assert.ok(out.every((c) => c.domain && c.owner), 'domainCatalogFiles: every catalog has its domain and its owner');
  return out;
}

/**
 * The contract directory the directory `dir` of the domain `name` sits in: one level up for each segment of the name.
 * PRE: `name` is not empty.
 * POST: an absolute path that holds `dir`.
 */
function rootOfDomain(dir, name) {
  assert.ok(name.length > 0, 'rootOfDomain: a domain has a name');
  const root = resolve(dir, ...name.split('/').map(() => '..'));
  assert.ok(resolve(dir).startsWith(root), 'rootOfDomain: the directory sits under it');
  return root;
}

/**
 * The domain the catalogs directory `dir` belongs to, by the document beside it (`<domain>/<last segment>.json`, whose
 * `$id` is the domain's), or undefined for an owner's `catalogs/`.
 * PRE: `dir` is an absolute path.
 * POST: { name, doc, owner, root }, the domain, its document, its info.x-owner and the contract directory it sits in, or undefined.
 */
function domainOfCatalogs(dir) {
  assert.ok(dir === resolve(dir), 'domainOfCatalogs: an absolute path');
  const home = dirname(dir);
  const file = join(home, `${basename(home)}.json`);
  if (basename(dir) !== 'catalogs' || !existsSync(file)) return undefined;
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const id = doc.$id;
  const name = typeof id === 'string' && id.startsWith(DOMAIN_BASE) ? id.slice(DOMAIN_BASE.length) : undefined;
  assert.ok(name !== '', 'domainOfCatalogs: a domain has a name');
  return name === undefined ? undefined : { name, doc, owner: doc.info?.['x-owner'], root: rootOfDomain(home, name) };
}

/** Every file under `dir`, relative to it. */
function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p));
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * The keys of the catalogs of one domain, read from its document alone, so they are the same for an installed domain,
 * one `--with-domain` names and one of the tree's own contract.d/.
 * PRE: `doc` is the document of the domain `name` (readDomain() refuses any other).
 * POST: every key names an item of the document.
 */
function domainCatalogKeys(name, doc) {
  assert.ok(name && doc && typeof doc === 'object', 'domainCatalogKeys: PRE broken: a domain has its name and its document');
  const items = Object.entries(readDomain(name, doc, installedSchemaUrl(SCHEMA_MAJOR), SCHEMA_MAJOR).doc).filter(([k]) => !FILE_KEYS.includes(k));
  const resolved = Object.assign(new Map(items.map(([n, it]) => [n, { kind: it.kind, value: it[it.kind] }])), { packageOf: new Map(items.map(([n]) => [n, name])) });
  const keys = catalogKeys(resolved, { domain: name });
  assert.ok([...keys.keys()].every((k) => resolved.has(k.split('.')[0])), 'domainCatalogKeys: POST broken: a key names its item');
  return keys;
}

/**
 * `validate`: the schema, the semantic rules, the description grammar and the catalogs of the read, one line per problem.
 * PRE: none (a usage fault is a Usage the readers throw).
 * POST: 0 with no problem printed, 1 with each problem on stderr.
 */
function cmdValidate(argv) {
  const data = load(argv);
  const tools = toolFiles(argv);
  const problems = [...validateData(data), ...tools.flatMap(fileProblems), ...descriptionGrammarProblems(data.domains)];
  const catalogs = problems.length ? [] : [...catalogFiles(argv), ...domainCatalogFiles(data)];
  const ownerOf = new Map([...(data.packages ?? [])].filter(([, p]) => p.manifest.owner !== undefined).map(([n, p]) => [n, p.manifest.owner]));
  if (catalogs.length) {
    const resolved = resolveData(data);
    const extra = tools.flatMap((f) => Object.entries(f.doc).filter(([, v]) => v && typeof v === 'object' && v.kind));
    // from a contract directory, a catalog's keys are its owner's package's codes and words only; a domain's own catalog holds its domain's, as the reader looks them up
    for (const c of catalogs.filter((x) => x.domain !== undefined)) if (c.doc?.owner !== c.owner) problems.push({ file: c.rel, item: 'owner', rule: 'catalog-schema', message: `owner ${JSON.stringify(c.doc?.owner)} is not ${c.owner}, the info.x-owner of the domain it sits in` });
    for (const c of catalogs) problems.push(...catalogProblems(c.rel, c.doc, c.domain !== undefined ? domainCatalogKeys(c.domain, c.domainDoc) : catalogKeys(resolved, { extra, ownerOf, ...(data.packages ? { owner: c.doc?.owner } : {}) })));
    if (!problems.length) for (const [domain, root] of new Map(catalogs.filter((x) => x.domain !== undefined).map((x) => [x.domain, x.root]))) problems.push(...unreachedProblems(root, domain));
  }
  for (const p of problems) console.error(`${p.file}: ${p.item}: ${p.rule}: ${p.message}`);
  if (problems.length) {
    assert.ok(problems.every((p) => p.rule), 'cmdValidate: every problem names its rule');
    return 1;
  }
  const where = data.packages ? ` from ${data.packages.size} packages of ${data.roots.join(':')}` : '';
  console.log(`omx-contract validate: ${data.items.size} items in ${data.files.length} files${where}, valid${tools.length ? ` (and ${tools.map((f) => f.rel).join(', ')})` : ''}${catalogs.length ? `, ${catalogs.length} catalog${catalogs.length === 1 ? '' : 's'}` : ''}`);
  return 0;
}

/**
 * `domain check <new.json> <committed.json>`: the domain check of omx-contract#124, one line per problem.
 * PRE: the words are `check` and two JSON documents (anything else is a Usage thrown).
 * POST: 0 and the shifts on stdout, or 1 with each problem on stderr.
 */
function cmdDomain(argv, [command, next, committed]) {
  if (command !== 'check') throw new Usage(command ? `unknown domain command ${command}` : 'domain needs a command: check');
  if (!next || !committed) throw new Usage('domain check takes two documents: <new.json> <committed.json>');
  const read = (f) => {
    try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { throw new Usage(`${f}: ${e.message}`); }
  };
  const { problems, shifts } = domainCheckReport(read(next), read(committed));
  assert.ok([...problems, ...shifts].every((p) => typeof p === 'string'), 'cmdDomain: POST broken: each problem and shift is one line');
  for (const p of problems) console.error(p);
  if (problems.length) return 1;
  for (const s of shifts) console.log(s);
  console.log(`omx-contract domain check: PASS ${next} against ${committed}`);
  return 0;
}

function cmdFmt(argv) {
  const check = argv.includes('--check');
  // a tree of domain documents is written; a package's files are listed by hash, so an installed directory is only checked
  if (fromContractDir(argv) && !check && (argv.includes('--installed') || filesUnder(resolve(opt(argv, '--contract-dir'))).some((f) => f.endsWith('MANIFEST.json')))) throw new Usage('fmt writes a tree, never an installed contract directory: add --check');
  const dir = resolve(opt(argv, '--data') ?? join(ROOT, 'data'));
  const data = load(argv);
  const files = data.files;
  let bad = 0;
  for (const f of files) {
    const want = formatFile(f);
    if (want === f.text) continue;
    const name = f.pkg ? `${f.pkg}: ${f.rel}` : f.rel;
    if (check) { console.error(`omx-contract fmt --check: ${name} is not in the one formatting`); bad++; } else writeFileSync(f.path ?? join(dir, '..', f.rel), want);
  }
  if (bad) return 1;
  console.log(`omx-contract fmt${check ? ' --check' : ''}: ${files.length} files formatted`);
  return 0;
}

/** The reader's own table: an item of the `contract` domain that renders only as omx-contract/codes.h, in no whole-read render. */
const TOOL_TABLE = 'CONTRACT_CODES';
/** The data file the tool reads raw for its own table (toolFiles). */
const TOOL_TABLE_FILE = 'codes.json';

/**
 * The resolved items a render or an owner's catalogs hold: every item of the read but those read at run time only (the
 * items of a `--with-domain` domain that name no `x-file`, docs/render.md). They are resolved with the others first, as
 * an item may refer to one.
 * PRE: `data` is a read. POST: no item of a `runtimeOnly` file is left.
 */
function resolvedForRender(data) {
  ensureRead(data);
  const resolved = resolveData(data);
  for (const it of data.items.values()) if (it.runtimeOnly) resolved.delete(it.name);
  assert.ok([...resolved.keys()].every((n) => !data.items.get(n)?.runtimeOnly), 'resolvedForRender: POST broken: an item read at run time only is in no render');
  return resolved;
}

/** Each item's effective source (its own, else its file's; a domain item's x-source), as `links` reads it, for the md pages. */
const mdSources = (data) => new Map(sourcesOf(data).map((s) => [s.name, s.source]));

/**
 * The files a render of `target` writes from the read `argv` names: `[{ path, text }]`, relative to --out. A domain
 * (`--package <domain>`) renders its codes header only, under its owner's directory (docs/naming.md).
 * PRE: none (an unknown target, or a domain asked for any target but c, is a Usage thrown).
 * POST: the target's files, nothing written; the read is not changed.
 */
export function renderTarget(target, argv) {
  const data = load(argv);
  const resolved = resolvedForRender(data);
  const pkg = opt(argv, '--package');
  if (pkg !== undefined) {
    // An owner renders its own, framed by its files' render words: from a contract directory that package's files,
    // from a data directory (the owner's tree) every file.
    if (data.packages && !data.packages.has(pkg)) throw new Usage(`no package ${pkg} is installed`);
    // the reference pages of the package's items (docs/render.md, #202)
    if (target === 'md') { resolved.delete(TOOL_TABLE); return renderMd(resolved, { pkg, fallback: pkg, sources: mdSources(data) }); }
    const files = data.files.filter((f) => (f.pkg ?? pkg) === pkg && !f.runtimeOnly);
    // a domain's owner, as its info.x-owner names it: the hint carriers render for the package that owns the domain
    // declaring the hints (W12 D2), plugin-hostd-protocol's resource domain
    const ownerOf = (p) => data.packages?.get(p)?.manifest?.owner;
    const hintsC = () => { const h = renderHintsHeader(resolved, { pkg, ownerOf }); return h ? [{ path: hintsHeader(pkg), text: h }] : []; };
    if (target === 'lv2') {
      const ttl = renderLv2(resolved, { pkg, ownerOf });
      if (ttl.length) return ttl;
      throw new Usage(`${pkg} owns no resource hints: --package renders lv2 for the package whose domain declares them`);
    }
    // A domain is read at run time: its one render is its codes header (docs/render.md), and the hint carriers of the
    // hints it owns
    const marked = data.packages?.get(pkg)?.codes;
    if (marked !== undefined) {
      if (target === 'c') return [...domainCodesC(resolved, pkg, marked, data.packages.get(pkg).manifest?.owner), ...hintsC()];
      throw new Usage(`${pkg} is a domain: it renders its codes header only (--target c), its words are read at run time`);
    }
    // the reader's own table renders only as the contract domain's codes header (above), never in its owner's
    resolved.delete(TOOL_TABLE);
    if (target === 'c') return renderC(resolved, { pkg, ownerOf });
    if (target === 'ts') return renderOwnerTs(resolved, pkg, files);
    throw new Usage('the json render is the whole read, named @openmixer/omx-contract: --package renders c, ts and, for the owner of the resource hints, lv2');
  }
  // The reader's own table is no declaration: the installed `contract` domain holds it (docs/contract-dir.md, "The refusal codes"),
  // and no whole-read render carries it, as the render of data/ never reads it (its one render is omx-contract/codes.h).
  // The domain's other items render on both paths.
  resolved.delete(TOOL_TABLE);
  if (target === 'c') return renderC(resolved);
  if (target === 'ts') return renderTs(resolved);
  if (target === 'json') return renderJson(resolved, contractVersion(data, packageVersion(ROOT)));
  if (target === 'lv2') return renderLv2(resolved);
  if (target === 'md') return renderMd(resolved, { sources: mdSources(data) });
  // the declarations have no Python render since the format terms left (V27b): py renders the shapes only
  if (target === 'py') throw new Usage('render --target py renders the shapes only: add --shapes');
  throw new Usage(`unknown target ${target} (c, ts, json, lv2, md, py --shapes)`);
}

/** The target and --out of a render, checked. */
function renderArgs(argv) {
  const target = opt(argv, '--target');
  const out = opt(argv, '--out');
  if (!target || !out) throw new Usage('render needs --target <c|ts|json|lv2|md|py> and --out <dir>');
  return { target, out };
}

function cmdRender(argv) {
  // --shapes: the document shapes (docs/shapes.md), rendered beside the declarations' files from shapes/ (or --shapes-dir);
  // its generators answer later, every other render answers now, as before
  if (argv.includes('--shapes')) return cmdRenderShapes(argv);
  const { target, out } = renderArgs(argv);
  return finishRender(target, out, renderTarget(target, argv), argv, false);
}

async function cmdRenderShapes(argv) {
  const { target, out } = renderArgs(argv);
  if (!['c', 'ts', 'py'].includes(target)) throw new Usage(`render --shapes renders c, ts and py, not ${target}`);
  return finishRender(target, out, await renderShapes(target, ROOT, opt(argv, '--shapes-dir')), argv, true);
}

/**
 * Write the files under --out, or with --check hold the directory to them byte for byte.
 * PRE: `files` is an array of `{ path, text }`, both strings; anything else is a TypeError thrown.
 * POST: returns 1 when --check finds a file missing, differing or extra, else 0; after a write, each file reads back
 * byte for byte as its text (an assertion error otherwise).
 */
function finishRender(target, out, files, argv, shapes) {
  if (!Array.isArray(files) || !files.every((f) => typeof f?.path === 'string' && typeof f.text === 'string')) throw new TypeError('finishRender: files are { path, text } strings');
  const shapesDir = opt(argv, '--shapes-dir');
  const dir = resolve(out);
  if (argv.includes('--check')) {
    const bad = [];
    for (const f of files) {
      const p = join(dir, f.path);
      if (!existsSync(p)) bad.push(`${f.path} is missing`);
      else if (readFileSync(p, 'utf8') !== f.text) bad.push(`${f.path} differs`);
    }
    // An owner's header sits in its own tree among files the render does not write: only the whole render owns its directory.
    const scope = '';
    const named = new Set(files.map((f) => f.path));
    // include/ also holds the hand-written C of the package (not rendered), which the npm tarball and the -devel packages ship beside the renders
    if (target === 'c') for (const h of ['json_write', 'domain', 'check']) named.add(`${BASE_MODULE}/${h}.h`);
    // the json, lv2 and py renders are committed side by side (share/omx-contract/): each knows the others' files. A
    // package's render owns no directory (no extra file is named below), and has no json render to ask (W12 D2: an
    // owner's lv2 is its hints' Turtle alone)
    if (opt(argv, '--package') === undefined && (['json', 'lv2', 'py'].includes(target) || (shapes && target === 'py'))) {
      for (const t of ['json', 'lv2']) for (const f of renderTarget(t, argv)) named.add(f.path);
      // share/omx-contract/ also holds the hand-written Python catalog and position-law readers (not rendered)
      named.add('omx_contract_catalog.py');
      named.add('omx_contract_scale.py');
      // and the language list (hand-written: the languages every owner ships a catalog of, omx-contract#21)
      named.add('languages.json');
      // and the CLAP kind vectors (hand-written goldens, docs/descriptors.md; omx-contract#70)
      named.add('clap-kind-vectors.json');
      // and the shapes' Python renders (docs/shapes.md), committed beside them
      for (const p of shapePaths(ROOT, 'py', shapesDir)) named.add(p);
    }
    // the shapes' renders (docs/shapes.md) are committed beside the declarations' for c, ts and py: each check knows the other's files
    if (['c', 'ts'].includes(target)) for (const p of shapePaths(ROOT, target, shapesDir)) named.add(p);
    if (shapes && ['c', 'ts'].includes(target)) for (const f of renderTarget(target, argv)) named.add(f.path);
    if (opt(argv, '--package') === undefined) for (const rel of filesUnder(join(dir, scope))) if (!named.has(join(scope, rel))) bad.push(`${join(scope, rel)} is extra`);
    for (const b of bad) console.error(`omx-contract render --check: ${out.replace(/\/$/, '')}/${b}`);
    if (bad.length) return 1;
    console.log(`omx-contract render --target ${target}${shapes ? ' --shapes' : ''} --check: ${files.length} files byte-identical under ${out}`);
    return 0;
  }
  for (const f of files) {
    mkdirSync(dirname(join(dir, f.path)), { recursive: true });
    writeFileSync(join(dir, f.path), f.text);
  }
  assert.ok(files.every((f) => readFileSync(join(dir, f.path), 'utf8') === f.text), 'finishRender: every file written reads back as its text');
  console.log(`omx-contract render --target ${target}${shapes ? ' --shapes' : ''}: wrote ${files.length} files under ${out}`);
  return 0;
}

/**
 * The data of a git tag, as `{ rel: text }`. A tag released before 2.0.0 wrote its kernel files as flat item maps;
 * each is restated in the kernel-file shape (kernelDocOf, the inverse of the expansion the loader reads), so the
 * comparison is between the items the two releases declare.
 */
function dataAtTag(tag) {
  const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try { git('rev-parse', '--verify', `${tag}^{commit}`); } catch { throw new Usage(`no tag ${tag} in ${ROOT}`); }
  const texts = {};
  // a tag before the contract domain still holds its refusal table as data/codes.json, which is no declaration
  const isData = (p) => p.endsWith('.json') && p !== 'data/codes.json' && !SIDE_FILES.some((f) => p === `data/${f}`);
  for (const rel of git('ls-tree', '-r', '--name-only', tag, '--', 'data').split('\n').filter(isData)) {
    const text = git('show', `${tag}:${rel}`);
    let doc;
    try { doc = JSON.parse(text); } catch { texts[rel] = text; continue; }
    if (!isKernelFile(rel) || KERNEL_SECTIONS.some((k) => k in doc)) { texts[rel] = text; continue; }
    const { $schema, ...items } = doc;
    texts[rel] = JSON.stringify({ $schema, ...kernelDocOf(rel, Object.entries(items)) });
  }
  // the domains the data read takes beside data/ (lib/data.mjs TREE_DOMAINS), as that read names them
  for (const name of TREE_DOMAINS) {
    const at = `contract.d/${name}/${name}.json`;
    if (!git('ls-tree', '--name-only', tag, '--', at).trim()) continue;
    // a released tree, read as it was released: the id spelling rules added since are not held against it
    const { doc } = readDomain(name, JSON.parse(git('show', `${tag}:${at}`)), '../schema/omx-contract.schema.json', 0, { released: true });
    texts[`${name}/${name}.json`] = JSON.stringify(doc);
  }
  return texts;
}

/** The domain documents of contract.d/ at `tag`, by name (contract.d/<name>/<name>.json), as committed. */
function domainsAtTag(tag) {
  const git = (...a) => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const out = {};
  for (const rel of git('ls-tree', '-r', '--name-only', tag, '--', 'contract.d').split('\n')) {
    const m = /^contract\.d\/([^/]+)\/\1\.json$/.exec(rel);
    if (m) out[m[1]] = JSON.parse(git('show', `${tag}:${rel}`));
  }
  return out;
}

/** The domain documents of contract.d/ in the tree `root`, by name. */
function domainsOf(root) {
  const dir = join(root, 'contract.d');
  const out = {};
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name, `${name}.json`);
    if (existsSync(p)) out[name] = JSON.parse(readFileSync(p, 'utf8'));
  }
  return out;
}

const RANKS = { none: 0, patch: 1, minor: 2, major: 3 };

/**
 * `semver`: what changed since a previous release, one line per change, and whether the version covers it. The release is
 * a tag of this tree, or a data directory at a version; `--report` never refuses, `--schema-version` judges the version
 * of the schema alone.
 * PRE: one previous release, of this tree's major (anything else is a Usage thrown).
 * POST: 0 when the version covers every change, 1 with the reason on stderr.
 */
function cmdSemver(argv, [tag]) {
  const fromDir = opt(argv, '--from-dir');
  const report = argv.includes('--report');
  let prev;
  let prevSchema;
  let from;
  if (fromDir) {
    if (tag !== undefined) throw new Usage('a previous tag and --from-dir are two releases to compare with: name one');
    from = opt(argv, '--from-version');
    if (!from) throw new Usage('--from-dir needs --from-version');
    prev = loadData(resolve(fromDir));
  } else {
    if (!tag) throw new Usage('semver needs the previous tag');
    // one major line (the owner ruling of 2026-11-25): a tag of another major is no previous release of this tree, and
    // its documents are of another format; the release gate picks the tag with tools/previous-tag.sh
    const mine = opt(argv, '--version') ?? packageVersion(ROOT);
    const tagMajor = /^v?(\d+)\./.exec(tag)?.[1];
    if (tagMajor !== undefined && tagMajor !== mine.split('.')[0]) throw new Usage(`semver ${tag}: a tag of the major ${tagMajor}, and this tree is ${mine}, of the major ${mine.split('.')[0]}: semver compares within one major (tools/previous-tag.sh names the previous release)`);
    from = tag;
    prev = loadData(null, dataAtTag(tag));
    try {
      prevSchema = JSON.parse(execFileSync('git', ['-C', ROOT, 'show', `${tag}:schema/omx-contract.schema.json`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }));
    } catch { prevSchema = undefined; }
  }
  // --schema-version: only whether the version the schema states carries its changes since the tag. The package's own
  // version moves at the release; this one moves with the change, so it holds on any commit
  if (argv.includes('--schema-version')) {
    if (!prevSchema) throw new Usage(`semver --schema-version: no schema at ${from}`);
    const nextSchema = JSON.parse(readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8'));
    const problem = schemaVersionProblem(prevSchema, nextSchema);
    console.log(JSON.stringify({ from: prevSchema['x-omx-schema-version'], to: nextSchema['x-omx-schema-version'], ok: !problem }));
    if (problem) { console.error(`omx-contract semver: ${problem}`); return 1; }
    return 0;
  }
  const to = opt(argv, '--version') ?? packageVersion(ROOT);
  const data = classify(resolveData(prev), resolveData(load(argv)));
  const changes = [...data.changes];
  let level = data.level;
  let schemaWhy = null;
  if (prevSchema) {
    const nextSchema = JSON.parse(readFileSync(join(ROOT, 'schema/omx-contract.schema.json'), 'utf8'));
    const sc = classifySchema(prevSchema, nextSchema);
    changes.push(...sc.changes);
    if (RANKS[sc.level] > RANKS[level]) level = sc.level;
    // the schema carries its own version: a changed schema needs it bumped by what its changes need, once the package is
    if (sc.level !== 'none' && to !== from.replace(/^v/, '')) schemaWhy = refusal(sc.level, prevSchema['x-omx-schema-version'], nextSchema['x-omx-schema-version']);
  }
  // an item new since the tag says the release of its domain that ships it (#246); only against a tag, whose domains are read
  const since = fromDir ? [] : sinceProblems(domainsAtTag(from), domainsOf(ROOT), from);
  for (const c of changes) console.log(`${c.level.toUpperCase()} ${c.item}: ${c.what}`);
  assert.ok(level in RANKS && changes.every((c) => c.level in RANKS), 'cmdSemver: POST broken: every change has its level');
  const why = report ? null : (refusal(level, from, to) ?? (schemaWhy && `the schema: ${schemaWhy}`) ?? (since.length ? `x-since: ${since.join('; ')}` : null));
  console.log(JSON.stringify({ from: from.replace(/^v/, ''), to, level, changes: changes.length, ok: !why }));
  if (why) { console.error(`omx-contract semver: ${why}`); return 1; }
  return 0;
}

/**
 * `units --check <path>...`: every unit the JSON files under each path state is a PARAM_UNITS standard id
 * (lib/units.mjs; omx-contract#193). An owner runs it over its own files in its own CI, whatever their shape
 * (docs/unit-gate.md). Exit 1 names file:line, the JSON pointer and the value; exit 2 is a path that is absent,
 * a file that is no JSON, or files that state no unit at all (a wrong path is never a pass).
 * PRE: `paths` are the files and directories to read, at least one (none is a Usage thrown).
 * POST: 0 when every unit read is a standard id, 1 with each other one on stderr, 2 when nothing was measured.
 */
function cmdUnits(argv, paths) {
  if (!argv.includes('--check')) throw new Usage('units: --check is the one mode');
  if (!paths.length) throw new Usage('units --check needs at least one path');
  const files = [];
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const f of readdirSync(p).sort()) if (f !== 'node_modules' && !f.startsWith('.')) walk(join(p, f));
    } else if (p.endsWith('.json')) files.push(p);
  };
  for (const p of paths) walk(p);
  const gate = unitGate();
  let checked = 0;
  let refused = 0;
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    let doc;
    try { doc = JSON.parse(text); } catch (e) { console.error(`omx-contract units: ${f}: no JSON (${e.message})`); return 2; }
    const found = unitProblems(doc, gate);
    checked += found.checked;
    const lineOf = lineFinder(text);
    for (const p of found) {
      console.error(`${f}:${lineOf(p.key, p.value)}: ${p.message}`);
      refused++;
    }
  }
  if (!checked) { console.error(`omx-contract units: ${files.length} file${files.length === 1 ? '' : 's'} under ${paths.join(' ')} state no unit: name the owner's data`); return 2; }
  console.log(`omx-contract units: ${files.length} file${files.length === 1 ? '' : 's'}, ${checked} units, ${refused} refused`);
  assert.ok(refused <= checked, 'cmdUnits: POST broken: a refused unit was checked');
  return refused ? 1 : 0;
}

/**
 * `links`: the links of the read's items, or with `--check` whether each names something.
 * PRE: `argv` is the command's arguments; a flag that names no package or tree is refused as a usage error.
 * POST: the exit status, 1 exactly when a checked link has a problem.
 */
function cmdLinks(argv) {
  assert.ok(Array.isArray(argv), 'cmdLinks: PRE broken: the arguments are a list');
  const data = load(argv);
  const only = opt(argv, '--package');
  if (only !== undefined && !data.packages) throw new Usage('--package names a package of a contract directory');
  if (only !== undefined && !data.packages.has(only)) throw new Usage(`no package ${only} is installed`);
  if (!argv.includes('--check')) {
    for (const s of sourcesOf(data)) {
      if (only !== undefined && s.pkg !== only) continue;
      for (const l of linksOf(s.source)) console.log(`${s.name}${l.field ? `.${l.field}` : ''} ${l.role} ${l.link}${l.at ? ` at ${l.at}` : ''}`);
    }
    return 0;
  }
  const trees = {};
  for (const a of opts(argv, '--at')) {
    const m = /^([^=]+)=(.+)$/.exec(a);
    if (!m || !textForm('name').test(m[1])) throw new Usage(`--at ${a} is not <package>=<tree>`);
    trees[m[1]] = resolve(m[2]);
  }
  const root = resolve(opt(argv, '--root') ?? '.');
  if (!existsSync(root)) throw new Usage(`no tree ${root}`);
  const { problems, checked, unchecked, none } = checkLinks(data, { root, trees, requireImpl: argv.includes('--require-impl'), only });
  if (argv.includes('--json')) console.log(JSON.stringify({ problems, checked, unchecked, none }));
  for (const p of problems) console.error(`${p.code} ${p.file}: ${p.item}: ${p.link}: ${p.message}`);
  for (const u of unchecked) console.log(`omx-contract links: unchecked ${u}`);
  console.log(`omx-contract links --check: ${checked} links checked under ${root}, ${problems.length} problems, ${unchecked.length} unchecked, ${none} items with no impl link`);
  const status = problems.length ? 1 : 0;
  assert.ok((status === 1) === (problems.length > 0), 'cmdLinks: POST broken: a problem is exit 1');
  return status;
}

// ---- translate (omx-contract#21, docs/data-layout.md "Language packs") ----------------------------------------------

/**
 * Where omx-contract's data files are: `$OMX_CONTRACT_DATADIR`, else this checkout's `share/omx-contract`, else the
 * data package's place beside an installed CLI. Installed, the CLI's tree is `<prefix>/lib/omx-contract` (Makefile
 * CLIDIR) and holds no `share/`; omx-contract-data installs at `<prefix>/share/omx-contract`, two levels up from it.
 */
function dataDir() {
  if (process.env.OMX_CONTRACT_DATADIR) return process.env.OMX_CONTRACT_DATADIR;
  const checkout = join(ROOT, 'share', 'omx-contract');
  return existsSync(join(checkout, 'languages.json')) ? checkout : join(ROOT, '..', '..', 'share', 'omx-contract');
}

/** The languages a catalog is shipped in, and the test ones: the data's languages.json. */
function languageList() {
  const file = join(dataDir(), 'languages.json');
  if (!existsSync(file)) throw new Usage(`no language list at ${file}: install omx-contract-data, or name its directory in OMX_CONTRACT_DATADIR`);
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  return { shipped: doc.languages, test: doc.test ?? [] };
}

/** The language a prompt names: its English name where the runtime knows it, else its tag. */
function languageName(lang) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) ?? lang; } catch { return lang; }
}

const TRANSLATE_PROMPT = (lang) => `Translate the user-interface messages of an audio mixing console from English into ${languageName(lang)} (${lang}).
Each entry is one sentence a console, a plugin host or a panel shows to its operator.
Rules: keep every {placeholder} exactly as written, untranslated, and use each one the source uses; keep codes,
file names, units and identifiers in backticks or capitals as they are; keep the register short and plain.
Answer with one JSON object mapping each key to its translated sentence, and nothing else.`;

/** The providers that run on hardware of one's own: an alias served by any other may cost credit. */
const LOCAL_PROVIDERS = new Set(['ollama', 'ollama_chat', 'hosted_vllm', 'vllm', 'lm_studio', 'llamafile', 'xinference']);

/** A batch the router answered through a fallback to a group that costs credit. */
class PaidFallback extends Error {}

/**
 * The paid groups an alias may reach, read from a LiteLLM router before any call: its fallbacks
 * (`/router/settings`) followed from the alias, each group's providers (`/model_group/info`). A group served by a
 * provider not in {@link LOCAL_PROVIDERS}, or whose providers the router does not say, is paid. An endpoint with no
 * router settings is no router and has no fallback. Returns `{ chain, paid }`.
 */
async function routerPaidGroups({ url, key, model }) {
  const base = url.replace(/\/+$/, '').replace(/\/v1$/, '');
  const get = async (path) => {
    const res = await fetch(`${base}${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(30000) });
    return res.ok ? res.json() : undefined;
  };
  const settings = await get('/router/settings').catch(() => undefined);
  if (!settings) return { chain: [model], paid: [], local: [model] };
  const fallbacks = new Map();
  for (const f of settings?.current_values?.fallbacks ?? []) for (const [from, to] of Object.entries(f ?? {})) fallbacks.set(from, Array.isArray(to) ? to : []);
  const chain = [];
  for (const queue = [model]; queue.length;) {
    const g = queue.shift();
    if (chain.includes(g)) continue;
    chain.push(g);
    queue.push(...(fallbacks.get(g) ?? []));
  }
  const info = await get('/model_group/info').catch(() => undefined);
  const providers = new Map((info?.data ?? []).map((g) => [g.model_group, g.providers]));
  const paid = chain
    .map((g) => ({ group: g, providers: providers.get(g) }))
    .filter(({ providers: p }) => !Array.isArray(p) || p.length === 0 || p.some((x) => !LOCAL_PROVIDERS.has(x)));
  const local = chain.filter((g) => !paid.some((p) => p.group === g));
  return { chain, paid, local };
}

/** One batch through an OpenAI-compatible chat/completions endpoint: `{ model, answers }`. */
async function translateBatch({ url, key, model, lang, batch, localGroups = new Set([model]), allowPaid = false }) {
  const base = url.replace(/\/+$/, '');
  const endpoint = /\/v1$/.test(base) ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
  const entries = Object.fromEntries([...batch].map(([k, w]) => [k, { text: w.text, args: w.args }]));
  const body = {
    model,
    temperature: 0,
    max_tokens: Number(process.env.OMX_TRANSLATE_MAX_TOKENS ?? 8192),
    messages: [
      { role: 'system', content: TRANSLATE_PROMPT(lang) },
      { role: 'user', content: `Translate these entries.\n${JSON.stringify({ lang, entries })}` },
    ],
  };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Number(process.env.OMX_TRANSLATE_TIMEOUT ?? 600) * 1000),
  });
  if (!res.ok) throw new Error(`translate: ${endpoint} answered ${res.status} ${(await res.text()).slice(0, 200)}`);
  // the model as the router answered it: a LiteLLM router names the group that served the call in a header (the body
  // names the alias asked, even when a fallback answered)
  const group = res.headers.get('x-litellm-model-group');
  const fellBack = Number(res.headers.get('x-litellm-attempted-fallbacks') ?? 0) > 0;
  // a fallback is accepted only to a group proven local before the run; any other may have cost credit
  if (fellBack && !allowPaid && (group === null || !localGroups.has(group))) throw new PaidFallback(`fell back to ${group ?? 'a group the router did not name'}, which costs credit (OMX_TRANSLATE_ALLOW_PAID=1 allows it)`);
  const reply = await res.json();
  const content = String(reply?.choices?.[0]?.message?.content ?? '');
  const json = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1);
  let answers;
  try { answers = JSON.parse(json); } catch { answers = undefined; }
  const served = group ?? (typeof reply?.model === 'string' && reply.model ? reply.model : model);
  return { model: served, answers: answers && typeof answers === 'object' ? answers : undefined };
}

/**
 * A batch's answers. The keys an answer leaves out (all of them when it does not parse, as an answer cut off) and the
 * keys whose answer the placeholder gate refuses (`accepts`; a model may garble a whole batch's placeholders and answer
 * the same keys right in a smaller one) are asked again in halves, down to one entry, so only a key the model will not
 * answer right on its own is left refused.
 */
async function answersOf(ask, batch, accepts = () => true) {
  const r = await ask(batch);
  const answers = r.answers ?? {};
  const left = batch.filter(([k, want]) => typeof answers[k] !== 'string' || !accepts(want, answers[k]));
  if (left.length === 0 || batch.length === 1) return { model: r.model, answers };
  const half = Math.ceil(left.length / 2);
  const parts = left.length === 1 ? [left] : [left.slice(0, half), left.slice(half)];
  let model = r.model;
  for (const part of parts) {
    const again = await answersOf(ask, part, accepts);
    model = again.model;
    Object.assign(answers, again.answers);
  }
  return { model, answers };
}

/** The owner's inputs: its keys, its catalogs directory and its name. */
/**
 * An owner's source sentences from a file (`--source`, #24), for strings that are no contract data (a surface's own):
 * `{ "<key>": { "text": "<English sentence>", "args": [...] } }`, the same `Map<key, { args, en }>` the data gives. A
 * `_`-prefixed key (`_generated`) is the file's metadata, no sentence; any other key is a sentence or the file is
 * refused by name, so no source key is ever left out of the key set a catalog is checked against. `args` absent are
 * the sentence's own placeholders.
 * PRE: `file` exists and holds a JSON object of key -> { text, args } (refused by name otherwise).
 * POST: every key of the map is a sentence key of the file (no `_` metadata) with its English sentence and a list of args.
 */
function sourceKeys(file) {
  if (!existsSync(file)) throw new Usage(`no source file ${file}`);
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Usage(`${file} is no object of key -> { text, args }`);
  const keys = new Map();
  for (const [key, v] of Object.entries(doc)) {
    if (key.startsWith('_')) continue;
    if (!v || typeof v !== 'object' || typeof v.text !== 'string' || v.text === '') throw new Usage(`${file}: ${key} is no sentence { text, args } (only a key starting with _ is file metadata)`);
    keys.set(key, { args: Array.isArray(v.args) ? v.args : [...placeholdersOf(v.text)], en: v.text });
  }
  assert.ok([...keys].every(([k, v]) => !k.startsWith('_') && v.en !== '' && Array.isArray(v.args)), 'sourceKeys: sentence keys with their sentence and args');
  return keys;
}

/**
 * The places a package named in a tree's `requires` is looked for, in order: `$OMX_CONTRACT_PATH` (a `:` list), then the
 * installed contract directory (pkg-config), the lookup `--installed` makes. `roots` are the ones that exist.
 */
function requirementPlaces(env = process.env) {
  const listed = (env.OMX_CONTRACT_PATH ?? '').split(':').filter(Boolean);
  let installed = '';
  try { installed = execFileSync('pkg-config', ['--variable=contractdir', 'omx-contract'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not installed */ }
  const roots = [...listed, ...(installed ? [installed] : [])].filter((r) => existsSync(r) && statSync(r).isDirectory());
  const text = `OMX_CONTRACT_PATH=${env.OMX_CONTRACT_PATH ? env.OMX_CONTRACT_PATH : '(unset)'}, pkg-config --variable=contractdir omx-contract=${installed || '(not installed)'}`;
  return { roots, text };
}

/**
 * An owner tree's declared code locations (docs/data-layout.md "Catalogs"): its `data/`, and `schema/codes.json`, a
 * bare item file of kind codes wrapped as `<PACKAGE>_CODES` as the owners' gates wrap it. The packages its files name
 * in `requires` are resolved through `requirementPlaces`: their items join the read (they resolve references, and are
 * no key of this owner's), or the tree is refused with contract.requires.unresolved. A bad entry of an installed package
 * is dropped alone and logged, one stderr line each, and the rest load (owner ruling 2026-12-06, degrade per entry).
 *
 * PRE: `owner` is a tree holding `data/` or `schema/codes.json`; `name` is the owner's package name.
 * POST: `{ data, resolved }`, `data.items` holding the tree's items and every item a required package's read kept;
 * each entry that read dropped is named on stderr (`omx-contract translate: dropped <file>: <entry>: <rule>: <message>`);
 * a requirement found nowhere throws contract.requires.unresolved.
 */
function ownerData(owner, name, argv) {
  const tree = resolve(owner);
  const dataDir = join(tree, 'data');
  const bare = join(tree, 'schema', 'codes.json');
  if (!existsSync(dataDir) && !existsSync(bare)) throw new Usage(`no data directory ${dataDir}`);
  const data = existsSync(dataDir) ? loadData(dataDir) : { files: [], items: new Map() };
  if (existsSync(bare)) {
    const item = JSON.parse(readFileSync(bare, 'utf8'));
    const key = `${name.toUpperCase().replace(/-/g, '_')}_CODES`;
    if (data.items.has(key)) throw new Error(`schema/codes.json: ${key}: already declared by ${data.items.get(key).rel}`);
    data.files.push({ rel: 'schema/codes.json', text: '', doc: { [key]: item } });
    data.items.set(key, { name: key, rel: 'schema/codes.json', item });
  }
  const needs = new Map();
  for (const f of data.files) {
    for (const pkg of requiresNames(f.doc?.requires, (m) => refuse('fileInvalid', f.rel, `requires ${m}`))) {
      if (!needs.has(pkg)) needs.set(pkg, { rel: f.rel });
    }
  }
  if (!needs.size) return { data, resolved: false };
  const { roots, text } = requirementPlaces();
  const unresolved = (pkg, why) => refuse('requiresUnresolved', 'requires', `${pkg} (required by ${needs.get(pkg).rel}) ${why}; looked in ${text}. Use the --installed form instead: OMX_CONTRACT_PATH=<contract directory holding ${pkg}> omx-contract translate --installed --catalogs ${join(tree, 'catalogs')} --package ${name}${argv.includes('--check') ? ' --check' : ''}`);
  const [first] = needs.keys();
  if (!roots.length) unresolved(first, 'was not found: no contract directory exists there');
  let installed;
  try { installed = loadContractDir({ dir: roots }); } catch (e) {
    if (e instanceof ContractRefusal && e.code === CONTRACT_CODES.dirAbsent) unresolved(first, 'was not found');
    throw e;
  }
  for (const r of installed.refusals) console.error(`omx-contract translate: dropped ${r.file}: ${r.entry}: ${r.rule}: ${r.message}`);
  for (const pkg of needs.keys()) if (!installed.packages.has(pkg)) unresolved(pkg, 'is not installed');
  for (const [n, it] of installed.items) if (!data.items.has(n)) data.items.set(n, it);
  return { data, resolved: true };
}

/**
 * What `translate` works on: the keys an owner or a domain declares, and the catalogs that hold them.
 * PRE: none (a usage fault is a Usage).
 * POST: { keys, dir, name }, with `domain` ({ name, owner, root }) when the catalogs are a domain's own.
 */
function translateInputs(argv) {
  assert.ok(Array.isArray(argv), 'translateInputs: the arguments');
  const source = opt(argv, '--source');
  if (source !== undefined) {
    if (['--data', '--contract-dir', '--installed'].some((o) => argv.includes(o))) throw new Usage('--source and contract data are two inputs: name one');
    const owner = opt(argv, '--owner');
    const named = opt(argv, '--catalogs');
    if (named === undefined && owner === undefined) throw new Usage('--source names no catalogs: add --catalogs <dir> (or --owner <tree>, its catalogs/)');
    const dir = named !== undefined ? resolve(named) : join(resolve(owner), 'catalogs');
    const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
    const name = opt(argv, '--package') ?? existing.find((c) => c?.kind === 'catalog')?.owner;
    if (name === undefined) throw new Usage(`no catalog in ${dir} names its owner: add --package <name>`);
    return { keys: sourceKeys(resolve(source)), dir, name };
  }
  const owner = opt(argv, '--owner');
  if (owner !== undefined && ['--data', '--contract-dir', '--installed'].some((o) => argv.includes(o))) throw new Usage('--owner names its own data: name it or another input');
  const args = owner !== undefined ? [...argv, '--data', join(resolve(owner), 'data')] : argv;
  const dir = opt(argv, '--catalogs') !== undefined ? resolve(opt(argv, '--catalogs'))
    : owner !== undefined ? join(resolve(owner), 'catalogs')
    : join(resolve(opt(args, '--data') ?? join(ROOT, 'data')), '..', 'catalogs');
  const existing = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
  const domain = domainOfCatalogs(dir);
  const name = opt(argv, '--package') ?? domain?.name ?? existing.find((c) => c?.kind === 'catalog')?.owner;
  if (name === undefined) throw new Usage(`no catalog in ${dir} names its owner: add --package <name>`);
  if (domain !== undefined && name !== domain.name) throw new Usage(`${dir} holds the catalogs of the domain ${domain.name}, and --package names ${name}`);
  // a domain's keys are its document's, whatever read the options name
  if (domain !== undefined) return { keys: domainCatalogKeys(domain.name, domain.doc), dir, name, domain };
  const own = owner !== undefined ? ownerData(owner, name, argv) : undefined;
  const data = own?.data ?? load(args);
  const tools = toolFiles(args);
  const extra = tools.flatMap((f) => Object.entries(f.doc).filter(([, v]) => v && typeof v === 'object' && v.kind));
  const keys = catalogKeys(resolvedForRender(data), { extra, ...(data.packages || own?.resolved ? { owner: name } : {}) });
  if (own && !keys.size && existing.some((c) => Object.keys(c?.messages ?? {}).length)) {
    refuse('ownerCodesUnlocated', 'owner', `no code or word was found in ${join(resolve(owner), 'data')} or ${join(resolve(owner), 'schema', 'codes.json')}, and the catalogs in ${dir} hold keys; declare the codes in one of them`);
  }
  assert.ok(typeof name === 'string' && name.length > 0, 'translateInputs: the catalogs have an owner or a domain');
  return { keys, dir, name };
}

/**
 * `translate`: one language's missing and stale entries made by a model and written, or with --check the release gate
 * over every listed language.
 * PRE: none (a usage fault, a package build among them, is a Usage).
 * POST: 0 with every entry whole, 1 with each problem on stderr.
 */
async function cmdTranslate(argv) {
  if (process.env.RPM_BUILD_ROOT || process.env.DEB_HOST_ARCH || process.env.DEB_BUILD_ARCH) {
    throw new Usage('translate never runs inside a package build (no network, and a build is reproducible): run it at release preparation and commit the catalogs');
  }
  const { keys, dir, name, domain } = translateInputs(argv);
  const { shipped, test } = languageList();
  const lang = opt(argv, '--lang');
  if (lang !== undefined && !shipped.includes(lang) && !test.includes(lang)) throw new Usage(`--lang ${lang} is not in languages.json (${[...shipped, ...test].join(', ')})`);
  const fileOf = (l) => join(dir, `${l}.json`);
  const read = (l) => (existsSync(fileOf(l)) ? JSON.parse(readFileSync(fileOf(l), 'utf8')) : undefined);

  if (argv.includes('--check')) {
    const langs = lang !== undefined ? [lang] : shipped;
    const problems = releaseProblems(keys, langs, new Map(langs.map((l) => [l, read(l)])), (l) => relative(process.cwd(), fileOf(l)) || fileOf(l));
    for (const c of langs.map(read).filter(Boolean)) problems.push(...catalogProblems(relative(process.cwd(), fileOf(c.lang)), c, keys).map((p) => ({ file: p.file, key: p.item, message: `${p.rule}: ${p.message}` })));
    if (!problems.length && domain !== undefined) problems.push(...unreachedProblems(domain.root, domain.name).map((p) => ({ file: p.file, key: p.item, message: `${p.rule}: ${p.message}` })));
    for (const p of problems) console.error(`${p.file}: ${p.key}: ${p.message}`);
    assert.ok(problems.every((p) => p.message), 'cmdTranslate: every problem says why');
    if (problems.length) return 1;
    console.log(`omx-contract translate --check: ${name}: ${langs.length} language${langs.length === 1 ? '' : 's'} (${langs.join(', ')}), ${keys.size} keys, whole and none stale`);
    return 0;
  }

  if (lang === undefined) throw new Usage('translate makes one language a run: --lang <xx>');
  const url = process.env.OMX_TRANSLATE_URL;
  if (!url) throw new Usage('translate needs an OpenAI-compatible endpoint: OMX_TRANSLATE_URL (OMX_TRANSLATE_KEY, OMX_TRANSLATE_MODEL or --model)');
  const model = opt(argv, '--model') ?? process.env.OMX_TRANSLATE_MODEL;
  if (!model) throw new Usage('translate needs a model: --model <alias> or OMX_TRANSLATE_MODEL');
  const allowPaid = process.env.OMX_TRANSLATE_ALLOW_PAID === '1';
  const { chain, paid, local } = await routerPaidGroups({ url, key: process.env.OMX_TRANSLATE_KEY, model });
  if (paid.length && !allowPaid) {
    throw new Usage(`the model ${model} may be answered by ${paid.map((p) => `${p.group} (${(p.providers ?? ['providers not named']).join(', ')})`).join(', ')}, which costs credit (chain: ${chain.join(' -> ')}): choose a local model, or set OMX_TRANSLATE_ALLOW_PAID=1`);
  }
  const localGroups = new Set(local);
  const size = Number(opt(argv, '--batch') ?? 40);
  if (!Number.isInteger(size) || size < 1) throw new Usage('--batch is a count of entries, at least 1');

  const before = read(lang);
  // a new catalog of this tree names the schema beside it; one of another owner's (--source) or of a domain names none, the path
  // being this tree's
  const ownSchema = opt(argv, '--source') === undefined && domain === undefined ? { $schema: '../schema/omx-contract.schema.json#/$defs/catalog' } : {};
  const catalog = before ?? { ...ownSchema, kind: 'catalog', lang, owner: domain?.owner ?? name, messages: {} };
  const todo = [...toMake(keys, catalog)];
  const messages = { ...catalog.messages };
  const refused = [];
  let used = model;
  for (let i = 0; i < todo.length; i += size) {
    const batch = todo.slice(i, i + size);
    let served;
    let answers;
    try {
      ({ model: served, answers } = await answersOf((b) => translateBatch({ url, key: process.env.OMX_TRANSLATE_KEY, model, lang, batch: b, localGroups, allowPaid }), batch, (want, answer) => 'entry' in admit(want, answer, model)));
    } catch (e) {
      if (!(e instanceof PaidFallback)) throw e;
      for (const [k] of batch) { refused.push(`${k}: ${e.message}`); delete messages[k]; }
      continue;
    }
    used = served;
    for (const [k, want] of batch) {
      const a = admit(want, answers[k], served);
      if ('entry' in a) messages[k] = a.entry;
      else { refused.push(`${k}: ${a.refused}`); delete messages[k]; }
    }
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(fileOf(lang), catalogText({ ...catalog, messages }, Object.keys(catalog.messages)));
  for (const r of refused) console.error(`omx-contract translate: ${lang}: ${r}`);
  console.log(`omx-contract translate: ${name} ${lang}: ${todo.length - refused.length} made by ${used}, ${refused.length} refused, ${Object.keys(messages).length} entries`);
  return refused.length ? 1 : 0;
}

/** The naming standard's table (docs/naming.md): naming/modules.json beside the command, installed with it. */
export const NAMING_TABLE = join(ROOT, 'naming/modules.json');

/**
 * `check-names <repo dir>`: every name of the tree off the naming standard (docs/naming.md), one line per problem
 * (`<file>: <rule>: <message>`), then the count per rule. The module is `--module`, else the table row whose repo is
 * the tree's origin (or its directory) name. `--installed <includedir>` holds a staged include root to the same rule.
 * PRE: `argv` names one tree, a directory, and a readable table (`--table`, else NAMING_TABLE); anything else is a Usage thrown.
 * POST: returns 1 when any name is off the rule or the tree is no module of the table, else 0; the per-rule count it
 * prints sums to the problems listed (an assertion error otherwise).
 */
function cmdCheckNames(argv, [tree]) {
  if (tree === undefined) throw new Usage('check-names takes one tree: <repo dir>');
  const root = resolve(tree);
  const tablePath = resolve(opt(argv, '--table') ?? NAMING_TABLE);
  let table;
  try { table = JSON.parse(readFileSync(tablePath, 'utf8')); } catch (e) { throw new Usage(`check-names: ${tablePath}: ${e.message}`); }
  const problems = [...tableProblems(table, tablePath), ...migrateTableProblems(table, tablePath)];
  const m = moduleOfTree(root, table, opt(argv, '--module'));
  if (!m) {
    console.error(`omx-contract check-names: ${root} is no module of ${tablePath}${opt(argv, '--module') ? ` (--module ${opt(argv, '--module')})` : ''}: name it with --module, or register it`);
    return 1;
  }
  problems.push(...checkNames(root, table, m));
  // the review rows (a repository, a library, a source package, a tool renamed): each old name the tree still spells
  problems.push(...rowProblems(root, table, m));
  const installed = opt(argv, '--installed');
  if (installed !== undefined) problems.push(...checkInstalled(resolve(installed), table, m));
  for (const p of problems) console.error(`${p.file}: ${p.rule}: ${p.message}`);
  const counts = new Map();
  for (const p of problems) counts.set(p.rule, (counts.get(p.rule) ?? 0) + 1);
  const tally = [...counts].map(([r, n]) => `${r} ${n}`).join(', ');
  assert.equal([...counts.values()].reduce((a, n) => a + n, 0), problems.length, 'check-names: the count per rule sums to the problems');
  if (problems.length) { console.error(`omx-contract check-names: ${m.module}: ${problems.length} names off the rule (${tally})`); return 1; }
  console.log(`omx-contract check-names: ${m.module}: every header, pkg-config file and contract directory follows the naming standard`);
  return 0;
}

/**
 * `migrate-names [--check] <repo dir>`: the naming standard's renames (docs/naming.md), read from the table check-names
 * reads, applied to the tree in one pass (`git mv` and in-place edits); idempotent. `--check` writes nothing, lists
 * each rename it would make (`<file>: <kind>: <old> -> <new>`) and exits 1 when any is left. A rewrite that would change
 * a token's syntax class (an identifier in code made a non-identifier, a regex-escaped form, an emptied path segment) is
 * never made: it is listed as `hand`, in both modes, and does not count as a rename left. An old name that still matches
 * as a token (a regex-escaped spelling too) in tools/ or tests/ after the rename is an `old-name`: refused (exit 1) in both
 * modes unless its file is under the table's `keep` (omx-contract#12).
 * PRE: `argv` names one tree, a directory, and a readable table (`--table`, else NAMING_TABLE); anything else is a Usage thrown.
 * POST: returns 2 when the table has problems (nothing migrated), 1 when `--check` leaves a rename or a conflict stands,
 * else 0; the per-kind count it prints sums to the renames (an assertion error otherwise).
 */
function cmdMigrateNames(argv, [tree]) {
  if (tree === undefined) throw new Usage('migrate-names takes one tree: <repo dir>');
  const root = resolve(tree);
  const tablePath = resolve(opt(argv, '--table') ?? NAMING_TABLE);
  let table;
  try { table = JSON.parse(readFileSync(tablePath, 'utf8')); } catch (e) { throw new Usage(`migrate-names: ${tablePath}: ${e.message}`); }
  const bad = [...tableProblems(table, tablePath), ...migrateTableProblems(table, tablePath)];
  if (bad.length) {
    for (const p of bad) console.error(`${p.file}: ${p.rule}: ${p.message}`);
    console.error(`omx-contract migrate-names: the table has ${bad.length} problems: nothing migrated`);
    return 2;
  }
  // a tree that is no module of the table is a consumer: it renames what it spells of the others, nothing of its own
  const named = opt(argv, '--module');
  const m = moduleOfTree(root, table, named) ?? (named === undefined ? { module: basename(root), repo: basename(root), pc: [], contractDirs: [] } : undefined);
  if (!m) {
    console.error(`omx-contract migrate-names: --module ${named} is no module of ${tablePath}`);
    return 2;
  }
  const check = argv.includes('--check');
  const all = migrateNames(root, table, m, check);
  // a rewrite that would change a token's syntax class is not made: named for hand work, never counted as a rename left
  const hand = all.filter((c) => c.kind === 'hand');
  const changes = all.filter((c) => c.kind !== 'hand');
  for (const c of hand) console.error(`${c.file}: ${c.kind}: ${c.detail}`);
  if (hand.length) console.error(`omx-contract migrate-names: ${m.module}: ${hand.length} spellings left for hand work`);
  const counts = new Map();
  for (const c of changes) counts.set(c.kind, (counts.get(c.kind) ?? 0) + 1);
  const tally = [...counts].map(([k, n]) => `${k} ${n}`).join(', ');
  assert.equal([...counts.values()].reduce((a, n) => a + n, 0), changes.length, 'migrate-names: the count per kind sums to the renames');
  const conflicts = changes.filter((c) => c.kind === 'conflict' || c.kind === 'old-name');
  if (check) {
    for (const c of changes) console.error(`${c.file}: ${c.kind}: ${c.detail}`);
    if (changes.length) { console.error(`omx-contract migrate-names --check: ${m.module}: ${changes.length} renames left (${tally})`); return 1; }
    console.log(`omx-contract migrate-names --check: ${m.module}: nothing left to rename`);
    return 0;
  }
  for (const c of conflicts) console.error(`${c.file}: ${c.kind}: ${c.detail}`);
  console.log(`omx-contract migrate-names: ${m.module}: ${changes.length - conflicts.length} renames made${tally ? ` (${tally})` : ''}`);
  return conflicts.length ? 1 : 0;
}

/** The extensions restated-words reads: code (TS, JS, Vue, Python, C) and data (JSON). */
const RESTATED_EXTS = /\.(ts|mts|cts|js|mjs|cjs|vue|py|c|h|json)$/;

/**
 * `restated-words <repo dir> (--all | --item <NAME>...) [--known <n>] [--sabotage] [--contract-dir <dir>]`: every place the tree
 * writes a domain's word list again (docs/restated-words.md), one `<file>:<line>: <rule>: <message>` line each. The words
 * are read from the domain documents of `--contract-dir` (an installed contract directory, every `<d>/<d>.json` and
 * nested domain in it), else this command's own contract.d: the items named, or with `--all` every words item there
 * (x-kind codes, words, set or verbs). The files are the tree's tracked files (`git ls-files`) of the code and data
 * extensions, less node_modules, vendor/, tests (`*.test.*`, `*.spec.*`, Python's `test_*.py` and `*_test.py`, and test/, tests/, __tests__/, fixtures/ and
 * __fixtures__/ trees: a test holds a word list as its oracle and spells a word wrong to see it refused), and the
 * declarations and renders (a domain document, a contract's JSON render, a file that says it is generated).
 * `--known <n>` is the ratchet of a tree that still holds restatements: the count found must be n exactly, so a new one
 * is red and so is one fixed without lowering n; no list of findings is kept anywhere. `--sabotage` adds the positive
 * control: a copy of the first item with two words, planted in a scratch file and read as the tree is, must be found.
 * PRE: `argv` is the command's arguments: one tree, a directory, and `--all` or at least one `--item <NAME>`, and
 * `--known` a whole number; anything else is a Usage thrown, and an item no domain document read holds throws, naming it.
 * POST: every restatement is printed as one `<file>:<line>: <rule>: <message>` line; returns 0 when the count found is
 * `--known` (0 without it) and, with `--sabotage`, the planted copy is found; else 1.
 */
function cmdRestatedWords(argv, [tree]) {
  const names = opts(argv, '--item');
  const all = argv.includes('--all');
  const sabotage = argv.includes('--sabotage');
  const count = opt(argv, '--known') ?? '0';
  if (!textForm('number').test(count)) throw new Usage(`restated-words: --known takes a whole number, the restatements the tree holds (not ${JSON.stringify(count)})`);
  const known = Number(count);
  if (tree === undefined) throw new Usage('restated-words takes one tree: <repo dir>');
  if (!all && !names.length) throw new Usage('restated-words: name the items to guard, --item <NAME> each, or --all');
  const root = resolve(tree);
  const dir = resolve(opt(argv, '--contract-dir') ?? fileURLToPath(new URL('../contract.d', import.meta.url)));
  const docs = execFileSync('find', [dir, '-name', '*.json', '-not', '-name', 'MANIFEST.json', '-not', '-name', 'owned.json'], { encoding: 'utf8' }).split('\n').filter(Boolean).sort()
    .map((f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } })
    .filter((d) => d && typeof d.$id === 'string' && d.components);
  const named = wordItems(docs, names);
  const items = all ? [...named, ...allWordItems(docs).filter((it) => !names.includes(it.item))] : named;
  const files = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0')
    .filter((f) => RESTATED_EXTS.test(f) && !/(^|\/)(node_modules|vendor|test|tests|__tests__|fixtures|__fixtures__)\//.test(f) && !/\.(test|spec)\.[a-z]+$/.test(f) && !/(^|\/)test_[^/]*\.py$|_test\.py$/.test(f) && existsSync(join(root, f)));
  const found = restatedFindingsOf(files.map((f) => join(root, f)), items, (f) => f.slice(root.length + 1), docs);
  assert.ok(found.every((p) => typeof p.file === 'string' && Number.isInteger(p.line) && p.line >= 1), 'restated-words: every finding names its file and line');
  if (sabotage) {
    // the positive control: a copy of the first item with two words, written to a file and read as the tree is read
    const it = items.find((x) => x.words.length >= 2);
    if (!it) { console.error('omx-contract restated-words --sabotage: no item read has two words to plant: the gate guards nothing'); return 1; }
    const scratch = mkdtempSync(join(tmpdir(), 'restated-words-sabotage-'));
    try {
      const planted = join(scratch, 'restated-words-sabotage.ts');
      writeFileSync(planted, `export const RESTATED_WORDS_SABOTAGE = [${it.words.slice(0, 2).map((w) => JSON.stringify(w.word)).join(', ')}];\n`);
      const seen = restatedFindingsOf([planted], items, () => 'restated-words-sabotage.ts');
      if (!seen.some((f) => f.rule === 'restated-list')) { console.error(`omx-contract restated-words --sabotage: a planted copy of ${it.item} was not seen: the gate is blind`); return 1; }
      console.log(`omx-contract restated-words --sabotage: a planted copy of ${it.item} is seen`);
    } finally { rmSync(scratch, { recursive: true, force: true }); }
  }
  for (const p of found) console.error(`${p.file}:${p.line}: ${p.rule}: ${p.message}`);
  const what = all ? `${items.length} words items` : names.join(', ');
  if (found.length > known) { console.error(`omx-contract restated-words: ${found.length} restatements of ${what} in ${files.length} files${known ? `, ${known} known: ${found.length - known} more than the tree held` : ''}`); return 1; }
  if (found.length < known) { console.error(`omx-contract restated-words: ${found.length} restatements of ${what} in ${files.length} files, ${known} known: the tree holds ${known - found.length} fewer, lower --known to ${found.length}`); return 1; }
  console.log(known ? `omx-contract restated-words: ${files.length} files hold the ${known} known restatements of ${what}, no more` : `omx-contract restated-words: ${files.length} files write no word of ${what} again`);
  return 0;
}

/**
 * The command: `argv[0]` names the subcommand, the rest are its arguments.
 * PRE: `argv` is an array of strings (a missing or unknown command is a usage error, exit 2, never a throw).
 * POST: returns the exit status, 0 done, 1 a finding or a refusal (printed), 2 a usage error (printed with USAGE).
 */
export function main(argv) {
  assert.ok(Array.isArray(argv) && argv.every((a) => typeof a === 'string'), 'main: PRE broken: the arguments are strings');
  const cmds = { validate: cmdValidate, domain: cmdDomain, fmt: cmdFmt, render: cmdRender, semver: cmdSemver, links: cmdLinks, translate: cmdTranslate, units: cmdUnits, 'check-names': cmdCheckNames, 'migrate-names': cmdMigrateNames, 'restated-words': cmdRestatedWords };
  const fail = (e) => {
    if (e instanceof Usage) { console.error(`omx-contract: ${e.message}\n${USAGE}`); return 2; }
    if (e instanceof ContractRefusal) {
      if (argv.includes('--json')) console.log(JSON.stringify(e.toJSON()));
      console.error(e.line());
      return 1;
    }
    console.error(`omx-contract: ${e.message}`);
    return 1;
  };
  try {
    // the whole line is held to the usage first: an option a command does not take is never passed over
    const words = readArgs(argv);
    const r = cmds[argv[0]](argv, words);
    assert.ok(r instanceof Promise || r === 0 || r === 1 || r === 2, `omx-contract ${argv[0]}: the exit status ${r} is not 0, 1 or 2`);
    // translate answers later (a model call); every other command answers now, as before
    return r instanceof Promise ? r.catch(fail) : r;
  } catch (e) {
    return fail(e);
  }
}

if (isMain(import.meta.url)) {
  const r = main(process.argv.slice(2));
  if (r instanceof Promise) r.then((code) => { process.exitCode = code; });
  else process.exitCode = r;
}
