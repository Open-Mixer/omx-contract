// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The vocabulary's generic renders (docs/data-layout.md), by kind and never by item: every `codes` and `words` item
 * whose file carries no `render` word of its own (an owner's file renders its items itself, docs/render.md).
 * `omx-contract/vocabulary.h` for C, `omx-vocabulary.schema.json` (a JSON Schema fragment, one `$defs` enum per
 * item) for a schema that references the words, and `<ITEM>_WORDS` in the ts module. `render --package` spells one
 * package's vocabulary the same way, by kind (docs/render.md).
 */
import { packageItems, sourceOf } from '../lib/data.mjs';
import { FORMAT_MAJOR } from '../lib/format.mjs';
import { codeTextDefines } from './c/owner-headers.mjs';
import { constCase, cStringLiteral, described, documented, doxyLine } from './c/c-literals.mjs';
import { BASE_MODULE, guardOf, headerPath } from '../lib/naming.mjs';

export { constCase };

/** The items the vocabulary renders: codes and words items of files with no render word, in file order. */
export function vocabularyItems(resolved) {
  const rendered = new Set((resolved.renders ?? []).flatMap((f) => f.items));
  return [...resolved.values()].filter((r) => (r.kind === 'codes' || r.kind === 'words') && !rendered.has(r.name));
}

/** A code's C name: OMX_ and the code in upper snake case (hosting.rt-safety.unmeasured is OMX_HOSTING_RT_SAFETY_UNMEASURED). */
export const codeMacro = (code) => `OMX_${constCase(code)}`;

/** A reply code's resp number as C: the code's macro and _RESP (reply.host.pin-absent is OMX_REPLY_HOST_PIN_ABSENT_RESP, -508). */
export const respMacro = (code) => `${codeMacro(code)}_RESP`;

/**
 * The X-macro names a released sheet header defines, which a words item never takes: omx_param_units.h's
 * OMX_PARAM_UNITS(X) (3.20.2). A fixed list, not read from the renders present, because the sheet and its header move
 * to another package and `omx-contract/vocabulary.h` installs beside that header all the same (omx-contract#151).
 */
const RELEASED_SHEET_TABLES = new Set(['OMX_PARAM_UNITS']);

/** A word's C name: OMX_<ITEM>_<NAME>. */
export const wordMacro = (item, name) => `OMX_${item}_${constCase(name)}`;

/**
 * The title of every PARAM_UNITS word by its id, from the read (omx-contract's param domain); empty when the read has none.
 * PRE: `resolved` is a resolved read (a Map of items); anything else is a TypeError thrown.
 * POST: a Map from each unit id to its title, one entry per PARAM_UNITS word.
 */
function unitTitles(resolved) {
  if (!(resolved instanceof Map)) throw new TypeError('unitTitles: a resolved read is a Map');
  const units = [...resolved.values()].find((r) => r.name === 'PARAM_UNITS');
  const titles = new Map(units ? Object.entries(units.value).map(([title, w]) => [w.word, title]) : []);
  if (units && titles.size !== Object.keys(units.value).length) throw new Error('unitTitles: one title per PARAM_UNITS word');
  return titles;
}

/** The words of a words item, in their declared order. */
export const wordsOf = (r) => Object.values(r.value).map((w) => w.word);

/**
 * The stem of a package's vocabulary files (docs/render.md): `omx` for omx-contract, whose vocabulary is the
 * contract's own (<omx-contract/vocabulary.h>), and the package's name for any other, so two packages' headers include together.
 * PRE: `pkg` is a package name (a non-empty string); anything else is a TypeError thrown.
 * POST: a non-empty string, `omx` or `pkg` itself.
 */
export const vocabularyStem = (pkg) => {
  if (typeof pkg !== 'string' || !pkg) throw new TypeError(`vocabularyStem: ${JSON.stringify(pkg)} is no package name`);
  const stem = pkg === 'omx-contract' ? 'omx' : pkg;
  if (!stem) throw new Error('vocabularyStem: the stem is a non-empty string');
  return stem;
};

/**
 * The C defines of one codes or words item, under a comment naming the item and its file: the one spelling of a
 * vocabulary item, in a vocabulary header and in the hint carrier (render/hints.mjs).
 * PRE: `r` is a codes or a words item of the resolved read `resolved` (a Map of items); anything else is a TypeError thrown.
 * POST: the block's text, opening with the item's comment line; neither argument is changed.
 */
export function itemBlock(r, resolved) {
  if (!(resolved instanceof Map) || (r?.kind !== 'codes' && r?.kind !== 'words')) throw new TypeError('itemBlock: a codes or words item of a resolved read');
  const lines = [`/* ${r.name} (${sourceOf(r)}) */`];
  if (r.kind === 'codes') {
    for (const c of Object.values(r.value)) {
      lines.push(documented(`#define ${codeMacro(c.code)} ${cStringLiteral(c.code)}`, c.doc && doxyLine(c.doc)));
      if (Number.isInteger(c.resp)) lines.push(`#define ${respMacro(c.code)} (${c.resp})`);
      if (c.transient === true) lines.push(`#define ${codeMacro(c.code)}_TRANSIENT 1`);
      if (c.leavesNoMark === true) lines.push(`#define ${codeMacro(c.code)}_LEAVES_NO_MARK 1`);
      lines.push(...codeTextDefines(codeMacro(c.code), c, cStringLiteral));
    }
  } else {
    for (const [n, w] of Object.entries(r.value)) {
      lines.push(documented(`#define ${wordMacro(r.name, n)} ${cStringLiteral(w.word)}`, w.doc && doxyLine(w.doc)));
      lines.push(...codeTextDefines(wordMacro(r.name, n), w, cStringLiteral));
    }
    lines.push(described(`#define OMX_${r.name}_COUNT ${Object.keys(r.value).length}u`, `The number of words of ${r.name}.`));
    lines.push(described(`#define OMX_${r.name}_INIT { ${wordsOf(r).map(cStringLiteral).join(', ')} }`, `The words of ${r.name} in their declared order, as a C initializer list.`));
    // X(<code>u, "<word>", <NAME>) per word, the code its place in the order: a consumer's tables follow the item
    const xs = Object.entries(r.value).map(([n, w], i) => `X(${i}u, ${cStringLiteral(w.word)}, ${constCase(n)})`);
    const rows = [];
    for (let i = 0; i < xs.length; i += 4) rows.push(`    ${xs.slice(i, i + 4).join(' ')}`);
    // OMX_<ITEM>(X), or OMX_<ITEM>_WORDS(X) where a released sheet header defines that name
    const xname = RELEASED_SHEET_TABLES.has(`OMX_${r.name}`) ? `OMX_${r.name}_WORDS` : `OMX_${r.name}`;
    const doc = `Expands \`X(code, "word", NAME)\` once per word of ${r.name}, in order, the code being its place in the order.${r.doc ? ` ${doxyLine(r.doc)}` : ''}`;
    lines.push(`/** ${doc} */`, `#define ${xname}(X) \\`, ...rows.map((row, i) => (i < rows.length - 1 ? `${row} \\` : row)));
    // W4 (owner ruling 2026-12-21): an item whose every word states its unit (x-unit, the data form's valueUnit) also
    // renders X(<code>u, <NAME>, <UNIT>) per word, UNIT the upper snake case of the PARAM_UNITS word's title (DBFS,
    // DBTP, LUFS, LU, DB: the names a PARAM_UNITS set's enumerators carry), so a consumer's switch is an expansion
    const words = Object.entries(r.value);
    if (words.length && words.every(([, w]) => typeof w.valueUnit === 'string')) {
      const titles = unitTitles(resolved);
      const us = words.map(([n, w], i) => `X(${i}u, ${constCase(n)}, ${constCase(titles.get(w.valueUnit) ?? w.valueUnit)})`);
      const urows = [];
      for (let i = 0; i < us.length; i += 4) urows.push(`    ${us.slice(i, i + 4).join(' ')}`);
      const udoc = `Expands \`X(code, NAME, UNIT)\` once per word of ${r.name}, in order: UNIT the word's x-unit, a PARAM_UNITS id in upper snake case of its title.`;
      lines.push(`/** ${udoc} */`, `#define OMX_${r.name}_UNITS(X) \\`, ...urows.map((row, i) => (i < urows.length - 1 ? `${row} \\` : row)));
    }
  }
  const block = lines.join('\n');
  if (!block.startsWith(`/* ${r.name} (`)) throw new Error(`itemBlock: POST: the block of ${r.name} opens with its name`);
  return block;
}

/**
 * The C header of the vocabulary, or undefined when there is none: of the whole read, or with `pkg` of that package's
 * items only, at the path vocabularyHeader(pkg) names. Both spell an item the same way, by kind.
 * PRE: none.
 * POST: the header's text, guarded by its path, or undefined; `resolved` is not changed.
 */
export function renderVocabularyHeader(resolved, pkg) {
  const items = vocabularyItems(pkg === undefined ? resolved : packageItems(resolved, pkg));
  if (!items.length) return undefined;
  const guard = guardOf(vocabularyHeader(pkg));
  const blocks = items.map((r) => itemBlock(r, resolved));
  const text = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#ifndef ${guard}
#define ${guard}
/*
 * GENERATED: DO NOT EDIT BY HAND.
 * Produced by \`omx-contract render --target c\` from Open-Mixer/${pkg ?? 'omx-contract'}'s data/: the vocabulary
 * (docs/data-layout.md). A code is OMX_ and the code in upper snake case, and a reply code that carries a resp has it as that name and _RESP; a word is OMX_<ITEM>_<NAME>, each words
 * item with its _COUNT and an _INIT of its words in their order. A consumer writes and compares these, never a
 * literal of its own.
 */

/** @file
 * @brief The vocabulary of ${pkg ?? 'omx-contract'}: every code and every word as a string define, with its sentence
 * where it carries one. */

${blocks.join('\n\n')}

#endif /* ${guard} */
`;
  if (!text.includes(`#ifndef ${guard}\n#define ${guard}\n`)) throw new Error(`renderVocabularyHeader: the header is not guarded by ${guard}`);
  return text;
}

/**
 * The include path of a vocabulary header (docs/naming.md): a package's `<package>/vocabulary.h`, omx-contract's
 * `omx-contract/vocabulary.h` (its stem, omx, is a word omx-contract/ already says).
 * PRE: none.
 * POST: an include path check-names accepts for the package.
 */
export const vocabularyHeader = (pkg) => {
  const path = headerPath(pkg ?? BASE_MODULE, [vocabularyStem(pkg ?? BASE_MODULE), 'vocabulary']);
  if (!path.endsWith('.h')) throw new Error(`vocabularyHeader: ${path} is not a header path`);
  return path;
};

/**
 * The c file of one package's vocabulary (`render --package`), `[{ path, text }]`, empty when it has none.
 * PRE: none.
 * POST: at most one file, at vocabularyHeader(pkg).
 */
export function packageVocabularyC(resolved, pkg) {
  const text = renderVocabularyHeader(resolved, pkg);
  const files = text === undefined ? [] : [{ path: vocabularyHeader(pkg), text }];
  if (files.length > 1 || files.some((f) => f.path !== vocabularyHeader(pkg))) throw new Error('packageVocabularyC: at most one file, at vocabularyHeader(pkg)');
  return files;
}

/** The JSON Schema fragment of the vocabulary, or undefined when there is none; its $id names the schema's major, never a package's. */
export function renderVocabularySchema(resolved) {
  const items = vocabularyItems(resolved);
  if (!items.length) return undefined;
  const defs = {};
  for (const r of items) {
    defs[r.name] = {
      description: r.doc,
      enum: r.kind === 'codes' ? Object.values(r.value).map((c) => c.code) : wordsOf(r),
    };
    const key = r.kind === 'codes' ? (c) => c.code : (w) => w.word;
    const texts = Object.fromEntries(Object.values(r.value).filter((e) => e.text !== undefined).map((e) => [key(e), { text: e.text, args: e.args ?? [] }]));
    if (Object.keys(texts).length) defs[r.name]['x-omx-texts'] = texts;
  }
  const doc = {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: `https://openmixer.org/schema/omx-contract/v${FORMAT_MAJOR}/omx-vocabulary.schema.json`,
    title: 'omx-contract vocabulary',
    description: 'GENERATED by `omx-contract render --target json` from data/: one enum per codes and words item of the vocabulary (docs/data-layout.md), for a schema that references the words instead of repeating them. GPL-3.0-or-later.',
    $defs: defs,
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/** The ts module's `<ITEM>_WORDS`: each words item's words in order, `as const`. */
export function wordsExports(resolved, tsType) {
  const items = vocabularyItems(resolved).filter((r) => r.kind === 'words');
  const doc = (r) => `/**\n * The words of ${r.name}, in their declared order.\n * @see ${sourceOf(r)}\n */`;
  return {
    js: items.map((r) => `\n${doc(r)}\nexport const ${r.name}_WORDS = ${JSON.stringify(wordsOf(r), null, 2)};\n`).join(''),
    dts: items.map((r) => `\n${doc(r)}\nexport declare const ${r.name}_WORDS: ${tsType(wordsOf(r))};\n`).join(''),
  };
}

/**
 * The ts module of one package's vocabulary (`render --package`), `<stem>-vocabulary.js` and `.d.ts`, empty when it
 * has none: each item exported under its name as the whole ts render exports it (`item(r)`), then `<ITEM>_WORDS`.
 */
export function packageVocabularyTs(resolved, pkg, { item, tsType }) {
  const mine = packageItems(resolved, pkg);
  const items = vocabularyItems(mine);
  if (!items.length) return [];
  const mod = `${vocabularyStem(pkg)}-vocabulary`;
  const banner = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// GENERATED by \`omx-contract render --target ts --package ${pkg}\` from ${pkg}'s vocabulary, do not edit.
`;
  const words = wordsExports(mine, tsType);
  return [
    { path: `${mod}.js`, text: banner + items.map((r) => item(r, false)).join('') + words.js },
    { path: `${mod}.d.ts`, text: banner + items.map((r) => item(r, true)).join('') + words.dts },
  ];
}
