// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cssString, pageMarkContent, pageMarkRule, pageSize, printCss, windowPrintCss } from '../src/styles.js';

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

test('the print rules wrap the page line in a repeating table header that takes its own room', () => {
  const css = printCss('Page {page} of {pages}');
  // Scoped to the print copy, inside the print media query, so nothing reaches the host page on screen.
  assert.match(css, /@media print \{[\s\S]*\.bcnb-print-root \.bcnb-print-table > thead \{ display: table-header-group; \}/);
  assert.match(css, /\.bcnb-print-root \.bcnb-print-table > tbody \{ display: table-row-group; \}/);
  assert.match(css, /\.bcnb-print-root \.bcnb-print-table > thead > tr > \.bcnb-page-line \{[^}]*font-size: 8pt;[^}]*color: #333;/);
  // Not a fixed-position block (it sits on the text) and not an @page margin box (Chromium only).
  assert.doesNotMatch(css.slice(css.indexOf('.bcnb-print-table')), /position:\s*fixed/);
  assert.equal(css.match(/@bottom-center/g).length, 1, 'the one margin box is still the page mark');
});

test('the print window carries the same repeating header', () => {
  const css = windowPrintCss(null);
  assert.match(css, /\.bcnb-print-table > thead \{ display: table-header-group; \}/);
  assert.match(css, /\.bcnb-print-table > thead > tr > \.bcnb-page-line \{/);
  assert.doesNotMatch(css, /position:\s*fixed/);
});

test('the page line table resets only its own cells, keeps its width, and the top margin shrinks by the line', () => {
  for (const css of [printCss('Page {page} of {pages}', true), windowPrintCss(null, true)]) {
    assert.match(css, /\.bcnb-print-table \{[^}]*table-layout: fixed/);
    assert.match(css, /\.bcnb-print-table > thead > tr > td, [^{]*\.bcnb-print-table > tbody > tr > td \{ padding: 0;/);
    // no rule that reaches a table inside the notice
    assert.doesNotMatch(css, /\.bcnb-print-table td\b/);
    assert.match(css, /margin: calc\(16mm - 6mm\) 15mm 16mm 15mm/);
  }
  for (const css of [printCss(null), windowPrintCss(null)]) assert.match(css, /margin: 16mm 15mm 16mm 15mm/);
});

test('the page size is A4 in the orientation the template asks for; anything but landscape is portrait', () => {
  assert.equal(pageSize('landscape'), 'A4 landscape');
  assert.equal(pageSize('portrait'), 'A4 portrait');
  for (const odd of [undefined, null, '', 'sideways', 'LANDSCAPE']) assert.equal(pageSize(odd), 'A4 portrait');
});

test('the print rules carry the orientation into @page, for the inline copy and for the print window', () => {
  assert.match(printCss(null, true, 'landscape'), /@page \{ size: A4 landscape; margin: calc\(16mm - 6mm\) 15mm 16mm 15mm; \}/);
  assert.match(windowPrintCss(null, true, 'landscape'), /@page \{ size: A4 landscape; /);
  assert.match(printCss(null, false), /@page \{ size: A4 portrait; margin: 16mm 15mm 16mm 15mm; \}/);
  assert.match(windowPrintCss(), /@page \{ size: A4 portrait; /);
});
