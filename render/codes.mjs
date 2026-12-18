// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * A domain's codes header (docs/render.md): the ONE file `render --target c --package <domain>` writes, because the
 * rest of a domain is read at run time (docs/runtime-data.md). It holds the items the domain marks `x-c-codes`, the
 * whole item as constants, and nothing else: no word string, no description, no text. An item also marked `x-c-xmacro`
 * adds its X-macro. An item that is not marked renders nothing, and a domain with no marked item renders no header.
 */
import { readFileSync } from 'node:fs';
import { domainDataFiles, domainStem } from '../lib/domain.mjs';
import { packageItems } from '../lib/data.mjs';
import { constCase, wordMacro } from './vocabulary.mjs';
import { doxyLine } from './c/c-literals.mjs';
import { BASE_MODULE, guardOf, headerPath } from '../lib/naming.mjs';

/**
 * The codes header of the domain `domain`, `[{ path, text }]`, empty when no item is marked. `marked` maps each marked
 * item to `{ xmacro }`, as the reader of the domain returns it. The header sits at domainCodesHeader(domain, owner).
 * PRE: none.
 * POST: at most one file, guarded by its path; `resolved` is not changed.
 */
export function domainCodesC(resolved, domain, marked, owner = BASE_MODULE) {
  const items = [...packageItems(resolved, domain).values()].filter((r) => r.kind === 'words' && marked.has(r.name));
  if (!items.length) return [];
  const path = domainCodesHeader(domain, owner);
  const guard = guardOf(path);
  const blocks = items.map((r) => {
    const names = Object.keys(r.value);
    const lines = [`/* ${r.name} */`, ...names.map((n, i) => `#define ${wordMacro(r.name, n)} ${i}u`), `#define OMX_${r.name}_COUNT ${names.length}u`];
    if (marked.get(r.name).xmacro) {
      const xs = names.map((n) => `    X(${wordMacro(r.name, n)}, ${constCase(n)})`);
      lines.push(`#define OMX_${r.name}(X) \\`, ...xs.map((x, i) => (i < xs.length - 1 ? `${x} \\` : x)));
    }
    return lines.join('\n');
  });
  const text = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#ifndef ${guard}
#define ${guard}
/*
 * GENERATED: DO NOT EDIT BY HAND.
 * Produced by \`omx-contract render --target c --package ${domain}\` from the domain ${domain}: the codes of its items marked
 * "x-c-codes", one OMX_<ITEM>_<WORD> per word and an OMX_<ITEM>_COUNT per item, and an OMX_<ITEM>(X) X-macro where the
 * item is marked "x-c-xmacro" as well. Nothing else of the domain is rendered: its words are read at run time.
 */

${blocks.join('\n\n')}

#endif /* ${guard} */
`;
  if (!text.includes(`#ifndef ${guard}\n#define ${guard}\n`)) throw new Error(`domainCodesC: ${path} is not guarded by ${guard}`);
  return [{ path, text }];
}

/**
 * The include path of a domain's codes header (docs/naming.md), under its owner's directory: plugin-hostd-protocol's
 * probe domain is `plugin-hostd-protocol/probe_codes.h`, omx-panel's panel domain `omx-panel/codes.h`, omx-contract's
 * contract domain `omx-contract/codes.h`.
 * PRE: none.
 * POST: an include path check-names accepts for the owner.
 */
export const domainCodesHeader = (domain, owner = BASE_MODULE) => {
  const path = headerPath(owner, [domainStem(domain), 'codes']);
  if (!path.endsWith('.h')) throw new Error(`domainCodesHeader: ${path} is not a header path`);
  return path;
};

/**
 * The C header of CONTRACT_CODES (the `contract` domain, contract.d/contract/contract.json): `<omx-contract/codes.h>`. A code's
 * VALUE is its place in the table, from 1, in the file's order; a code is appended and never moved or reworded, so a
 * value a program compiled in keeps its meaning. The C loader (<omx-contract/domain.h>) returns these values; the string a refusal
 * prints is the table's second column. Rendered from this tool's own domain, not from the data read, so a read of the
 * installed directory renders the same bytes.
 */
export const CODES_HEADER = domainCodesHeader('contract');
const CODES_GUARD = guardOf(CODES_HEADER);

const upperSnake = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

/**
 * The header text of the CONTRACT_CODES table (its data form, which domainDataFiles rebuilds from the domain).
 * PRE: `file.CONTRACT_CODES.codes` is an object of codes; anything else is a TypeError thrown.
 * POST: the text of `<omx-contract/codes.h>`, guarded by its path (CODES_GUARD), one enum member per code.
 */
export function renderCodesHeader(file) {
  if (typeof file?.CONTRACT_CODES?.codes !== 'object' || file.CONTRACT_CODES.codes === null) throw new TypeError('renderCodesHeader: file.CONTRACT_CODES.codes is the table of codes');
  const codes = Object.entries(file.CONTRACT_CODES.codes);
  const rows = codes.map(([k, c], i) => ({ name: upperSnake(k), value: i + 1, code: c.code, doc: c.doc }));
  const enumLines = rows.map((r) => `  OMX_CONTRACT_CODE_${r.name} = ${r.value}, ///< \`${r.code}\`: ${doxyLine(r.doc)}`);
  const xLines = rows.map((r) => `  X(${r.name}, ${r.value}, "${r.code}")`);
  const text = `// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
#ifndef ${CODES_GUARD}
#define ${CODES_GUARD}
/*
 * GENERATED: DO NOT EDIT BY HAND.
 * Produced by \`omx-contract render --target c\` from CONTRACT_CODES (contract.d/contract/contract.json, docs/contract-dir.md): the
 * refusal codes, each as the integer a function returns and the string it prints.
 */

/** @file
 * @brief The refusal codes of the contract directory (CONTRACT_CODES) as integers: a function returns the value, a
 * message prints the string. A value is the code's place in the table, from 1, and is never reused or moved. */

#ifdef __cplusplus
extern "C" {
#endif

/** The value of each CONTRACT_CODES code; 0 is success and no code. */
enum omx_contract_code {
${enumLines.join('\n')}
  OMX_CONTRACT_CODE_LAST = ${rows.length} ///< the last value: every value from 1 to this one is a code
};

/** The table as an X-macro: \`X(NAME, value, "code string")\` once per code, in value order. */
#define OMX_CONTRACT_CODES(X) \\
${xLines.join(' \\\n')}

#ifdef __cplusplus
}
#endif

#endif /* ${CODES_GUARD} */
`;
  if (!text.includes(`#ifndef ${CODES_GUARD}\n#define ${CODES_GUARD}\n`)) throw new Error(`renderCodesHeader: the header is not guarded by ${CODES_GUARD}`);
  return text;
}

/** The header of this tool's own table. */
export function renderCodesFile() {
  const domain = JSON.parse(readFileSync(new URL('../contract.d/contract/contract.json', import.meta.url), 'utf8'));
  return { path: CODES_HEADER, text: renderCodesHeader(JSON.parse(domainDataFiles('contract', domain)['codes.json'])) };
}
