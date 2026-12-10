#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Checks that what CI installs is pinned by hash, so a stripped hash or a step that goes back to an unpinned install is a
// failure, not a quiet change:
//   tools/ci/requirements-reuse.txt   at least one requirement; every requirement has at least one --hash=sha256:<64 hex>
//   tools/ci/package-lock.json        at least one package; every package has an sha512 integrity of the right length and a
//                                     `resolved` address on registry.npmjs.org (bundled and linked packages are exempt)
//   .github/workflows/*.yml           every `pip install` carries --require-hashes and -r tools/ci/requirements-reuse.txt;
//                                     every `npm ci` carries --ignore-scripts and --omit=optional; no global install (npm install -g, npm i -g,
//                                     pip install --user), no npx, no `npm install <name>`
//
//   node tools/check-ci-pins.mjs              check this repository
//   node tools/check-ci-pins.mjs --fixture    check the planted fixture (must fail)
//   node tools/check-ci-pins.mjs <dir>        check a tree laid out the same way (an empty tree fails)

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Problems in a requirements file's text. */
export function checkRequirements(text) {
  const problems = [];
  const lines = text.replace(/\\\r?\n/g, ' ').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (lines.length === 0) problems.push('requirements-reuse.txt: no requirement');
  for (const l of lines) {
    const name = /^[A-Za-z0-9][A-Za-z0-9._-]*==\S+/.exec(l)?.[0];
    if (!name) { problems.push(`requirements-reuse.txt: not an exact requirement: ${l.slice(0, 60)}`); continue; }
    if (!/--hash=sha256:[0-9a-f]{64}(?:\s|$)/.test(l)) problems.push(`requirements-reuse.txt: ${name} has no sha256 hash`);
  }
  return { count: lines.length, problems };
}

/** Problems in a package-lock.json's text. */
export function checkLockfile(text) {
  const problems = [];
  let lock;
  try { lock = JSON.parse(text); } catch (e) { return { count: 0, problems: [`package-lock.json: not JSON (${e.message})`] }; }
  const entries = Object.entries(lock.packages ?? {}).filter(([k]) => k !== '');
  if (entries.length === 0) problems.push('package-lock.json: no package');
  let count = 0;
  for (const [key, p] of entries) {
    if (p.link || p.inBundle) continue;
    count++;
    if (typeof p.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity)) problems.push(`package-lock.json: ${key} has no valid sha512 integrity`);
    if (typeof p.resolved !== 'string' || !p.resolved.startsWith('https://registry.npmjs.org/')) problems.push(`package-lock.json: ${key} is not resolved from registry.npmjs.org`);
  }
  if (entries.length > 0 && count === 0) problems.push('package-lock.json: every package is bundled or linked; nothing is pinned');
  return { count, problems };
}

/** Problems in one workflow's text. A line is one shell line; a trailing backslash joins the next. */
export function checkWorkflow(name, text) {
  const problems = [];
  const lines = text.replace(/\\\r?\n/g, ' ').split('\n');
  let installs = 0;
  lines.forEach((raw, i) => {
    if (/^\s*(?:-\s+)?name:/.test(raw)) return; // a step's title, not a command
    const l = raw.replace(/(^|\s)#.*$/, '');
    const at = `${name}:${i + 1}`;
    if (/\bpip3?["']?\s+install\b/.test(l)) {
      installs++;
      if (!/--require-hashes\b/.test(l)) problems.push(`${at}: pip install without --require-hashes`);
      if (!/-r\s+tools\/ci\/requirements-reuse\.txt\b/.test(l)) problems.push(`${at}: pip install not from tools/ci/requirements-reuse.txt`);
      if (/--user\b/.test(l)) problems.push(`${at}: pip install --user`);
    }
    if (/\bnpm\s+ci\b/.test(l) && !/--ignore-scripts\b/.test(l)) problems.push(`${at}: npm ci without --ignore-scripts`);
    if (/\bnpm\s+ci\b/.test(l) && !/--omit=optional\b/.test(l)) problems.push(`${at}: npm ci without --omit=optional (it would install the optional packages and their platform binaries)`);
    if (/\bnpm\s+(?:i|install|add)\b[^|;&]*(?:\s-g\b|--global\b)/.test(l)) problems.push(`${at}: global npm install`);
    if (/\bnpx\b/.test(l)) problems.push(`${at}: npx fetches whatever is current`);
    if (/\bnpm\s+(?:i|install|add)\s+(?!-)[@A-Za-z]/.test(l)) problems.push(`${at}: npm install of a named package (use npm ci from the lockfile)`);
  });
  return { installs, problems };
}

/** Problems for one tree. */
export function check(tree) {
  const problems = [];
  const stats = { requirements: 0, packages: 0, workflows: 0, pipInstalls: 0 };
  const req = join(tree, 'tools', 'ci', 'requirements-reuse.txt');
  if (existsSync(req)) { const r = checkRequirements(readFileSync(req, 'utf8')); stats.requirements = r.count; problems.push(...r.problems); }
  else problems.push('tools/ci/requirements-reuse.txt is missing');
  const lock = join(tree, 'tools', 'ci', 'package-lock.json');
  if (existsSync(lock)) { const r = checkLockfile(readFileSync(lock, 'utf8')); stats.packages = r.count; problems.push(...r.problems); }
  else problems.push('tools/ci/package-lock.json is missing');
  const wfDir = join(tree, '.github', 'workflows');
  const wfs = existsSync(wfDir) ? readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
  if (wfs.length === 0) problems.push('no workflow checked');
  for (const f of wfs) {
    const r = checkWorkflow(`.github/workflows/${f}`, readFileSync(join(wfDir, f), 'utf8'));
    stats.workflows++; stats.pipInstalls += r.installs; problems.push(...r.problems);
  }
  if (wfs.length > 0 && stats.pipInstalls === 0) problems.push('no workflow installs reuse with pip install --require-hashes');
  return { stats, problems };
}

function main(argv) {
  const tree = argv[0] === '--fixture' ? join(ROOT, 'tools', 'fixtures', 'ci-pins') : argv[0] ? resolve(argv[0]) : ROOT;
  const { stats, problems } = check(tree);
  for (const p of problems) console.error(`check-ci-pins: ${p}`);
  const what = `${stats.requirements} requirements, ${stats.packages} locked packages, ${stats.workflows} workflows, ${stats.pipInstalls} pip installs`;
  if (problems.length) { console.error(`check-ci-pins: FAIL, ${problems.length} problem(s) (${what})`); return 1; }
  console.log(`check-ci-pins: ok, ${what}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
