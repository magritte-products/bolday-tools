// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseMeta, checkMeta, parseBody, render, footer, MetaError } from '../src/index.js';
import { footerLines, docToText } from '../../../tools/doc-text.mjs';

const TEMPLATES = fileURLToPath(new URL('../../../templates/', import.meta.url));

const printMeta = (over = {}) => ({
  id: 'BOLDAY-T02P-V1', code: 't02p', version: 1, slug: 'counter-poster', name: 'Counter Poster',
  status: 'draft', regime: 'dpdp-2023', regimeFrom: null, reviewedOn: null, languages: ['en'], orientation: 'portrait',
  fields: [{ key: 'business.name', label: 'Business name', kind: 'text', max: 49, required: true }],
  ...over,
});
const builderMeta = () => parseMeta(readFileSync(TEMPLATES + 'cnb-consent-notice/meta.yaml', 'utf8'));

const SITE_SENTENCE = 'General template, not legal advice. Check it suits your business before use.';

test('a print template footer carries the usage sentence in the site\'s words', () => {
  const f = footer(printMeta());
  assert.equal(f.usage, SITE_SENTENCE);
  assert.equal(f.formLine, 'Form BOLDAY-T02P-V1 (draft, under legal review)');
  assert.equal(f.codeLine, 'BOLDAY-T02P-V1 · Counter Poster');
});

test('the code line of a print template is the site\'s: ID, then the form\'s footerName, else its name', () => {
  assert.equal(footer(printMeta({ footerName: 'Counter Poster (A4)' })).codeLine, 'BOLDAY-T02P-V1 · Counter Poster (A4)');
});

test('page mark: kind page, only "Page {page} of {pages}", the counters left for the renderer', () => {
  assert.deepEqual(footer(printMeta()).pageMark, { kind: 'page', text: 'Page {page} of {pages}' });
  assert.deepEqual(footer(printMeta({ footerName: 'Counter Poster (A4)' })).pageMark, { kind: 'page', text: 'Page {page} of {pages}' });
});

test('page mark: footerMark sheet prints "Sheet no." with a write-on placeholder instead of Page N of M', () => {
  const f = footer(printMeta({ footerMark: 'sheet', footerName: 'Vendor Register' }));
  assert.deepEqual(f.pageMark, { kind: 'sheet', text: 'Sheet no. {line}' });
  assert.doesNotMatch(f.pageMark.text, /Page|\{page/);
});

test('page mark and usage: none for the builder notice', () => {
  const f = footer(builderMeta());
  assert.equal(f.pageMark, null);
  assert.equal(f.usage, null);
  assert.equal(f.codeLine, null);
});

test('page mark and usage do not depend on attribution', () => {
  const m = printMeta({ footerMark: 'sheet' });
  const on = footer(m);
  const off = footer(m, { attribution: false });
  assert.deepEqual(off.pageMark, on.pageMark);
  assert.equal(off.usage, on.usage);
  assert.equal(off.codeLine, on.codeLine);
});

test('render() attaches the page mark and the usage sentence', () => {
  const model = render({ meta: printMeta({ footerName: 'Short Name' }), body: { en: parseBody('# Counter Poster\n\n{{business.name}}') } }, {});
  assert.equal(model.footer.pageMark.text, 'Page {page} of {pages}');
  assert.equal(model.footer.usage, SITE_SENTENCE);
  assert.equal(model.footer.codeLine, 'BOLDAY-T02P-V1 · Short Name');
  assert.ok(Object.isFrozen(model.footer.pageMark));
});

test('meta: footerName and footerMark are optional and checked', () => {
  const m = parseMeta(`id: BOLDAY-X1-V1
code: x1
version: 1
slug: x
name: X
status: draft
regime: dpdp-2023
regimeFrom: null
reviewedOn: null
languages:
  - en
orientation: portrait
footerName: X short
footerMark: sheet
fields:
  - key: a
    label: A
    kind: tick
    required: false
`);
  assert.equal(m.footerName, 'X short');
  assert.equal(m.footerMark, 'sheet');
});

test('meta: footerName defaults to null and footerMark to page', () => {
  const m = checkMeta(printMeta());
  assert.equal(m.footerName, null);
  assert.equal(m.footerMark, 'page');
});

test('meta: a bad footerMark, an empty footerName and braces are refused', () => {
  const bad = (over, re) => assert.throws(() => footer(printMeta(over)), (e) => e instanceof MetaError && re.test(e.message));
  bad({ footerMark: 'leaf' }, /footerMark must be one of page \| sheet/);
  bad({ footerName: '' }, /footerName must be non-empty/);
  bad({ footerName: 'Page {page}' }, /footerName must not contain/);
  bad({ name: 'Poster {pages}' }, /name must not contain/);
});

test('every print template has a page mark; the sheet forms say "Sheet no."; footerName comes from meta.yaml', () => {
  let n = 0;
  const sheets = [];
  for (const dir of readdirSync(TEMPLATES).sort()) {
    const meta = parseMeta(readFileSync(TEMPLATES + dir + '/meta.yaml', 'utf8'));
    const f = footer(meta);
    n++;
    if (meta.code === 'cnb') { assert.equal(f.pageMark, null); continue; }
    assert.equal(f.codeLine, `${meta.id} · ${meta.footerName ?? meta.name}`, dir);
    assert.equal(f.pageMark.kind, meta.footerMark, dir);
    assert.equal(f.usage, SITE_SENTENCE, dir);
    if (meta.footerMark === 'sheet') sheets.push(meta.code);
  }
  assert.ok(n >= 23);
  assert.deepEqual(sheets, ['t06a', 't14', 't15a']);
});

test('plain text: usage and mark come before the tagline and form line, without page numbers', () => {
  const f = footer(printMeta({ footerName: 'Poster' }));
  assert.deepEqual(footerLines(f), [
    'BOLDAY-T02P-V1 · Poster',
    SITE_SENTENCE,
    f.attribution.tagline,
    `${f.attribution.text} ${f.attribution.link.text} · ${f.formLine}`,
  ]);
  assert.deepEqual(footerLines(footer(printMeta({ footerName: 'Poster' }), { attribution: false })), [
    'BOLDAY-T02P-V1 · Poster', SITE_SENTENCE, f.formLine,
  ]);
  const sheet = footerLines(footer(printMeta({ footerMark: 'sheet' }), { attribution: false }));
  assert.equal(sheet[2], 'Sheet no. ________');
  assert.deepEqual(footerLines(footer(builderMeta(), { attribution: false })), [footer(builderMeta()).formLine]);
  const text = docToText(render({ meta: printMeta(), body: { en: parseBody('# T\n\n{{business.name}}') } }, {}));
  assert.doesNotMatch(text, /\{page|\{line|\{pages/);
});
