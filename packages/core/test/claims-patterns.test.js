// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile, scan, readList } from '../../../tools/check-claims.mjs';

const TOOLS = fileURLToPath(new URL('../../../tools/', import.meta.url));
const claims = readList(TOOLS + 'forbidden-claims.txt');
const allowed = readList(TOOLS + 'allowed-phrases.txt');
const planted = readFileSync(TOOLS + 'fixtures/claims/patterns.md', 'utf8');

test('every claim pattern is matched, alone, by a planted line', () => {
  assert.ok(claims.length >= 20);
  const silent = claims.filter((line) => scan(planted, compile([], allowed, [line])).length === 0);
  assert.deepEqual(silent, [], 'patterns no planted line matches: delete one and this still passes otherwise');
});

test('clean sentences match none of the claim patterns', () => {
  const clean = [
    'This template is a draft under legal review.',
    'Keep a copy for your records and note who approved the change.',
    'The Data Protection Board receives the breach report.',
    'We do not share it without asking you first.',
    'The court may ask for a copy of the notice.',
    'A parent or lawful guardian signs for a child.',
    'Prevent mistakes by checking the name twice.',
    'Fraud is a reason to keep records.',
  ];
  for (const line of clean) assert.deepEqual(scan(line, compile([], allowed, claims)), [], line);
});

test('the evasions that slipped through before are caught', () => {
  for (const line of ['DPDP ready forms.', 'tamperproof.', 'Approved by the Data Protection Board.', 'RBI approved.', 'MeitY approved.',
    'Legally valid in every court.', 'Lawyer-approved.', 'Stops scammers.', 'We never share your data.']) {
    assert.ok(scan(line, compile([], allowed, claims)).length > 0, line);
  }
});
