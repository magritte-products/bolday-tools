#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-21 "not legal advice" prints exactly once on every printed form. A print template says it in the usage sentence
// ("General template, not legal advice. Check it suits your business before use."), so its form line is the ID and the
// state alone; the builder's notice says it in its own form line. Every template (all of templates/) is rendered
//   in Node          with @bolday/tools-core render() and printed as text, attribution on and off;
//   in the browser   with core render() and the element's own notice renderer (buildNotice from the dist bundle).
// The phrase is counted in the whole printed text, whitespace collapsed, ignoring case: it must occur once.
//
//   node tests/legal-advice-once.mjs [--engines=…] [--plant]
//   --plant  gives every print template the long form line again (the model is patched after render(), as a fork
//            would): the phrase then prints twice, and the check must fail

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseMeta, parseBody, render } from '../packages/core/src/index.js';
import { docToText } from '../tools/doc-text.mjs';
import { startServer, ROOT } from './server.mjs';
import { Results, launch, standalone } from './lib.mjs';

export const ID = 'BT-21';
export const TITLE = '"not legal advice" prints exactly once on a printed form';

const PHRASE = /not legal advice/gi;
const LONG_FORM_LINE = (id, state) => `Form ${id} (${state}) · This template is not legal advice.`;
const count = (text) => (String(text).replace(/\s+/g, ' ').match(PHRASE) ?? []).length;

function readTemplates(dir) {
  return readdirSync(dir).sort().filter((n) => statSync(join(dir, n)).isDirectory()).map((name) => ({
    name,
    meta: readFileSync(join(dir, name, 'meta.yaml'), 'utf8'),
    body: readFileSync(join(dir, name, 'body.en.md'), 'utf8'),
  }));
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const sources = readTemplates(join(ROOT, 'templates'));
  R.check('node', 'templates found', sources.length > 0, `${sources.length} templates`);

  const wrong = [];
  for (const s of sources) {
    const template = { meta: parseMeta(s.meta), body: { en: parseBody(s.body) } };
    for (const attribution of [true, false]) {
      let doc = render(template, {}, { lang: 'en', attribution });
      if (plant && doc.footer.codeLine) doc = { ...doc, footer: { ...doc.footer, formLine: LONG_FORM_LINE(template.meta.id, 'draft, under legal review') } };
      const n = count(docToText(doc));
      if (n !== 1) wrong.push(`${s.name} (attribution ${attribution ? 'on' : 'off'}): ${n}`);
    }
  }
  R.check('node', 'core render: "not legal advice" occurs exactly once in every printed form', wrong.length === 0 && sources.length > 0, wrong.join('; '));

  const srv = await startServer({ pages: { '/__blank__.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>legal advice once</title></head><body></body></html>' } });
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const page = await browser.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(`${srv.origin}/__blank__.html`);
        const out = await page.evaluate(async ({ sources, plant, buildFrom }) => {
          const core = await import('/packages/core/src/index.js');
          const { buildNotice } = await import(buildFrom);
          const bad = [];
          let n = 0;
          for (const s of sources) {
            const template = { meta: core.parseMeta(s.meta), body: { en: core.parseBody(s.body) } };
            for (const attribution of [true, false]) {
              let model = core.render(template, {}, { lang: 'en', attribution, now: new Date(Date.UTC(2026, 11, 3)) });
              if (plant && model.footer.codeLine) model = { ...model, footer: { ...model.footer, formLine: `Form ${template.meta.id} (draft, under legal review) · This template is not legal advice.` } };
              const el = buildNotice(document, model);
              document.body.replaceChildren(el);
              n++;
              const c = (el.textContent.replace(/\s+/g, ' ').match(/not legal advice/gi) ?? []).length;
              if (c !== 1) bad.push(`${s.name} (attribution ${attribution}): ${c}`);
            }
          }
          return { n, bad };
        }, { sources, plant, buildFrom: '/packages/elements/dist/consent-notice-builder.js' });
        R.check(engine, 'element renderer: "not legal advice" occurs exactly once in every printed form', out.n === sources.length * 2 && out.bad.length === 0, `${out.n} rendered; wrong: ${out.bad.join('; ')}`);
        await page.close();
      } finally {
        await browser.close();
      }
    }
  } finally {
    await srv.close();
  }
  return R.rows;
}

await standalone({ ID, run }, import.meta.url);
