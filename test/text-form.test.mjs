// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The text forms (docs/grammar.md): src/lib/text-form.mts is what grammar/contract.abnf gives, each production takes and
// refuses the strings of test/fixtures/text-form.json, and no schema, module, tool or script of this repository spells
// one of them in another way: a schema and a shell script hold the generated text, a module imports it.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import { DOMAIN_BASE, TEXT_FORMS, textForm } from '../lib/text-form.mjs';
import { floorOf } from '../lib/contract-dir.mjs';
import { domainId } from '../lib/domain.mjs';
import { answersProblems } from '../tools/kernel-recipe.mjs';
import { formsOf, moduleOf, rulesOf } from '../tools/text-form-ts.mjs';
import { ROOT } from './helpers.mjs';

const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const SAMPLES = JSON.parse(read('test/fixtures/text-form.json'));
const NAMES = Object.keys(TEXT_FORMS);
const SOURCES = new Set(Object.values(TEXT_FORMS));
const tracked = (...globs) => execFileSync('git', ['ls-files', '-co', '--exclude-standard', '--', ...globs], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

test('the module is what the grammar gives, and --check finds one that is not', () => {
  assert.equal(moduleOf(read('grammar/contract.abnf')), read('src/lib/text-form.mts'));
  assert.match(execFileSync('node', ['tools/text-form-ts.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' }), /in step/);
  assert.equal(DOMAIN_BASE, 'https://openmixer.org/contract/');
  assert.throws(() => textForm('no-such'), /no production/);
});

test('the compiler: what ABNF says, and what is refused', () => {
  const one = (rhs, more = '') => formsOf(`x = ${rhs}\n${more}`).x;
  assert.equal(one('1*DIGIT ["." 2*3DIGIT]'), '[0-9]+(\\.[0-9]{2,3})?');
  assert.equal(one('"aB1"'), '[Aa][Bb]1', 'literal text ignores case');
  assert.equal(one('%s"aB1"'), 'aB1', '%s keeps it');
  assert.equal(one('"a" / "bc"'), '([Aa]|[Bb][Cc])');
  assert.equal(one('*("-" / ALPHA)'), '[A-Za-z-]*');
  assert.equal(one('*y', 'y = "0" "1" ; a comment'), '(01)*');
  assert.equal(one('";" ; the rest'), ';');
  assert.throws(() => one('y'), /names y, no production/);
  assert.throws(() => one('"a" x'), /refers to itself/);
  assert.throws(() => one('"a"', 'x = "b"'), /defined twice/);
  assert.throws(() => one('("a"'), /missing/);
  assert.throws(() => one('"a" /'), /empty/);
  assert.throws(() => formsOf('?'), /is no rule/);
});

test('the readers take a form from the grammar: a floor, a domain id, the answers of a kernel', () => {
  assert.deepEqual([...rulesOf('a = "x" ; a comment\n  "y"\nb = a')], [['a', '"x" "y"'], ['b', 'a']]);
  assert.equal(floorOf('>= 0.32.0'), '0.32.0');
  for (const s of ['>=0.32.0', '>= 0.032.0', '0.32.0', undefined]) assert.equal(floorOf(s), undefined, String(s));
  assert.equal(domainId('dsp/kernels'), `${DOMAIN_BASE}dsp/kernels`);
  assert.throws(() => domainId('DSP'), /no domain name/);
  const answers = { kernel: 'k', since: '01.0.0', engine: { repo: 'r', commit: 'a'.repeat(40) }, items: [{ name: 'k-gain', source: { origin: 'a decision' }, value: 1, doc: 'd' }] };
  assert.deepEqual(answersProblems(answers, 'k'), ["since '01.0.0' is not x.y.z", 'items[0] k-gain: name']);
});

test('every production takes its good strings and refuses the near and the far ones', () => {
  assert.deepEqual(Object.keys(SAMPLES), NAMES, 'the samples name every production, in the grammar\'s order');
  for (const [name, { good, near, far = [] }] of Object.entries(SAMPLES)) {
    for (const s of good) assert.ok(textForm(name).test(s), `${name} takes ${JSON.stringify(s)}`);
    for (const s of [...near, ...far]) assert.ok(!textForm(name).test(s), `${name} refuses ${JSON.stringify(s)}`);
  }
});

test('POSIX extended expressions read the same text the same way', () => {
  for (const [name, { good, near, far = [] }] of Object.entries(SAMPLES)) {
    for (const s of [...good, ...near, ...far].filter((x) => !x.includes('\n'))) {
      const { status } = spawnSync('grep', ['-Eqx', '-e', TEXT_FORMS[name]], { input: `${s}\n`, env: { ...process.env, LC_ALL: 'C' } });
      assert.equal(status === 0, good.includes(s), `grep -E on ${name}: ${JSON.stringify(s)}`);
    }
  }
});

/** The printable characters a text of the form may hold: the literals and the bracket classes of its expression. */
function alphabetOf(source) {
  const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
  const out = new Set();
  for (const [, cls, escaped, , plain] of source.matchAll(/(\[[^\]]+\])|\\(.)|(\{[0-9,]+\})|([^()|*+?])/g)) {
    for (const c of cls ? ascii.filter((x) => new RegExp(cls).test(x)) : [escaped ?? plain]) if (c !== undefined) out.add(c);
  }
  return out;
}

