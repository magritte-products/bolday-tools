// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// No Devanagari text ships in this package. The Hindi watermark presets are held back until a native-speaker
// reviewer approves them, so neither src/ nor dist/ may contain a character in U+0900 to U+097F, written
// literally or as a \uXXXX / \u{XXXX} escape (an escape would put the same text in the bundle). The scan fails
// when it finds one, and fails when it checks no file at all. The canary test below plants a string in a
// scratch folder and must see it flagged, once literal and once escaped. Limit: this scan reads source text, so a string
// assembled at run time (String.fromCodePoint and the like) is invisible to it; watermark.smoke.mjs reads the running
// element for that (every shadow-tree text, attribute and field value, with every preset applied, and every PRESETS value).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
const LITERAL = /[\u0900-\u097F]/u;
const ESCAPED = /\\u(?:\{0*9[0-7][0-9a-f]\}|09[0-7][0-9a-f])/i;

/** Every .js and .mjs file under `dir`, recursively. */
function files(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Scans the folders; returns what was checked and every hit as "file:line". */
export function scan(dirs) {
  const checked = [], hits = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of files(dir)) {
      checked.push(f);
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        if (LITERAL.test(line) || ESCAPED.test(line)) hits.push(`${relative(PKG, f)}:${i + 1}`);
      });
    }
  }
  return { checked, hits };
}

test('no Devanagari text in src or dist (run the build first)', () => {
  for (const sub of ['src', 'dist']) {
    assert.ok(scan([join(PKG, sub)]).checked.length > 0, `no files checked under ${sub}/: a scan that checks nothing proves nothing`);
  }
  const { hits } = scan([join(PKG, 'src'), join(PKG, 'dist')]);
  assert.deepEqual(hits, []);
});

test('canary: the scan flags planted Devanagari, literal and escaped, and passes clean text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-dev-'));
  try {
    mkdirSync(join(dir, 'nested'));
    writeFileSync(join(dir, 'clean.js'), "export const a = 'Hotel check-in';\n");
    writeFileSync(join(dir, 'nested', 'literal.js'), `export const b = '${String.fromCodePoint(0x0915, 0x0947)}';\n`);
    writeFileSync(join(dir, 'escaped.js'), "export const c = '\\u0915';\n");
    writeFileSync(join(dir, 'braced.js'), "export const d = '\\u{0939}';\n");
    const { checked, hits } = scan([dir]);
    assert.equal(checked.length, 4);
    assert.equal(hits.length, 3);
    assert.ok(!hits.some(h => h.includes('clean.js')));
    assert.ok(scan([dir]).hits.some(h => h.includes('literal.js')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('canary: an empty folder checks nothing, which the first test treats as a failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-dev-'));
  try { assert.equal(scan([dir]).checked.length, 0); } finally { rmSync(dir, { recursive: true, force: true }); }
});
