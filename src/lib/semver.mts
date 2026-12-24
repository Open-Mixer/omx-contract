// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * `omx-contract semver`: classify every change between two resolved declarations and
 * refuse a version whose bump is shorter than the largest class found.
 *
 *   major  a field removed; an item or a code removed (MINOR in the development phase, below); a
 *          unit or kind changed; a travel narrowed; a constant a kernel computes with changed (a
 *          scalar, sheet leaf or derived value that is not a travel bound or default; a list member
 *          or set id changed or removed; a set's default added, removed; a value an id carries changed
 *          or removed)
 *   minor  an item, field, sheet leaf, list member or set id added (appended); a travel widened;
 *          a default moved inside its travel; a step changed; a set's values added
 *   patch  doc and why text
 *
 * A verbs item (verbChanges): a verb added, a refusal added or a host given an optional verb is minor; a verb removed or
 * changed, a refusal removed or any other move of what a host owes is major.
 *
 * A kernel's readouts (docs/readouts.md): one removed, renamed or moved, or its unit changed, is major (a removal is
 * minor in the development phase, as an item's is); one appended, or its range, scale or rate changed, is minor; its
 * doc is patch.
 */
import assert from 'node:assert/strict';
import { textForm } from './text-form.mjs';
import type { Json } from './json.mjs';

const RANK = { none: 0, patch: 1, minor: 2, major: 3 };

/**
 * The development-phase rule: while every consumer of
 * omx-contract is an OpenMixer repository named here, removing an item is MINOR. The rule ends, and
 * this becomes null so a removal is MAJOR again, in the release that names the first consumer
 * outside the list. Until then a MAJOR class is released as a minor bump (see refusal).
 */
