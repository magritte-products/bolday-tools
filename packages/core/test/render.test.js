// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseMeta, parseBody, render, checkSlots, RenderError, MetaError } from '../src/index.js';

const DIR = fileURLToPath(new URL('../../../templates/cnb-consent-notice/', import.meta.url));
const metaText = readFileSync(DIR + 'meta.yaml', 'utf8');
const bodyText = readFileSync(DIR + 'body.en.md', 'utf8');
const cnb = () => ({ meta: parseMeta(metaText), body: { en: parseBody(bodyText) } });

/** Every run of the model, in order (head, cells, items, signature names included). */
function runsOf(model) {
  const out = [];
  for (const b of model.blocks) {
    if (b.runs) out.push(...b.runs);
    if (b.type === 'table') { b.head.forEach(c => out.push(...c)); b.rows.forEach(r => r.forEach(c => out.push(...c))); }
    if (b.type === 'list') b.items.forEach(i => out.push(...i.runs));
    if (b.type === 'signatures') b.items.forEach(i => out.push(...i.name));
  }
  return out;
}
const slots = model => runsOf(model).filter(r => r.slot !== undefined);
const text = model => runsOf(model).map(r => (r.slot !== undefined ? (r.value ?? '____') : r.text)).join('');

const FULL = {
  'business.name': 'Rao Tax Associates',
  'business.email': 'office@raotax.example',
  'business.phone': '098765 43210',
  'business.address1': '12 MG Road',
  'business.address2': '',
  'business.city': 'Pune',
  'business.state': 'Maharashtra',
  'business.pin': '411001',
  identifiers: [{ type: 'GSTIN', value: '27ABCDE1234F1Z5' }, { type: 'UDYAM', value: 'UDYAM-MH-26-0000001' }, { type: 'PAN', value: '' }],
  purpose: 'Filing your income tax return',
  documents: [{ name: 'PAN card', purpose: 'Identity on the return' }, { name: 'Aadhaar card (masked)', purpose: 'Linking for e-verification' }],
  durationDays: '30',
  'officer.sameAsBusiness': true,
  'officer.name': 'Meera Rao',
  'customer.name': 'Arjun Shah',
  'customer.email': 'arjun@example.com',
  'customer.phone': '',
};

test('cnb with full values: every slot filled, derived lines, aadhaar line, rows', () => {
  const now = new Date('2026-12-03T10:00:00Z');
  const model = render(cnb(), FULL, { now });
  assert.equal(model.id, 'BOLDAY-CNB-V4');
  assert.equal(model.version, 4);
  assert.equal(model.status, 'draft');
  assert.equal(model.lang, 'en');
  assert.equal(model.title, 'Purpose Notice and Consent Form');
  for (const s of slots(model)) {
    assert.equal(typeof s.label, 'string', `label for ${s.slot}`);
    assert.ok(s.label.length > 0);
    assert.ok(s.value === null || typeof s.value === 'string');
  }
  const t = text(model);
  assert.match(t, /Date: 3 December 2026/);
  assert.match(t, /valid for 30 days, until 2 January 2027/);
  assert.match(t, /Rao Tax Associates · office@raotax\.example · \+91 98765 43210 · 12 MG Road, Pune, Maharashtra, 411001/);
  assert.match(t, /GSTIN: 27ABCDE1234F1Z5/);
  assert.match(t, /Udyam: UDYAM-MH-26-0000001/, 'identifier type printed by its label');
  assert.doesNotMatch(t, /PAN: /, 'an identifier row without a value is left out');
  assert.match(t, /Sharing Aadhaar is voluntary/);
  assert.match(t, /Meera Rao · office@raotax\.example · \+91 98765 43210 · 12 MG Road/, 'officer falls back to business');
  assert.match(t, /Arjun Shah · arjun@example\.com/);
  const table = model.blocks.find(b => b.type === 'table');
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[1][0][0].value, 'Aadhaar card (masked)');
  const sig = model.blocks.find(b => b.type === 'signatures');
  assert.deepEqual(sig.items.map(i => i.role), ['Data Principal (Consent Provider)', 'Data Fiduciary (Consent Requester)']);
  assert.equal(sig.items[0].name[0].value, 'Arjun Shah');
  // every slot has a value (the customer's empty phone only shortens their contact line)
  assert.deepEqual(slots(model).filter(s => s.value === null).map(s => s.slot), []);
});

test('cnb with empty values: every slot value is null, no aadhaar line, one blank document row', () => {
  for (const values of [{}, undefined, null]) {
    const model = render(cnb(), values);
    const all = slots(model);
    assert.ok(all.length > 20, `expected many slots, got ${all.length}`);
    for (const s of all) assert.equal(s.value, null, `${s.slot} should be null`);
    for (const s of all) assert.ok(typeof s.label === 'string' && s.label.length > 0, `${s.slot} has a label`);
    assert.doesNotMatch(text(model), /Aadhaar/);
    const table = model.blocks.find(b => b.type === 'table');
    assert.equal(table.rows.length, 1, 'a required list prints one blank row');
    assert.ok(model.footer.formLine.includes('BOLDAY-CNB-V4'));
  }
});

