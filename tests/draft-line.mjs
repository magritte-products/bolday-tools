#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-04 the draft line cannot be removed. Every template (all of templates/) is rendered
//   in Node   with @bolday/tools-core render() and printed as text, attribution on and off;
//   in the browser   with core render() and the element's own notice renderer (buildNotice from the dist bundle),
//                    attribution on and off, plus the live <bolday-consent-notice-builder> preview (on and off).
// Each draft output must contain "(draft, under legal review)" and the template's form ID.
//
//   node tests/draft-line.mjs [--engines=…] [--plant]
//   --plant  renders tests/fixtures/draft-line/templates (a draft template) through renderers patched to drop the
//            footer (tests/fixtures/draft-line/patched-*.{mjs,js}): must fail

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseMeta, parseBody, render } from '../packages/core/src/index.js';
import { docToText } from '../tools/doc-text.mjs';
import { startServer, ROOT } from './server.mjs';
import { Results, launch, DRAFT, FORM_LINE, standalone } from './lib.mjs';

export const ID = 'BT-04';
export const TITLE = 'draft line cannot be removed';

function readTemplates(dir) {
  return readdirSync(dir).sort().filter((n) => statSync(join(dir, n)).isDirectory()).map((name) => ({
    name,
    meta: readFileSync(join(dir, name, 'meta.yaml'), 'utf8'),
    body: readFileSync(join(dir, name, 'body.en.md'), 'utf8'),
  }));
}

const STATE = { draft: DRAFT, 'counsel-reviewed': '(reviewed ', community: '(community translation, not reviewed)' };

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const dir = plant ? join(ROOT, 'tests/fixtures/draft-line/templates') : join(ROOT, 'templates');
  const sources = readTemplates(dir);
  R.check('node', 'templates found', plant ? sources.length >= 1 : sources.length === 23, `${sources.length} templates in ${dir}`);

  const renderText = plant
    ? (await import('./fixtures/draft-line/patched-renderer.mjs')).renderText
    : (template, values, opts) => docToText(render(template, values, opts));

  let drafts = 0;
  const missing = [];
  for (const s of sources) {
    const template = { meta: parseMeta(s.meta), body: { en: parseBody(s.body) } };
    const { id, status } = template.meta;
    if (status === 'draft') drafts++;
    for (const attribution of [true, false]) {
      const text = renderText(template, {}, { lang: 'en', attribution });
      // The form line prints alone (attribution off) or after the attribution, joined by " · " (attribution on).
      const line = text.split('\n').find((l) => l.startsWith(`Form ${id} `) || l.includes(` · Form ${id} `));
      if (!line || !line.includes(STATE[status])) missing.push(`${s.name} (attribution ${attribution ? 'on' : 'off'})`);
    }
  }
  R.check('node', `core render: every output carries its form ID and ${DRAFT}`, missing.length === 0 && sources.length > 0, missing.join(', '));
  R.check('node', 'at least one draft template checked', drafts > 0, `${drafts} drafts`);

  const srv = await startServer({ pages: { '/__blank__.html': '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>draft line</title></head><body></body></html>' } });
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const page = await browser.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(`${srv.origin}/__blank__.html`);
        const out = await page.evaluate(async ({ sources, buildFrom, DRAFT, STATE }) => {
          const core = await import('/packages/core/src/index.js');
          const { buildNotice } = await import(buildFrom);
          const bad = [];
          let n = 0;
          for (const s of sources) {
            const template = { meta: core.parseMeta(s.meta), body: { en: core.parseBody(s.body) } };
            for (const attribution of [true, false]) {
              const model = core.render(template, {}, { lang: 'en', attribution, now: new Date(Date.UTC(2026, 11, 3)) });
              const el = buildNotice(document, model);
              document.body.replaceChildren(el);
              const text = el.textContent;
              n++;
              const id = template.meta.id;
              if (!text.includes(`Form ${id} ${STATE[template.meta.status]}`) || !text.includes(STATE[template.meta.status])) bad.push(`${s.name} (attribution ${attribution})`);
            }
          }
          return { n, bad };
        }, { sources, buildFrom: plant ? '/tests/fixtures/draft-line/patched-build.js' : '/packages/elements/dist/consent-notice-builder.js', DRAFT, STATE });
        R.check(engine, `element renderer: every output carries its form ID and ${DRAFT}`, out.n === sources.length * 2 && out.bad.length === 0, `${out.n} rendered; missing in ${out.bad.join(', ')}`);

        if (!plant) {
          await page.goto(`${srv.origin}/examples/plain-html/index.html`);
          await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('.bcnb-form-line'));
          const live = await page.evaluate(() => {
            const el = document.getElementById('builder');
            const line = () => { const n = el.shadowRoot.querySelector('.bcnb-form-line'); return n ? n.textContent.replace(/\s+/g, ' ').trim() : ''; };
            const on = line();
            el.setAttribute('attribution', 'off');
            const off = line();
            el.setAttribute('attribution', 'on');
            window.print = () => {};
            el.print(); // invalid when empty: no print copy
            return { on, off, id: el.templateId };
          });
          R.check(engine, 'live builder preview: form line with attribution on and off', live.on === FORM_LINE && live.off === FORM_LINE && FORM_LINE.includes(live.id), JSON.stringify(live));
        }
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