export const DEVELOPMENT_PHASE = Object.freeze({
  consumers: Object.freeze(['omx-clap-core', 'omx-dsp', 'omx-plugins', 'openmixer', 'plugin-qualify']),
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function travelChanges(at, a, b, say) {
  if (b.min > a.min) say('major', `${at}: travel narrowed (min ${a.min} -> ${b.min})`);
  if (b.max < a.max) say('major', `${at}: travel narrowed (max ${a.max} -> ${b.max})`);
  if (b.min < a.min || b.max > a.max) say('minor', `${at}: travel widened ([${a.min}, ${a.max}] -> [${b.min}, ${b.max}])`);
  if (a.unit !== b.unit) say('major', `${at}: unit ${JSON.stringify(a.unit)} -> ${JSON.stringify(b.unit)}`);
  if (a.default !== b.default) say(a.default === undefined || b.default === undefined ? 'major' : 'minor', `${at}: default ${a.default} -> ${b.default}`);
  if (a.step !== b.step) say('minor', `${at}: step ${a.step} -> ${b.step}`);
  if (a.defaultFrom !== b.defaultFrom) say('minor', `${at}: defaultFrom ${a.defaultFrom} -> ${b.defaultFrom}`);
  if (a.scale !== b.scale) say('minor', `${at}: scale ${a.scale} -> ${b.scale}`);
  const ka = a.byKind ?? {};
  const kb = b.byKind ?? {};
  for (const k of Object.keys(ka)) if (!(k in kb)) say('major', `${at}.byKind.${k} removed`);
  for (const k of Object.keys(kb)) {
    if (!(k in ka)) say('minor', `${at}.byKind.${k} added`);
    else if (ka[k] !== kb[k]) say('minor', `${at}.byKind.${k}: ${ka[k]} -> ${kb[k]}`);
  }
  if ((a.doc ?? '') !== (b.doc ?? '') || (a.why ?? '') !== (b.why ?? '')) say('patch', `${at}: doc`);
}

function leafChanges(at, a, b, say) {
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) {
    for (const k of Object.keys(a)) {
      if (!(k in b)) say('major', `${at}.${k} removed`);
      else leafChanges(`${at}.${k}`, a[k], b[k], say);
    }
    for (const k of Object.keys(b)) if (!(k in a)) say('minor', `${at}.${k} added`);
  } else if (a !== b) {
    say('major', `${at}: ${JSON.stringify(a)} -> ${JSON.stringify(b)} (a constant a kernel computes with)`);
  }
}

function readoutChanges(prev, next, developmentPhase, say) {
  for (const k of new Set([...Object.keys(prev), ...Object.keys(next)])) {
    const a = prev[k]?.readouts ?? [];
    const b = next[k]?.readouts ?? [];
    a.forEach((x, i) => {
      const at = `${k}.readouts.${x.name}`;
      const j = b.findIndex((y) => y.name === x.name);
      if (j < 0) {
        say(developmentPhase ? 'minor' : 'major', at, `readout removed or renamed${developmentPhase ? ' (MINOR in the development phase)' : ''}`);
        return;
      }
      const y = b[j];
      if (j !== i) say('major', at, `readout moved (id ${i} -> ${j})`);
      if (x.unit !== y.unit) say('major', at, `unit ${JSON.stringify(x.unit)} -> ${JSON.stringify(y.unit)}`);
      if (x.min !== y.min || x.max !== y.max) say('minor', at, `range [${x.min}, ${x.max}] -> [${y.min}, ${y.max}]`);
      if (x.scale !== y.scale) say('minor', at, `scale ${x.scale} -> ${y.scale}`);
      if (x.rateHz !== y.rateHz) say('minor', at, `rateHz ${x.rateHz} -> ${y.rateHz}`);
      if (x.doc !== y.doc) say('patch', at, 'doc');
    });
    for (const y of b) if (!a.some((x) => x.name === y.name)) say('minor', `${k}.readouts.${y.name}`, 'readout added');
  }
}

/** A level's rank in what a host owes a verb: a host the verb leaves out owes it nothing, as unsupported. */
const OWED = { unsupported: 0, optional: 1, required: 2 };

/**
 * A verbs item's changes (docs/kernel-files.md "What semver judges"): a verb added is MINOR; a verb removed, its word,
 * format or reply changed, a refusal it answers removed or a host's level moved other than unsupported to optional is
 * MAJOR, since a host or a controller built against it breaks; a refusal added or a host given an optional verb is
 * MINOR; doc and since are PATCH. A verb's hosts and controllers are no consumer DEVELOPMENT_PHASE names, so a
 * removal is MAJOR in the development phase too.
 */
function verbChanges(name, a, b, say) {
  for (const [k, x] of Object.entries((a) as Record<string, Json>)) {
    const at = `${name}.${k}`;
    const y = b[k];
    if (!y) { say('major', `${at} removed (verb ${x.verb})`); continue; }
    for (const f of ['verb', 'format', 'reply']) if (x[f] !== y[f]) say('major', `${at}: ${f} ${JSON.stringify(x[f])} -> ${JSON.stringify(y[f])}`);
    const ca = (x.codes ?? []).map((c) => c.code);
    const cb = (y.codes ?? []).map((c) => c.code);
    for (const c of ca) if (!cb.includes(c)) say('major', `${at}: refusal ${c} removed`);
    for (const c of cb) if (!ca.includes(c)) say('minor', `${at}: refusal ${c} added`);
    for (const h of new Set([...Object.keys(x.implementedBy), ...Object.keys(y.implementedBy)])) {
      const from = x.implementedBy[h] ?? 'unsupported';
      const to = y.implementedBy[h] ?? 'unsupported';
      if (from === to) continue;
      say(OWED[from] === 0 && OWED[to] === 1 ? 'minor' : 'major', `${at}: ${h} ${from} -> ${to}`);
    }
    if (x.doc !== y.doc || (x.since ?? '') !== (y.since ?? '')) say('patch', `${at}: doc`);
  }
  for (const k of Object.keys(b)) if (!(k in a)) say('minor', `${name}.${k} added (verb ${b[k].verb})`);
}

/**
 * A code's or a word's sentence changed, said and true, or false (docs/data-layout.md): a text added is MINOR, removed
 * or its args changed MAJOR (a surface shows it, a caller fills the placeholders), reworded PATCH.
 */
function sentenceChange(at, a, b, say) {
  if (a.text === undefined && b.text !== undefined) say('minor', `${at}: text added`);
  else if (a.text !== undefined && b.text === undefined) say('major', `${at}: text removed (a surface shows it)`);
  else if (!same(a.args, b.args)) say('major', `${at}: args ${JSON.stringify(a.args)} -> ${JSON.stringify(b.args)} (the placeholders a caller fills)`);
  else if (!same(a.text, b.text)) say('patch', `${at}: text`);
  else return false;
  return true;
}

/** `{ level, changes: [{ level, item, what }] }` from `prev` to `next` (Maps name -> resolved item). */
export function classify(prev, next, { developmentPhase = DEVELOPMENT_PHASE } = {}) {
  const changes: Json[] = [];
  for (const [name, a] of prev) {
    const say = (level, what) => changes.push({ level, item: name, what });
    const b = next.get(name);
    if (!b) {
      if (a.kind === 'verbs') say('major', `item removed or renamed, and its verbs with it (${Object.values((a.value) as Record<string, Json>).map((v) => v.verb).join(', ')})`);
      else if (a.kind === 'roleMeanings') say('major', `item removed or renamed, and its roles with it (${Object.values((a.value) as Record<string, Json>).map((v) => v.role).join(', ')})`);
      else if (developmentPhase) say('minor', `item removed or renamed (MINOR in the development phase: every consumer is ${developmentPhase.consumers.join(', ')})`);
      else say('major', 'item removed or renamed');
      continue;
    }
    if (a.kind !== b.kind || (a.shape ?? '') !== (b.shape ?? '')) { say('major', `kind ${a.kind} -> ${b.kind}`); continue; }
    // a set that gains values gains their unit with them (minor, below); any other unit change is major
    if ((a.unit ?? '') !== (b.unit ?? '') && !(a.kind === 'set' && a.values === undefined)) say('major', `unit ${JSON.stringify(a.unit)} -> ${JSON.stringify(b.unit)}`);
    if (a.doc !== b.doc || (a.why ?? '') !== (b.why ?? '') || !same(a.docs, b.docs)) say('patch', 'doc');
    if (!same(a.c?.render, b.c?.render)) say(b.c?.render === false ? 'major' : 'minor', 'C render of the list changed');
    switch (a.kind) {
      case 'travels':
        if (a.shape === 'travel') travelChanges(name, a.value, b.value, say);
        else {
          for (const f of Object.keys(a.value)) {
            if (!(f in b.value)) say('major', `${name}.${f} removed`);
            else travelChanges(`${name}.${f}`, a.value[f], b.value[f], say);
          }
          for (const f of Object.keys(b.value)) if (!(f in a.value)) say('minor', `${name}.${f} added`);
        }
        break;
      case 'scalar':
      case 'sheet':
        leafChanges(name, a.value, b.value, say);
        break;
      case 'list':
        a.value.forEach((v, i) => {
          if (i >= b.value.length) say('major', `${name}[${i}] removed`);
          else if (b.value[i] !== v) say('major', `${name}[${i}]: ${v} -> ${b.value[i]}`);
        });
        if (b.value.length > a.value.length) say('minor', `${name}: ${b.value.length - a.value.length} member(s) appended`);
        break;
      case 'set':
        a.value.forEach((v, i) => {
          if (i >= b.value.length) say('major', `${name}[${i}] removed`);
          else if (b.value[i] !== v) say('major', `${name}[${i}]: ${JSON.stringify(v)} -> ${JSON.stringify(b.value[i])}`);
        });
        if (b.value.length > a.value.length) say('minor', `${name}: ${b.value.length - a.value.length} id(s) appended`);
        if (a.default !== b.default) say(a.default === undefined || b.default === undefined ? 'major' : 'minor', `${name}: default ${a.default} -> ${b.default}`);
        if (!same(a.labels, b.labels)) say('patch', `${name}: labels`);
        if (a.values === undefined && b.values !== undefined) say('minor', `${name}: values added`);
        else if (a.values !== undefined && b.values === undefined) say('major', `${name}: values removed`);
        else if (a.values !== undefined) {
          a.values.forEach((v, i) => {
            if (i < b.values.length && b.values[i] !== v) say('major', `${name}: the value of ${a.value[i]}: ${v} -> ${b.values[i]} (a constant a kernel computes with)`);
          });
        }
        break;
      case 'codes':
        for (const k of Object.keys(a.value)) {
          if (!(k in b.value)) say(developmentPhase ? 'minor' : 'major', `${name}.${k} removed${developmentPhase ? ` (MINOR in the development phase: every consumer is ${developmentPhase.consumers.join(', ')})` : ''}`);
          else if (a.value[k].code !== b.value[k].code) say('major', `${name}.${k}: ${JSON.stringify(a.value[k].code)} -> ${JSON.stringify(b.value[k].code)} (a code is read by verdicts, never reworded)`);
          else if (a.value[k].resp !== b.value[k].resp) say('major', `${name}.${k}: resp ${a.value[k].resp} -> ${b.value[k].resp} (the number a reply carries)`);
          else if (!sentenceChange(`${name}.${k}`, a.value[k], b.value[k], say) && (a.value[k].doc ?? '') !== (b.value[k].doc ?? '')) say('patch', `${name}.${k}: doc`);
        }
        for (const k of Object.keys(b.value)) if (!(k in a.value)) say('minor', `${name}.${k} added`);
        break;
      case 'words':
        // a word's sentence, under a code's rules; the words themselves are not classified here, as before words had one
        for (const k of Object.keys(a.value)) if (k in b.value) sentenceChange(`${name}.${k}`, a.value[k], b.value[k], say);
        break;
      case 'verbs':
        verbChanges(name, a.value, b.value, say);
        break;
      case 'roleMeanings':
        // a control binds by its meaning: a role that goes, or plays another meaning, breaks what its controls meant
        for (const [k, r] of Object.entries((a.value) as Record<string, Json>)) {
          const q = b.value[k];
          if (!q) say('major', `${name}.${k}: role ${r.role} removed`);
          else if (q.role !== r.role) say('major', `${name}.${k}: role ${r.role} -> ${q.role}`);
          else if (q.meaning !== r.meaning) say('major', `${name}.${k}: role ${r.role} plays ${q.meaning}, not ${r.meaning}`);
          else if ((q.doc ?? '') !== (r.doc ?? '')) say('patch', `${name}.${k}: doc`);
        }
        for (const k of Object.keys(b.value)) if (!(k in a.value)) say('minor', `${name}.${k} added`);
        break;
      default:
        break;
    }
  }
  for (const name of next.keys()) if (!prev.has(name)) changes.push({ level: 'minor', item: name, what: 'item added' });
  readoutChanges(prev.kernels ?? {}, next.kernels ?? {}, developmentPhase, (level, item, what) => changes.push({ level, item, what }));
  const level = changes.reduce((m, c) => (RANK[c.level] > RANK[m] ? c.level : m), 'none');
  return { level, changes };
}

/**
 * The changes between two schema documents (parsed JSON), `{ level, changes }` with changes `{ level, item: 'schema', what }`.
 * A file that was valid must stay valid under the same major: a property, definition or enum member removed, a
 * required member added, a constraint added or changed (pattern, const, type, bounds, additionalProperties) is
 * major (MINOR in the development phase, as an item's removal is, see refusal); a property, definition or enum
 * member added, or a required member dropped, is minor; a description is patch. `x-omx-schema-version` is the
 * version, not a change.
 */
export function classifySchema(prev, next) {
  const changes: Json[] = [];
  const say = (level, what) => changes.push({ level, item: 'schema', what });
  const OPEN = new Set(['properties', '$defs', 'patternProperties', 'definitions']);
  // A local $ref read as the definition it names, its siblings kept: moving a definition into $defs and referencing it
  // is judged by the constraint it resolves to, never by the spelling (a shared definition is a refactor, not a change).
  const isObj = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
  const deref = (x, doc) => {
    for (let hops = 0; isObj(x) && typeof x.$ref === 'string' && x.$ref.startsWith('#/') && hops < 16; hops++) {
      const target = x.$ref.slice(2).split('/').reduce((o, k) => (isObj(o) ? o[k.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined), doc);
      if (!isObj(target)) break;
      const { $ref, ...rest } = x;
      x = { ...target, ...rest };
    }
    return x;
  };
  const walk = (a, b, path, parentKey) => {
    if (same(a, b)) return;
    if (isObj(a) && isObj(b) && a.$ref !== b.$ref) {
      const [ra, rb] = [deref(a, prev), deref(b, next)];
      if (ra.$ref !== rb.$ref) { say('major', `${path.join('.') || '(root)'}.$ref: ${JSON.stringify(a.$ref)} -> ${JSON.stringify(b.$ref)}`); return; }
      a = ra;
      b = rb;
      if (same(a, b)) return;
    }
    // A pattern is the anyOf of that one pattern: one moved into an anyOf's first member, the anyOf growing beside it,
    // is judged as the members (a member appended widens what is accepted, minor), never as the pattern removed.
    if (isObj(a) && isObj(b) && typeof a.pattern === 'string' && a.anyOf === undefined && b.pattern === undefined && Array.isArray(b.anyOf)
      && same(b.anyOf[0], { pattern: a.pattern })) {
      const { pattern, ...rest } = a;
      a = { ...rest, anyOf: [{ pattern }] };
      if (same(a, b)) return;
    }
    const at = path.join('.') || '(root)';
    if (Array.isArray(a) && Array.isArray(b)) {
      const key = path[path.length - 1];
      if (key === 'enum') {
        for (const v of a) if (!b.some((x) => same(x, v))) say('major', `${at}: ${JSON.stringify(v)} removed`);
        for (const v of b) if (!a.some((x) => same(x, v))) say('minor', `${at}: ${JSON.stringify(v)} added`);
      } else if (key === 'anyOf') {
        // The members are read in order: one kept as it was or grown by what an enum or a property adds is as that is
        // judged, one appended is minor, one dropped or rewritten is major.
        if (b.length < a.length) say('major', `${at}: ${a.length - b.length} member(s) removed`);
        else {
          a.forEach((m, i) => walk(m, b[i], [...path, String(i)], key));
          for (let i = a.length; i < b.length; i++) say('minor', `${at}: member ${i} added`);
        }
      } else if (key === 'required') {
        for (const v of b) if (!a.includes(v)) say('major', `${at}: ${JSON.stringify(v)} now required`);
        for (const v of a) if (!b.includes(v)) say('minor', `${at}: ${JSON.stringify(v)} no longer required`);
      } else say('major', `${at}: changed`);
      return;
    }
    if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && !Array.isArray(a) && !Array.isArray(b)) {
      for (const k of Object.keys(a)) {
        if (k === 'x-omx-schema-version') continue;
        if (!(k in b)) say(k === 'description' ? 'patch' : 'major', `${[...path, k].join('.')} removed`);
        else walk(a[k], b[k], [...path, k], path[path.length - 1]);
      }
      for (const k of Object.keys(b)) {
        if (k in a || k === 'x-omx-schema-version') continue;
        say(OPEN.has(path[path.length - 1]) || k === 'description' || k === '$comment' ? (k === 'description' ? 'patch' : 'minor') : 'major', `${[...path, k].join('.')} added`);
      }
      return;
    }
    say(path[path.length - 1] === 'description' || path[path.length - 1] === '$comment' ? 'patch' : 'major', `${at}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
  };
  walk(prev, next, [], undefined);
  const level = changes.reduce((m, c) => (RANK[c.level] > RANK[m] ? c.level : m), 'none');
  return { level, changes };
}

/**
 * The three numbers of a version, a leading `v` (a tag) taken off.
 * PRE: `v` is a `version` of the grammar, or it throws.
 * POST: three whole numbers.
 */
function parse(v: string): number[] {
  const m = textForm('version').exec(v.replace(/^v/, ''));
  if (!m) throw new Error(`not a version: ${v}`);
  const n = m.slice(1).map(Number);
  assert.ok(n.length === 3 && n.every(Number.isInteger), 'parse: POST broken: MAJOR, MINOR and PATCH');
  return n;
}

/** The class of the bump from version `from` to `to`: 'major' | 'minor' | 'patch' | 'none'; throws if `to` is lower. */
export function bumpOf(from, to) {
  const [a, b] = [parse(from), parse(to)];
  for (let i = 0; i < 3; i++) {
    if (b[i] > a[i]) return ['major', 'minor', 'patch'][i];
    if (b[i] < a[i]) throw new Error(`version ${to} is lower than ${from}`);
  }
  return 'none';
}

/**
 * null when bumping `from` -> `to` covers `level`, else the refusal. In the development phase no
 * release takes a major bump (decided 2026-10-13: majors wait for the first public
 * release), so a MAJOR class is covered by a minor bump; the classes are still reported as found.
 */
export function refusal(level, from, to, { developmentPhase = DEVELOPMENT_PHASE } = {}) {
  let bump;
  try { bump = bumpOf(from, to); } catch (e) { return (e as Error).message; }
  const need = developmentPhase && level === 'major' ? 'minor' : level;
  if (RANK[bump] >= RANK[need]) return null;
  const phase = need === level ? '' : ' (at least a minor in the development phase)';
  return `the changes since ${from} are ${level.toUpperCase()}, and ${from} -> ${to} is a ${bump} bump${phase}`;
}

/**
 * What is wrong with the version a schema states, against the schema at the last tag: `x-omx-schema-version` is the
 * omx-contract release that last changed the vocabulary (docs/contract-dir.md), so a changed schema states a newer one, by
 * what its changes need, in the commit that changes it. null when it is right.
 */
export function schemaVersionProblem(prev, next) {
  const key = 'x-omx-schema-version';
  const { level } = classifySchema(prev, next);
  if (level === 'none') return prev[key] === next[key] ? null : `the schema states ${next[key]} and is what ${prev[key]} was`;
  const why = refusal(level, prev[key], next[key]);
  return why && `the schema: ${why}`;
}

/**
 * The items new since the previous release whose `x-since` is not the release that ships them (omx-contract#246). An
 * item's `x-since` is the `info.version` of its domain that first carries it (docs/contract-dir.md), so an item absent
 * from the domain at the previous tag says the domain's `info.version` in this tree, and that version is above the
 * domain's at the tag. `prev` and `next` map a domain's name to its document (`prev` without the domains the tag did not
 * have). One line per problem, naming the domain, the item, its x-since and the version that ships it; [] when none.
 */
export function sinceProblems(prev: Record<string, Json>, next: Record<string, Json>, from: string): string[] {
  const out: string[] = [];
  for (const [name, doc] of Object.entries(next)) {
    const was = prev[name];
    const ships = doc?.info?.version;
    const wasAt = was?.info?.version;
    const had = new Set(Object.keys(was?.components?.schemas ?? {}));
    for (const [item, decl] of Object.entries(doc?.components?.schemas ?? {})) {
      if (had.has(item)) continue;
      const since = (decl as Json)['x-since'];
      if (since !== ships) out.push(`${name} ${item}: new since ${from}, and its x-since ${since} is not ${ships}, the info.version of ${name} that ships it`);
      else if (wasAt !== undefined && bumpOf(wasAt, ships) === 'none') out.push(`${name} ${item}: new since ${from}, and ${name}'s info.version ${ships} is what it was at ${from}: the release that adds the item raises it`);
    }
  }
  return out;
}
