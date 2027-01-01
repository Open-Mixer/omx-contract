// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The one Turtle reader (src/lib/turtle.mts): the grammar an LV2 bundle writes, how an IRI is resolved, what a fault says.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTurtle, TurtleError } from '../lib/turtle.mjs';

const BASE = 'file:///b.lv2/';
/** A triple as one line: IRIs bare, blank nodes `_:`, literals quoted with their tag or the datatype's last word. */
const line = ({ s, p, o }) => [s, p, o].map((t) => (t.t === 'iri' ? t.v : t.t === 'bnode' ? `_:${t.v}` : `${JSON.stringify(t.v)}${t.lang ? `@${t.lang}` : `^${t.dt.split('#').pop()}`}`)).join(' ');
const read = (...args) => parseTurtle(...args).map(line);
const HEAD = '@prefix x: <urn:x#> .\nPREFIX : <urn:d#>\n';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

test('lists, property lists, collections and every literal shape become the triples the text states', () => {
  assert.deepEqual(read(`${HEAD}x:s a :C ; x:p 1 , -2.5 , 1e3 , true ; # a comment ; .
    x:q "a \\"b\\" \\u00e9"@ca-ES , """two
lines""" , '3'^^x:t ;; .
  [ x:r _:n.1 ] . _:n.1 x:l ( x:a.b "c" ) , () .`), [
    `urn:x#s ${RDF}type urn:d#C`, 'urn:x#s urn:x#p "1"^integer', 'urn:x#s urn:x#p "-2.5"^decimal', 'urn:x#s urn:x#p "1e3"^double', 'urn:x#s urn:x#p "true"^boolean',
    'urn:x#s urn:x#q "a \\"b\\" é"@ca-ES', 'urn:x#s urn:x#q "two\\nlines"^string', 'urn:x#s urn:x#q "3"^t',
    '_:b0 urn:x#r _:_n.1',
    `_:b1 ${RDF}first urn:x#a.b`, `_:b1 ${RDF}rest _:b2`, `_:b2 ${RDF}first "c"^string`, `_:b2 ${RDF}rest ${RDF}nil`,
    '_:_n.1 urn:x#l _:b1', `_:_n.1 urn:x#l ${RDF}nil`,
  ]);
});

test('an absolute IRI stays as written; a relative one takes the base, or stays as written with none', () => {
  const text = '<https://www.Elephant.com> <urn:p> <a%20b.so>, <\\u0061.ttl> .';
  assert.deepEqual(read(text, BASE), [`https://www.Elephant.com urn:p ${BASE}a%20b.so`, `https://www.Elephant.com urn:p ${BASE}a.ttl`]);
  assert.deepEqual(read(text), ['https://www.Elephant.com urn:p a%20b.so', 'https://www.Elephant.com urn:p a.ttl']);
  assert.deepEqual(read(`@base <urn:z/> . BASE <http://h/d/> ${text}`, BASE)[0], 'https://www.Elephant.com urn:p http://h/d/a%20b.so');
  assert.deepEqual(read(`@base <.> . ${text}`), read(text), 'a relative @base with no base to stand on');
  assert.throws(() => read('@base <urn:z> . <a> <b> <c> .'), (e) => e instanceof TurtleError && e.line === 1);
});

test('a prefix the caller gives reads undeclared, and the text may declare it otherwise', () => {
  assert.deepEqual(read('<urn:s> a lv2:P .', undefined, { lv2: 'urn:lv2#' }), [`urn:s ${RDF}type urn:lv2#P`]);
  assert.deepEqual(read('@prefix lv2: <urn:o#> . <urn:s> a lv2:P .', undefined, { lv2: 'urn:lv2#' }), [`urn:s ${RDF}type urn:o#P`]);
});

test('a text outside the grammar throws, naming the line, with the statements before the fault', () => {
  for (const [fault, says] of [
    ['x:s x:p', 'line 5: expected an object'], ['x:s .', 'line 5: expected a predicate'], ['x:s y:p 1 .', "line 5: undeclared prefix 'y:'"], ['x:s x:p { } .', "line 5: cannot read '{ } .'"],
    ['x:s x:p 1 x:q', "line 5: expected '.'"], ['"s" x:p 1 .', "line 5: expected an IRI, got '\"s\"'"], ['x:s x:p word .', "line 5: unexpected 'word'"],
    ['@prefix x <urn:y> .', "line 5: expected a prefix name"], ['x:s x:p [ x:q 1 .', "line 5: expected ']'"],
  ]) {
    assert.throws(() => parseTurtle(`${HEAD}\nx:first x:p 1 .\n${fault}`), (e) => {
      assert.ok(e instanceof TurtleError);
      assert.equal(e.message, says, fault);
      assert.equal(line(e.triples[0]), 'urn:x#first urn:x#p "1"^integer');
      return true;
    }, fault);
  }
});
