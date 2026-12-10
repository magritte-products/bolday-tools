// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consentNotice, AADHAAR } from '../src/consent-notice.js';

const { derive } = consentNotice;
const flag = name => derive({ documents: [{ name, purpose: 'x' }] }).aadhaar;

test('aadhaar flag', () => {
  for (const yes of ['Aadhaar card', 'aadhar', 'AADHAAR (masked)', 'masked Aadhar copy']) assert.equal(flag(yes), true, yes);
  for (const no of ['PAN card', 'Passport', '', 'adhaar']) assert.equal(flag(no), false, no);
  assert.equal(derive({ documents: [{ name: 'PAN card' }, { name: 'aadhar' }] }).aadhaar, true, 'any row');
  assert.equal(derive({}).aadhaar, false);
  assert.ok(AADHAAR.test('AADHAR'));
});

test('date and expiry follow opts.now in IST', () => {
  const late = new Date('2026-12-03T18:45:00Z'); // 00:15 on 4 Dec in India
  const v = derive({ durationDays: '30' }, { now: late });
  assert.equal(v.date, '4 December 2026');
  assert.equal(v.expiry, '3 January 2027');
  const early = new Date('2026-12-03T18:15:00Z'); // 23:45 on 3 Dec in India
  assert.equal(derive({ durationDays: '7' }, { now: early }).date, '3 December 2026');
  assert.equal(derive({ durationDays: '7' }, { now: early }).expiry, '10 December 2026');
  assert.equal(derive({ durationDays: 14 }, { now: new Date('2028-02-15T06:00:00Z') }).expiry, '29 February 2028');
});

test('without now or a duration, date and expiry are null', () => {
  assert.equal(derive({ durationDays: '30' }).date, null);
  assert.equal(derive({ durationDays: '30' }).expiry, null);
  assert.equal(derive({}, { now: new Date('2026-12-03T06:00:00Z') }).expiry, null);
  assert.equal(derive({ durationDays: 'soon' }, { now: new Date('2026-12-03T06:00:00Z') }).expiry, null);
  assert.throws(() => derive({}, { now: 'today' }), TypeError);
});

test('contact and address lines', () => {
  const v = derive({
    'business.email': ' a@b.in ', 'business.phone': '+91 98765-43210',
    'business.address1': '1 Road', 'business.address2': ' ', 'business.city': 'Pune', 'business.state': 'Maharashtra', 'business.pin': '411001',
    'customer.phone': '9876500000',
  });
  assert.equal(v['business.contactLine'], 'a@b.in · +91 98765 43210');
  assert.equal(v['business.addressLine'], '1 Road, Pune, Maharashtra, 411001');
  assert.equal(v['customer.contactLine'], '+91 98765 00000');
  const empty = derive({});
  for (const k of ['business.contactLine', 'business.addressLine', 'officer.contactLine', 'officer.addressLine', 'customer.contactLine']) assert.equal(empty[k], null, k);
});

test('officer falls back to business only when sameAsBusiness', () => {
  const base = { 'business.email': 'b@b.in', 'business.city': 'Pune', 'officer.email': 'o@o.in', 'officer.address1': 'Officer St' };
  const same = derive({ ...base, 'officer.sameAsBusiness': true });
  assert.equal(same['officer.contactLine'], 'b@b.in');
  assert.equal(same['officer.addressLine'], 'Pune');
  const own = derive({ ...base, 'officer.sameAsBusiness': false });
  assert.equal(own['officer.contactLine'], 'o@o.in');
  assert.equal(own['officer.addressLine'], 'Officer St');
});

test('identifier rows: empty values dropped, type by label when meta is given', () => {
  const meta = { fields: [{ key: 'identifiers', fields: [{ key: 'type', options: [{ value: 'UDYAM', label: 'Udyam' }] }] }] };
  const v = derive({ identifiers: [{ type: 'UDYAM', value: ' U-1 ' }, { type: 'PAN', value: '' }, null, { type: '', value: 'X' }] }, { meta });
  assert.deepEqual(v.identifiers, [{ type: 'Udyam', value: 'U-1' }, { type: null, value: 'X' }]);
});

test('derive does not change its input and supplies every computed key', () => {
  const input = Object.freeze({ 'business.name': 'X', identifiers: Object.freeze([]) });
  const v = derive(input, { now: new Date('2026-12-03T06:00:00Z') });
  assert.notEqual(v, input);
  for (const k of consentNotice.computed) assert.ok(Object.prototype.hasOwnProperty.call(v, k), k);
});
