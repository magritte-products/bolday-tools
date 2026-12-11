#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// The example data of the README images holds nothing that looks like a person's identity number. It looks, in the fixture
// (tools/readme-render/example-data.json), the templates and core strings that the pages print, the sources that draw the images,
// the README and the docs and, from the renderer, in the text of each page it draws (findings() is exported for that), for
//   - a 12-digit number whose Verhoeff check digit is right (the shape of an Aadhaar number), however it is spaced, hyphenated,
//     dotted, slashed or split over two lines, and in any script's digits;
//     and any 10-digit number that is such a number once +91 is put in front of it (a printed phone number is shown that way);
//   - a PAN-shaped value: five letters, four digits, a letter (any case; spaces or hyphens between the parts);
//   - a GSTIN-shaped value, which holds a PAN.
// The PAN shape is checked in full (any five letters, four digits and a letter), not only where the fourth letter is one a
// real PAN uses: nothing that merely looks like one belongs in an example.
//
//   node tools/check-example-data.mjs            check the files above
//   node tools/check-example-data.mjs <dir>      check every text file under a directory
//   node tools/check-example-data.mjs --fixture  check a planted tree, made on the spot (must fail: nothing real-looking is committed)
//
// Zero files checked is a failure.

import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Verhoeff's tables: the multiplication table d, the permutation table p (indexed by position mod 8).
const D = [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]];
const P = [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
const INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

/** Does a string of digits pass Verhoeff's check (the last digit is the check digit)? */
export function verhoeffValid(digits) {
  let c = 0;
  [...digits].reverse().forEach((ch, i) => { c = D[c][P[i % 8][Number(ch)]]; });
  return c === 0;
}

/** The check digit to append to a string of digits so that it passes. */
export function verhoeffDigit(digits) {
  let c = 0;
  [...digits].reverse().forEach((ch, i) => { c = D[c][P[(i + 1) % 8][Number(ch)]]; });
  return INV[c];
}

// Known values (Verhoeff's own example, 236 -> 2363), so that a wrong table is found before anything is checked.
if (!verhoeffValid('2363') || verhoeffValid('2364') || verhoeffDigit('236') !== 3) throw new Error('check-example-data: the Verhoeff tables are wrong');

// Letters and digits are compared after normalising (see normalise()); a PAN or GSTIN may be lower case.
const PAN = /(?<![A-Za-z0-9])[A-Za-z]{5}[ \t\-]?[0-9]{4}[ \t\-]?[A-Za-z](?![A-Za-z0-9])/g;
const GSTIN = /(?<![A-Za-z0-9])[0-9]{2}[ \t\-]?[A-Za-z]{5}[ \t\-]?[0-9]{4}[ \t\-]?[A-Za-z][1-9A-Za-z]Z[0-9A-Za-z](?![A-Za-z0-9])/g;
// What may sit between the groups of a number: spaces (also non-breaking and thin), dots, slashes, every kind of dash, a middle
// dot, and one line break (a number split over two lines).
const GAP = '[ \\t\\u00a0\\u2000-\\u200b\\u202f.\\-\\u2010-\\u2015\\u2212/\\u00b7\\u2022]*';
// A run of digits, in groups joined by such a gap (so 1234 5678 9012, 1234-5678-9012, 1234.5678.9012 and 915550100100 are all runs).
const DIGIT_RUN = new RegExp(`(?<![0-9])[0-9]+(?:${GAP}\\n?${GAP}[0-9]+)*(?![0-9])`, 'g');

/** The digits of any script (Devanagari, Arabic-Indic, full-width and the rest) as ASCII 0-9; every other character as it was. */
export function normalise(text) {
  return text.replace(/\p{Nd}/gu, (ch) => {
    if (ch >= '0' && ch <= '9') return ch;
    // The decimal digits of a script are ten consecutive code points; its zero is the start of its run.
    let k = 0;
    for (let cp = ch.codePointAt(0) - 1; /\p{Nd}/u.test(String.fromCodePoint(cp)); cp--) k++;
    return String(k % 10);
  });
}

/** @returns {string[]} what looks like an identity number in `text`, each with where */
export function findings(raw) {
  const out = [];
  const text = normalise(raw);
  const lineAt = (offset) => text.slice(0, offset).split('\n').length;
  for (const m of text.matchAll(DIGIT_RUN)) {
    const at = `line ${lineAt(m.index)}`;
    const digits = m[0].replace(/\D/g, '');
    // Every window of 12 digits, since a run may hold more than one number, and the +91 form of a 10-digit number.
    const windows = new Set();
    if (digits.length === 12) windows.add(digits);
    if (digits.length === 10) windows.add(`91${digits}`);
    if (digits.length > 12) for (let i = 0; i + 12 <= digits.length; i++) windows.add(digits.slice(i, i + 12));
    for (const w of windows) if (verhoeffValid(w)) { out.push(`${at}: ${JSON.stringify(m[0])} is a 12-digit number with a valid Verhoeff check digit`); break; }
  }
  for (const m of text.matchAll(PAN)) out.push(`line ${lineAt(m.index)}: ${JSON.stringify(m[0])} has the shape of a PAN`);
  for (const m of text.matchAll(GSTIN)) out.push(`line ${lineAt(m.index)}: ${JSON.stringify(m[0])} has the shape of a GSTIN`);
  return out;
}

const TEXT = /\.(?:json|mjs|js|md|txt|html|css|yaml|yml|toml|rst|xml|csv)$/i;

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (TEXT.test(name)) out.push(p);
  }
  return out;
}

