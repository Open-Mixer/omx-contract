// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The carriers of the resource hints (docs/resource-hints.md), rendered from the one words item that declares an
 * `extension`: the CLAP draft as a C header (`omx-contract/resource_hints.h`, the `c` target) and the LV2
 * properties as Turtle (`omx-resource-hints.ttl`, the `lv2` target). Neither restates a hint: the order, the units,
 * the types and the prose are read from the item. The carriers are rendered for the package that owns the item (W12
 * D2): `render --package plugin-hostd-protocol` writes `plugin-hostd-protocol/resource_hints.h`,
 * whose `resource` domain declares the hints; omx-contract's own read writes `omx-contract/resource_hints.h` only for
 * hints its own data declares, and a domain another package owns is read at run time, never rendered into it. A
 * domain's words render in no vocabulary header, so the header of hints a domain declares carries the domain's words too
 * (OMX_RESOURCE_{KINDS,UNITS,BASES,HINTS}_*), spelled as a vocabulary header spells them.
 */
import { sourceOf } from '../lib/data.mjs';
import { constOf, hintItems, memberOf, unitOf } from '../lib/hints.mjs';
import { cStringLiteral, doxyLine } from './c/c-literals.mjs';
import { BASE_MODULE, guardOf, headerPath } from '../lib/naming.mjs';
import { itemBlock } from './vocabulary.mjs';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const ttlString = (s) => `"${oneLine(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The header's include path for the package `pkg` (omx-contract's own read when undefined): `<pkg>/resource_hints.h` (rule 3).
 * PRE: none (a `pkg` that is no module name is headerPath's refusal).
 * POST: `<pkg>/resource_hints.h`.
 */
export const hintsHeader = (pkg) => {
  const path = headerPath(pkg ?? BASE_MODULE, ['resource', 'hints']);
  if (!path.startsWith(`${pkg ?? BASE_MODULE}/`)) throw new Error(`hintsHeader: POST: ${path} is under ${pkg ?? BASE_MODULE}/`);
  return path;
};
/** omx-contract's own, `omx-contract/resource_hints.h`. */
export const HINTS_HEADER = hintsHeader(undefined);
export const HINTS_TURTLE = 'omx-resource-hints.ttl';

/**
 * The item of `resolved` that declares the hints and that `pkg` owns (omx-contract's own read when undefined), or
 * undefined. An item's owner is `ownerOf(<its package>)`; by default a data file's item is the package rendered's and
 * a domain's item is its domain's (omx-contract's TREE_DOMAINS omx-contract's), so a domain another package owns
 * renders into no package unless the caller names its owner.
 * PRE: none (the callers check `resolved`).
 * POST: undefined, or an item with an `extension` whose owner is `pkg`.
 */
function ownedHint(resolved, { pkg, ownerOf } = {}) {
  const module = pkg ?? BASE_MODULE;
  const owner = (p) => (p === undefined ? module : (ownerOf?.(p) ?? resolved.ownerOf?.get(p) ?? p));
  const item = hintItems(resolved).find((it) => owner(resolved.packageOf?.get(it.name)) === module);
  if (item !== undefined && item.extension === undefined) throw new Error('ownedHint: POST: the item declares an extension');
  return item;
}

/**
 * The words the header of the hints `item` carries beside them: every words item of the domain that declares `item`,
 * in the domain's order. None when `pkg`'s own data declares the hints, whose vocabulary header spells its words.
 * PRE: `item` is an item of `resolved` (the caller's ownedHint); any other is a TypeError thrown.
 * POST: one block per words item of the domain, `item`'s among them, or none.
 */
function domainWords(resolved, item, pkg) {
  if (resolved.get(item?.name) !== item) throw new TypeError('domainWords: the item is one of the read');
  const domain = resolved.packageOf?.get(item.name);
  const own = domain === undefined || domain === (pkg ?? BASE_MODULE);
  const items = own ? [] : [...resolved.values()].filter((r) => r.kind === 'words' && resolved.packageOf.get(r.name) === domain);
  if (!own && !items.includes(item)) throw new Error(`domainWords: POST: the words of ${domain} hold ${item.name}`);
  return items.map((r) => itemBlock(r, resolved));
}

/**
 * The render command a carrier's banner names: `render --target <target>`, with `--package <pkg>` for a package's.
 * PRE: none.
 * POST: the command, naming `target`.
 */
const producedBy = (target, pkg) => {
  const cmd = `omx-contract render --target ${target}${pkg === undefined ? '' : ` --package ${pkg}`}`;
  if (!cmd.includes(`--target ${target}`)) throw new Error('producedBy: POST: the command names its target');
  return cmd;
};

/**
 * The C header of the CLAP draft, `<pkg>/resource_hints.h` (`<omx-contract/resource_hints.h>` for omx-contract's own
 * read), or undefined when no item `pkg` owns declares an extension (ownedHint). Hints a domain declares come with the
 * domain's words (domainWords).
 * PRE: `resolved` is a resolved read (resolveData); anything else is a TypeError thrown.
 * POST: undefined, or the header's text guarded by its path; `resolved` is not changed.
 */
export function renderHintsHeader(resolved, { pkg, ownerOf } = {}) {
  if (resolved === null || typeof resolved !== 'object') throw new TypeError('renderHintsHeader: resolved is a resolved read');
  const item = ownedHint(resolved, { pkg, ownerOf });
  if (!item) return undefined;
  const HINTS_GUARD = guardOf(hintsHeader(pkg));
  const hints = Object.entries(item.value);
  const words = domainWords(resolved, item, pkg).map((b) => `${b}\n\n`).join('');
  const id = item.extension.clap;
  const factoryId = item.extension.clapFactory;
  const bits = hints.map(([k, w], i) => `#define OMX_RESOURCE_HINT_${constOf(k)} (1u << ${i}) ///< ${doxyLine(w.doc)} (${w.figureUnit})`);
  const members = hints.map(([k, w]) => `    ${unitOf(k, w).c} ${memberOf(w.word)}; ///< ${doxyLine(w.doc)} (${w.figureUnit})`);
  const text = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#ifndef ${HINTS_GUARD}
