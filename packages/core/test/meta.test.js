// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkMeta, parseMeta, defaultValues, MetaError } from '../src/meta.js';

const CNB = fileURLToPath(new URL('../../../templates/cnb-consent-notice/meta.yaml', import.meta.url));

function base() {
  return {
    id: 'BOLDAY-T02P-V1', code: 't02p', version: 1, slug: 'counter-poster', name: 'Counter Poster',
    status: 'draft', regime: 'dpdp-2023', regimeFrom: '2027-05-13', reviewedOn: null, languages: ['en'],
    orientation: 'portrait',
    fields: [
      { key: 'business.name', label: 'Business name', kind: 'text', max: 49, required: true, pair: null, person: false, options: null, default: null },
    ],
    derive: null,
    computed: [],
  };
}

function rejects(mutate, re) {
  const m = base();
  mutate(m);
  assert.throws(() => checkMeta(m), err => {
    assert.ok(err instanceof MetaError, String(err));
    assert.ok(err.problems.some(p => re.test(p)), `no problem matched ${re}: ${err.problems.join(' | ')}`);
    return true;
  });
}

test('the example meta passes and is normalised and frozen', () => {
  const m = checkMeta(base());
  assert.equal(m.id, 'BOLDAY-T02P-V1');
  assert.equal(m.fields[0].maxDays, null);
  assert.ok(Object.isFrozen(m) && Object.isFrozen(m.fields[0]));
  assert.deepEqual(checkMeta(m), m, 'checkMeta is idempotent');
});

test('the consent notice meta.yaml parses and checks', () => {
  const m = parseMeta(readFileSync(CNB, 'utf8'));
  assert.equal(m.id, 'BOLDAY-CNB-V4');
  assert.equal(m.status, 'draft');
  assert.equal(m.reviewedOn, null);
  assert.equal(m.derive, 'consent-notice');
  const ids = m.fields.find(f => f.key === 'identifiers');
  assert.equal(ids.kind, 'list');
  assert.deepEqual(ids.fields.map(f => f.key), ['type', 'value']);
  const d = defaultValues(m);
  assert.equal(d.durationDays, '30');
  assert.equal(d['officer.sameAsBusiness'], true);
  assert.deepEqual(d.documents, []);
});

test('a non-map is rejected', () => {
  assert.throws(() => checkMeta(null), MetaError);
  assert.throws(() => checkMeta([]), MetaError);
});

test('id must equal BOLDAY-<CODE>-V<version>', () => {
  rejects(m => { m.id = 'BOLDAY-T02P-V2'; }, /id must be BOLDAY-T02P-V1/);
  rejects(m => { m.id = 'bolday-t02p-v1'; }, /id must be BOLDAY-T02P-V1/);
  rejects(m => { m.version = 2; }, /id must be BOLDAY-T02P-V2/);
  rejects(m => { m.code = 'T02P'; }, /code must be lower-case/);
  rejects(m => { m.version = 0; }, /version must be a whole number/);
  rejects(m => { m.version = '1'; }, /version must be a whole number/);
});

test('enums: status, regime, orientation', () => {
  rejects(m => { m.status = 'final'; }, /status must be one of/);
  rejects(m => { m.regime = 'gdpr'; }, /regime must be one of spdi-2011 \| dpdp-2023/);
  rejects(m => { m.orientation = 'square'; }, /orientation/);
});

test('reviewedOn is null iff status is draft', () => {
  rejects(m => { m.reviewedOn = '2026-12-03'; }, /reviewedOn must be null while status is draft/);
  rejects(m => { m.status = 'counsel-reviewed'; }, /reviewedOn must be a date when status is counsel-reviewed/);
  rejects(m => { m.status = 'community'; }, /reviewedOn must be a date when status is community/);
  rejects(m => { m.status = 'counsel-reviewed'; m.reviewedOn = '2026-02-30'; }, /reviewedOn must be a date YYYY-MM-DD/);
  const ok = base(); ok.status = 'counsel-reviewed'; ok.reviewedOn = '2026-12-03';
  assert.equal(checkMeta(ok).reviewedOn, '2026-12-03');
});

