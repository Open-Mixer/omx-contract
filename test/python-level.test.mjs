// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Pau Aliagas <linuxnow@gmail.com>
// One db() for Python's proof tools (CSD-A6): omx_contract.level.db, installed by install-python with the package.
// The tools of openmixer (tools/measure.py), plugin-hostd (tools/zynthian/*.py) and zynthian-ui each wrote their own
// with three answers for silence (-999, -240, -inf); the installed one answers -inf, and the levels it answers are the
// closed form's.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const hasPython = spawnSync('python3', ['--version']).status === 0;

test('make install-python installs omx_contract.level, and its db answers the closed form and -inf for silence', { skip: !hasPython && 'no python3' }, () => {
  const dest = mkdtempSync(join(tmpdir(), 'omx-contract-level.'));
  try {
    const m = spawnSync('make', ['-s', '-C', ROOT, 'install-python', `DESTDIR=${dest}`, 'PYTHONDIR=/py'], { encoding: 'utf8' });
    assert.equal(m.status, 0, `make install-python: ${m.stderr}${m.stdout}`);
    const r = spawnSync('python3', ['-I', '-c', `import sys, math
sys.path.insert(0, ${JSON.stringify(join(dest, 'py'))})
from omx_contract.level import db
print(db(1.0), "%.4f" % db(0.5), "%.4f" % db(-0.5), db(0.0), db(0), "%.1f" % db(1e-6), math.isnan(db(float("nan"))))
for bad in ("0.5", None, True):
    try:
        db(bad)
        print("accepted", repr(bad))
    except TypeError:
        print("refused", repr(bad))
`], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), "0.0 -6.0206 -6.0206 -inf -inf -120.0 True\nrefused '0.5'\nrefused None\nrefused True");
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});
