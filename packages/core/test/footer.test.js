// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseMeta, parseBody, render, footer, pageLine, MetaError } from '../src/index.js';

const DIR = fileURLToPath(new URL('../../../templates/cnb-consent-notice/', import.meta.url));
const cnbMeta = () => ({ ...parseMeta(readFileSync(DIR + 'meta.yaml', 'utf8')) });
const cnbBody = () => parseBody(readFileSync(DIR + 'body.en.md', 'utf8'));

const printMeta = (over = {}) => ({
  id: 'BOLDAY-T02P-V1', code: 't02p', version: 1, slug: 'counter-poster', name: 'Counter Poster',
  status: 'draft', regime: 'dpdp-2023', regimeFrom: null, reviewedOn: null, languages: ['en'], orientation: 'portrait',
  fields: [{ key: 'business.name', label: 'Business name', kind: 'text', max: 49, required: true }],
  ...over,
});

test('builder footer, draft: the exact documented shape', () => {
  assert.deepEqual(footer(cnbMeta()), {
    attribution: {
      text: 'Prepared with the consent notice builder at',
      link: { text: 'bolday.in/tools/consent-notice-builder', href: 'https://bolday.in/tools/consent-notice-builder' },
      tagline: 'Share boldly.',
      wordmark: true,
    },
    formLine: 'Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.',
    pageLine: 'Form BOLDAY-CNB-V4 (draft, under legal review)',
    codeLine: null,
    usage: null,
    pageMark: null,
    status: 'draft',
    id: 'BOLDAY-CNB-V4',
    reviewedOn: null,
  });
});

test('the builder link does not follow the slug', () => {
  const m = { ...cnbMeta(), slug: 'something-else' };
  assert.equal(footer(m).attribution.link.href, 'https://bolday.in/tools/consent-notice-builder');
});

test('print template footer links to its slug', () => {
  const f = footer(printMeta());
  assert.equal(f.attribution.text, "Prepared with Bolday's free templates at");
  assert.deepEqual(f.attribution.link, { text: 'bolday.in/tools/counter-poster', href: 'https://bolday.in/tools/counter-poster' });
  assert.equal(f.formLine, 'Form BOLDAY-T02P-V1 (draft, under legal review)');
});

test('draft line present for draft; reviewed date for counsel-reviewed; community line', () => {
  assert.match(footer(printMeta()).formLine, /\(draft, under legal review\)/);
  const reviewed = footer(printMeta({ status: 'counsel-reviewed', reviewedOn: '2026-12-03' }));
  assert.equal(reviewed.formLine, 'Form BOLDAY-T02P-V1 (reviewed 3 December 2026)');
  assert.doesNotMatch(reviewed.formLine, /draft/);
  assert.equal(reviewed.reviewedOn, '2026-12-03');
  const community = footer(printMeta({ status: 'community', reviewedOn: '2027-01-15' }));
  assert.match(community.formLine, /\(community translation, not reviewed\)/);
});

test('attribution:false removes exactly the attribution and nothing else', () => {
  for (const meta of [cnbMeta(), printMeta(), printMeta({ status: 'counsel-reviewed', reviewedOn: '2026-12-03' })]) {
    const on = footer(meta);
    for (const off of [false, 'off']) {
      const f = footer(meta, { attribution: off });
      assert.equal(f.attribution, null);
      assert.deepEqual({ ...f, attribution: on.attribution }, on, 'every other key is identical');
    }
    assert.deepEqual(footer(meta, { attribution: true }), on);
    assert.deepEqual(footer(meta, { attribution: 'on' }), on);
  }
});

test('attribution:false on a rendered model changes only footer.attribution', () => {
  const tpl = { meta: cnbMeta(), body: { en: cnbBody() } };
  const now = new Date('2026-12-03T10:00:00Z');
  const on = render(tpl, { 'business.name': 'X' }, { now });
  const off = render(tpl, { 'business.name': 'X' }, { now, attribution: false });
  assert.equal(off.footer.attribution, null);
  assert.notEqual(on.footer.attribution, null);
  assert.deepEqual({ ...off, footer: { ...off.footer, attribution: on.footer.attribution } }, on);
});

test('footer refuses a meta it cannot vouch for', () => {
  assert.throws(() => footer({ ...cnbMeta(), status: 'final' }), MetaError);
  assert.throws(() => footer({ ...cnbMeta(), id: '' }), MetaError);
  assert.throws(() => footer({ ...cnbMeta(), status: 'counsel-reviewed' }), MetaError, 'reviewed without a date');
  assert.throws(() => footer({ ...cnbMeta(), reviewedOn: '2026-12-03' }), MetaError, 'draft with a review date');
});

