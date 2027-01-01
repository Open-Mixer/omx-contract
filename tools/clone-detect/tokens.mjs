// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The token stream omx-clone-detect compares: comments left out, each string and each number one placeholder,
// everything else (names, keywords, punctuation) as written. docs/clone-detect.md says why each exception is here.

/** The extension of a Vue single-file component, the one place it is written: file names are built from it. */
export const VUE = 'vue';
/**
 * Is the file a Vue single-file component, by its extension. PRE: none. POST: none: a boolean.
 * @param {string} path
 * @returns {boolean}
 */
export const isVueFile = (path) => path.endsWith(`.${VUE}`);
/** What a string and a number become. The first character is one no source holds, so no name can be taken for either. */
export const STRING = '\u0001STRLIT';
export const NUMBER = '\u0001NUMLIT';
/** A message reference and an event's name keep their text, behind these heads. */
export const KEY = '\u0001KEY:';
const EVENT = '\u0001EVENT:';

/** An identifier, as every language here writes one. */
export const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const NUMBER_FORM = '\\b0[xX][0-9a-fA-F]+\\b|\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Z]*\\b';
const PUNCTUATION = '=>|===|!==|==|!=|<=|>=|&&|\\|\\||\\+\\+|--|::|->|[{}()[\\];,.:<>=+\\-*/%!&|^~?@#]';
/** The comments and strings of each reader. A template's quotes cross lines (an attribute) and a script's do not. */
const READERS = {
  script: ['\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*|<!--[\\s\\S]*?-->', '`(?:\\\\[\\s\\S]|[^`\\\\])*`|"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"|\'(?:\\\\[\\s\\S]|[^\'\\\\\\n])*\''],
  template: ['\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*|<!--[\\s\\S]*?-->', '`(?:\\\\.|[^`\\\\])*`|"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\''],
  python: ['#[^\\n]*', '\\b[rbfuRBFU]{0,2}(?:"""(?:\\\\[\\s\\S]|[^\\\\])*?"""|\'\'\'(?:\\\\[\\s\\S]|[^\\\\])*?\'\'\')|\\b[rbfuRBFU]{0,2}(?:"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"|\'(?:\\\\[\\s\\S]|[^\'\\\\\\n])*\')|"""(?:\\\\[\\s\\S]|[^\\\\])*?"""|\'\'\'(?:\\\\[\\s\\S]|[^\\\\])*?\'\'\'|"(?:\\\\[\\s\\S]|[^"\\\\\\n])*"|\'(?:\\\\[\\s\\S]|[^\'\\\\\\n])*\''],
  // a here-document is one string: its text is another language's, and one apostrophe in it would turn the rest of the file inside out
  shell: ['(?<![^\\s;(])#[^\\n]*', '<<-?[ \\t]*([\'"\\\\]?)(?<tag>\\w+)\\1[^\\n]*\\n(?:[^\\n]*\\n)*?[ \\t]*\\k<tag>(?=\\n|$)|"(?:\\\\[\\s\\S]|[^"\\\\])*"|\'[^\']*\''],
};
const FORMS = Object.fromEntries(Object.entries(READERS).map(([reader, [comment, string]]) => [reader,
  new RegExp(`(?<comment>${comment})|(?<str>${string})|(?<num>${NUMBER_FORM})|[A-Za-z_$][A-Za-z0-9_$]*|${PUNCTUATION}`, 'g')]));
/** The reader of each language `languageOf` (contract-ratchet.mjs) names. A language that is not here is not read. */
const READER_OF = { ts: 'script', c: 'script', 'C++': 'script', py: 'python', shell: 'shell', awk: 'shell' };

/**
 * Does this tool read files of `language`?
 * PRE: none. POST: none: the answer is the table's.
 * @param {string | null} language
 * @returns {boolean}
 */
export const isRead = (language) => language !== null && Object.hasOwn(READER_OF, language);

