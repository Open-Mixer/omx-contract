// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT, packedFiles } from './helpers.mjs';

// The headers the RPM and DEB -devel packages carry are what `make install` puts under <prefix>/include;
// the npm tarball must carry the same set under include, because consumers that fetch the headers from the
// tarball (plugin-qualify's native/fetch-deps.sh) read them from there (omx-contract/json_write.h was missing in 3.9.0).
test('npm tarball: include carries every header the -devel packages install', () => {
  const dest = mkdtempSync(join(tmpdir(), 'omx-contract-install-'));
  try {
    execFileSync('make', ['install', `DESTDIR=${dest}`, 'PREFIX=/usr'], { cwd: ROOT, stdio: 'pipe' });
    // the C loader's two headers come from `make install-c` (libomx-contract-domain-devel), which needs a library build; the rest from `make install`
    // every header under usr/include/omx-contract/ and nothing at the include root (docs/naming.md, rule 1)
    assert.deepEqual(readdirSync(join(dest, 'usr/include')), ['omx-contract'], 'the install puts nothing at the include root');
    const devel = [...readdirSync(join(dest, 'usr/include/omx-contract')).filter((f) => f.endsWith('.h')).map((f) => `omx-contract/${f}`), 'omx-contract/domain.h', 'omx-contract/codes.h'].sort();
    assert.ok(devel.includes('omx-contract/json_write.h') && devel.includes('omx-contract/numbers.h'), 'positive control: the install holds the hand-written and a rendered header');
    const packed = packedFiles();
    const npm = packed.filter((p) => /^include\/omx-contract\/[^/]+\.h$/.test(p)).map((p) => p.slice('include/'.length)).sort();
    assert.deepEqual(npm, devel, 'npm include headers equal the -devel headers');
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});
