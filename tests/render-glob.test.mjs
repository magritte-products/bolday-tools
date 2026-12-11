// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// The glob match of tools/render-readme-images.mjs: only '*' is special. node --test tests/render-glob.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globMatch } from '../tools/render-readme-images.mjs';

test('a pattern with "+", "(" and a backslash matches only itself', () => {
  for (const p of ['a+b.js', 'a(b).js', 'a\\b.js']) {
    assert.ok(globMatch(p, p));
    assert.ok(!globMatch(p, 'x' + p), `${p} must not match inside a longer name`);
  }
  assert.ok(!globMatch('a+b.js', 'aab.js'));
  assert.ok(!globMatch('a(b).js', 'ab.js'));
  assert.ok(!globMatch('a\\b.js', 'ab.js'));
  assert.ok(!globMatch('a.js', 'ajs'));
});

test('a pattern with "*" and those characters matches its own shape only', () => {
  assert.ok(globMatch('a+(*).js', 'a+(x).js'));
  assert.ok(!globMatch('a+(*).js', 'aa(x).js'));
  assert.ok(globMatch('*.js', 'core.js'));
  assert.ok(!globMatch('*.js', 'core.json'));
  assert.ok(globMatch('a*b', 'ab'));
});

test('"*" does not match across a "/"', () => {
  assert.ok(!globMatch('a*b', 'a/b'));
  assert.ok(!globMatch('a*b', 'a/x/b'));
  assert.ok(globMatch('a*b', 'axb'));
});

test('two "*" are refused', () => {
  assert.throws(() => globMatch('a*b*c', 'abc'), /one '\*' only/);
});
