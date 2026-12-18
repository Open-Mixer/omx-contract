// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The C headers an owner declares in its own file's `render.c` (docs/render.md, schema $defs/renderHeader): each
 * framed by the words the file states (header, project, banner, brief, includes), its guard the header's path (docs/naming.md), and spelled by its sections:
 * numbers (every sheet, `<prefix><FIELD>`), codes (every codes item, `<prefix><NAME>`), strings (every sheet of
 * strings, the X-macro `<table>(X)` over the defines a sibling header's numbers section renders), scalars (the numbers
 * spelled OMX_<macro>, as omx-contract/numbers.h spells them) and limits (every section of omx-contract/numbers.h). A
 * header reads the items of its own file, or with `scope: package` every item of its package; a strings section also
 * reads, never changes, the sibling sheet and the standard unit list (docs/units.md, the render shape). The tool names
 * no project here, and no item but that list.
 */

import { constCase, documented, doxyLine } from './c-literals.mjs';
import { guardOf } from '../../lib/naming.mjs';


/**
 * A code's or a word's sentence as defines, when it has one: <MACRO>_TEXT_EN the source sentence, with _ARGS_COUNT and
 * _ARGS_INIT the placeholder names in order (docs/data-layout.md). `literal` spells a string.
 */
export function codeTextDefines(macro, c, literal) {
  if (c.text === undefined) return [];
  const lines = [`/** The source sentence (English) of ${macro}. */\n#define ${macro}_TEXT_EN ${literal(c.text.en)}`];
  if (c.args?.length) lines.push(`#define ${macro}_ARGS_COUNT ${c.args.length}u`, `#define ${macro}_ARGS_INIT { ${c.args.map(literal).join(', ')} }`);
  return lines;
}

/** A glob of the schema's renderGlob: a name, `pre*`, `*post` or `*mid*`. */
export function globMatch(glob, name) {
  const lead = glob.startsWith('*');
  const trail = glob.endsWith('*');
  const core = glob.replace(/^\*/, '').replace(/\*$/, '');
  if (lead && trail) return name.includes(core);
  if (lead) return name.endsWith(core);
  if (trail) return name.startsWith(core);
  return name === core;
}

/** The licence block every source file of the project opens with: the SPDX line, the GPL notice, the copyright line, a blank line. */
const licence = (project) => `/* SPDX-License-Identifier: GPL-3.0-or-later */
/*
 * This file is part of ${project}.
 *
 * ${project} is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * ${project} is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with ${project}.  If not, see <http://www.gnu.org/licenses/>.
 *
 * Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
 */

`;

/** A declaration's prose as its one doxygen line; a one-line prose only (`where` names it when it is not), or the rest would be read as C. */
function prose(text, where) {
  if (text === undefined) return undefined;
  if (typeof text !== 'string' || text.length === 0 || /[\n\r]/.test(text)) throw new Error(`render.c: ${where} is no one-line description`);
  return doxyLine(text);
}

/** The C names a header gives item `r` through its numbers and codes sections: `[[name, field]]`. */
export function ownerNames(spec, r) {
  if (r.kind === 'sheet' && spec.numbers) return Object.keys(r.value).filter((f) => !(spec.numbers.omit ?? []).some((g) => globMatch(g, f))).map((f) => [`${spec.numbers.prefix}${constCase(f)}`, f]);
  if (r.kind === 'codes' && spec.codes) return Object.keys(r.value).map((n) => [`${spec.codes.prefix}${constCase(n)}`, n]);
  return [];
}

/** numbers: every sheet of the items, a field per define, `u` for a non-negative integer and `f` for a level. */
function numbersSection(spec, items, header) {
  const lines = [];
  for (const r of items.filter((x) => x.kind === 'sheet')) {
    for (const [name, field] of ownerNames({ numbers: spec }, r)) {
      const v = r.value[field];
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${header}: ${r.name}.${field} is not a finite number`);
      const level = spec.levels !== undefined && globMatch(spec.levels, field);
      const literal = level ? `${Number.isInteger(v) ? `${v}.0` : v}f` : Number.isInteger(v) && v >= 0 ? `${v}u` : null;
      if (literal === null) throw new Error(`${header}: ${r.name}.${field} is neither a level (${spec.levels}) nor a non-negative integer`);
      lines.push(documented(`#define ${name} ${literal}`, prose(r.docs?.[field], `${r.name}.docs.${field}`)));
    }
  }
  if (!lines.length) throw new Error(`${header}: a numbers section with no sheet to render`);
  const defines = `/** ${spec.comment} */\n${lines.join('\n')}`;
  return spec.table ? `${defines}\n\n${tableOf(spec, items, header)}` : defines;
}

/**
 * numbers.table: the same fields once more as one X-macro, `X(<value>, "<field>")` per field in the sheet's order, for
 * a consumer that names a value at run time (omx-clap-core's unit words) without typing the table a second time.
 */
function tableOf(spec, items, header) {
  const rows = items.filter((x) => x.kind === 'sheet').flatMap((r) =>
    ownerNames({ numbers: spec }, r).map(([, field]) => `X(${r.value[field]}u, ${JSON.stringify(field)})`));
  if (!rows.length) throw new Error(`${header}: a table with no field to render`);
  const body = [];
  for (let i = 0; i < rows.length; i += 6) body.push(`    ${rows.slice(i, i + 6).join(' ')}`);
  return `/** every field of the sheet as X(value, "field"), in its declared order, for a table a consumer builds at run time */\n#define ${spec.table}(X) \\\n${body.join(' \\\n')}`;
}