/** An expression that takes any run of the characters in `chars`. */
const runOf = (chars) => `[${[...chars].map((c) => (/[\]\\^-]/.test(c) ? `\\${c}` : c)).join('')}]+`;

/** The productions a whole pattern spells: it takes every good string and none of the far ones. */
function spells(pattern) {
  let re;
  const bare = pattern.replace(/^\^/, '').replace(/\$$/, '');
  try { re = new RegExp(`^(?:${bare})$`); } catch { return []; }
  return Object.entries(SAMPLES).filter(([, { good, far }]) => far?.length && good.every((s) => re.test(s)) && !far.some((s) => re.test(s))).map(([n]) => n);
}

test('a looser spelling is found: any run of the characters of a form, unless a far string of it is such a run', () => {
  // a far string made of the form's own characters keeps another text of the same characters (an option's id, a version of
  // two or four numbers) from being taken for the form; the name of a constant has none, and neither do these
  const found = NAMES.filter((n) => SAMPLES[n].far && spells(runOf(alphabetOf(TEXT_FORMS[n]))).includes(n));
  assert.deepEqual(found, ['number', 'name', 'domain-name', 'item-name', 'word-id', 'code', 'arg-ref', 'int']);
});

test('the search for a second spelling finds one', () => {
  assert.deepEqual(spells('^[A-Z0-9_]+$'), ['item-name'], 'one that takes a leading digit, a leading _ and a double _');
  assert.deepEqual(spells('^\\d+\\.\\d+\\.\\d+$'), ['version']);
  assert.deepEqual(spells('^[A-Z][A-Z0-9_]*$'), ['item-name']);
  assert.deepEqual(spells('^[a-z][a-z0-9-]*$'), ['name']);
  assert.ok(spells('^[A-Za-z0-9_-]+(\\/[A-Za-z0-9_-]+)*$').includes('domain-name'));
  assert.deepEqual(spells('^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'), ['lang-tag']);
  assert.deepEqual(spells('^.*$'), []);
  for (const name of NAMES.filter((n) => SAMPLES[n].far)) assert.ok(spells(TEXT_FORMS[name]).includes(name), `${name} is found`);
});

test('a schema holds the generated text of a form, never another spelling', () => {
  const bad = [];
  let seen = 0;
  for (const file of tracked('schema/*.json')) {
    const walk = (o, at) => {
      if (typeof o !== 'object' || o === null) return;
      for (const [k, v] of Object.entries(o)) {
        if (k === 'pattern' && typeof v === 'string') {
          const bare = v.replace(/^\^/, '').replace(/\$$/, '');
          if (SOURCES.has(bare)) seen++;
          else if (spells(v).length) bad.push(`${file} ${at}: ${v} is ${spells(v).join(', ')}`);
        } else walk(v, `${at}/${k}`);
      }
    };
    walk(JSON.parse(read(file)), '');
  }
  assert.deepEqual(bad, []);
  assert.ok(seen > 20, `the schemas state the forms (${seen})`);
});

test('a module or a tool imports a form, and never spells one', () => {
  const bad = [];
  const files = tracked('src/lib/*.mts', 'bin/*.mjs', 'render/**.mjs', 'tools/**.mjs').filter((f) => f !== 'src/lib/text-form.mts' && f !== 'src/lib/domain-schema.mts');
  let seen = 0;
  for (const file of files) {
    const src = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, file.endsWith('.mts') ? ts.ScriptKind.TS : ts.ScriptKind.JS);
    const visit = (n) => {
      if (n.kind === ts.SyntaxKind.RegularExpressionLiteral) {
        seen++;
        const body = n.text.slice(1, n.text.lastIndexOf('/'));
        // only a pattern that matches a whole text is a form; an unanchored one searches inside a line
        const names = /^\^.*\$$/s.test(body) ? spells(body) : [];
        if (names.length) bad.push(`${file}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1}: ${n.text} is ${names.join(', ')}: use textForm()`);
      }
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  assert.deepEqual(bad, []);
  assert.ok(files.length > 40 && seen > 200, `the search read the tree (${files.length} files, ${seen} patterns)`);
});

test('a shell script holds the generated text of a form, never another spelling', () => {
  const bad = [];
  let seen = 0;
  for (const file of tracked('*.sh')) {
    for (const [i, line] of read(file).split('\n').entries()) {
      for (const [, s] of line.matchAll(/'([^']*)'/g)) {
        if (!/\[[^\]]+\]/.test(s)) continue;
        const bare = s.replace(/^\^/, '').replace(/\$$/, '');
        if (SOURCES.has(bare)) seen++;
        else if (spells(s).length) bad.push(`${file}:${i + 1}: ${s} is ${spells(s).join(', ')}`);
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen >= 5, `the installer states the forms (${seen})`);
});

test('a variable of a shell script named as a form holds that form, and no other', () => {
  const bad = [];
  let seen = 0;
  for (const file of tracked('*.sh')) {
    for (const [, name, value] of read(file).matchAll(/^([A-Z][A-Z0-9_]*)='([^']*)'$/gm)) {
      const form = name.toLowerCase().replaceAll('_', '-');
      if (!Object.hasOwn(TEXT_FORMS, form)) continue;
      seen++;
      if (value !== TEXT_FORMS[form]) bad.push(`${file}: ${name} is ${value}, and ${form} is ${TEXT_FORMS[form]}`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen >= 5, `the scripts name the forms (${seen})`);
});
