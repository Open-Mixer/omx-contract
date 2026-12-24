// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The command line of omx-contract: every subcommand is held to the usage text it prints (src/lib/usage.mts). A mistyped
// option used to be passed over, so `validate --contract-dirr x` judged the bundled data and said "valid".
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { USAGE, Usage, readArgs } from '../lib/usage.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = (...argv) => spawnSync(process.execPath, [join(ROOT, 'bin/omx-contract.mjs'), ...argv], { cwd: ROOT, encoding: 'utf8' });
const [LINES, INPUT] = USAGE.split('\n  <input>: ');
/** Each subcommand with its usage, `<input>` written out, read from the text the tool prints. */
const COMMANDS = LINES.split('\n').map((l) => /omx-contract (\S+) (.*)$/.exec(l)).map(([, name, takes]) => [name, takes.replaceAll('<input>', INPUT)]);

test('every subcommand of the tool is in the usage text, and nothing else is', () => {
  const table = /const cmds = \{([^}]*)\}/.exec(readFileSync(join(ROOT, 'bin/omx-contract.mjs'), 'utf8'))[1];
  assert.deepEqual(COMMANDS.map(([n]) => n).sort(), [...table.matchAll(/'?([\w-]+)'?: cmd/g)].map((m) => m[1]).sort());
});

for (const [name, takes] of COMMANDS) {
  test(`${name}: an option or a word it does not take, and a place that is not there, is a usage error in the tool itself`, () => {
    for (const bad of [['--no-such-option'], ['--contract-dirr', 'x'], ['--data=data'], ['-x'], [join(ROOT, 'no/such/place')]]) {
      const r = cli(name, ...bad);
      assert.equal(r.status, 2, `${name} ${bad.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /^usage: omx-contract/m);
      assert.equal(r.stdout, '', 'nothing is said to be valid');
    }
  });

  test(`${name}: each option that names a directory or a file refuses one that is not there, and each value is asked for`, () => {
    const options = [...takes.matchAll(/(--[\w-]+)( <[^>]*>(?:=<[^>]*>)?)?/g)];
    for (const [, option, value] of options) {
      if (value === undefined) continue;
      assert.throws(() => readArgs([name, option]), (e) => e instanceof Usage && e.message === `${option} needs a value`);
      assert.throws(() => readArgs([name, option, '--check']), /needs a value$/);
      if (/(?:dir|tree)>$/.test(value) && !value.includes('=')) {
        assert.throws(() => readArgs([name, option, 'no/such/place']), /no directory no\/such\/place$/, `${name} ${option}`);
        assert.throws(() => readArgs([name, option, join(ROOT, 'package.json')]), /is not a directory$/, `${name} ${option}`);
      }
      if (/(?:file|json)>$/.test(value)) assert.throws(() => readArgs([name, option, 'no/such/place']), /no file no\/such\/place$/, `${name} ${option}`);
    }
  });
}

test('an option is given once, but where the usage repeats it', () => {
  assert.throws(() => readArgs(['fmt', '--check', '--check']), /--check is given twice/);
  assert.throws(() => readArgs(['validate', '--data', ROOT, '--data', ROOT]), /--data is given twice/);
  assert.deepEqual(readArgs(['restated-words', '--item', 'A', ROOT, '--item', 'B']), [ROOT]);
  assert.deepEqual(readArgs(['links', '--at', 'a=b', '--at', 'c=d', '--installed', '--needs', "a@'>= 1.0.0'", '--needs', 'b@>= 1.0.0']), []);
});

test('the words in their places come back in order, wherever the options stand', () => {
  assert.deepEqual(readArgs(['units', ROOT, '--check', join(ROOT, 'package.json')]), [ROOT, join(ROOT, 'package.json')]);
  assert.deepEqual(readArgs(['semver', '--report', 'v1.0.0']), ['v1.0.0']);
  assert.throws(() => readArgs(['semver', 'v1.0.0', 'v2.0.0']), /semver takes no "v2\.0\.0"/);
  assert.throws(() => readArgs([]), /no command/); assert.throws(() => readArgs(['toString']), /unknown command toString/);
});

test('two inputs, where one is read, are refused', () => {
  for (const argv of [['validate', '--data', 'data', '--installed'], ['validate', '--installed', '--contract-dir', 'contract.d'], ['validate', '--needs', 'a@>= 1.0.0'],
    ['translate', '--check', '--owner', '.', '--data', 'data'], ['semver', 'v1.0.0', '--from-dir', 'data', '--from-version', '1.0.0']]) {
    const r = cli(...argv); assert.equal(r.status, 2, `${argv.join(' ')}: ${r.stdout}${r.stderr}`);
  }
});

test('the man page names the options of the usage text, each subcommand its own', () => {
  const synopsis = /\.SH SYNOPSIS\n([\s\S]*?)\n\.SH /.exec(readFileSync(join(ROOT, 'man/omx-contract.1'), 'utf8'))[1].replaceAll('\\-', '-').split('\n.br\n');
  const names = (t) => [...new Set(t.match(/--[a-z][\w-]*/g) ?? [])].sort();
  const usage = LINES.split('\n').map((l) => /omx-contract (\S+) (.*)$/.exec(l));
  assert.deepEqual(synopsis.map((s) => /omx-contract ([\w-]+)/.exec(s)[1]), usage.map(([, n]) => n));
  usage.forEach(([, n, takes], i) => assert.deepEqual(names(synopsis[i]), names(takes), n));
});
