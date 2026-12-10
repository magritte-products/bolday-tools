// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { moduleText } from '../scripts/sync-cnb-template.mjs';
import { META_YAML, BODY } from '../src/cnb-template.js';
import { cnbTemplate } from '../src/consent-notice-builder.js';
import { render } from '../../core/src/index.js';

const read = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('the bundled template is byte-identical to templates/cnb-consent-notice', () => {
  assert.equal(META_YAML, read('../../../templates/cnb-consent-notice/meta.yaml'));
  assert.equal(BODY.en, read('../../../templates/cnb-consent-notice/body.en.md'));
  assert.equal(read('../src/cnb-template.js'), moduleText(), 'src/cnb-template.js is stale: run scripts/sync-cnb-template.mjs');
});

test('the template parses and renders with the form line, attribution on and off', () => {
  const tpl = cnbTemplate();
  assert.equal(tpl.meta.id, 'BOLDAY-CNB-V4');
  const line = 'Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.';
  const on = render(tpl, {}, { attribution: true, now: new Date('2026-12-03T06:00:00Z') });
  const off = render(tpl, {}, { attribution: false, now: new Date('2026-12-03T06:00:00Z') });
  assert.equal(on.footer.formLine, line);
  assert.equal(off.footer.formLine, line);
  assert.ok(on.footer.attribution);
  assert.equal(off.footer.attribution, null);
});

// Every shipped source file (both elements, the watermark's modules, anything added later) and both built bundles,
// comments included: code that has not run yet in a browser test is refused here.
const SRC = new URL('../src/', import.meta.url);
const DIST = new URL('../dist/', import.meta.url);
const jsFiles = (dir) => readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js')).sort();
const SHIPPED = jsFiles(SRC).map((f) => ['src/' + f, new URL(f, SRC)]);
const BUNDLES = existsSync(DIST) ? jsFiles(DIST).map((f) => ['dist/' + f, new URL(f, DIST)]) : [];
const FORBIDDEN = [
  /\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /EventSource/, /localStorage/, /sessionStorage/,
  /indexedDB/, /document\.cookie/, /\bcookieStore\b/, /\bcaches\.open\b/, /serviceWorker/, /\bimportScripts\b/,
  /\beval\s*\(/, /new\s+Function\b/, /\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/,
  /document\.write/, /createElement\(\s*['"]script/, /setAttribute\(\s*['"]style['"]/, /\.style\./, /@import/, /url\(/,
  /history\.(?:push|replace)State/, /location\.(?:hash|search|href)\s*=/, /\b(?!www\.)[a-z0-9-]+\.bolday\.in\b/i,
  /\bimport\s*\(/, /\.src\s*=\s*['"`]https?:/, /new\s+(?:Image|Worker|SharedWorker)\s*\(/,
];

test('every shipped element source and both bundles make no requests, write no storage and parse no markup', () => {
  assert.ok(SHIPPED.length >= 10, `only ${SHIPPED.length} source files found`);
  assert.ok(SHIPPED.some(([f]) => f === 'src/watermark.js') && SHIPPED.some(([f]) => f.startsWith('src/watermark/')), 'the watermark sources are scanned');
  assert.equal(BUNDLES.length, 2, 'both dist bundles are scanned (run node tools/build.mjs first)');
  for (const [file, url] of [...SHIPPED, ...BUNDLES]) {
    let src = readFileSync(url, 'utf8');
    // The one allowed markup parse: the watermark's own constant TEMPLATE into an inert <template> element.
    if (file === 'src/watermark.js' || file === 'dist/watermark.js') {
      assert.equal(src.split('tpl.innerHTML = TEMPLATE;').length, 2, `${file}: exactly one tpl.innerHTML = TEMPLATE`);
      src = src.replace('tpl.innerHTML = TEMPLATE;', '');
    }
    for (const re of FORBIDDEN) assert.doesNotMatch(src, re, `${file} matches ${re}`);
    assert.match(src, /SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited/, `${file} has no SPDX header`);
  }
});

test('the watermark TEMPLATE it parses holds no script, no event handler, no style attribute and no URL', async () => {
  const { TEMPLATE } = await import('../src/watermark.js').catch(() => ({}));
  const text = TEMPLATE ?? /const TEMPLATE = `([\s\S]*?)`;/.exec(readFileSync(new URL('watermark.js', SRC), 'utf8'))?.[1];
  assert.ok(text && text.length > 1000, 'TEMPLATE found');
  assert.doesNotMatch(text, /<script|<iframe|<object|<embed|<link|<img|<style|\son[a-z]+\s*=|\sstyle\s*=|\s(?:src|href|action|srcset)\s*=|\$\{/i);
});
