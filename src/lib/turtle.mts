// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
/**
 * The one Turtle reader of the house's Node programs (W3C RDF 1.1 Turtle): directives (`@prefix`, `@base`, `PREFIX`,
 * `BASE`), IRIs, prefixed names, `a`, blank-node property lists, collections, literals with a language tag or a
 * datatype, numbers and booleans. It reads what an LV2 bundle writes. Anything outside the grammar is a thrown
 * TurtleError that names the line and holds the statements read before it, never a silent skip.
 *
 * Pure: text in, triples out; it opens no file.
 */
import assert from 'node:assert/strict';

/** A term of a triple. A literal has its datatype (`dt`) or its language tag (`lang`), and `v` as written. */
export type TurtleTerm =
  | { readonly t: 'iri' | 'bnode'; readonly v: string }
  | { readonly t: 'lit'; readonly v: string; readonly dt?: string; readonly lang?: string };

/** One statement: subject, predicate, object. */
export interface TurtleTriple { readonly s: TurtleTerm; readonly p: TurtleTerm; readonly o: TurtleTerm }

/** A text outside the grammar: the line, and the triples of what was read before the fault. */
export class TurtleError extends Error {
  readonly line: number;
  readonly triples: readonly TurtleTriple[];
  /** PRE: `line` counts from 1, or is 0 for a text with no token. POST: `message` starts with the line. */
  constructor(line: number, what: string, triples: readonly TurtleTriple[]) {
    assert.ok(line >= 0, 'TurtleError: PRE broken: a line');
    super(`line ${line}: ${what}`);
    this.line = line;
    this.triples = triples;
    assert.ok(this.message.startsWith('line '), 'TurtleError: POST broken: the line is named');
  }
}

/** An IRI with its scheme. */
const ABSOLUTE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';

type Kind = 'ws' | 'iri' | 'long' | 'str' | 'dtype' | 'directive' | 'lang' | 'num' | 'bnode' | 'pname' | 'punct' | 'word';
interface Token { readonly kind: Kind; readonly m: RegExpExecArray; readonly line: number }

