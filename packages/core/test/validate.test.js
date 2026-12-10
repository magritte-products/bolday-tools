// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkMeta, parseMeta, validate, isPhone, isEmail, formatPhone, t, hasMessage } from '../src/index.js';

const CNB = fileURLToPath(new URL('../../../templates/cnb-consent-notice/meta.yaml', import.meta.url));

const meta = checkMeta({
  id: 'BOLDAY-T99-V1', code: 't99', version: 1, slug: 'test-form', name: 'Test Form', status: 'draft', regime: 'spdi-2011',
  regimeFrom: null, reviewedOn: null, languages: ['en'], orientation: 'portrait',
  fields: [
    { key: 'name', label: 'Name', kind: 'text', max: 5, required: true },
    { key: 'email', label: 'Email', kind: 'email', required: false },
    { key: 'phone', label: 'Phone', kind: 'phone', required: false },
    { key: 'contact', label: 'Contact', kind: 'contact', required: false },
    { key: 'when', label: 'When', kind: 'date', required: false },
    { key: 'days', label: 'Days', kind: 'days', maxDays: 90, required: false },
    { key: 'pick', label: 'Pick', kind: 'choice', required: false, options: [{ value: 'a', label: 'A' }] },
    { key: 'agree', label: 'Agree', kind: 'tick', required: true },
    { key: 'first', label: 'First name', kind: 'text', max: 20, required: false, pair: 'last' },
    { key: 'last', label: 'Last name', kind: 'text', max: 20, required: false, pair: 'first' },
    { key: 'rows', label: 'Rows', kind: 'list', required: true, max: 2, fields: [
      { key: 'doc', label: 'Document', kind: 'text', max: 10, required: true },
      { key: 'note', label: 'Note', kind: 'text', max: 10, required: false },
    ] },
  ],
});

const OK = { name: 'Ann', agree: true, rows: [{ doc: 'PAN' }] };
const rules = faults => faults.map(f => `${f.key}:${f.rule}`);

test('a valid set of values has no faults', () => {
  assert.deepEqual(validate(meta, OK), []);
  assert.deepEqual(validate(meta, { ...OK, email: 'a@b.in', phone: '+91 98765 43210', contact: '022-2345 6789', when: '2028-02-29', days: '30', pick: 'a', first: 'A', last: 'B' }), []);
});

test('required, tick and required list', () => {
  assert.deepEqual(rules(validate(meta, {})), ['name:required', 'agree:tickRequired', 'rows:requiredRows']);
  assert.deepEqual(rules(validate(meta, { ...OK, name: '   ' })), ['name:required']);
  assert.deepEqual(rules(validate(meta, { ...OK, agree: false })), ['agree:tickRequired']);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [] })), ['rows:requiredRows']);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [{ doc: '', note: '' }] })), ['rows:requiredRows'], 'a blank row is ignored');
});

test('per kind', () => {
  const one = (k, v) => rules(validate(meta, { ...OK, [k]: v }));
  assert.deepEqual(one('name', 'toolong'), ['name:max']);
  assert.deepEqual(one('name', 42), ['name:type']);
  assert.deepEqual(one('email', 'not-an-email'), ['email:email']);
  assert.deepEqual(one('phone', '12345'), ['phone:phone']);
  assert.deepEqual(one('phone', '+1 555 123 4567'), ['phone:phone']);
  assert.deepEqual(one('contact', 'nobody'), ['contact:contact']);
  assert.deepEqual(one('when', '2027-02-29'), ['when:date']);
  assert.deepEqual(one('days', '0'), ['days:days']);
  assert.deepEqual(one('days', '91'), ['days:days']);
  assert.deepEqual(one('days', 90), []);
  assert.deepEqual(one('pick', 'b'), ['pick:choice']);
  assert.deepEqual(one('agree', 'yes'), ['agree:tick']);
});

test('pair: both or neither', () => {
  assert.deepEqual(rules(validate(meta, { ...OK, first: 'A' })), ['last:pair']);
  assert.deepEqual(rules(validate(meta, { ...OK, last: 'B' })), ['first:pair']);
  assert.match(validate(meta, { ...OK, first: 'A' })[0].message, /Fill in both Last name and First name, or neither/);
});