test('regimeFrom, slug, name, languages', () => {
  rejects(m => { m.regimeFrom = '13 May 2027'; }, /regimeFrom/);
  rejects(m => { m.slug = 'Counter Poster'; }, /slug/);
  rejects(m => { m.name = ''; }, /name must be non-empty/);
  rejects(m => { m.languages = []; }, /languages must be a non-empty list/);
  rejects(m => { m.languages = ['hi']; }, /must include en/);
  rejects(m => { m.languages = ['en', 'en']; }, /repeated language/);
  rejects(m => { m.languages = ['en', 'Hindi']; }, /not a language tag/);
});

test('missing and unknown keys', () => {
  rejects(m => { delete m.status; }, /status is missing/);
  rejects(m => { delete m.reviewedOn; }, /reviewedOn is missing/);
  rejects(m => { m.extra = 1; }, /unknown key "extra"/);
  rejects(m => { m.fields[0].colour = 'red'; }, /unknown key "colour"/);
});

test('every problem is reported at once', () => {
  const m = base();
  m.status = 'x'; m.regime = 'y'; m.slug = 'Z Z';
  assert.throws(() => checkMeta(m), err => err.problems.length >= 3);
});

const F = extra => m => { m.fields.push(extra); };

test('field basics: key, label, kind, required, duplicate', () => {
  rejects(F({ key: 'Bad Key', label: 'x', kind: 'text', max: 1, required: true }), /key must be a dotted name/);
  rejects(F({ key: 'x', label: '', kind: 'text', max: 1, required: true }), /label must be non-empty/);
  rejects(F({ key: 'x', label: 'X', kind: 'number', required: true }), /kind must be one of/);
  rejects(F({ key: 'x', label: 'X', kind: 'email' }), /required must be true or false/);
  rejects(F({ key: 'business.name', label: 'X', kind: 'email', required: true }), /duplicate key/);
  rejects(F({ key: 'x', label: 'X', kind: 'email', required: true, person: 'yes' }), /person must be true or false/);
});

test('text needs max; max only for text and list', () => {
  rejects(F({ key: 'x', label: 'X', kind: 'text', required: true }), /a text field needs max/);
  rejects(F({ key: 'x', label: 'X', kind: 'email', max: 10, required: true }), /max is only for text and list/);
  rejects(F({ key: 'x', label: 'X', kind: 'text', max: 3, required: true, default: 'toolong' }), /default is longer than max/);
});

test('days needs maxDays', () => {
  rejects(F({ key: 'x', label: 'X', kind: 'days', required: true }), /needs maxDays/);
  rejects(F({ key: 'x', label: 'X', kind: 'text', max: 5, maxDays: 3, required: true }), /maxDays is only for days/);
  assert.ok(checkMeta({ ...base(), fields: [...base().fields, { key: 'x', label: 'X', kind: 'days', maxDays: 90, required: true }] }));
});

test('choice: options and default', () => {
  rejects(F({ key: 'x', label: 'X', kind: 'choice', required: true }), /needs options/);
  rejects(F({ key: 'x', label: 'X', kind: 'choice', required: true, options: [{ value: 7, label: '7 days' }] }), /options\[0\] must be \{value, label\}/);
  rejects(F({ key: 'x', label: 'X', kind: 'choice', required: true, options: [{ value: 'a', label: 'A' }, { value: 'a', label: 'B' }] }), /repeats value "a"/);
  rejects(F({ key: 'x', label: 'X', kind: 'choice', required: true, options: [{ value: 'a', label: 'A' }], default: 'b' }), /default "b" is not one of the options/);
  rejects(F({ key: 'x', label: 'X', kind: 'text', max: 4, required: true, options: [{ value: 'a', label: 'A' }] }), /options are only for choice/);
});