test('render() never returns a model without footer.formLine (attempts to break it)', () => {
  const body = { en: cnbBody() };
  const attempts = [
    [{ meta: cnbMeta(), body }, {}, { attribution: false }],
    [{ meta: cnbMeta(), body }, {}, { attribution: 'off', footer: null, formLine: null }],
    [{ meta: cnbMeta(), body }, { footer: null, formLine: '' }, {}],
    [{ meta: { ...cnbMeta(), id: undefined }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), id: '' }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), status: undefined }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), status: 'none' }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), status: 'counsel-reviewed', reviewedOn: null }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), reviewedOn: '2026-01-01' }, body }, {}, {}],
    [{ meta: { ...cnbMeta(), extra: 'formLine' }, body }, {}, {}],
    [{ meta: null, body }, {}, {}],
    [{ meta: cnbMeta(), body: { en: parseBody('Form line? None.') } }, {}, { attribution: false }],
    [{ meta: cnbMeta(), body: { en: { type: 'body', blocks: [{ type: 'footer' }] } } }, {}, {}],
    [{ meta: cnbMeta(), body }, {}, { lang: 'xx' }],
  ];
  // a meta whose id changes every time it is read: checkMeta reads once and checks that copy
  let reads = 0;
  const shifty = cnbMeta();
  Object.defineProperty(shifty, 'id', { enumerable: true, get: () => (reads++ === 0 ? 'BOLDAY-CNB-V4' : '') });
  attempts.push([{ meta: shifty, body }, {}, {}]);

  for (const [tpl, values, opts] of attempts) {
    let model;
    try { model = render(tpl, values, opts); } catch { continue; }
    assert.equal(typeof model.footer.formLine, 'string');
    assert.match(model.footer.formLine, /^Form BOLDAY-CNB-V4 \(draft, under legal review\) · This template is not legal advice\.$/);
    assert.ok(Object.isFrozen(model.footer));
  }
});

test('a draft template always renders the draft line', () => {
  const model = render({ meta: printMeta(), body: { en: parseBody('# Counter Poster\n\n{{business.name}}') } }, {}, { attribution: false });
  assert.match(model.footer.formLine, /draft, under legal review/);
});

test('the page line is the form ID and its state, for the builder and for print templates alike', () => {
  assert.equal(footer(cnbMeta()).pageLine, 'Form BOLDAY-CNB-V4 (draft, under legal review)');
  assert.equal(footer(printMeta()).pageLine, 'Form BOLDAY-T02P-V1 (draft, under legal review)');
  assert.equal(pageLine(printMeta()), footer(printMeta()).pageLine);
  assert.equal(footer(printMeta({ status: 'counsel-reviewed', reviewedOn: '2026-12-03' })).pageLine, 'Form BOLDAY-T02P-V1 (reviewed 3 December 2026)');
  assert.equal(footer(printMeta({ status: 'community', reviewedOn: '2027-01-15' })).pageLine, 'Form BOLDAY-T02P-V1 (community translation, not reviewed)');
});

test('the page line does not say "not legal advice", so that sentence still prints once on a form', () => {
  assert.doesNotMatch(footer(cnbMeta()).pageLine, /legal advice/i);
  assert.doesNotMatch(footer(printMeta()).pageLine, /legal advice/i);
});

test('the page line does not depend on attribution: it is there with attribution off', () => {
  for (const off of [false, 'off']) {
    assert.equal(footer(printMeta(), { attribution: off }).pageLine, footer(printMeta()).pageLine);
    assert.equal(footer(cnbMeta(), { attribution: off }).pageLine, footer(cnbMeta()).pageLine);
  }
});

test('render() carries the page line in the footer of the model', () => {
  const model = render({ meta: printMeta(), body: { en: parseBody('# Counter Poster\n\n{{business.name}}') } }, {});
  assert.equal(model.footer.pageLine, 'Form BOLDAY-T02P-V1 (draft, under legal review)');
});

test('render() carries the orientation of the template in the model', () => {
  const body = { en: parseBody('# Register\n\n{{business.name}}') };
  assert.equal(render({ meta: printMeta(), body }, {}).orientation, 'portrait');
  assert.equal(render({ meta: printMeta({ orientation: 'landscape' }), body }, {}).orientation, 'landscape');
});