test('empty values with a date: only date is filled', () => {
  const model = render(cnb(), {}, { now: new Date('2026-12-03T10:00:00Z') });
  const filled = slots(model).filter(s => s.value !== null).map(s => s.slot);
  assert.deepEqual([...new Set(filled)], ['date']);
});

test('the model is deeply frozen', () => {
  const model = render(cnb(), FULL, { now: new Date() });
  assert.ok(Object.isFrozen(model) && Object.isFrozen(model.footer) && Object.isFrozen(model.blocks[0].runs[0]));
  assert.throws(() => { model.footer.formLine = ''; }, TypeError);
  assert.throws(() => { delete model.footer; }, TypeError);
});

test('a slot that is not a field, row key or computed key is an error', () => {
  const tpl = cnb();
  assert.throws(() => render({ ...tpl, body: { en: parseBody('# T\n\n{{nope}}') } }, {}), err => err instanceof RenderError && /\{\{nope\}\}/.test(err.message));
  // inside an if that is false today: still checked
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{#if aadhaar}}\n{{nope.never}}\n{{/if}}') } }, {}), RenderError);
  // a row key outside its each
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{value}}') } }, {}), RenderError);
  // each over a non-list, if over a text field, list used as slot, tick used as slot, nested each
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{#each purpose}}\nx\n{{/each}}') } }, {}), /needs a list field/);
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{#if purpose}}\nx\n{{/if}}') } }, {}), /tick field or a computed flag/);
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{documents}}') } }, {}), /is a list/);
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{officer.sameAsBusiness}}') } }, {}), /tick field/);
  assert.throws(() => render({ ...tpl, body: { en: parseBody('{{#each documents}}\n{{#each identifiers}}\nx\n{{/each}}\n{{/each}}') } }, {}), /cannot be nested/);
  // a tick field may be used as a flag
  assert.ok(render({ ...tpl, body: { en: parseBody('{{#if officer.sameAsBusiness}}\nSame.\n{{/if}}') } }, { 'officer.sameAsBusiness': true }).blocks.length === 1);
  assert.ok(checkSlots(tpl.meta, tpl.body.en));
});

test('language must exist in meta and in the body', () => {
  assert.throws(() => render(cnb(), {}, { lang: 'hi' }), /no language "hi"/);
  const tpl = cnb();
  assert.throws(() => render({ meta: tpl.meta, body: {} }, {}), /parsed body/);
});

test('bad inputs throw instead of rendering', () => {
  assert.throws(() => render(null), RenderError);
  assert.throws(() => render(cnb(), [], {}), /values must be an object/);
  assert.throws(() => render(cnb(), {}, { now: 'today' }), /valid Date/);
  assert.throws(() => render(cnb(), {}, { now: new Date('x') }), /valid Date/);
  assert.throws(() => render(cnb(), { 'business.name': { evil: true } }), /must be text/);
  assert.throws(() => render(cnb(), { documents: 'one' }), /list of rows/);
  assert.throws(() => render(cnb(), {}, { attribution: 'maybe' }), TypeError);
});

test('values carrying markup stay plain text in the model', () => {
  const model = render(cnb(), { 'business.name': '<script>x</script> **not bold**' });
  const s = slots(model).find(r => r.slot === 'business.name');
  assert.equal(s.value, '<script>x</script> **not bold**');
  assert.equal(s.bold, undefined);
});

test('bound tick boxes: a tick field ticks its item, a choice field ticks the chosen option, in a list and inline', () => {
  const meta = parseMeta([
    'id: BOLDAY-T97-V1', 'code: t97', 'version: 1', 'slug: ticks', 'name: Ticks', 'status: draft', 'regime: dpdp-2023',
    'regimeFrom: null', 'reviewedOn: null', 'languages:', '  - en', 'orientation: portrait', 'fields:',
    '  - key: done1', '    label: Done', '    kind: tick', '    required: false',
    '  - key: period', '    label: Period', '    kind: choice', '    required: false', '    options:',
    "      - value: '7'", '        label: 7 days', "      - value: '30'", '        label: 30 days', '',
  ].join('\n'));
  const body = parseBody('# Ticks\n\n- [{{done1}}] Done it\n\nValid for [{{period=7}}] 7 [{{period=30}}] 30 days\n');
  const tpl = { meta, body: { en: body } };
  const blank = render(tpl, {});
  assert.equal(blank.blocks[1].items[0].tick, false);
  assert.deepEqual(blank.blocks[2].runs.filter((r) => r.tickSlot).map((r) => r.text), ['☐', '☐']);
  const filled = render(tpl, { done1: true, period: '30' });
  assert.equal(filled.blocks[1].items[0].tick, true);
  assert.deepEqual(filled.blocks[2].runs.filter((r) => r.tickSlot).map((r) => [r.text, r.tick]), [['☐', false], ['☒', true]]);
  assert.throws(() => render({ meta, body: { en: parseBody('- [{{period=99}}] x\n') } }, {}), /not an option of period/);
  assert.throws(() => render({ meta, body: { en: parseBody('- [{{done1=yes}}] x\n') } }, {}), /takes no =value/);
  assert.throws(() => render({ meta, body: { en: parseBody('- [{{nope}}] x\n') } }, {}), /nope is not a field/);
  assert.throws(() => parseBody('- [{{done1}}]\n'), /needs text after its box/);
});