test('tick: default must be boolean', () => {
  rejects(F({ key: 'x', label: 'X', kind: 'tick', required: false, default: 'true' }), /tick default must be true or false/);
  rejects(F({ key: 'x', label: 'X', kind: 'email', required: false, default: 5 }), /default must be text/);
  rejects(F({ key: 'x', label: 'X', kind: 'date', required: false, default: '2026-13-01' }), /default must be a date/);
});

test('list: row fields, no nesting, no default', () => {
  rejects(F({ key: 'x', label: 'X', kind: 'list', required: true }), /fields: must be a non-empty list/);
  rejects(F({ key: 'x', label: 'X', kind: 'list', required: true, fields: [{ key: 'a.b', label: 'A', kind: 'text', max: 3, required: true }] }), /simple name/);
  rejects(F({ key: 'x', label: 'X', kind: 'list', required: true, fields: [{ key: 'a', label: 'A', kind: 'list', required: true, fields: [{ key: 'b', label: 'B', kind: 'tick', required: false }] }] }), /cannot hold another list/);
  rejects(F({ key: 'x', label: 'X', kind: 'list', required: true, max: 0, fields: [{ key: 'a', label: 'A', kind: 'tick', required: false }] }), /max must be a whole number of rows/);
  rejects(F({ key: 'x', label: 'X', kind: 'list', required: true, default: 'a', fields: [{ key: 'a', label: 'A', kind: 'tick', required: false }] }), /list field cannot have a default/);
  rejects(F({ key: 'x', label: 'X', kind: 'text', max: 4, required: true, fields: [] }), /fields are only for list/);
});

test('pair: must name a sibling text field that names it back', () => {
  rejects(F({ key: 'first', label: 'First', kind: 'text', max: 9, required: true, pair: 'last' }), /pair "last" is not a field here/);
  rejects(m => {
    m.fields.push({ key: 'first', label: 'First', kind: 'text', max: 9, required: true, pair: 'last' });
    m.fields.push({ key: 'last', label: 'Last', kind: 'text', max: 9, required: true, pair: null });
  }, /must name "first" as its pair too/);
  rejects(m => {
    m.fields.push({ key: 'first', label: 'First', kind: 'text', max: 9, required: true, pair: 'last' });
    m.fields.push({ key: 'last', label: 'Last', kind: 'email', required: true, pair: 'first' });
  }, /only text fields can be paired/);
  const ok = base();
  ok.fields.push({ key: 'first', label: 'First', kind: 'text', max: 9, required: true, pair: 'last' });
  ok.fields.push({ key: 'last', label: 'Last', kind: 'text', max: 9, required: true, pair: 'first' });
  assert.ok(checkMeta(ok));
});

test('derive and computed', () => {
  rejects(m => { m.computed = ['date']; }, /computed keys need a derive function/);
  rejects(m => { m.derive = 'magic'; }, /derive must be null or one of consent-notice/);
  rejects(m => { m.derive = 'consent-notice'; m.computed = ['nonsense']; }, /"nonsense" is not supplied by derive consent-notice/);
  rejects(m => { m.derive = 'consent-notice'; m.computed = ['date', 'date']; }, /"date" is repeated/);
  rejects(m => { m.derive = 'consent-notice'; m.computed = ['business.name']; }, /also a field key/);
  rejects(m => { m.computed = 'date'; }, /computed must be a list/);
  const ok = base(); ok.derive = 'consent-notice'; ok.computed = ['date', 'expiry'];
  assert.deepEqual(checkMeta(ok).computed, ['date', 'expiry']);
  const absent = base(); delete absent.derive; delete absent.computed;
  const m = checkMeta(absent);
  assert.equal(m.derive, null);
  assert.deepEqual(m.computed, []);
});

test('parseMeta reports YAML errors with a line', () => {
  assert.throws(() => parseMeta('id: x\nid: y'), /line 2: duplicate key/);
});
