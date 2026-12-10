// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istDate, addDaysIst, formatDateEnIn, parseIsoDate, isIsoDate } from '../src/dates.js';

test('IST date either side of IST midnight (18:30 UTC)', () => {
  assert.equal(istDate(new Date('2026-12-03T18:29:59.999Z')), '2026-12-03');
  assert.equal(istDate(new Date('2026-12-03T18:30:00.000Z')), '2026-12-04');
  // a visitor in New York at 23:00 on 3 Dec is already on 4 Dec in India
  assert.equal(istDate(new Date('2026-12-03T23:00:00-05:00')), '2026-12-04');
  // a visitor in Auckland at 05:00 on 4 Dec is still on 3 Dec in India
  assert.equal(istDate(new Date('2026-12-04T05:00:00+13:00')), '2026-12-03');
});

test('the result does not depend on the process time zone', () => {
  // the helpers use only UTC arithmetic; same Date, same answer
  const d = new Date(Date.UTC(2026, 11, 3, 18, 30));
  assert.equal(istDate(d), '2026-12-04');
  assert.equal(formatDateEnIn(d), '4 December 2026');
});

test('month ends and year end', () => {
  assert.equal(addDaysIst(new Date('2026-01-31T06:00:00Z'), 1), '2026-02-01');
  assert.equal(addDaysIst(new Date('2026-04-30T06:00:00Z'), 1), '2026-05-01');
  assert.equal(addDaysIst(new Date('2026-12-31T06:00:00Z'), 1), '2027-01-01');
  assert.equal(addDaysIst(new Date('2026-12-03T06:00:00Z'), 30), '2027-01-02');
  assert.equal(addDaysIst(new Date('2026-12-03T06:00:00Z'), 90), '2027-03-03');
  // either side of IST midnight at the end of January
  assert.equal(addDaysIst(new Date('2026-01-31T18:30:00Z'), 0), '2026-02-01');
  assert.equal(addDaysIst(new Date('2026-01-31T18:29:00Z'), 0), '2026-01-31');
  assert.equal(addDaysIst(new Date('2026-03-01T06:00:00Z'), -1), '2026-02-28');
});

test('29 February 2028', () => {
  assert.equal(addDaysIst(new Date('2028-02-28T06:00:00Z'), 1), '2028-02-29');
  assert.equal(addDaysIst(new Date('2028-02-28T18:30:00Z'), 0), '2028-02-29');
  assert.equal(addDaysIst(new Date('2028-02-29T06:00:00Z'), 1), '2028-03-01');
  assert.equal(addDaysIst(new Date('2028-01-30T06:00:00Z'), 30), '2028-02-29');
  assert.equal(formatDateEnIn('2028-02-29'), '29 February 2028');
  assert.ok(isIsoDate('2028-02-29'));
  assert.ok(!isIsoDate('2027-02-29'));
  assert.ok(!isIsoDate('2100-02-29'));
  assert.ok(isIsoDate('2000-02-29'));
});

test('formatDateEnIn', () => {
  assert.equal(formatDateEnIn('2026-12-03'), '3 December 2026');
  assert.equal(formatDateEnIn('2027-01-01'), '1 January 2027');
  assert.equal(formatDateEnIn(new Date('2026-12-03T10:00:00Z')), '3 December 2026');
  assert.throws(() => formatDateEnIn('3/12/2026'), TypeError);
  assert.throws(() => formatDateEnIn('2026-02-30'), TypeError);
});

test('parseIsoDate', () => {
  assert.deepEqual(parseIsoDate('2026-12-03'), { year: 2026, month: 12, day: 3 });
  for (const bad of ['2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', '', null, 20261203]) assert.equal(parseIsoDate(bad), null);
});

test('no clock is read: a Date is required', () => {
  assert.throws(() => istDate(), TypeError);
  assert.throws(() => addDaysIst(undefined, 1), TypeError);
  assert.throws(() => istDate(new Date('nope')), TypeError);
  assert.throws(() => istDate(Date.now()), TypeError);
  assert.throws(() => addDaysIst(new Date(), 1.5), TypeError);
});