test('list rows: per-row faults, row count, wrong shape', () => {
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [{ doc: 'PAN' }, { note: 'a note' }] })), ['rows.1.doc:required']);
  assert.match(validate(meta, { ...OK, rows: [{ doc: 'PAN' }, { note: 'x' }] })[0].message, /Document \(row 2\) is required/);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [{ doc: 'a' }, { doc: 'b' }, { doc: 'c' }] })), ['rows:rows']);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: 'PAN' })), ['rows:list']);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [{ doc: 'PAN' }, 'junk'] })), ['rows.1:type']);
  assert.deepEqual(rules(validate(meta, { ...OK, rows: [{ doc: 'far too long' }] })), ['rows.0.doc:max', 'rows:requiredRows']);
});

test('never throws on odd values', () => {
  for (const v of [null, undefined, [], 'x', 42]) assert.ok(Array.isArray(validate(meta, v)));
});

test('consent notice: empty values give the required faults', () => {
  const m = parseMeta(readFileSync(CNB, 'utf8'));
  assert.deepEqual(rules(validate(m, {})), ['business.name:required', 'purpose:required', 'durationDays:required', 'officer.name:required', 'documents:requiredRows']);
  assert.deepEqual(validate(m, { 'business.name': 'X', purpose: 'Y', durationDays: '30', 'officer.name': 'Z', documents: [{ name: 'PAN', purpose: 'ID' }] }), []);
  assert.deepEqual(rules(validate(m, { 'business.name': 'X', purpose: 'Y', durationDays: '45', 'officer.name': 'Z', documents: [{ name: 'PAN', purpose: 'ID' }] })), ['durationDays:choice']);
  assert.deepEqual(rules(validate(m, { 'business.name': 'X', purpose: 'Y', durationDays: '30', 'officer.name': 'Z', documents: [{ name: 'PAN', purpose: 'ID' }], identifiers: [{ type: 'SSN', value: '1' }] })), ['identifiers.0.type:choice']);
});

test('phone and email helpers', () => {
  for (const p of ['9876543210', '+919876543210', '+91 98765 43210', '09876543210', '(022) 2345-6789']) assert.ok(isPhone(p), p);
  for (const p of ['987654321', '0987654321', '+1 9876543210', '98765432100', '']) assert.ok(!isPhone(p), p);
  assert.equal(formatPhone('09876543210'), '+91 98765 43210');
  assert.equal(formatPhone(' not a phone '), 'not a phone');
  assert.ok(isEmail('a.b+c@example.co.in'));
  assert.ok(!isEmail('a@b'));
});

test('i18n: t() fills placeholders and throws on anything missing', () => {
  assert.equal(t('en', 'signature.date'), 'Signature & date');
  assert.equal(t('en', 'validation.max', { label: 'Name', max: 5 }), 'Name can be at most 5 characters.');
  assert.throws(() => t('en', 'no.such.key'), /no message "no.such.key"/);
  assert.throws(() => t('xx', 'signature.date'), /no dictionary/);
  assert.throws(() => t('en', 'validation.max', { label: 'Name' }), /needs a value for \{max\}/);
  assert.throws(() => t('en', 'toString'), /no message/);
  assert.ok(hasMessage('en', 'footer.tagline'));
  assert.ok(!hasMessage('en', 'constructor'));
});

test('date fields accept years from minYear (default 2000) to 2100', () => {
  const m = checkMeta({
    id: 'BOLDAY-T98-V1', code: 't98', version: 1, slug: 'years', name: 'Years', status: 'draft', regime: 'spdi-2011',
    regimeFrom: null, reviewedOn: null, languages: ['en'], orientation: 'portrait',
    fields: [
      { key: 'when', label: 'When', kind: 'date', required: false },
      { key: 'born', label: 'Born', kind: 'date', minYear: 1900, required: false },
      { key: 'note', label: 'Note', kind: 'text', max: 9, long: true, required: false },
    ],
  });
  assert.equal(m.fields[0].minYear, 2000);
  assert.equal(m.fields[1].minYear, 1900);
  assert.equal(m.fields[2].long, true);
  const rules = (v) => validate(m, v).map((f) => `${f.key}:${f.rule}`);
  assert.deepEqual(rules({ when: '2026-12-03', born: '1950-01-01' }), []);
  assert.deepEqual(rules({ when: '1066-01-01' }), ['when:dateRange']);
  assert.deepEqual(rules({ when: '9999-12-31' }), ['when:dateRange']);
  assert.deepEqual(rules({ born: '1899-12-31' }), ['born:dateRange']);
  assert.throws(() => checkMeta({ ...m, fields: [{ key: 'x', label: 'X', kind: 'text', max: 3, minYear: 1900, required: false }] }), /minYear is only for date fields/);
  assert.throws(() => checkMeta({ ...m, fields: [{ key: 'x', label: 'X', kind: 'date', long: true, required: false }] }), /long is only for text fields/);
});