const BOUND_KEY = /(?<![A-Za-z0-9_$.])\$?t\(\s*(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|`((?:\\.|[^`\\$])*)`)\s*[,)]/g;

/**
 * Whether the string about to follow `tokens` names an event of a `defineEmits` list: it stands in the type of a call
 * signature's `e`, alone or in a union (`(e: 'add-key' | 'menu'): void`).
 * PRE: none. POST: none: an `e` typed with strings elsewhere is read the same way, name and all.
 * @param {string[]} tokens
 * @returns {boolean}
 */
function namesAnEvent(tokens) {
  let n = tokens.length - 1;
  while (tokens[n] === '|' && tokens[n - 1]?.startsWith(EVENT)) n -= 2;
  return tokens[n] === ':' && tokens[n - 1] === 'e' && tokens[n - 2] === '(';
}

/** The two lines every translated component opens with: they say nothing the message references do not. */
const I18N_PREAMBLE = [
  ['import', '{', 'useI18n', '}', 'from', STRING, ';'],
  ['const', '{', 't', '}', '=', 'useI18n', '(', ')', ';'],
];

/**
 * The tokens of a file, and the line each begins on.
 * @typedef {{ tokens: string[], lines: number[] }} Stream
 */

/**
 * Give a message reference the weight of the text it replaced: `{{ t('key') }}` loses its braces, and the preamble goes.
 * PRE: `tokens` and `lines` run in parallel. POST: so do the two returned, which are never longer.
 * @param {Stream} stream
 * @returns {Stream}
 */
function foldMessages({ tokens, lines }) {
  if (tokens.length !== lines.length) throw new RangeError('foldMessages: one line per token');
  /** @type {Stream} */
  const out = { tokens: [], lines: [] };
  for (let i = 0; i < tokens.length; i++) {
    const preamble = I18N_PREAMBLE.find((q) => q.every((w, k) => tokens[i + k] === w));
    if (preamble) { i += preamble.length - 1; continue; }
    const braced = tokens[i] === '{' && tokens[i + 1] === '{' && tokens[i + 2]?.startsWith(KEY) && tokens[i + 3] === '}' && tokens[i + 4] === '}';
    out.tokens.push(tokens[braced ? i + 2 : i]);
    out.lines.push(lines[braced ? i + 2 : i]);
    if (braced) i += 4;
  }
  if (out.tokens.length > tokens.length) throw new Error('foldMessages: nothing is added');
  return out;
}

/**
 * Read one text with one reader.
 * PRE: `reader` is a name of READERS (anything else is refused by a throw).
 * POST: a line per token, none below `firstLine`, in the order of the text.
 * @param {string} text
 * @param {string} reader
 * @param {number} firstLine the line of the file `text` begins on
 * @returns {Stream}
 */
function read(text, reader, firstLine = 1) {
  if (!Object.hasOwn(FORMS, reader)) throw new RangeError(`read: ${reader} is no reader`);
  const messages = reader === 'script' || reader === 'template';
  /** @type {string[]} */ const tokens = [];
  /** @type {number[]} */ const lines = [];
  let line = firstLine;
  let at = 0;
  let keyOpen = false; // the last token is a `t('key'` whose `)` is still to come
  for (const m of text.matchAll(FORMS[reader])) {
    for (; at < m.index; at++) if (text.charCodeAt(at) === 10) line++;
    const { comment, str, num } = m.groups ?? {};
    if (comment !== undefined) continue;
    if (str === undefined) {
      const closes = keyOpen && m[0] === ')';
      keyOpen = false;
      if (closes) continue;
      tokens.push(num === undefined ? m[0] : NUMBER);
      lines.push(line);
      continue;
    }
    const n = tokens.length;
    const body = m[0].slice(1, -1);
    keyOpen = messages && tokens[n - 1] === '(' && (tokens[n - 2] === 't' || tokens[n - 2] === '$t');
    if (keyOpen) {
      tokens.length = n - 2;
      tokens.push(`${KEY}${body}`);
      lines.length = n - 1;
      continue;
    }
    // a bound attribute's value (`:aria-label="t('a.b')"`) is one string: the keys it translates are its text
    const keys = messages ? [...body.matchAll(BOUND_KEY)].map((k) => k[1] ?? k[2] ?? k[3]) : [];
    if (keys.length > 0) tokens.push(`${KEY}${keys.join('|')}`);
    else tokens.push(messages && namesAnEvent(tokens) ? `${EVENT}${body}` : STRING);
    lines.push(line);
  }
  if (lines.length !== tokens.length || (lines[0] ?? firstLine) < firstLine) throw new Error('read: one line per token, none before the text');
  return foldMessages({ tokens, lines });
}

/**
 * The tokens of a source file; of a Vue single-file component those of its scripts and of its template.
 * PRE: `language` is one `isRead` accepts (anything else is refused by a throw).
 * POST: none: `read` holds that each token has its line.
 * @param {string} path
 * @param {string} text
 * @param {string} language
 * @returns {Stream}
 */
export function tokensOf(path, text, language) {
  if (!isRead(language)) throw new RangeError(`tokensOf: ${language} is not read (${path})`);
  if (!isVueFile(path)) return read(text, READER_OF[language]);
  /** @type {Stream} */
  const out = { tokens: [], lines: [] };
  for (const m of text.matchAll(/<(script|template)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const from = m.index + m[0].indexOf('>') + 1;
    const part = read(m[2], m[1], text.slice(0, from).split('\n').length);
    for (const t of part.tokens) out.tokens.push(t);
    for (const l of part.lines) out.lines.push(l);
  }
  return out;
}
