// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssString, pageMarkContent, pageMarkRule, printCss, windowPrintCss } from '../src/styles.js';

test('cssString escapes quotes, backslashes and line breaks, so a name cannot end the string early', () => {
  assert.equal(cssString('plain'), '"plain"');
  assert.equal(cssString('a"b'), '"a\\"b"');
  assert.equal(cssString('a\\b'), '"a\\\\b"');
  assert.equal(cssString('a\nb'), '"a\\A b"');
  assert.equal(cssString('a\r\nb'), '"a\\A b"');
  const hostile = '"; } body { display: none } /*';
  const css = pageMarkRule(hostile);
  // One @page rule, whose content value is a single string; the closing quote is the last one before the semicolon.
  assert.equal(css.match(/@page/g).length, 1);
  assert.match(css, /content: "\\"; } body \{ display: none \} \/\*";/);
});

test('the page mark content: counters for {page} and {pages}, a write-on line for {line}, the rest as strings', () => {
  assert.equal(pageMarkContent('Page {page} of {pages}'), '"Page " counter(page) " of " counter(pages)');
  assert.equal(pageMarkContent('Sheet no. {line}'), '"Sheet no. " "________"');
});

test('both print stylesheets carry the page mark rule, and neither does without a mark', () => {
  for (const css of [printCss('Page {page} of {pages}'), windowPrintCss('Page {page} of {pages}')]) {
    assert.match(css, /@page \{ @bottom-center \{ content: "Page " counter\(page\) " of " counter\(pages\);/);
  }
  for (const css of [printCss(), windowPrintCss(), printCss(null), windowPrintCss('')]) assert.doesNotMatch(css, /@bottom-center/);
  assert.match(windowPrintCss('Sheet no. {line}'), /@bottom-center \{ content: "Sheet no\. " "________";/);
});

/** WCAG contrast of a #rgb or #rrggbb colour on white. */
function contrastOnWhite(hex) {
  const h = hex.length === 4 ? [...hex.slice(1)].map(c => c + c).join('') : hex.slice(1);
  const lin = [0, 2, 4].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 1.05 / (0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2] + 0.05);
}

test('the page mark is printed in a colour that contrasts with the page (4.5:1 or better), and not smaller than 8pt', () => {
  const rule = pageMarkRule('Page {page} of {pages}');
  const colour = /color: (#[0-9a-f]{3,6});/i.exec(rule)?.[1];
  assert.ok(colour, 'the rule names a colour');
  assert.ok(contrastOnWhite(colour) >= 4.5, `${colour} is ${contrastOnWhite(colour).toFixed(2)}:1`);
  assert.ok(contrastOnWhite('#fff') < 4.5, 'the measure rejects white on white');
  assert.ok(Number(/font-size: ([\d.]+)pt/.exec(rule)?.[1]) >= 8);
});
