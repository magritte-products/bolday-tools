// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// A print template printed with its page mark. The template here is a synthetic sample (not one of the forms in
// templates/): a long table, so the print runs over more than one page. The mark "Page N of M" comes from
// @bolday/tools-core footer() and prints from an @page margin box with CSS counters: no script runs while it prints.
// counter(pages) exists only in @page margin boxes, so a browser without margin-box support prints no mark; the form's
// name is in the code line, which prints in the page's flow. Opened with ?mark=sheet the sample is a "sheet" form, whose
// mark is "Sheet no." and a line to number it by hand.
import { parseMeta, parseBody, render } from '../../packages/core/src/index.js';
import { buildNotice, printNotice } from '../../packages/elements/dist/consent-notice-builder.js';

const SHEET = new URLSearchParams(globalThis.location?.search).get('mark') === 'sheet';

const META = `id: BOLDAY-SMP-V1
code: smp
version: 1
slug: sample-register
name: Sample Register
status: draft
regime: dpdp-2023
regimeFrom: 2027-05-13
reviewedOn: null
languages:
  - en
orientation: portrait${SHEET ? '\nfooterMark: sheet' : ''}
fields:
  - key: note
    label: Note
    kind: text
    max: 40
    required: false
`;

const rows = Array.from({ length: 70 }, (_, i) => `| Row ${i + 1} | Sample entry ${i + 1} | |`).join('\n');
const BODY = `Template S1 · Sample

# Sample Register

A long table, so that the print runs over more than one page. {{note}}

| Row | Entry | Notes |
| --- | --- | --- |
${rows}
`;

const template = { meta: parseMeta(META), body: { en: parseBody(BODY) } };
const model = render(template, {}, { lang: 'en', attribution: 'on' });
const notice = buildNotice(document, model);
document.getElementById('sheet').append(notice);

document.getElementById('print').addEventListener('click', () => {
  printNotice(notice);
});

// Read by the test register (tests/page-mark.mjs).
window.__example = { notice, print: () => printNotice(notice) };