/** The words item a string sheet's values are `const`s of: the standard unit ids (docs/units.md, Q-a). */
export const STRINGS_WORDS = 'PARAM_UNITS';

/** Whether a sheet is a sheet of strings by what it declares (every field a plain string, none nested: schema $defs.sheetValue), never by what refs resolve to (data.mts sets r.strings). */
export const isStringSheet = (r) => r.kind === 'sheet' && r.strings === true;

/**
 * strings: every sheet of strings as the X-macro `<table>(X)`, one `X(<prefix><F>, "<f>", "<value>")` per field in the
 * sheet's order, `<prefix><F>` the very define the sibling header renders for the field (its numbers section's
 * constCase, so `dbPerOct` is `DB_PER_OCT`), the value quoted. `read.sibling(prefix)` is the header of the package whose
 * numbers.prefix is this prefix, with its sheets; `read.item(name)` an item of the read. Refused by name, the header,
 * the item and the field: a field the sibling sheet does not name, a value that is no `const` of PARAM_UNITS, a read
 * that lacks the sibling or PARAM_UNITS. A field of the sibling with no row is not refused here (docs/units.md, question
 * 21: that is the owner's map check).
 */
function stringsSection(spec, items, header, read) {
  const sheets = items.filter(isStringSheet);
  if (!sheets.length) throw new Error(`${header}: a strings section with no sheet of strings to render`);
  const sibling = read?.sibling(spec.prefix);
  if (!sibling) throw new Error(`${header}: a strings section, and no other header of its package has numbers.prefix ${spec.prefix}: no sibling sheet whose defines the rows name`);
  const named = new Map(sibling.sheets.flatMap((r) => ownerNames({ numbers: sibling.numbers }, r).map(([name, field]) => [field, [name, r.name]])));
  const words = read.item(STRINGS_WORDS);
  if (words?.kind !== 'words') throw new Error(`${header}: a strings section, and the read holds no ${STRINGS_WORDS}, the words item its values are consts of`);
  const ids = new Set(Object.values(words.value).map((w) => w.word));
  const siblingNames = sibling.sheets.map((r) => r.name).join(', ');
  const rows = sheets.flatMap((r) => Object.entries(r.value).map(([field, v]) => {
    if (!named.has(field)) throw new Error(`${header}: ${r.name}.${field}: no field of ${siblingNames}, the sheet of ${sibling.header} (numbers.prefix ${spec.prefix}): the row would name no define`);
    if (!ids.has(v)) throw new Error(`${header}: ${r.name}.${field}: ${JSON.stringify(v)} is no const of ${STRINGS_WORDS}, a standard unit id`);
    return `X(${named.get(field)[0]}, ${JSON.stringify(field)}, ${JSON.stringify(v)})`;
  }));
  return `/** ${spec.comment} */\n#define ${spec.table}(X) \\\n${rows.map((x) => `    ${x}`).join(' \\\n')}`;
}

/** codes: every codes item, a code per define. */
function codesSection(spec, items, header) {
  const lines = items.filter((x) => x.kind === 'codes').flatMap((r) =>
    ownerNames({ codes: spec }, r).flatMap(([name, n]) => [documented(`#define ${name} ${JSON.stringify(r.value[n].code)}`, prose(r.value[n].doc, `${r.name}.${n}.doc`)), ...codeTextDefines(name, r.value[n], JSON.stringify)]));
  if (!lines.length) throw new Error(`${header}: a codes section with no codes item to render`);
  return `/** ${spec.comment} */\n${lines.join('\n')}`;
}

/**
 * One header over `items` (a Map of resolved items, with its kernels). `blocks` renders the OMX_ spellings:
 * `scalars(items)` the declared-scalars block, `limits(items)` every section of omx-contract/numbers.h. `read` is what a
 * strings section reads beyond its own items, read-only: `sibling(prefix)` and `item(name)` (stringsSection).
 * PRE: none (a section with nothing to render is an Error thrown).
 * POST: the header's text, guarded by guardOf(spec.header); `items` is not changed.
 */
export function renderOwnerHeader(spec, items, blocks, read) {
  const list = [...items.values()];
  const sections = [];
  if (spec.numbers) sections.push(numbersSection(spec.numbers, list, spec.header));
  if (spec.codes) sections.push(codesSection(spec.codes, list, spec.header));
  if (spec.strings) sections.push(stringsSection(spec.strings, list, spec.header, read));
  if (spec.scalars) sections.push(`/** ${spec.scalars.comment} */\n${blocks.scalars(items)}`);
  if (spec.limits) sections.push(`${spec.limits.comment ? `/** ${spec.limits.comment} */\n` : ''}${blocks.limits(items)}`);
  const includes = (spec.includes ?? []).map((h) => `#include <${h}>\n`).join('');
  const text = `${licence(spec.project)}#ifndef ${guardOf(spec.header)}
#define ${guardOf(spec.header)}
/*
 * GENERATED: DO NOT EDIT BY HAND.
${spec.banner.map((l) => ` * ${l}`).join('\n')}
 */

/** @file
 * @brief ${spec.brief} */
${includes ? `\n${includes}` : ''}
${sections.join('\n\n')}

#endif /* ${guardOf(spec.header)} */
`;
  if (!text.includes(`#ifndef ${guardOf(spec.header)}\n#define ${guardOf(spec.header)}\n`)) throw new Error(`renderOwnerHeader: ${spec.header} is not guarded by ${guardOf(spec.header)}`);
  return text;
}