#define ${HINTS_GUARD}
/*
 * GENERATED: DO NOT EDIT BY HAND.
 * Produced by \`${producedBy('c', pkg)}\` from ${item.name} (${sourceOf(item)}, docs/resource-hints.md):
 * the CLAP extension ${id} and the factory ${factoryId}, the hints a plugin declares about its own footprint,
 * the factory's by plugin id before any instance exists. A hint is a claim:
 * plugin-qualify measures the same resource and a declared figure the measurement does not bear out is a finding.
 */

/** @file
 * @brief The CLAP extension ${id}: the hints a plugin declares about its own footprint, one bit and one member each. */

#include <stdbool.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#ifndef CLAP_ABI
#define CLAP_ABI
#endif

struct clap_plugin;

/** The extension id, as a plugin's get_extension is asked for it. */
#define OMX_CLAP_EXT_RESOURCE_HINTS_DRAFT ${cStringLiteral(id)}

/** The factory id, as a plugin entry's get_factory is asked for it: the same hints by plugin id, no instance created. */
#define OMX_CLAP_RESOURCE_HINTS_FACTORY_ID_DRAFT ${cStringLiteral(factoryId)}

/** One bit of \`declared\` per hint, in the order of ${item.name}. */
${bits.join('\n')}

/** The number of hints. */
#define OMX_RESOURCE_HINT_COUNT ${hints.length}u

/** The hints of a plugin. A member whose bit of \`declared\` is clear is unknown, never zero. */
typedef struct omx_resource_hints
{
    uint32_t declared; ///< The OMX_RESOURCE_HINT_ bits of the hints the plugin states.
${members.join('\n')}
} omx_resource_hints_t;

/** The ${id} extension a plugin offers. */
typedef struct omx_clap_plugin_resource_hints
{
    /** [main-thread] Fills \`hints\`; false when the plugin has none to state. */
    bool (CLAP_ABI *get)(const struct clap_plugin *plugin, omx_resource_hints_t *hints);
} omx_clap_plugin_resource_hints_t;

/** The ${factoryId} factory a plugin's entry offers: what a host can know of a plugin's cost before it creates one. */
typedef struct omx_clap_resource_hints_factory
{
    /** [main-thread] Fills \`hints\` for the plugin \`plugin_id\` names, at \`sample_rate\` (0 when its figures do not
     * depend on it); false when the id is unknown or that plugin has none to state. */
    bool (CLAP_ABI *get)(const struct omx_clap_resource_hints_factory *factory, const char *plugin_id, double sample_rate,
                         omx_resource_hints_t *hints);
} omx_clap_resource_hints_factory_t;

#ifdef __cplusplus
}
#endif

