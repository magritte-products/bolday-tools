// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Runs tools/convert-specs.mjs on a small synthetic site source, writing into a scratch folder.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMeta, parseBody } from '../src/index.js';
import { usedKeys } from '../../../tools/validate-templates.mjs';

const CONVERTER = fileURLToPath(new URL('../../../tools/convert-specs.mjs', import.meta.url));

const spec = (code, extra = {}) => ({
  code, version: 1, orientation: 'portrait', name: `Form ${code}`,
  fields: {
    pick: { kind: 'choice', label: 'Pick one', required: false, options: [{ value: 'a', label: 'Option A' }, { value: 'b', label: 'Option B' }] },
    who: { kind: 'text', label: 'Name', max: 20, required: false },
  },
  pages: [{ blocks: [
    { block: 'header', kicker: 'Kicker', title: `Title ${code}` },
    { block: 'tickList', cols: 1, field: 'pick', items: [{ text: ['Option A'], value: 'a' }, { text: ['Option B'], value: 'b' }] },
    { block: 'fieldGrid', items: [{ label: 'Name', field: 'who' }] },
  ] }],
  ...extra,
});

function site(files, forms = `export const FORMS = [{ code: 'x1', slug: 'pick-form', name: 'Pick form' }, { code: 'x2', slug: 'old-form', name: 'Old form' }];\nexport const RETIRED = { x2: '/tools/pick-form' };\n`) {
  const dir = mkdtempSync(join(tmpdir(), 'convert-site-'));
  mkdirSync(join(dir, 'src', 'forms', 'specs'), { recursive: true });
  writeFileSync(join(dir, 'src', 'forms', 'forms.mjs'), forms);
  for (const [code, s] of Object.entries(files)) {
    mkdirSync(join(dir, 'src', 'forms', 'specs', code), { recursive: true });
    writeFileSync(join(dir, 'src', 'forms', 'specs', code, 'v1.json'), JSON.stringify(s));
  }
  return dir;
}

function convert(siteDir) {
  const out = mkdtempSync(join(tmpdir(), 'convert-out-'));
  const r = spawnSync(process.execPath, [CONVERTER, '--site', siteDir, '--out', out], { encoding: 'utf8' });
  return { ...r, out, text: `${r.stdout}${r.stderr}` };
}

test('a choice bound to option anchors prints as tick-box bindings, and every field is used', () => {
  const s = site({ x1: spec('x1') });
  const r = convert(s);
  try {
    assert.equal(r.status, 0, r.text);
    const body = readFileSync(join(r.out, 'templates', 'x1-pick-form', 'body.en.md'), 'utf8');
    assert.match(body, /^- \[\{\{pick=a\}\}\] Option A$/m);
    assert.match(body, /^- \[\{\{pick=b\}\}\] Option B$/m);
    const meta = parseMeta(readFileSync(join(r.out, 'templates', 'x1-pick-form', 'meta.yaml'), 'utf8'));
    const used = usedKeys(parseBody(body));
    for (const f of meta.fields) assert.ok(used.has(f.key), `${f.key} is used`);
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
});

test('a tick box value that is not an option of its choice field stops the converter', () => {
  const bad = spec('x1');
  bad.pages[0].blocks[1].items[1].value = 'zzz';
  const s = site({ x1: bad });
  const r = convert(s);
  try {
    assert.notEqual(r.status, 0);
    assert.match(r.text, /not an option of choice field pick/);
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
});

test('footerName and footerMark are carried into meta.yaml, and only when the spec has them', () => {
  const s = site({ x1: spec('x1', { footerName: 'Short Name', footerMark: 'sheet' }) });
  const r = convert(s);
  try {
    assert.equal(r.status, 0, r.text);
    const meta = parseMeta(readFileSync(join(r.out, 'templates', 'x1-pick-form', 'meta.yaml'), 'utf8'));
    assert.equal(meta.footerName, 'Short Name');
    assert.equal(meta.footerMark, 'sheet');
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
  const s2 = site({ x1: spec('x1') });
  const r2 = convert(s2);
  try {
    const text = readFileSync(join(r2.out, 'templates', 'x1-pick-form', 'meta.yaml'), 'utf8');
    assert.doesNotMatch(text, /footerName|footerMark/);
  } finally { rmSync(s2, { recursive: true, force: true }); rmSync(r2.out, { recursive: true, force: true }); }
});

test('every retired code is skipped, and no list of retired codes is written', () => {
  const s = site({ x1: spec('x1'), x2: spec('x2') });
  const r = convert(s);
  try {
    assert.equal(r.status, 0, r.text);
    assert.ok(existsSync(join(r.out, 'templates', 'x1-pick-form')));
    assert.ok(!existsSync(join(r.out, 'templates', 'x2-old-form')), 'no template for the retired code');
    assert.ok(!existsSync(join(r.out, 'tools', 'spec-runs', 'x2.json')), 'no run list for the retired code');
    assert.ok(existsSync(join(r.out, 'tools', 'spec-runs', 'x1.json')));
    assert.deepEqual(readdirSync(join(r.out, 'tools')).sort(), ['spec-runs'], 'the converter writes spec runs and nothing else under tools');
    assert.ok(!existsSync(join(r.out, 'tools', 'spec-runs', 'x2.json')));
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
});

test('a site with no RETIRED export stops the converter and writes nothing', () => {
  const s = site({ x1: spec('x1') }, `export const FORMS = [{ code: 'x1', slug: 'pick-form', name: 'Pick form' }];\n`);
  const r = convert(s);
  try {
    assert.notEqual(r.status, 0);
    assert.match(r.text, /no RETIRED export/);
    assert.ok(!existsSync(join(r.out, 'templates')));
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
});

test('printed words are never reworded: a mention of another form stays as the site prints it, and the version stays', () => {
  const pointed = spec('x1');
  pointed.fields.who.label = 'Name (X2)';
  pointed.pages[0].blocks[2].items[0].label = 'Name (X2)';
  pointed.pages[0].blocks.push({ block: 'paragraph', runs: ['Fill in the form, or attach X2.'] });
  const s = site({ x1: pointed });
  const r = convert(s);
  try {
    assert.equal(r.status, 0, r.text);
    const meta = readFileSync(join(r.out, 'templates', 'x1-pick-form', 'meta.yaml'), 'utf8');
    assert.match(meta, /^id: BOLDAY-X1-V1$/m);
    const body = readFileSync(join(r.out, 'templates', 'x1-pick-form', 'body.en.md'), 'utf8');
    assert.match(body, /Name \(X2\)/);
    assert.match(body, /Fill in the form, or attach X2\./);
  } finally { rmSync(s, { recursive: true, force: true }); rmSync(r.out, { recursive: true, force: true }); }
});
