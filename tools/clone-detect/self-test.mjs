// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// The self-test of omx-clone-detect: clones and near misses planted in a scratch repository, judged by the tool itself.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** 51 tokens of code; `name` is the function's own, and every other name stays. PRE: none. POST: none. */
export const copied = (name = 'sum') => `function ${name}(rows, floor) {
  let total = 0;
  for (const row of rows) {
    if (row.level > floor) total += row.level * row.weight;
    else total -= floor;
  }
  return total;
}
`;
/** The same shape with other names: no copy of text, so no clone. */
const RENAMED = copied('add').replaceAll('row', 'line').replaceAll('total', 'acc').replaceAll('floor', 'least').replaceAll('level', 'height').replaceAll('weight', 'mass');

/**
 * A repository of its own with these files, all committed.
 * PRE: `files` has one at least (refused by a throw). POST: the folder is a git tree; the caller removes it.
 * @param {Record<string, string>} files
 * @returns {string}
 */
export function plant(files) {
  if (Object.keys(files).length === 0) throw new RangeError('plant: a repository has a file');
  const dir = mkdtempSync(join(tmpdir(), 'clone-detect-'));
  execFileSync('git', ['init', '-q', dir]);
  write(dir, files);
  if (readFileSync(join(dir, '.git/HEAD'), 'utf8') === '') throw new Error('plant: no git tree');
  return dir;
}

/**
 * Write files into a planted repository and commit them.
 * PRE: none: git's own error outside a tree. POST: none: git's own error when it did not commit.
 * @param {string} dir
 * @param {Record<string, string>} files
 */
export function write(dir, files) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  }
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=self-test', '-c', 'user.email=self-test@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'files'], { cwd: dir });
}

/**
 * Run one call and keep what it prints.
 * PRE: none: a throw of `run` is the answer, its message as the text. POST: console.log is as it was.
 * @param {(argv: string[]) => number} run
 * @param {...string} argv
 * @returns {{ code: number, text: string }}
 */
export function said(run, ...argv) {
  const log = console.log;
  /** @type {string[]} */
  const lines = [];
  console.log = (line) => { lines.push(String(line)); };
  let code = 2;
  try { code = run(argv); } catch (e) { lines.push(e instanceof Error ? e.message : String(e)); } finally { console.log = log; }
  if (console.log !== log) throw new Error('said: the console was not given back');
  return { code, text: lines.join('\n') };
}

/**
 * Judge the planted cases with `run`.
 * PRE: `run` is a function (refused by a throw). POST: 0 when every case was judged right; 1, each wrong one named, otherwise.
 * @param {(argv: string[]) => number} run
 * @returns {number}
 */
export function selfTest(run) {
  if (typeof run !== 'function') throw new TypeError('selfTest: run is the tool');
  const dir = plant({ 'src/a.ts': copied(), 'src/b.ts': `const first = 1;\n${copied('other')}`, 'src/c.ts': RENAMED });
  const baseline = join(dir, 'clone-baseline.json');
  /** @type {[string, boolean][]} */
  const cases = [];
  try {
    const listed = said(run, dir);
    cases.push(['a planted copy is listed, at both its places', /src\/a\.ts:1-8\n +src\/b\.ts:2-9\n/.test(listed.text)]);
    cases.push(['a function of the same shape and other names is not', !listed.text.includes('src/c.ts')]);
    said(run, dir, '--cut', baseline);
    cases.push(['a baseline just cut holds', said(run, dir, '--check').code === 0]);
    write(dir, { 'src/a.ts': `// one line more\n\n${copied()}` });
    cases.push(['and holds with lines added above the copy', said(run, dir, '--check').code === 0]);
    write(dir, { 'src/d.ts': copied('third') });
    cases.push(['a copy outside it fails', /FAIL new clone.*src\/d\.ts/.test(said(run, dir, '--check').text) && said(run, dir, '--check').code === 1]);
    cases.push(['and fails the branch that wrote it', said(run, dir, '--changed', 'HEAD~1').code === 1 && said(run, dir, '--changed', 'HEAD').code === 0]);
    cases.push(['and --drain will not write over it', said(run, dir, '--drain').code === 1]);
    write(dir, { 'src/b.ts': 'export const nothing = 1;\n', 'src/d.ts': 'export const none = 2;\n' });
    cases.push(['a row whose copy is gone fails', /FAIL stale baseline row/.test(said(run, dir, '--check').text) && said(run, dir, '--check').code === 1]);
    cases.push(['until --drain takes it out', said(run, dir, '--drain').code === 0 && said(run, dir, '--check').code === 0]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const wrong = cases.filter(([, right]) => !right);
  for (const [what] of wrong) console.log(`SELF-TEST FAIL ${what}`);
  if (wrong.length === 0) console.log(`omx-clone-detect self-test: ${cases.length} cases judged right`);
  if (cases.length === 0) throw new Error('selfTest: no case was judged');
  return wrong.length > 0 ? 1 : 0;
}
