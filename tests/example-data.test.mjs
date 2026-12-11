// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Each rule of tools/check-example-data.mjs on its own. The numbers are made here, with the check's own Verhoeff digit, so no
// real-looking identity number is written in this repository. node --test tests/example-data.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findings, verhoeffDigit, verhoeffValid } from '../tools/check-example-data.mjs';

const withDigit = (prefix) => prefix + verhoeffDigit(prefix);
const aadhaarShaped = withDigit('23456789012');
const hits = (text) => findings(text).length;

test('Verhoeff: the textbook example, and a wrong last digit', () => {
  assert.equal(verhoeffValid('2363'), true);
  assert.equal(verhoeffValid('2364'), false);
  assert.equal(verhoeffDigit('236'), 3);
});

test('a 12-digit number with a right check digit is found, compact', () => {
  assert.equal(hits(`id ${aadhaarShaped}`), 1);
});

test('and spaced in fours, and hyphenated', () => {
  assert.equal(hits(aadhaarShaped.replace(/(\d{4})(?=\d)/g, '$1 ')), 1);
  assert.equal(hits(aadhaarShaped.replace(/(\d{4})(?=\d)/g, '$1-')), 1);
});

test('a 12-digit number with a wrong check digit is not an identity-number lookalike', () => {
  const wrong = aadhaarShaped.slice(0, 11) + ((Number(aadhaarShaped[11]) + 1) % 10);
  assert.equal(verhoeffValid(wrong), false);
  assert.equal(hits(`id ${wrong}`), 0);
});

test('a 10-digit number is read with +91 in front of it, as a printed phone number is', () => {
  // A 10-digit number that is a valid 12-digit number once 91 is put in front of it.
  const nine = '555010099';
  const phone = nine + verhoeffDigit(`91${nine}`);
  assert.equal(phone.length, 10);
  assert.equal(verhoeffValid(`91${phone}`), true);
  assert.equal(hits(`phone ${phone}`), 1);
  // The 555-style numbers of the fixture are not.
  assert.equal(hits('phone 5550100100 and 5550100101'), 0);
});

test('a run that holds a longer number is read in windows of 12 digits', () => {
  assert.equal(hits(`ref 7${aadhaarShaped}`), 1);
});

test('a PAN-shaped value is found, whatever its fourth letter, and not inside longer words or numbers', () => {
  const pan = ['ABCDE', '1234', 'F'].join('');
  const odd = ['ZZZZZ', '0000', 'Z'].join('');
  assert.equal(hits(`tax ${pan}`), 1);
  assert.equal(hits(`tax ${odd}`), 1);
  assert.equal(hits(`tax X${pan}`), 0);
  assert.equal(hits(`tax ${pan}9`), 0);
  assert.equal(hits(pan.toLowerCase()), 1);
  assert.equal(hits('ABCDE 1234 F'), 1);
  assert.equal(hits('ABCDE-1234-F'), 1);
});

test('a GSTIN-shaped value is found', () => {
  const gstin = ['27', 'ABCDE', '1234', 'F', '1', 'Z', '5'].join('');
  assert.ok(findings(`gst ${gstin}`).some((h) => h.includes('GSTIN')));
});

test('the text of the README images passes: 555-style phone numbers, example.com, a card that says SAMPLE', () => {
  const text = 'Phone +91 55501 00100, privacy@example.com, Customer 0001, Card SAMPLE-0001, 12 Example Lane, 000001.';
  assert.equal(hits(text), 0);
});

test('other separators and scripts: no-break space, dot, slash, dashes, middle dot, a line break, and Devanagari or Arabic-Indic digits', () => {
  const group = (sep) => aadhaarShaped.replace(/(\d{4})(?=\d)/g, `$1${sep}`);
  for (const sep of ['\u00a0', '.', '/', '\u2013', '\u2014', ' - ', '\u00b7', '\n', '  ']) assert.equal(hits(group(sep)), 1, JSON.stringify(sep));
  for (const zero of [0x966, 0x660, 0x6f0, 0xff10]) assert.equal(hits([...aadhaarShaped].map((c) => String.fromCodePoint(zero + Number(c))).join('')), 1, `zero at ${zero.toString(16)}`);
});

test('a blank line ends a number, and ordinary prose is not read as one', () => {
  assert.equal(hits(aadhaarShaped.slice(0, 6) + '\n\n' + aadhaarShaped.slice(6)), 0);
  assert.equal(hits('Printed on 1 Dec 2026, 30 days, s.11-14, version 4.1.2'), 0);
});
