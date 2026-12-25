// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// release.yml: a v* tag on main builds the full matrix, signs and publishes it and attaches the npm tarball to the release;
// a v* tag on devel builds its drafted dependency set's cells and makes no release; nothing else starts it but a dry-run dispatch (owner ruling 2026-12-14, ops#120 P2: GitHub = push and tag; devel is built
// on our own hosts, there is no staging channel and no promotion).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const WORKFLOW = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');

/** The top-level jobs of a workflow's text, each by name: the lines from `  <name>:` to the next job. */
export function jobs(text) {
  const body = text.slice(text.indexOf('\njobs:\n') + 7);
  const out = {};
  let name;
  for (const line of body.split('\n')) {
    const m = /^ {2}([a-z][a-z0-9-]*):$/.exec(line);
    if (m) { name = m[1]; out[name] = ''; continue; }
    if (name) out[name] += `${line}\n`;
  }
  return out;
}

const field = (job, key) => new RegExp(`^ {4}${key}: (.+)$`, 'm').exec(job)?.[1]?.trim();
const names = (job) => (/^ {6}binary-names: (.+)$/m.exec(job)?.[1] ?? '').trim().split(/\s+/);

/** Every finding of the release workflow `text` against "a v* tag builds the full matrix and publishes", as sentences; [] when it holds. */
export function findings(text) {
  const out = [];
  const j = jobs(text);
  const on = text.slice(text.indexOf('\non:\n'), text.indexOf('\njobs:\n'));
  if (!/tags: \['v\*'\]/.test(on)) out.push('the workflow does not run on a v* tag');
  if (/^ {2,4}branches:/m.test(on)) out.push('the workflow runs on a push of a branch: only the v* tag builds (ops#120 P2)');
  if (/^ {6}(staged|version|commit|staged-deps):/m.test(on)) out.push('the workflow still takes a staging or promotion input: nothing is staged or promoted any more');
  if (/promote-staged\.yml|\bstaging\b|\bstaged\b/.test(Object.values(j).join('\n').replace(/#[^\n]*/g, ''))) out.push('a job still reads the staging channel or promotes a staged build');
  for (const kind of ['rpm', 'deb']) {
    const job = j[kind] ?? '';
    if (!job.includes(`uses: Open-Mixer/.github/.github/workflows/build-${kind}.yml@openmixer-v1`)) out.push(`${kind}: not the shared build-${kind}.yml`);
    if (field(job, 'if') !== undefined) out.push(`${kind}: has an if: the tag builds, a dispatch is a dry run, nothing else is asked`);
    if (field(job, 'needs') !== 'check') out.push(`${kind}: does not wait for check`);
    if (!/^ {6}publish: \$\{\{ github\.ref_type == 'tag' \}\}$/m.test(job)) out.push(`${kind}: publish is not on the tag alone`);
    if (!/^ {6}matrix: \$\{\{ inputs\.matrix \|\| 'full' \}\}$/m.test(job)) out.push(`${kind}: the tag does not build the full matrix`);
    if (!/^ {4}secrets: inherit$/m.test(job)) out.push(`${kind}: no signing secrets (secrets: inherit)`);
  }
  const matrix = /^ {6}matrix:\n((?: {8}.*\n)+)/m.exec(on)?.[1] ?? '';
  // every package in every cell (owner ruling 2026-11-26): a dry run told nothing builds the full matrix
  if (!/^ {8}default: full$/m.test(matrix)) out.push('the matrix input does not default to full (every package in every cell, owner ruling 2026-11-26)');
  if (!/^ {8}options: \[quick, full\]$/m.test(matrix)) out.push('the matrix input does not offer full');
  const check = j.check ?? '';
  if (!/- name: The tag is on main\n {8}if: github\.ref_type == 'tag'\n/.test(check)
    || !/git rev-parse -q --verify origin\/main/.test(check) || !/ if git merge-base --is-ancestor "\$GITHUB_SHA" "\$main"; then echo "on-main=true" >> "\$GITHUB_OUTPUT"; exit 0; fi\n/.test(check)) {
    out.push('check: no step refuses a tag whose commit is not on main');
  }
  // off main a tag builds only for a devel round: on devel, and its dependency set is a draft; it makes no release
  if (!/ \{ git merge-base --is-ancestor "\$GITHUB_SHA" origin\/devel && \[ "\$\(gh release view "devel\/\$GITHUB_REF_NAME-deps" [^\n]*--jq \.isDraft\)" = true \]; \} \|\| \{[^\n]*exit 1; \}\n/.test(check)) {
    out.push('check: a tag off main is not held to devel and to a drafted dependency set');
  }
  if (!/^ {4}if: [^\n]*needs\.check\.outputs\.on-main == 'true'/m.test(j.attach ?? '') || !/^ {6}on-main: \$\{\{ steps\.place\.outputs\.on-main \}\}$/m.test(check) || !/^ {8}id: place$/m.test(check)) {
    out.push('attach: a tag that is not on main would make a public release');
  }
  if (!/^ {4}needs: \[check, pack, rpm, deb\]$/m.test(j.attach ?? '')) out.push('attach: does not wait for the builds (the release it creates)');
  if (!/needs\.rpm\.result == 'success' && needs\.deb\.result == 'success'/.test(j.attach ?? '')) out.push('attach: does not ask both builds to have succeeded');
  for (const [name, job] of Object.entries(j)) {
    if (/build-(rpm|deb)\.yml/.test(job) && !['rpm', 'deb'].includes(name)) out.push(`${name}: another job builds packages`);
  }
  return out;
}

test('release.yml: a v* tag on main builds the full matrix and publishes it; a push of a branch starts nothing', () => {
  assert.deepEqual(findings(WORKFLOW), []);
});

// each arm is a release.yml a careless edit could leave; each must be named
const ARMS = [
  ['the devel push trigger back', (t) => t.replace("    tags: ['v*']\n", "    tags: ['v*']\n    branches: [devel]\n"), /runs on a push of a branch/],
  ['the rpm build gated off the tag', (t) => t.replace(/( {2}rpm:\n)/, "$1    if: github.event_name == 'workflow_dispatch'\n"), /rpm: has an if/],
  ['the deb build never publishing', (t) => t.replace(/(\n {2}deb:\n[\s\S]*?) {6}publish: [^\n]*\n/, '$1      publish: false\n'), /deb: publish is not on the tag alone/],
  ['the rpm build quick on the tag', (t) => t.replace(/(\n {2}rpm:\n[\s\S]*?) {6}matrix: [^\n]*\n/, "$1      matrix: quick\n"), /rpm: the tag does not build the full matrix/],
  ['a promote job back', (t) => t.replace('\n  pack:\n', '\n  promote:\n    needs: check\n    uses: Open-Mixer/.github/.github/workflows/promote-staged.yml@openmixer-v1\n\n  pack:\n'), /still reads the staging channel or promotes/],
  ['a staged input back', (t) => t.replace('  workflow_dispatch:\n    inputs:\n', '  workflow_dispatch:\n    inputs:\n      staged:\n        type: boolean\n'), /still takes a staging or promotion input/],
  ['quick by default', (t) => t.replace('        default: full\n', '        default: quick\n'), /does not default to full/],
  ['full not offered', (t) => t.replace('        options: [quick, full]\n', '        options: [quick]\n'), /does not offer full/],
  ['the on-main step gone', (t) => t.replace(/ {6}- name: The tag is on main\n[\s\S]*?devel round"; exit 1; \}\n/, ''), /check: no step refuses a tag whose commit is not on main/],
  ['attach not waiting for the builds', (t) => t.replace('needs: [check, pack, rpm, deb]', 'needs: [check, pack]'), /attach: does not wait for the builds/],
  ['a tag off main and off devel taken', (t) => t.replace('git merge-base --is-ancestor "$GITHUB_SHA" origin/devel && ', ''), /not held to devel and to a drafted dependency set/],
  ['a published dependency set taken', (t) => t.replace('--jq .isDraft)" = true ]', '--jq .isDraft)" ]'), /not held to devel and to a drafted dependency set/],
  ['a public release for a tag off main', (t) => t.replace("needs.check.outputs.on-main == 'true' && ", ''), /a tag that is not on main would make a public release/],
  ['on-main never said', (t) => t.replace('        id: place\n', ''), /a tag that is not on main would make a public release/],
  ['rpm without its secrets', (t) => t.replace(/(\n {2}rpm:\n[\s\S]*?) {4}secrets: inherit\n/, '$1'), /rpm: no signing secrets/],
];

test('each careless edit is named (the check is not blind)', () => {
  for (const [label, edit, want] of ARMS) {
    const planted = edit(WORKFLOW);
    assert.notEqual(planted, WORKFLOW, `${label}: the arm no longer applies`);
    const got = findings(planted);
    assert.ok(got.some((f) => want.test(f)), `${label}: not named (${JSON.stringify(got)})`);
  }
});

// publish.yml: a tag alone never publishes (owner ruling 2026-12-02): the organisation's npm-publish playbook dispatches it at
// the release tag. npm still follows the release, never the bare tag: a real publish runs only at a v* tag ref, after
// it found the tag's successful release run and read its RPM and DEB jobs as success.
const PUBLISH = readFileSync(join(ROOT, '.github/workflows/publish.yml'), 'utf8');

/** Every finding of publish.yml `text` against "npm by the playbook, at the release", as sentences; [] when it holds. */
export function publishFindings(text) {
  const out = [];
  const on = text.slice(text.indexOf('\non:\n'), text.indexOf('\npermissions:\n'));
  if (/^ {2}push:/m.test(on) || /tags:/.test(on)) out.push('publish.yml runs on a tag push: a tag alone would publish, beside the playbook');
  if (/^ {2}workflow_run:/m.test(on)) out.push('publish.yml runs on release completing: a tag alone would publish, beside the playbook');
  if (!/^ {2}workflow_dispatch:\n {4}inputs:\n {6}dry-run:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: true$/m.test(on)) out.push('publish.yml: no dispatch with a dry-run input that defaults to true');
  const job = jobs(text).publish ?? '';
  const real = "        if: ${{ !inputs.dry-run }}\n";
  if (!job.includes(`- name: A real publish is dispatched at a v* tag\n${real}`) || !/\[ "\$GITHUB_REF_TYPE" = tag \] && \[\[ "\$TAG" == v\* \]\]/.test(job)) out.push('publish: a real publish is not refused off a v* tag ref');
  if (!job.includes(`- name: The release run built the tag\n${real}`)) out.push('publish: no step reads the rpm and deb jobs before a real publish');
  if (!/select\(\.path == \\".github\/workflows\/release\.yml\\" and \.head_sha == \\"\$SHA\\" and \.conclusion == \\"success\\"\)/.test(job)) out.push('publish: the gate does not find the tag\'s successful release run at its commit');
  if (!/^ {10}ref: \$\{\{ env\.SHA \}\}$/m.test(job)) out.push('publish: does not check out the dispatched commit');
  if (job.indexOf('The release run built the tag') > job.indexOf('npm publish')) out.push('publish: the release is read after the publish');
  // npm 11 applies latest implicitly only to a version above the one latest names; the 0.M.m line sits below 3.x
  const publish = /^ {8}run: (npm publish\b.*)$/m.exec(job)?.[1] ?? '';
  if (!publish) out.push('publish: no npm publish step');
  else if (!/(^| )--tag latest( |$)/.test(publish)) out.push(`publish: npm publish names no --tag latest ("${publish}"): npm 11 refuses to move latest below 3.21.0`);
  return out;
}

/** The shell of publish.yml's release gate, its jobs list read from `tsv` instead of the API: the gate's exit status. */
function gate(tsv) {
  const step = /- name: The release run built the tag\n[\s\S]*? {8}run: \|\n((?: {10}.*\n)+)/.exec(PUBLISH)[1].replace(/^ {10}/gm, '');
  const script = step.replace(/^gh api .*> jobs\.tsv$/m, 'cp "$FIXTURE" jobs.tsv').replace(/^RUN=\$\(gh api .*$/m, 'RUN=1');
  assert.ok(!/gh api/.test(script), 'positive control: the gate reads the release run and its jobs through gh api, both replaced');
  const dir = mkdtempSync(join(tmpdir(), 'omx-contract-gate-'));
  try {
    writeFileSync(join(dir, 'fixture.tsv'), tsv);
    return spawnSync('bash', ['-c', script], { cwd: dir, env: { ...process.env, FIXTURE: join(dir, 'fixture.tsv'), TAG: 'v9.9.9', RUN: '1' }, encoding: 'utf8' }).status;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('publish.yml: npm runs only when dispatched, never on the tag, and a real publish asks for a release that built', () => {
  assert.deepEqual(publishFindings(PUBLISH), []);
});

test('a refused release leaves npm untouched: the gate stops on a failed or missing rpm or deb publish', () => {
  const ok = ['check\tsuccess', 'rpm / Check the release can publish\tsuccess', 'rpm / Build (fc45, x86_64)\tsuccess', 'rpm / Release publish gate\tsuccess',
    'rpm / Sign and publish\tsuccess', 'rpm / Install check (fc45, x86_64)\tsuccess', 'deb / Build (trixie, amd64)\tsuccess', 'deb / Sign and publish\tsuccess',
    'deb / Stage the build, or assemble the unsigned tree (a release is publish-release)\tskipped', 'pack\tsuccess', ''].join('\n');
  assert.equal(gate(ok), 0, 'positive control: a release whose rpm and deb publish succeeded, its dry-run-only job skipped, publishes');
  assert.equal(gate(ok.replace('rpm / Build (fc45, x86_64)\tsuccess', 'rpm / Build (fc45, x86_64)\tfailure')), 1, 'a failed RPM build');
  assert.equal(gate(ok.replace('deb / Sign and publish\tsuccess', 'deb / Sign and publish\tskipped')), 1, 'a release that never published the DEBs');
  assert.equal(gate(ok.replace('rpm / Sign and publish\tsuccess\n', '')), 1, 'a release with no RPM publish job');
  assert.equal(gate(ok.replace('rpm / Install check (fc45, x86_64)\tsuccess', 'rpm / Install check (fc45, x86_64)\tcancelled')), 1, 'a cancelled install check');
  assert.equal(gate('check\tfailure\npack\tsuccess\n'), 1, 'no rpm or deb job ran (the tag not on main stops check)');
});

const PUBLISH_ARMS = [
  ['the tag trigger back', (t) => t.replace("on:\n  workflow_dispatch:\n", "on:\n  push:\n    tags: ['v*']\n  workflow_dispatch:\n"), /runs on a tag push/],
  ['release completion back', (t) => t.replace("on:\n  workflow_dispatch:\n", "on:\n  workflow_run:\n    workflows: [release]\n    types: [completed]\n  workflow_dispatch:\n"), /runs on release completing/],
  ['a dispatch publishes by default', (t) => t.replace('        type: boolean\n        default: true\n', '        type: boolean\n        default: false\n'), /dry-run input that defaults to true/],
  ['a real publish off a tag', (t) => t.replace('[ "$GITHUB_REF_TYPE" = tag ] && ', ''), /not refused off a v\* tag ref/],
  ['no conclusion asked', (t) => t.replace(' and .conclusion == \\"success\\"', ''), /successful release run/],
  ['the gate step gone', (t) => t.replace('- name: The release run built the tag', '- name: Note the release run'), /no step reads the rpm and deb jobs/],
  ['the gate on a dry run only', (t) => t.replace("- name: The release run built the tag\n        if: ${{ !inputs.dry-run }}", "- name: The release run built the tag\n        if: ${{ inputs.dry-run }}"), /no step reads the rpm and deb jobs/],
  ['another commit checked out', (t) => t.replace('          ref: ${{ env.SHA }}\n', ''), /does not check out the dispatched commit/],
  ['the explicit latest tag dropped', (t) => t.replace(' --tag latest $DRY', ' $DRY'), /names no --tag latest/],
  ['another dist-tag named', (t) => t.replace(' --tag latest $DRY', ' --tag next $DRY'), /names no --tag latest/],
];

test('each careless edit of publish.yml is named', () => {
  for (const [label, edit, want] of PUBLISH_ARMS) {
    const planted = edit(PUBLISH);
    assert.notEqual(planted, PUBLISH, `${label}: the arm no longer applies`);
    assert.ok(publishFindings(planted).some((f) => want.test(f)), `${label}: not named (${JSON.stringify(publishFindings(planted))})`);
  }
});