${words}#endif /* ${HINTS_GUARD} */
`;
  if (!text.includes(`#ifndef ${HINTS_GUARD}\n#define ${HINTS_GUARD}\n`)) throw new Error(`renderHintsHeader: the header is not guarded by ${HINTS_GUARD}`);
  return text;
}

/**
 * The Turtle file of the LV2 properties, or undefined when no item `pkg` owns declares an extension (ownedHint).
 * PRE: `resolved` is a resolved read (resolveData); anything else is a TypeError thrown.
 * POST: undefined, or the Turtle text, naming the command that renders it; `resolved` is not changed.
 */
export function renderHintsTurtle(resolved, { pkg, ownerOf } = {}) {
  if (resolved === null || typeof resolved !== 'object') throw new TypeError('renderHintsTurtle: resolved is a resolved read');
  const item = ownedHint(resolved, { pkg, ownerOf });
  if (!item) return undefined;
  const { prefix, namespace } = item.extension.lv2;
  const kinds = resolved.get(item.groups);
  const seeAlso = (group) => {
    const kind = kinds && Object.values(kinds.value).find((w) => w.word === group);
    const uris = [];
    for (const ref of kind?.from ?? []) {
      const [name, term] = ref.split('#');
      const t = resolved.get(name);
      if (t?.kind === 'terms' && t.format === 'lv2' && t.value[term]?.uri) uris.push(`<${t.value[term].uri}>`);
    }
    return uris;
  };
  const props = Object.entries(item.value).map(([k, w]) => {
    const lines = [
      `${prefix}:${k}`,
      '    a rdf:Property , owl:DatatypeProperty ;',
      `    rdfs:label ${ttlString(w.word)} ;`,
      `    rdfs:comment ${ttlString(unitOf(k, w).bound ? `${w.doc} The figure is ${unitOf(k, w).bound}.` : w.doc)} ;`,
      '    rdfs:domain lv2:Plugin ;',
      `    rdfs:range xsd:${unitOf(k, w).xsd} ;`,
      `    ${prefix}:resource ${ttlString(w.group)} ;`,
      `    ${prefix}:unit ${ttlString(w.figureUnit)} ;`,
      `    ${prefix}:basis ${ttlString(w.basis)}`,
    ];
    const see = seeAlso(w.group);
    if (see.length) { lines[lines.length - 1] += ' ;'; lines.push(`    rdfs:seeAlso ${see.join(' , ')}`); }
    return `${lines.join('\n')} .`;
  });
  const annotations = [['resource', 'The resource a hint declares, a word of RESOURCE_KINDS.'], ['unit', 'The unit of a hint\'s figure, a word of RESOURCE_UNITS.'], ['basis', 'How a hint\'s figure is known, a word of RESOURCE_BASES.']].map(([n, d]) => `${prefix}:${n}\n    a owl:AnnotationProperty ;\n    rdfs:label ${ttlString(n)} ;\n    rdfs:comment ${ttlString(d)} .`);
  const text = `# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
# GENERATED: DO NOT EDIT BY HAND.
# Produced by \`${producedBy('lv2', pkg)}\` from ${item.name} (${sourceOf(item)}, docs/resource-hints.md):
# the hints a plugin declares about its own footprint, as LV2 properties of a plugin.
@prefix ${prefix}: <${namespace}> .
@prefix lv2: <http://lv2plug.in/ns/lv2core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

<${namespace.replace(/#$/, '')}>
    a owl:Ontology ;
    rdfs:label "openmixer resource hints" ;
    rdfs:comment ${ttlString(item.doc)} .

${annotations.join('\n\n')}

${props.join('\n\n')}
`;
  if (!text.includes(`@prefix ${prefix}: <${namespace}> .`)) throw new Error(`renderHintsTurtle: POST: the Turtle declares ${prefix}:`);
  return text;
}

/**
 * The lv2 target: `[{ path, text }]`, the Turtle of the hints `pkg` owns (omx-contract's own read when undefined),
 * empty when it owns none.
 * PRE: none (renderHintsTurtle checks `resolved`).
 * POST: zero or one file, at HINTS_TURTLE; `resolved` is not changed.
 */
export function renderLv2(resolved, { pkg, ownerOf } = {}) {
  const text = renderHintsTurtle(resolved, { pkg, ownerOf });
  const out = text === undefined ? [] : [{ path: HINTS_TURTLE, text }];
  if (out.length > 1 || out.some((f) => typeof f.text !== 'string')) throw new Error('renderLv2: POST: at most one Turtle file');
  return out;
}
