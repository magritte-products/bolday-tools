#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Runs every repository check three ways and prints a table:
//   real     on this repository                     must pass
//   fixture  on the check's planted failure          must fail
//   empty    on an empty tree (zero files/commits)   must fail, where the check takes a tree
//
// Exits non-zero if a real run fails, or a fixture or empty run passes: a check that cannot fail proves nothing.
//
//   node tools/run-checks.mjs              all checks
//   node tools/run-checks.mjs claims dco   only the named checks
//
// The commit sign-off check reads $DCO_RANGE (default origin/main..HEAD). Checks written alongside this file are
// picked up when present (OPTIONAL below); a missing optional check is listed as "not present", never as a pass.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const NODE = process.execPath;

const scratch = mkdtempSync(join(tmpdir(), 'run-checks-'));
const emptyDir = mkdtempSync(join(scratch, 'empty-'));
const emptyMessages = join(scratch, 'no-commits.txt');
writeFileSync(emptyMessages, '');

const node = (script, ...args) => [NODE, join(HERE, script), ...args];
const sh = (script, ...args) => ['bash', join(HERE, script), ...args];

// name, file (relative to tools/), and the three command lines (null = not applicable)
const CHECKS = [
  { name: 'claims', file: 'check-claims.mjs',
    real: node('check-claims.mjs'), fixture: node('check-claims.mjs', '--fixture'), empty: node('check-claims.mjs', emptyDir) },
  { name: 'internal-refs', file: 'check-internal-refs.mjs',
    real: node('check-internal-refs.mjs'), fixture: node('check-internal-refs.mjs', '--fixture'),
    empty: node('check-internal-refs.mjs', emptyDir) },
  { name: 'dco', file: 'check-dco.mjs',
    real: node('check-dco.mjs'), fixture: node('check-dco.mjs', '--fixture'),
    empty: node('check-dco.mjs', '--messages-file', emptyMessages) },
  { name: 'reuse', file: 'check-reuse.sh',
    real: sh('check-reuse.sh'), fixture: sh('check-reuse.sh', '--fixture'), empty: sh('check-reuse.sh', emptyDir) },
  { name: 'template-pins', file: 'check-template-pins.mjs',
    real: node('check-template-pins.mjs'), fixture: node('check-template-pins.mjs', '--fixture'),
    empty: node('check-template-pins.mjs', emptyDir) },
  { name: 'spdx-headers', file: 'check-spdx-headers.mjs',
    real: node('check-spdx-headers.mjs'), fixture: node('check-spdx-headers.mjs', '--fixture'),
    empty: node('check-spdx-headers.mjs', emptyDir) },
  { name: 'ci-pins', file: 'check-ci-pins.mjs',
    real: node('check-ci-pins.mjs'), fixture: node('check-ci-pins.mjs', '--fixture'), empty: node('check-ci-pins.mjs', emptyDir) },
  { name: 'secrets', file: 'check-secrets.sh',
    real: sh('check-secrets.sh'), fixture: sh('check-secrets.sh', '--fixture'), empty: sh('check-secrets.sh', emptyDir) },
  { name: 'example-data', file: 'check-example-data.mjs',
    real: node('check-example-data.mjs'), fixture: node('check-example-data.mjs', '--fixture'), empty: node('check-example-data.mjs', emptyDir) },
];

// Checks owned elsewhere in tools/: included when the file exists. Each takes --fixture for its planted failure.
const OPTIONAL = [
  { name: 'template-completeness', file: 'check-template-completeness.mjs' },
  { name: 'validate-templates', file: 'validate-templates.mjs' },
];
for (const o of OPTIONAL) {
  CHECKS.push({ ...o, optional: true, real: node(o.file), fixture: node(o.file, '--fixture'), empty: null });
}

function run(cmd) {
  const r = spawnSync(cmd[0], cmd.slice(1), { cwd: ROOT, encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}`;
  return { status: r.status ?? 1, output };
}

const only = process.argv.slice(2);
const rows = [];
let bad = 0;
const details = [];

for (const c of CHECKS) {
  if (only.length && !only.includes(c.name)) continue;
  if (!existsSync(join(HERE, c.file))) {
    rows.push([c.name, 'not present', 'not present', '-', c.optional ? 'skipped (optional, file absent)' : 'MISSING']);
    if (!c.optional) bad++;
    continue;
  }
  const cells = [];
  let ok = true;
  for (const [kind, expect] of [['real', 0], ['fixture', 1], ['empty', 1]]) {
    if (!c[kind]) { cells.push('-'); continue; }
    const r = run(c[kind]);
    const passed = r.status === 0;
    const good = expect === 0 ? passed : !passed;
    cells.push(`${passed ? 'pass' : 'FAIL'}${good ? '' : ' (wrong)'}`);
    if (!good) {
      ok = false;
      details.push(`--- ${c.name} / ${kind}: expected ${expect === 0 ? 'pass' : 'failure'}, got exit ${r.status}\n` +
        r.output.trim().split('\n').slice(-25).join('\n'));
    }
  }
  if (!ok) bad++;
  rows.push([c.name, ...cells, ok ? 'ok' : 'NOT OK']);
}

rmSync(scratch, { recursive: true, force: true });

const head = ['check', 'real (must pass)', 'fixture (must fail)', 'empty (must fail)', 'verdict'];
const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join('  ');
for (const d of details) console.error(d + '\n');
console.log(line(head));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of rows) console.log(line(r));
if (!rows.length) { console.error('run-checks: no checks ran; that is a failure'); process.exitCode = 1; }
else if (bad) { console.error(`\nrun-checks: ${bad} check(s) NOT OK`); process.exitCode = 1; }
else console.log('\nrun-checks: every check passed on the repository and failed on its planted fixture');
