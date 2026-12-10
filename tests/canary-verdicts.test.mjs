// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// The register's reading of a canary must not turn a missed plant into an n/a. node --test tests/canary-verdicts.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canaryVerdicts } from './canary-verdicts.mjs';

const A = /^rule holds/;
const B = /^colour contrasts/;
const row = (engine, check, ok, na = false, detail = '') => ({ engine, check, ok, na, detail });

test('a plant that fails its checks is caught', () => {
  const v = canaryVerdicts(['chromium'], [row('chromium', 'rule holds x', false), row('chromium', 'colour contrasts x', false)], [A, B]);
  assert.deepEqual(v, [{ engine: 'chromium', v: 'caught' }]);
});

test('checks that report n/a on an engine make the canary n/a there, with the reason', () => {
  const v = canaryVerdicts(['chromium', 'firefox'], [
    row('chromium', 'rule holds x', false), row('chromium', 'colour contrasts x', false),
    row('firefox', 'rule holds x', true, true, 'firefox drops the margin box'), row('firefox', 'colour contrasts x', true, true, 'firefox drops the margin box'),
  ], [A, B]);
  assert.equal(v[0].v, 'caught');
  assert.deepEqual(v[1], { engine: 'firefox', v: 'n/a', why: 'firefox drops the margin box' });
});

test('a plant whose check PASSES is uncaught, never n/a', () => {
  const v = canaryVerdicts(['firefox'], [row('firefox', 'rule holds x', true), row('firefox', 'colour contrasts x', true)], [A, B]);
  assert.equal(v[0].v, 'uncaught');
});

test('a mix of n/a and pass is uncaught', () => {
  const v = canaryVerdicts(['firefox'], [row('firefox', 'rule holds x', true, true, 'why'), row('firefox', 'colour contrasts x', true)], [A, B]);
  assert.equal(v[0].v, 'uncaught');
});

test('a canary check that did not run on an engine is uncaught', () => {
  assert.equal(canaryVerdicts(['webkit'], [], [A])[0].v, 'uncaught');
  assert.equal(canaryVerdicts(['webkit'], [row('chromium', 'rule holds x', false)], [A])[0].v, 'uncaught');
});

test('one failing check is not enough when the plant must fail two', () => {
  const v = canaryVerdicts(['chromium'], [row('chromium', 'rule holds x', false), row('chromium', 'colour contrasts x', true)], [A, B]);
  assert.equal(v[0].v, 'uncaught');
});

test('with two canary checks, a failure on one and n/a on the other is caught (an engine that cannot print to a PDF)', () => {
  const v = canaryVerdicts(['webkit'], [row('webkit', 'rule holds x', false), row('webkit', 'colour contrasts x', true, true, 'no PDF here')], [A, B]);
  assert.deepEqual(v, [{ engine: 'webkit', v: 'caught' }]);
});

test('a failure on one canary check does not cover a passing one', () => {
  const v = canaryVerdicts(['webkit'], [row('webkit', 'rule holds x', false), row('webkit', 'colour contrasts x', true)], [A, B]);
  assert.equal(v[0].v, 'uncaught');
});
