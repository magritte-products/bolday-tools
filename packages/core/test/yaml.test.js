// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml, YamlError } from '../src/yaml.js';

test('maps, lists, nested lists of maps and scalars', () => {
  const v = parseYaml([
    '# comment',
    'id: BOLDAY-T01-V1   # trailing comment',
    'version: 1',
    'neg: -3',
    'draft: true',
    'off: false',
    'reviewedOn: null',
    'date: 2027-05-13',
    "single: 'it''s # not a comment'",
    'double: "a \\"q\\" \\u00e9"',
    'empty: []',
    'quotedNum: \'30\'',
    'languages:',
    '  - en',
    '  - hi',
    'same:',
    '- a',
    'fields:',
    '  - key: a.b',
    '    label: A label with spaces, commas and (brackets)',
    '    options:',
    '      - value: x',
    '        label: X',
    '  - key: c',
  ].join('\n'));
  assert.deepEqual(v, {
    id: 'BOLDAY-T01-V1', version: 1, neg: -3, draft: true, off: false, reviewedOn: null, date: '2027-05-13',
    single: "it's # not a comment", double: 'a "q" é', empty: [], quotedNum: '30', languages: ['en', 'hi'], same: ['a'],
    fields: [{ key: 'a.b', label: 'A label with spaces, commas and (brackets)', options: [{ value: 'x', label: 'X' }] }, { key: 'c' }],
  });
});

test('empty document is null; a lone scalar is a scalar', () => {
  assert.equal(parseYaml(''), null);
  assert.equal(parseYaml('# only a comment\n'), null);
  assert.equal(parseYaml('hello'), 'hello');
});

test('CRLF and a BOM are accepted', () => {
  assert.deepEqual(parseYaml('\uFEFFa: 1\r\nb: two\r\n'), { a: 1, b: 'two' });
});

const bad = [
  ['a: 1\na: 2', 2, /duplicate key "a"/],
  ['a:\n\tb: 1', 2, /tabs/],
  ['a: &anchor x', 1, /anchors/],
  ['a: *alias', 1, /anchors, aliases/],
  ['a: !!str x', 1, /tags/],
  ['a: |\n  text', 1, /block scalars/],
  ['a: >\n  text', 1, /block scalars/],
  ['a: {b: 1}', 1, /flow maps/],
  ['a: [1, 2]', 1, /flow lists/],
  ['a: yes', 1, /ambiguous/],
  ['a: ~', 1, /ambiguous/],
  ['a: NULL', 1, /ambiguous/],
  ['a: True', 1, /ambiguous/],
  ['a: 1.5', 1, /number other than an integer/],
  ['a: 012', 1, /number other than an integer/],
  ['a: 1e3', 1, /number other than an integer/],
  ['a:', 1, /no value; write null/],
  ['a: "open', 1, /unterminated double/],
  ["a: 'open", 1, /unterminated single/],
  ['a: "x" y', 1, /after a closing quote/],
  ['a: b: c', 1, /cannot contain ": "/],
  ['---\na: 1', 1, /document markers/],
  ['a: 1\n  b: 2', 2, /unexpected indentation/],
  ['a:\n  - x\n  y: 1', 3, /expected|list item/],
  ['list:\n  -', 2, /empty list item/],
  ['  a: 1', 1, /column 1/],
  ['a: 1\nnot a key', 2, /expected "key: value"/],
  ['__proto__: 1', 1, /not allowed/],
  ['a: 99999999999999999999', 1, /out of range/],
  ['a: "bad \\q escape"', 1, /unsupported escape/],
];

for (const [text, line, re] of bad) {
  test(`rejects with a line number: ${JSON.stringify(text)}`, () => {
    assert.throws(() => parseYaml(text), err => {
      assert.ok(err instanceof YamlError, `expected YamlError, got ${err}`);
      assert.equal(err.line, line);
      assert.match(err.message, new RegExp(`^line ${line}: `));
      assert.match(err.message, re);
      return true;
    });
  });
}

test('non-string input is a TypeError', () => {
  assert.throws(() => parseYaml(null), TypeError);
});
