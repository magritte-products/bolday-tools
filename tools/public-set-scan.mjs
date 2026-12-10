// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Finds whole-word mentions of a list of form codes in a tree (file names and file text). Used by the public-set tests:
// the codes come from the bolday.in site at run time (tests/site-parity.test.mjs), never from a list kept here.

import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** Files of a tree that git would list (tracked, plus untracked and not ignored), or every file of a plain folder. */
function listFiles(dir) {
  const g = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: dir, encoding: 'utf8' });
  if (g.status === 0 && g.stdout.trim()) return g.stdout.split('\n').filter(Boolean);
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(join(dir, d), { withFileTypes: true })) {
      const rel = d ? `${d}/${e.name}` : e.name;
      if (e.name === 'node_modules' || e.name === '.git') continue;
      if (e.isDirectory()) walk(rel); else out.push(rel);
    }
  };
  walk('');
  return out;
}

/** Where `codes` (whole words, any case) appear in a tree, in file names and in file text. { scanned, hits: ['path: code'] } */
export function scan(dir, codes) {
  const word = new RegExp(`(?<![a-z0-9])(?:${codes.join('|')})(?![a-z0-9])`, 'i');
  const hits = [];
  let scanned = 0;
  for (const rel of listFiles(dir)) {
    if (!existsSync(join(dir, rel))) continue; // deleted in the working tree
    scanned++;
    if (word.test(rel)) hits.push(`${rel}: in the path`);
    const buf = readFileSync(join(dir, rel));
    if (buf.includes(0)) continue; // binary
    const m = word.exec(buf.toString('utf8'));
    if (m) hits.push(`${rel}: ${m[0]}`);
  }
  return { scanned, hits };
}