const TOKEN: readonly (readonly [Kind, RegExp])[] = [
  ['ws', /\s+|#[^\n]*/y],
  ['iri', /<((?:[^<>"{}|^`\\\x00-\x20]|\\u[0-9A-Fa-f]{4}|\\U[0-9A-Fa-f]{8})*)>/y],
  ['long', /"""((?:[^"\\]|\\[\s\S]|"(?!""))*)"""|'''((?:[^'\\]|\\[\s\S]|'(?!''))*)'''/y],
  ['str', /"((?:[^"\\\n\r]|\\.)*)"|'((?:[^'\\\n\r]|\\.)*)'/y],
  ['dtype', /\^\^/y],
  ['directive', /@(prefix|base)\b/y],
  ['lang', /@([a-zA-Z]+(?:-[a-zA-Z0-9]+)*)/y],
  ['num', /[+-]?(?:\d+\.\d*[eE][+-]?\d+|\.?\d+[eE][+-]?\d+|\d*\.\d+|\d+)/y],
  ['bnode', /_:([A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?)/y],
  ['pname', /([A-Za-z](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?)?:((?:[A-Za-z0-9_:%-]|\\[-_~.!$&'()*+,;=/?#@%]|\.(?=[A-Za-z0-9_:%-]))*)/y],
  ['punct', /[[\]();,.]/y],
  ['word', /[A-Za-z]+/y],
];
const ESCAPES: Readonly<Record<string, string>> = { t: '\t', b: '\b', n: '\n', r: '\r', f: '\f', '"': '"', "'": "'", '\\': '\\' };

/**
 * A written string or IRI with its escapes read.
 * PRE: `s` is the text between the delimiters. POST: each `\u`, `\U` and single-letter escape is its character.
 */
function unescape(s: string): string {
  assert.ok(typeof s === 'string', 'unescape: PRE broken: a text');
  const out = s.replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|[tbnrf"'\\])/g, (_, e: string) =>
    (e[0] === 'u' || e[0] === 'U' ? String.fromCodePoint(parseInt(e.slice(1), 16)) : ESCAPES[e]!));
  assert.ok(out.length <= s.length, 'unescape: POST broken: an escape is longer than its character');
  return out;
}

/** One reading of one text, a descent over the grammar with one token of look-ahead. @invariant 0 <= at <= text.length */
class Reader {
  readonly triples: TurtleTriple[] = [];
  private readonly prefixes: Map<string, string>;
  private blank = 0;
  private at = 0;
  private line = 1;
  private lastLine = 0;
  private next: Token | undefined;

  /** PRE: `text` is a string. POST: the first token is ahead. */
  constructor(private readonly text: string, private base: string | undefined, prefixes: Readonly<Record<string, string>>) {
    assert.ok(typeof text === 'string', 'parseTurtle: PRE broken: a text');
    this.prefixes = new Map(Object.entries(prefixes));
    this.advance();
    assert.ok(this.at <= text.length, 'Reader: INVARIANT broken: at is in the text');
  }

  /** PRE: `what` says what is wrong. POST: throws a TurtleError with the statements read so far. */
  private fail(what: string): never {
    assert.ok(what !== '', 'fail: PRE broken: a reason');
    throw new TurtleError(this.next?.line ?? this.lastLine, what, this.triples);
  }

  /** PRE: at is in the text. POST: `next` is the token after white space and comments, undefined at the end. */
  private advance(): void {
    assert.ok(this.at <= this.text.length, 'advance: PRE broken: at is in the text');
    if (this.next !== undefined) this.lastLine = this.next.line;
    this.next = undefined;
    while (this.next === undefined && this.at < this.text.length) {
      let hit: Token | undefined;
      for (const [kind, re] of TOKEN) {
        re.lastIndex = this.at;
        const m = re.exec(this.text);
        if (m !== null) {
          hit = { kind, m, line: this.line };
          break;
        }
      }
      if (hit === undefined) throw new TurtleError(this.line, `cannot read '${this.text.slice(this.at, this.at + 20).split('\n')[0]}'`, this.triples);
      this.at += hit.m[0].length;
      this.line += hit.m[0].split('\n').length - 1;
      if (hit.kind !== 'ws') this.next = hit;
    }
    assert.ok(this.next !== undefined || this.at === this.text.length, 'advance: POST broken: a token, or the end');
  }

  /** PRE: a token is wanted. POST: the token that was ahead; the end of the text throws. */
  private take(): Token {
    const tok = this.next ?? this.fail('unexpected end of file');
    assert.ok(this.at <= this.text.length, 'take: PRE broken: at is in the text');
    this.advance();
    assert.ok(this.next !== tok, 'take: POST broken: the token is read');
    return tok;
  }

  /** PRE: `ch` is one punctuation mark. POST: whether it is the token ahead. */
  private isPunct(ch: string): boolean {
    assert.ok(ch.length === 1, 'isPunct: PRE broken: one mark');
    const is = this.next?.kind === 'punct' && this.next.m[0] === ch;
    assert.ok(!is || this.next !== undefined, 'isPunct: POST broken: a mark with no token');
    return is;
  }

  /** PRE: `ch` is one punctuation mark. POST: it is read, or the reading throws. */
  private expect(ch: string): void {
    assert.ok(ch.length === 1, 'expect: PRE broken: one mark');
    const mark = this.next;
    if (!this.isPunct(ch)) this.fail(`expected '${ch}'`);
    this.advance();
    assert.ok(this.next !== mark, 'expect: POST broken: the mark is read');
  }

  /**
   * An absolute IRI is the IRI as written (Turtle, RFC 3987; serd and so lilv keep it): URL's parser would lower-case a
   * host and add a `/` after a bare authority, which names a different plugin.
   * PRE: `written` is the text between `<` and `>`. POST: absolute, or as written when there is no base.
   */
  private resolve(written: string): string {
    assert.ok(!/[<>]/.test(written), 'resolve: PRE broken: the text between < and >');
    const iri = unescape(written);
    const whole = this.base === undefined || ABSOLUTE.test(iri);
    if (!whole && !URL.canParse(iri, this.base)) this.fail(`<${iri}> does not resolve against <${this.base}>`);
    const out = whole ? iri : new URL(iri, this.base).href;
    assert.ok(this.base !== undefined || out === iri, 'resolve: POST broken: as written with no base');
    return out;
  }

  /** PRE: none. POST: a blank node no other term of this reading has (`_x` is a written label's). */
  private newBlank(): TurtleTerm {
    const term: TurtleTerm = { t: 'bnode', v: `b${this.blank++}` };
    assert.ok(!term.v.startsWith('_'), 'newBlank: POST broken: a written label');
    return term;
  }

  /** PRE: `tok` is a pname token. POST: its IRI; an undeclared prefix throws. */
  private pname(tok: Token): TurtleTerm {
    assert.ok(tok.kind === 'pname', 'pname: PRE broken: a prefixed name');
    const ns = this.prefixes.get(tok.m[1] ?? '') ?? this.fail(`undeclared prefix '${tok.m[1] ?? ''}:'`);
    const term: TurtleTerm = { t: 'iri', v: ns + tok.m[2]!.replace(/\\(.)/g, '$1') };
    assert.ok(term.v.startsWith(ns), 'pname: POST broken: the prefix leads');
    return term;
  }

  /** PRE: none. POST: the IRI ahead is read (`<...>`, a prefixed name, or `a`); anything else throws. */
  private iri(): TurtleTerm {
    const tok = this.next ?? this.fail('unexpected end of file');
    const v = tok.kind === 'iri' ? this.resolve(tok.m[1]!) : tok.kind === 'pname' ? this.pname(tok).v : tok.kind === 'word' && tok.m[0] === 'a' ? `${RDF}type` : undefined;
    if (v === undefined) return this.fail(`expected an IRI, got '${tok.m[0]}'`);
    this.advance();
    assert.ok(this.next !== tok, 'iri: POST broken: the token is read');
    return { t: 'iri', v };
  }

  /** PRE: none. POST: the literal ahead is read, with its tag or datatype; anything else throws. */
  private literal(): TurtleTerm {
    const tok = this.take();
    const word = tok.m[0];
    if (tok.kind === 'long' || tok.kind === 'str') {
      const v = unescape(tok.m[1] ?? tok.m[2]!);
      if (this.next?.kind === 'lang') return { t: 'lit', v, lang: this.take().m[1]! };
      if (this.next?.kind !== 'dtype') return { t: 'lit', v, dt: `${XSD}string` };
      this.advance();
      return { t: 'lit', v, dt: this.iri().v };
    }
    if (tok.kind === 'num') return { t: 'lit', v: word, dt: `${XSD}${/[eE]/.test(word) ? 'double' : word.includes('.') ? 'decimal' : 'integer'}` };
    if (word === 'true' || word === 'false') return { t: 'lit', v: word, dt: `${XSD}boolean` };
    throw new TurtleError(tok.line, `unexpected '${word}'`, this.triples);
  }

  /** PRE: none. POST: the subject or object ahead is read; `literals` says a literal may stand here. */
  private node(literals: boolean): TurtleTerm {
    const tok = this.next ?? this.fail(literals ? 'expected an object' : 'unexpected end of file');
    const term: TurtleTerm = this.isPunct('[') ? this.blankList()
      : this.isPunct('(') ? this.collection()
      : tok.kind === 'bnode' ? { t: 'bnode', v: `_${this.take().m[1]}` }
      : literals && tok.kind !== 'iri' && tok.kind !== 'pname' ? this.literal() : this.iri();
    assert.ok(literals || term.t !== 'lit', 'node: POST broken: a literal where none may stand');
    return term;
  }

  /** PRE: `(` is ahead. POST: the collection is read; its first/rest statements are added, its head answered. */
  private collection(): TurtleTerm {
    assert.ok(this.isPunct('('), 'collection: PRE broken: ( is ahead');
    this.advance();
    const nil: TurtleTerm = { t: 'iri', v: `${RDF}nil` };
    const items: TurtleTerm[] = [];
    while (!this.isPunct(')')) items.push(this.node(true));
    this.expect(')');
    const nodes = items.map(() => this.newBlank());
    items.forEach((o, k) => {
      this.triples.push({ s: nodes[k]!, p: { t: 'iri', v: `${RDF}first` }, o });
      this.triples.push({ s: nodes[k]!, p: { t: 'iri', v: `${RDF}rest` }, o: nodes[k + 1] ?? nil });
    });
    const head = nodes[0] ?? nil;
    assert.ok(items.length === 0 || head !== nil, 'collection: POST broken: items with no head');
    return head;
  }

  /** PRE: `[` is ahead. POST: the property list is read; its statements are added, its node answered. */
  private blankList(): TurtleTerm {
    assert.ok(this.isPunct('['), 'blankList: PRE broken: [ is ahead');
    this.advance();
    const node = this.newBlank();
    if (!this.isPunct(']')) this.statements(node);
    this.expect(']');
    assert.ok(node.t === 'bnode', 'blankList: POST broken: a blank node');
    return node;
  }

  /** PRE: a predicate is ahead. POST: every predicate and object of `s` is a triple, up to the `.` or `]`. */
  private statements(s: TurtleTerm): void {
    assert.ok(s.t !== 'lit', 'statements: PRE broken: a literal is no subject');
    const before = this.triples.length;
    do {
      while (this.isPunct(';')) this.advance();
      if (this.isPunct('.') || this.isPunct(']') || this.next === undefined) break;
      const p = this.iri();
      do {
        if (this.isPunct(',')) this.advance();
        this.triples.push({ s, p, o: this.node(true) });
      } while (this.isPunct(','));
    } while (this.isPunct(';'));
    if (this.triples.length === before) this.fail('expected a predicate');
    assert.ok(!this.isPunct(';'), 'statements: POST broken: a predicate is left');
  }

  /** PRE: the directive's word is read, `word` in lower case. POST: the prefix or the base is in force. */
  private directive(word: string): void {
    assert.ok(word === 'prefix' || word === 'base', 'directive: PRE broken: prefix or base');
    let name: string | undefined;
    if (word === 'prefix') {
      const tok = this.take();
      if (tok.kind !== 'pname' || tok.m[2] !== '') this.fail('expected a prefix name');
      name = tok.m[1] ?? '';
    }
    const iri = this.take();
    if (iri.kind !== 'iri') this.fail(`expected the ${word} IRI`);
    if (name === undefined) {
      const base = this.resolve(iri.m[1]!);
      if (ABSOLUTE.test(base)) this.base = base; // a relative one with no base to stand on changes nothing
    } else this.prefixes.set(name, this.resolve(iri.m[1]!));
    assert.ok(name === undefined || this.prefixes.has(name), 'directive: POST broken: the prefix reads');
  }

  /** PRE: the reading has not run. POST: the whole text is in `triples`, in document order, or it throws. */
  run(): void {
    assert.ok(this.triples.length === 0, 'run: PRE broken: a reading runs once');
    while (this.next !== undefined) {
      const tok = this.next;
      if (tok.kind === 'directive') {
        this.advance();
        this.directive(tok.m[1]!);
        this.expect('.');
      } else if (tok.kind === 'word' && /^(prefix|base)$/i.test(tok.m[0])) {
        this.advance();
        this.directive(tok.m[0].toLowerCase());
      } else {
        const alone = this.isPunct('[');
        const s = this.node(false);
        if (!(alone && this.isPunct('.'))) this.statements(s);
        this.expect('.');
      }
    }
    assert.ok(this.at === this.text.length, 'run: POST broken: the whole text is read');
  }
}

/**
 * The triples of a Turtle text, in document order. A relative IRI is resolved against `base` until the text names its own;
 * with neither it stays as written. `prefixes` (name, no colon, to IRI) read even where the text does not declare them.
 * PRE: `text` is a string; `base`, when given, is an absolute URL.
 * POST: every statement of the text; a text outside the grammar throws a TurtleError, which holds the ones before it.
 */
export function parseTurtle(text: string, base?: string, prefixes: Readonly<Record<string, string>> = {}): TurtleTriple[] {
  assert.ok(base === undefined || URL.canParse(base), `parseTurtle: PRE broken: ${base} is no absolute URL`);
  const reader = new Reader(text, base, prefixes);
  reader.run();
  assert.ok(reader.triples.every((x) => x.p.t === 'iri'), 'parseTurtle: POST broken: a predicate is an IRI');
  return reader.triples;
}
