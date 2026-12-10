#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Checks what each package would publish, from `npm pack --dry-run --json` (nothing is written or published).
//
//   node tools/check-pack.mjs             both packages
//   node tools/check-pack.mjs --fixture   a planted file list with a test file and a fixture in it: must fail
//
// Every package must ship package.json, README.md and LICENSE, plus its own required files, and nothing from
// test/, tests/, tools/, scripts/, fixtures/ or examples/, no *.test.js or *.smoke.mjs, and no source maps.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PACKAGES = [
  { dir: 'packages/core', required: ['package.json', 'README.md', 'LICENSE', 'src/index.js', 'src/render.js', 'src/footer.js'], license: 'MIT' },
  { dir: 'packages/elements', required: ['package.json', 'README.md', 'LICENSE', 'dist/consent-notice-builder.js', 'dist/watermark.js',
    'LICENSES/MIT.txt', 'LICENSES/CC-BY-4.0.txt', 'LICENSES/LicenseRef-Bolday-Trademark.txt', 'TRADEMARKS.md'],
    license: 'MIT AND CC-BY-4.0 AND LicenseRef-Bolday-Trademark' },
];
const FORBIDDEN = [/(^|\/)(test|tests|tools|scripts|fixtures|examples)\//, /\.test\.[cm]?js$/, /\.smoke\.[cm]?js$/, /\.map$/, /(^|\/)\.env/, /\.tgz$/];

export function problems(files, required) {
  const out = [];
  if (files.length === 0) out.push('no files at all');
  for (const r of required) if (!files.includes(r)) out.push(`missing ${r}`);
  for (const f of files) if (FORBIDDEN.some((re) => re.test(f))) out.push(`must not ship ${f}`);
  return out;
}

function packFiles(dir) {
  const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: join(ROOT, dir), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`npm pack --dry-run failed in ${dir}: ${r.stderr.trim().split('\n').slice(-3).join(' ')}`);
  const json = JSON.parse(r.stdout);
  return { name: `${json[0].name}@${json[0].version}`, files: json[0].files.map((f) => f.path).sort() };
}

function main(argv) {
  let bad = 0;
  if (argv.includes('--fixture')) {
    const planted = ['package.json', 'README.md', 'LICENSE', 'src/index.js', 'src/render.js', 'src/footer.js', 'test/render.test.js', 'tests/fixtures/planted-request.html'];
    const p = problems(planted, PACKAGES[0].required);
    for (const x of p) console.error(`check-pack (fixture): ${x}`);
    return p.length ? 1 : 0;
  }
  for (const pkg of PACKAGES) {
    const { name, files } = packFiles(pkg.dir);
    const p = problems(files, pkg.required);
    const declared = JSON.parse(readFileSync(join(ROOT, pkg.dir, 'package.json'), 'utf8')).license;
    if (declared !== pkg.license) p.push(`package.json license is "${declared}", expected "${pkg.license}" (every licence of what ships)`);
    console.log(`${name}: ${files.length} files`);
    for (const f of files) console.log(`  ${f}`);
    for (const x of p) console.error(`check-pack: ${name}: ${x}`);
    bad += p.length;
  }
  if (bad) { console.error(`check-pack: FAIL, ${bad} problem(s)`); return 1; }
  console.log('check-pack: ok');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`check-pack: ${e.message}`); process.exitCode = 1; }
}
