// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseBody, parseInline, BodyError } from '../src/body.js';

const CNB_BODY = fileURLToPath(new URL('../../../templates/cnb-consent-notice/body.en.md', import.meta.url));

const strip = v => JSON.parse(JSON.stringify(v, (k, x) => (k === 'line' ? undefined : x)));

test('inline: text, bold, italic, slots, escapes', () => {
  assert.deepEqual(parseInline('a **b** *c* {{x.y}} **{{z}}** \\* \\{\\{', 1), [
    { text: 'a ' }, { text: 'b', bold: true }, { text: ' ' }, { text: 'c', italic: true }, { text: ' ' },
    { slot: 'x.y' }, { text: ' ' }, { slot: 'z', bold: true }, { text: ' * {{' },
  ]);
  assert.deepEqual(parseInline('**bold *both* bold**', 1), [
    { text: 'bold ', bold: true }, { text: 'both', bold: true, italic: true }, { text: ' bold', bold: true },
  ]);
});

test('headings, paragraphs joined across lines, rule, page break', () => {
  const ast = strip(parseBody('# Title\n\n## 01 Heading\n\nline one\nline two\n\n---\n\n::: page\n\nafter'));
  assert.deepEqual(ast.blocks, [
    { type: 'heading', level: 1, runs: [{ text: 'Title' }] },
    { type: 'heading', level: 2, runs: [{ text: '01 Heading' }] },
    { type: 'paragraph', runs: [{ text: 'line one line two' }] },
    { type: 'rule' },
    { type: 'pageBreak' },
    { type: 'paragraph', runs: [{ text: 'after' }] },
  ]);
});

test('table with each between rows', () => {
  const ast = strip(parseBody('| A | B |\n| --- | :---: |\n| x | y |\n{{#each docs}}\n| {{name}} | {{purpose}} |\n{{/each}}\n\nafter'));
  assert.deepEqual(ast.blocks[0], {
    type: 'table',
    head: [[{ text: 'A' }], [{ text: 'B' }]],
    rows: [
      { type: 'row', cells: [[{ text: 'x' }], [{ text: 'y' }]] },
      { type: 'each', list: 'docs', items: [{ type: 'row', cells: [[{ slot: 'name' }], [{ slot: 'purpose' }]] }] },
    ],
  });
  assert.equal(ast.blocks[1].type, 'paragraph');
});

test('escaped pipe in a table cell', () => {
  const ast = strip(parseBody('| A |\n| --- |\n| a \\| b |'));
  assert.deepEqual(ast.blocks[0].rows[0].cells, [[{ text: 'a | b' }]]);
});

test('lists with tick boxes', () => {
  const ast = strip(parseBody('- plain\n- [ ] open box\n- [x] ticked **box**'));
  assert.deepEqual(ast.blocks, [{
    type: 'list',
    items: [
      { type: 'item', tick: null, runs: [{ text: 'plain' }] },
      { type: 'item', tick: false, runs: [{ text: 'open box' }] },
      { type: 'item', tick: true, runs: [{ text: 'ticked ' }, { text: 'box', bold: true }] },
    ],
  }]);
});

test('block-level each and if, signatures', () => {
  const ast = strip(parseBody('{{#each ids}}\n{{type}}: {{value}}\n{{/each}}\n\n{{#if flag}}\nShown.\n{{/if}}\n\n::: signatures\nrole: Data Principal (Consent Provider) | name: {{customer.name}}\nrole: Witness | name: \\_\\_\\_\n:::'));
  assert.deepEqual(ast.blocks, [
    { type: 'each', list: 'ids', blocks: [{ type: 'paragraph', runs: [{ slot: 'type' }, { text: ': ' }, { slot: 'value' }] }] },
    { type: 'if', flag: 'flag', blocks: [{ type: 'paragraph', runs: [{ text: 'Shown.' }] }] },
    { type: 'signatures', items: [
      { role: 'Data Principal (Consent Provider)', name: [{ slot: 'customer.name' }] },
      { role: 'Witness', name: [{ text: '___' }] },
    ] },
  ]);
});

test('the consent notice body parses', () => {
  const ast = parseBody(readFileSync(CNB_BODY, 'utf8'));
  const types = ast.blocks.map(b => b.type);
  assert.equal(types[0], 'heading');
  assert.ok(types.includes('table'));
  assert.ok(types.includes('each'));
  assert.ok(types.includes('if'));
  assert.equal(types.at(-1), 'signatures');
  assert.equal(ast.blocks.filter(b => b.type === 'heading' && b.level === 2).length, 6);
});

const bad = [
  ['a <b>bold</b>', 1, /raw HTML/],
  ['fine\n\n<!-- comment -->', 3, /raw HTML/],
  ['x < y', 1, /raw HTML/],
  ['**open', 1, /\*\* is not closed/],
  ['*open', 1, /\* is not closed/],
  ['{{x', 1, /not closed with }}/],
  ['x }}', 1, /}} without/],
  ['{{bad key}}', 1, /not a slot key/],
  ['text {{#if x}} inline', 1, /on a line of its own/],
  ['{{#each x}}\nrow', 1, /not closed with \{\{\/each\}\}/],
  ['{{#each x}}\n{{/if}}', 2, /closes \{\{#each\}\}/],
  ['{{/each}}', 1, /without a matching/],
  ['{{#each}}', 1, /not a valid/],
  ['| A | B |\n| x | y |', 2, /delimiter row/],
  ['| A | B |\n| --- |', 2, /delimiter row has 1 cells/],
  ['| A | B |\n| --- | --- |\n| x |', 3, /has 1 cells; the header has 2/],
  ['| A |\n| --- |\n{{#each d}}\n| x |\n', 3, /inside a table or list is not closed/],
  ['::: signatures\nrole: X | name: {{a}}', 1, /not closed with :::/],
  ['::: signatures\nnot a line\n:::', 2, /role: <label> \| name/],
  ['::: signatures\nrole: **X** | name: {{a}}\n:::', 2, /plain text/],
  ['::: signatures\n:::', 1, /at least one line/],
  [':::', 1, /without an open/],
  ['::: box', 1, /unknown block/],
  ['#NoSpace', 1, /a space after/],
  ['####### seven', 1, /at most six/],
  ['- [ ]', 1, /needs text after/],
  ['end \\', 1, /escapes nothing/],
];

for (const [text, line, re] of bad) {
  test(`rejects with a line number: ${JSON.stringify(text)}`, () => {
    assert.throws(() => parseBody(text), err => {
      assert.ok(err instanceof BodyError, String(err));
      assert.equal(err.line, line, err.message);
      assert.match(err.message, re);
      return true;
    });
  });
}