/** What the images and the README can draw their text from. Sources that hold drawing data (path coordinates) or hashes are not text of that kind. */
const SCOPE = [
  'README.md', 'CHANGELOG.md', 'CONTRIBUTING.md', 'docs', 'examples', 'templates', 'packages/core/src',
  'packages/core/README.md', 'packages/elements/README.md', 'packages/elements/src/watermark.js', 'packages/elements/src/watermark', 'packages/elements/src/attribution.js', 'packages/elements/src/cnb-template.js', 'tools/readme-render', 'tools/render-readme-images.mjs', 'tests/readme-images.mjs',
];

/**
 * The files the check covers in the repository: the README and the docs, the templates and the core strings that the pages print,
 * the fixture and the sources that draw the images. (The text each rendered page really holds is checked by the renderer too.)
 */
export function scope(root = ROOT) {
  const files = [];
  for (const entry of SCOPE) {
    const p = join(root, entry);
    if (!existsSync(p)) continue;
    if (statSync(p).isDirectory()) walk(p, files); else files.push(p);
  }
  return [...new Set(files)].sort();
}

export function check(files, root) {
  const hits = [];
  for (const f of files) {
    for (const h of findings(readFileSync(f, 'utf8'))) hits.push(`${relative(root, f).split(sep).join('/')}: ${h}`);
  }
  return { checked: files.length, hits };
}

/** A planted tree: a Verhoeff-valid number, a PAN-shaped value and a GSTIN-shaped value, built here so none is committed. */
function plantedTree() {
  const dir = mkdtempSync(join(tmpdir(), 'bt24-'));
  const eleven = '23456789012';
  const aadhaarShaped = eleven + verhoeffDigit(eleven);
  const pan = ['ABCDE', '1234', 'F'].join('');
  writeFileSync(join(dir, 'example-data.json'), JSON.stringify({ card: aadhaarShaped.replace(/(\d{4})(?=\d)/g, '$1 '), taxId: pan }));
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs', 'notes.md'), `Spaced as 2345-6789-0123? ${aadhaarShaped}\nGSTIN ${['27', pan, '1', 'Z', '5'].join('')}\n`);
  return dir;
}

function main(argv) {
  let files; let root = ROOT; let cleanup = null;
  if (argv[0] === '--fixture') {
    root = plantedTree(); cleanup = root;
    files = walk(root);
  } else if (argv[0]) {
    root = resolve(argv[0]);
    if (!existsSync(root) || !statSync(root).isDirectory()) { console.error(`check-example-data: no directory ${root}`); return 1; }
    files = walk(root);
  } else files = scope(ROOT);
  try {
    const { checked, hits } = check(files, root);
    for (const h of hits) console.error(`check-example-data: ${h}`);
    if (checked === 0) { console.error('check-example-data: zero files checked; that is a failure'); return 1; }
    if (hits.length) { console.error(`check-example-data: FAIL, ${hits.length} identity-number lookalike(s) in ${checked} files`); return 1; }
    console.log(`check-example-data: ok, ${checked} files`);
    return 0;
  } finally {
    if (cleanup) rmSync(cleanup, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
