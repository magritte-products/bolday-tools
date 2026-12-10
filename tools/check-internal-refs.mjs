#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Refuses internal references (issue keys, document IDs, internal hosts, people, internal tools) in any file
// of the repository.
//
//   node tools/check-internal-refs.mjs              check every file git would commit (tracked, or untracked
//                                                   and not ignored)
//   node tools/check-internal-refs.mjs <dir>        check every file under a directory
//   node tools/check-internal-refs.mjs --fixture    check the planted fixture (must fail)
//   node tools/check-internal-refs.mjs --digest <v> print the digest line for a value (to add it to the list)
//
// Generic shapes come from tools/internal-ref-patterns.txt (regular expressions). Specific values (people,
// accounts, hosts) are never committed, not even as digests: they are low-entropy, so a published digest can be
// reversed by search. They come from outside the repository: $INTERNAL_REF_EXTRA names a pattern file and
// $INTERNAL_REF_DIGESTS names a digest list (one "<hex sha-256> <category>" per line, see --digest); CI writes
// both from repository secrets. Without them only the generic shapes run, and the run says so. Not scanned: the
// pattern file, tools/fixtures/ (planted failures),
// and binary files (a NUL byte in the first 8 KiB). Each line is matched separately. Zero files checked is a
// failure.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PATTERNS = join(HERE, 'internal-ref-patterns.txt');
const FIXTURE_DIGESTS = join(HERE, 'fixtures', 'internal-refs-digests.txt');
const EXCLUDE = (rel) =>
  rel === 'tools/internal-ref-patterns.txt' ||
  rel.startsWith('tools/fixtures/');

const DOMAIN = 'bolday-tools/internal-ref\0';
export const digest = (value) => createHash('sha256').update(DOMAIN + value.toLowerCase()).digest('hex');

/** Reads a digest list: Map<hex, category>. */
export function readDigests(path) {
  const out = new Map();
  if (!existsSync(path)) return out;
  for (const raw of readFileSync(path, 'utf8').split('\n')) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const [hex, category = 'internal'] = l.split(/\s+/);
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`bad digest line in ${path}: ${l.slice(0, 40)}`);
    out.set(hex, category);
  }
  return out;
}

/** Every candidate token of a line: words, numbers, dotted/hyphenated names, their parts and dot suffixes. */
export function candidates(line) {
  const out = new Set();
  for (const m of line.matchAll(/[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?/g)) {
    const run = m[0];
    out.add(run);
    for (const part of run.split(/[._-]/)) if (part) out.add(part);
    const dots = run.split('.');
    for (let i = 0; i < dots.length; i++) {
      if (dots[i]) out.add(dots[i]);
      if (i > 0 && i < dots.length - 1) out.add(dots.slice(i).join('.'));
    }
  }
  return out;
}

export function readPatterns(path = PATTERNS) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim() && !l.trimStart().startsWith('#'))
    .map((l) => {
      const insensitive = l.startsWith('(?i)');
      const source = insensitive ? l.slice(4) : l;
      return { source: l, re: new RegExp(source, insensitive ? 'i' : '') };
    });
}

function gitFiles(root) {
  const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0 || resolve(top.stdout.trim()) !== resolve(root)) return null;
  const ls = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) throw new Error(`git ls-files failed: ${ls.stderr}`);
  return [...new Set(ls.stdout.split('\0').filter(Boolean))].filter((f) => existsSync(join(root, f))).sort();
}

function walk(dir, root, files = []) {
  for (const name of readdirSync(dir).sort()) {
    if (name === '.git' || name === 'node_modules') continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, root, files);
    else if (st.isFile()) files.push(relative(root, path).split(sep).join('/'));
  }
  return files;
}

/** Checks one tree. Returns { checked, hits: [string] }. */
export function checkTree(root, patterns, { useGit = true, digests = new Map() } = {}) {
  const files = ((useGit && gitFiles(root)) || walk(root, root)).filter((f) => !EXCLUDE(f));
  const hits = [];
  let checked = 0;
  for (const file of files) {
    const buf = readFileSync(join(root, file));
    if (buf.subarray(0, 8192).includes(0)) continue;
    checked++;
    const lines = buf.toString('utf8').split('\n');
    lines.forEach((line, n) => {
      for (const p of patterns) {
        const m = p.re.exec(line);
        if (m) hits.push(`${file}:${n + 1}: ${JSON.stringify(m[0].trim().slice(0, 60))} (pattern ${p.source})`);
      }
      if (digests.size) {
        // Backslashes removed too, so an escaped value in a regular expression (a\.b\.c) is still seen.
        for (const c of new Set([...candidates(line), ...candidates(line.replace(/\\/g, ''))])) {
          const cat = digests.get(digest(c));
          if (cat) hits.push(`${file}:${n + 1}: ${JSON.stringify(c.slice(0, 60))} (listed ${cat} digest)`);
        }
      }
    });
  }
  return { checked, hits };
}

function main(argv) {
  let root = ROOT;
  let useGit = true;
  let fixture = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--digest') {
      if (argv[i + 1] === undefined) { console.error('check-internal-refs: --digest needs a value'); return 2; }
      console.log(`${digest(argv[i + 1])} <category>`);
      return 0;
    }
    if (a === '--fixture') { root = join(HERE, 'fixtures', 'internal-refs'); useGit = false; fixture = true; }
    else if (a.startsWith('-')) { console.error(`check-internal-refs: unknown option ${a}`); return 2; }
    else { root = resolve(a); }
  }
  const patterns = readPatterns();
  if (!patterns.length) { console.error('check-internal-refs: tools/internal-ref-patterns.txt is missing or empty'); return 1; }
  if (process.env.INTERNAL_REF_EXTRA) {
    const extra = readPatterns(process.env.INTERNAL_REF_EXTRA);
    if (!extra.length) { console.error('check-internal-refs: $INTERNAL_REF_EXTRA names no patterns'); return 1; }
    patterns.push(...extra);
  }
  const digests = new Map();
  if (process.env.INTERNAL_REF_DIGESTS) {
    for (const [k, v] of readDigests(process.env.INTERNAL_REF_DIGESTS)) digests.set(k, v);
    if (!digests.size) { console.error('check-internal-refs: $INTERNAL_REF_DIGESTS names no digests'); return 1; }
  }
  if (!process.env.INTERNAL_REF_EXTRA && !process.env.INTERNAL_REF_DIGESTS && !fixture) {
    console.log('check-internal-refs: note: no $INTERNAL_REF_EXTRA or $INTERNAL_REF_DIGESTS, generic shapes only');
  }
  if (fixture) for (const [k, v] of readDigests(FIXTURE_DIGESTS)) digests.set(k, v);
  if (!existsSync(root) || !statSync(root).isDirectory()) { console.error(`check-internal-refs: no directory ${root}`); return 1; }
  const { checked, hits } = checkTree(root, patterns, { useGit, digests });
  for (const h of hits) console.error(`check-internal-refs: ${h}`);
  if (checked === 0) { console.error(`check-internal-refs: zero files checked under ${root}; that is a failure`); return 1; }
  if (hits.length) { console.error(`check-internal-refs: FAIL, ${hits.length} reference(s) in ${checked} files`); return 1; }
  console.log(`check-internal-refs: ok, ${checked} files, ${patterns.length} patterns, ${digests.size} digests`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
