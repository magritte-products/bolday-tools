#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Refuses commits without a Developer Certificate of Origin sign-off.
//
//   node tools/check-dco.mjs [<range>]                 check the commits in a git range (default: origin/main..HEAD,
//                                                      or $DCO_RANGE when set)
//   node tools/check-dco.mjs --messages-file <file>    check commit messages from a file, separated by lines that
//                                                      are exactly "--- commit ---"
//   node tools/check-dco.mjs --fixture                 check the planted fixture (must fail)
//   --allow-empty                                      zero commits passes instead of failing
//   --repo <dir>                                       the git repository to read (default: this one)
//
// Every message must hold a line "Signed-off-by: Name <email>". Merge commits are checked too. Zero commits is a
// failure unless --allow-empty is given. In a shallow clone, a range that reaches the shallow boundary (a commit
// whose parents were not fetched) fails: the commits below it would go unchecked. Fetch more history first.

import { readFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SEPARATOR = '--- commit ---';
const SIGNED_OFF = /^Signed-off-by: [^<>\n]*\S [<][^<>\s@]+@[^<>\s]+[>]\s*$/m;

/** Splits a messages file into [{id, message}]. */
export function parseMessagesFile(text) {
  return text
    .split(/^--- commit ---[ \t]*$/m)
    .map((m) => m.replace(/^\n+|\s+$/g, ''))
    .filter((m) => m.length)
    .map((message, n) => ({ id: `message ${n + 1}`, message }));
}

/** Shallow boundary commits of a repository (empty when it is not shallow). */
export function shallowBoundary(repo = ROOT) {
  const sh = spawnSync('git', ['-C', repo, 'rev-parse', '--is-shallow-repository'], { encoding: 'utf8' });
  if (sh.status !== 0 || sh.stdout.trim() !== 'true') return new Set();
  const path = spawnSync('git', ['-C', repo, 'rev-parse', '--git-path', 'shallow'], { encoding: 'utf8' }).stdout.trim();
  const file = resolve(repo, path);
  return new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean) : []);
}

function gitCommits(range, repo = ROOT) {
  const head = spawnSync('git', ['-C', repo, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8' });
  if (head.status !== 0) throw new Error(`the repository at ${repo} has no commits yet, so the range ${range} cannot be checked`);
  const boundary = shallowBoundary(repo);
  if (boundary.size) {
    const list = spawnSync('git', ['-C', repo, 'rev-list', '--no-merges', range], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (list.status !== 0) throw new Error(`git rev-list ${range} failed: ${list.stderr.trim()}`);
    const cut = list.stdout.split('\n').filter((h) => boundary.has(h.trim()));
    if (cut.length) throw new Error(`the range ${range} reaches the shallow boundary at ${cut[0].slice(0, 12)}: commits below it were not fetched and would go unchecked (fetch more history, e.g. git fetch --unshallow)`);
  }
  const r = spawnSync('git', ['-C', repo, 'log', '--no-merges', '--format=%H%x00%B%x00%x00', range], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`git log ${range} failed: ${r.stderr.trim()}`);
  return r.stdout
    .split('\0\0')
    .map((c) => c.replace(/^\n/, ''))
    .filter((c) => c.includes('\0'))
    .map((c) => {
      const [hash, message] = c.split('\0');
      return { id: hash.slice(0, 12), message };
    });
}

export function check(commits) {
  return commits
    .filter((c) => !SIGNED_OFF.test(c.message))
    .map((c) => `${c.id}: no "Signed-off-by: Name <email>" line (${JSON.stringify(c.message.split('\n')[0].slice(0, 72))})`);
}

function main(argv) {
  let range = process.env.DCO_RANGE || 'origin/main..HEAD';
  let file = null;
  let allowEmpty = false;
  let repo = ROOT;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--fixture') file = join(HERE, 'fixtures', 'dco', 'messages.txt');
    else if (a === '--messages-file') file = argv[++i];
    else if (a === '--allow-empty') allowEmpty = true;
    else if (a === '--repo') repo = resolve(argv[++i]);
    else if (a.startsWith('-')) { console.error(`check-dco: unknown option ${a}`); return 2; }
    else range = a;
  }
  let commits;
  try {
    if (file) {
      if (!existsSync(file)) { console.error(`check-dco: no messages file ${file}`); return 1; }
      commits = parseMessagesFile(readFileSync(file, 'utf8'));
    } else {
      commits = gitCommits(range, repo);
    }
  } catch (e) {
    console.error(`check-dco: ${e.message}`);
    return 1;
  }
  const source = file ? file : range;
  if (commits.length === 0) {
    if (allowEmpty) { console.log(`check-dco: ok, zero commits in ${source} (--allow-empty)`); return 0; }
    console.error(`check-dco: zero commits checked in ${source}; that is a failure (pass --allow-empty to accept it)`);
    return 1;
  }
  const problems = check(commits);
  for (const p of problems) console.error(`check-dco: ${p}`);
  if (problems.length) {
    console.error(`check-dco: FAIL, ${problems.length} of ${commits.length} commit(s) not signed off`);
    return 1;
  }
  console.log(`check-dco: ok, ${commits.length} commit(s) signed off`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
