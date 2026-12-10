// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-20. The public set is the bolday.in site's live set: every form the site lists in FORMS and not in RETIRED has a template
// and a run list, nothing else does, no retired form is named in code, docs, tests, checks or pins, and the print footer
// sentence is the site's, word for word. Printed template text is the site's words as they stand, so a retired form may be
// named inside a template and its run list (where the site's live text names it) and nowhere else. No list of retired codes is kept here: they are read
// from the site at run time, from the checkout named by BOLDAY_SITE (the folder that holds src/forms/forms.mjs).
//
//   BOLDAY_SITE=/path/to/site-checkout node --test tests/site-parity.test.mjs
//
// tests/run.mjs runs this as BT-20 when BOLDAY_SITE is set, and reports "n/a, no site checkout" when it is not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { footer, parseMeta } from '../packages/core/src/index.js';
import { scan } from '../tools/public-set-scan.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SITE = process.env.BOLDAY_SITE;
if (!SITE) throw new Error('BOLDAY_SITE is not set: this test needs a checkout of the site source (nothing was checked)');

async function siteForms() {
  const mod = await import(pathToFileURL(join(SITE, 'src', 'forms', 'forms.mjs')).href);
  return { forms: mod.FORMS, retired: Object.keys(mod.RETIRED) };
}

test('a retired form of the site is named only inside the site\'s own printed words (templates and their run lists)', async () => {
  const { retired } = await siteForms();
  assert.ok(retired.length >= 1, 'the site lists retired forms');
  const { scanned, hits } = scan(ROOT, retired);
  assert.ok(scanned > 100, `scanned ${scanned} files`);
  const outside = hits.filter((h) => !/^(templates\/[^/]+\/(body\.en\.md|meta\.yaml)|tools\/spec-runs\/[^/]+\.json): /.test(h));
  assert.deepEqual(outside, []);
  // the folders, run lists and pins of a retired form do not exist
  assert.ok(!hits.some((h) => retired.some((c) => h.startsWith(`templates/${c}-`) || h.startsWith(`tools/spec-runs/${c}.json`))), 'a retired form has a template or run list');
});

test('the public set is the site\'s live set: a template for every live form, and for nothing else', async () => {
  const { forms, retired } = await siteForms();
  const live = forms.map((f) => f.code).filter((c) => !retired.includes(c)).sort();
  assert.ok(live.length >= 20);
  const folders = readdirSync(join(ROOT, 'templates')).filter((d) => existsSync(join(ROOT, 'templates', d, 'meta.yaml')));
  const have = folders.map((d) => parseMeta(readFileSync(join(ROOT, 'templates', d, 'meta.yaml'), 'utf8')).code).filter((c) => c !== 'cnb').sort();
  assert.deepEqual(have, live);
  const runs = readdirSync(join(ROOT, 'tools', 'spec-runs')).map((f) => f.replace(/\.json$/, '')).sort();
  assert.deepEqual(runs, live);
});

test('the printed footer sentence is the site\'s, word for word', async () => {
  const layout = readFileSync(join(SITE, 'public', 'assets', 'forms', 'w004', 'layout.js'), 'utf8');
  const m = /\[\['(General template, not legal advice\.[^']*)'\]/.exec(layout);
  assert.ok(m, 'the site prints its usage sentence in layout.js');
  const meta = parseMeta(readFileSync(join(ROOT, 'templates', readdirSync(join(ROOT, 'templates')).find((d) => d.startsWith('t01-')), 'meta.yaml'), 'utf8'));
  assert.equal(footer(meta).usage, m[1]);
});
