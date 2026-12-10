#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Pins the exact wording of every template. tools/template-pins.json records, for each template folder, its form ID
// and the SHA-256 of meta.yaml and of each body.<lang>.md. Any difference fails, as does a template with no pin or
// a pin with no template. A deliberate wording change needs a new form version (V<n> + 1 in meta.yaml) and a new
// pin in the same change: re-pinning the same form ID with a different digest is refused.
//
//   node tools/check-template-pins.mjs                 check templates/ against tools/template-pins.json
//   node tools/check-template-pins.mjs <dir>           check a templates directory against the same pins
//   node tools/check-template-pins.mjs --fixture       check the planted fixture (must fail: one word changed)
//   node tools/check-template-pins.mjs --write         print a pin file for templates/ (refuses a changed
//                                                      digest under an unchanged form ID)
//   node tools/check-template-pins.mjs --write --unreleased
//                                                      the same, allowing a changed digest under an unchanged form
//                                                      ID: only for a form version that has never been released

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PINS = join(ROOT, 'tools', 'template-pins.json');
const FIXTURE = join(ROOT, 'tools', 'fixtures', 'pins');
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** Digests of one templates directory: { folder: { id, files: { name: sha256 } } }. */
export function digests(dir) {
  const out = {};
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return out;
  for (const name of readdirSync(dir).sort()) {
    const folder = join(dir, name);
    if (!statSync(folder).isDirectory()) continue;
    const files = {};
    for (const f of readdirSync(folder).sort()) {
      if (f === 'meta.yaml' || /^body\.[^.]+\.md$/.test(f)) files[f] = sha256(readFileSync(join(folder, f)));
    }
    const meta = existsSync(join(folder, 'meta.yaml')) ? readFileSync(join(folder, 'meta.yaml'), 'utf8') : '';
    const id = (/^id:\s*['"]?([A-Z0-9-]+)['"]?\s*$/m.exec(meta) ?? [])[1] ?? null;
    out[name] = { id, files };
  }
  return out;
}

export function compare(actual, pins) {
  const problems = [];
  for (const [name, a] of Object.entries(actual)) {
    const p = pins[name];
    if (!p) { problems.push(`${name}: no pin (add it with --write, reviewed)`); continue; }
    const sameId = a.id === p.id;
    for (const f of new Set([...Object.keys(a.files), ...Object.keys(p.files)])) {
      if (a.files[f] === p.files[f]) continue;
      if (!a.files[f]) problems.push(`${name}/${f}: pinned but missing`);
      else if (!p.files[f]) problems.push(`${name}/${f}: not pinned`);
      else problems.push(`${name}/${f}: text differs from the pinned ${p.id}` +
        (sameId ? ' (a wording change needs a new form version and a new pin)' : ` (form ID is now ${a.id}: update the pin)`));
    }
  }
  for (const name of Object.keys(pins)) if (!actual[name]) problems.push(`${name}: pinned but no such template`);
  if (Object.keys(actual).length === 0) problems.push('zero templates checked');
  return problems;
}

function main(argv) {
  let dir = join(ROOT, 'templates');
  let pinsPath = PINS;
  if (argv[0] === '--fixture') { dir = join(FIXTURE, 'templates'); pinsPath = join(FIXTURE, 'template-pins.json'); }
  else if (argv[0] === '--write') {
    const actual = digests(dir);
    const old = existsSync(PINS) ? JSON.parse(readFileSync(PINS, 'utf8')).templates : {};
    const clash = Object.entries(actual).filter(([n, a]) => old[n] && old[n].id === a.id &&
      JSON.stringify(old[n].files) !== JSON.stringify(a.files));
    if (!argv.includes('--unreleased')) for (const [n] of clash) console.error(`check-template-pins: ${n}: text changed under the same form ID ${actual[n].id}; bump the version first`);
    if (clash.length && !argv.includes('--unreleased')) return 1;
    console.log(JSON.stringify({ comment: 'SHA-256 of each template file; see tools/check-template-pins.mjs', templates: actual }, null, 2));
    return 0;
  } else if (argv[0]) dir = resolve(argv[0]);
  if (!existsSync(pinsPath)) { console.error(`check-template-pins: no pin file ${pinsPath}`); return 1; }
  const pins = JSON.parse(readFileSync(pinsPath, 'utf8')).templates ?? {};
  const actual = digests(dir);
  const problems = compare(actual, pins);
  for (const p of problems) console.error(`check-template-pins: ${p}`);
  if (problems.length) { console.error(`check-template-pins: FAIL, ${problems.length} problem(s)`); return 1; }
  console.log(`check-template-pins: ok, ${Object.keys(actual).length} templates match their pins`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
