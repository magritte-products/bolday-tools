// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// The DCO check exempts the merge commits git generates and still refuses every other unsigned commit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'check-dco.mjs');
const ID = ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false'];

function git(dir, ...args) {
  const r = spawnSync('git', [...ID, '-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
}
function commit(dir, file, message) {
  writeFileSync(join(dir, file), file);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-m', message);
}
function run(dir) {
  return spawnSync('node', [CHECK, '--repo', dir, 'base..HEAD'], { encoding: 'utf8' });
}

function build(unsignedOrdinary) {
  const dir = mkdtempSync(join(tmpdir(), 'dco-merge-'));
  git(dir, 'init', '-q', '-b', 'main');
  commit(dir, 'a', 'first\n\nSigned-off-by: T <t@example.com>');
  git(dir, 'tag', 'base');
  git(dir, 'checkout', '-q', '-b', 'side');
  commit(dir, 'b', 'side\n\nSigned-off-by: T <t@example.com>');
  git(dir, 'checkout', '-q', 'main');
  commit(dir, 'c', unsignedOrdinary ? 'main change without sign-off' : 'main\n\nSigned-off-by: T <t@example.com>');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'Merge branch side', 'side');
  return dir;
}

test('an unsigned merge commit passes when every other commit is signed', () => {
  const dir = build(false);
  try {
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an unsigned ordinary commit still fails', () => {
  const dir = build(true);
  try {
    const r = run(dir);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /not signed off/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
