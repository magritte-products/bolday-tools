#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Every source file carries its own SPDX header: REUSE.toml alone is not enough, because a header travels with a
// file that is copied out of the repository. Checked: every file git would commit (tracked, or untracked and not
// ignored) with one of the extensions below must hold, within its first 12 lines, the SPDX copyright line naming
// Magritte Technologies Private Limited (2026) and the SPDX licence line for MIT (code, tooling, docs and
// configuration are MIT; the two exceptions are listed in LICENCE_OF).
//
// Not checked (they cannot carry a header without changing their format or their ruled text; REUSE.toml licenses
// them): templates/**, template folders inside fixtures (tools/fixtures/**/templates/**, tests/fixtures/**/templates/**),
// LICENSES/**, LICENSE files, and files with other extensions (JSON, plain-text fixtures, the wordmark).
//
//   node tools/check-spdx-headers.mjs            check the repository
//   node tools/check-spdx-headers.mjs <dir>      check every file under a directory
//   node tools/check-spdx-headers.mjs --fixture  check the planted fixture (must fail: files without a header)
// Zero files checked is a failure.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const EXTENSIONS = /\.(?:js|mjs|cjs|sh|ya?ml|css|html|md|toml)$/;
const EXEMPT = (rel) => rel.startsWith('templates/') || /(^|\/)fixtures\/(?:.*\/)?templates\//.test(rel) ||
  rel.startsWith('LICENSES/') || /(^|\/)LICENSE$/.test(rel) || rel.startsWith('tools/fixtures/spdx-headers/');
// The tag names are split so that this file's own text is not read as a licence statement by reuse.
const TAG_COPYRIGHT = 'SPDX-' + 'FileCopyrightText';
const TAG_LICENCE = 'SPDX-' + 'License-Identifier';
const COPYRIGHT = new RegExp(`${TAG_COPYRIGHT}: 2026 Magritte Technologies Private Limited`);
// The two shipped modules that are not code: the consent notice text and the wordmark.
const LICENCE_OF = {
  'packages/elements/src/cnb-template.js': 'CC-BY-4.0',
  'packages/elements/src/wordmark.js': 'LicenseRef-Bolday-Trademark',
};

function gitFiles(root) {
  const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0 || resolve(top.stdout.trim()) !== resolve(root)) return null;
  const ls = spawnSync('git', ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 << 20 });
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

export function checkTree(root, { useGit = true, exempt = EXEMPT } = {}) {
  const files = ((useGit && gitFiles(root)) || walk(root, root)).filter((f) => EXTENSIONS.test(f) && !exempt(f));
  const problems = [];
  for (const f of files) {
    const head = readFileSync(join(root, f), 'utf8').split('\n').slice(0, 12).join('\n');
    if (!COPYRIGHT.test(head)) problems.push(`${f}: no "${TAG_COPYRIGHT}: 2026 Magritte Technologies Private Limited" in its first 12 lines`);
    const want = LICENCE_OF[f] ?? 'MIT';
    if (!new RegExp(`${TAG_LICENCE}: ${want.replace(/[.-]/g, '\\$&')}\\s*(?:-->|\\*\\/)?\\s*$`, 'm').test(head)) {
      problems.push(`${f}: no "${TAG_LICENCE}: ${want}" in its first 12 lines`);
    }
  }
  return { checked: files.length, problems };
}

function main(argv) {
  let root = ROOT;
  let opts = {};
  for (const a of argv) {
    if (a === '--fixture') { root = join(HERE, 'fixtures', 'spdx-headers'); opts = { useGit: false, exempt: () => false }; }
    else if (a.startsWith('-')) { console.error(`check-spdx-headers: unknown option ${a}`); return 2; }
    else { root = resolve(a); opts = { useGit: false }; }
  }
  if (!existsSync(root) || !statSync(root).isDirectory()) { console.error(`check-spdx-headers: no directory ${root}`); return 1; }
  const { checked, problems } = checkTree(root, opts);
  for (const p of problems) console.error(`check-spdx-headers: ${p}`);
  if (checked === 0) { console.error(`check-spdx-headers: zero files checked under ${root}; that is a failure`); return 1; }
  if (problems.length) { console.error(`check-spdx-headers: FAIL, ${problems.length} problem(s) in ${checked} files`); return 1; }
  console.log(`check-spdx-headers: ok, ${checked} files carry their SPDX header`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
