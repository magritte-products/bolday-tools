// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// The scan that looks for retired form codes, tested on a planted tree. The codes themselves are read from the site at run
// time by tests/site-parity.test.mjs (BT-20); none is named in this repository.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scan } from '../../../tools/public-set-scan.mjs';

test('the scan finds a code in a file, in a path, and nowhere else (planted tree)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'public-set-'));
  try {
    mkdirSync(join(dir, 'a'), { recursive: true });
    writeFileSync(join(dir, 'a', 'clean.txt'), 'x90p and ax9 and x9x are different words\n');
    assert.deepEqual(scan(dir, ['x9']).hits, []);
    assert.equal(scan(dir, ['x9']).scanned, 1);
    writeFileSync(join(dir, 'a', 'planted.txt'), 'attach X9 here\n');
    writeFileSync(join(dir, 'a', 'x9-notes.txt'), 'nothing\n');
    const { hits } = scan(dir, ['x9']);
    assert.equal(hits.length, 2);
    assert.ok(hits.some((h) => h.startsWith('a/planted.txt')) && hits.some((h) => h.includes('x9-notes.txt: in the path')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
