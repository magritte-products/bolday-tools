#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-03 A4 print. Loads examples/plain-html, fills the builder as a typical business would, calls print() with
// window.print stubbed (so the print copy stays in the page), switches to print media and checks the text that
// would print: the notice and its form line, and none of the host page ("Host page" header, footer) or of the
// builder's form. In Chromium it also makes a PDF with page.pdf({format: 'A4'}) and checks the page size and
// that the notice takes at most two pages. (page.pdf exists in Chromium only; other engines check the text.)
//
//   node tests/print-a4.mjs [--engines=…] [--plant]
//   --plant  tests/fixtures/planted-print-chrome.html: a builder copy whose print() prints the host page as it is

import { startServer } from './server.mjs';
import { Results, launch, PROBE, HELPERS, FORM_LINE, standalone } from './lib.mjs';

// The print copy starts with the page line (the form ID and its state), which a browser repeats on every printed page.
const PAGE_LINE = 'Form BOLDAY-CNB-V4 (draft, under legal review)';

export const ID = 'BT-03';
export const TITLE = 'A4 print';

const A4 = [595.28, 841.89]; // points
const squash = (s) => s.replace(/\s+/g, ' ').trim();

/** Page count and the first MediaBox of a PDF made by Chromium (uncompressed object headers). */
export function pdfPages(buf) {
  const text = buf.toString('latin1');
  const pages = (text.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  const m = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  return { pages, box: m ? [Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])] : null };
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer();
  const path = plant ? '/tests/fixtures/planted-print-chrome.html' : '/examples/plain-html/index.html';
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const context = await browser.newContext();
        await context.addInitScript(PROBE);
        await context.addInitScript(HELPERS);
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(srv.origin + path);
        await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('[data-key]'));
        await page.evaluate(() => window.__t.fillBuilder(document.getElementById('builder')));
        const screenText = squash(await page.evaluate(() => document.body.innerText));
        R.check(engine, 'host chrome is on screen before printing', screenText.includes('Host page'));
        const ok = await page.evaluate(() => { window.__t.stubPrint(); return document.getElementById('builder').print(); });
        R.check(engine, 'print() accepted the typical fill', ok === true);

        await page.emulateMedia({ media: 'print' });
        const text = squash(await page.evaluate(() => document.body.innerText));
        R.check(engine, 'print media: no host page text ("Host page", host footer)', !text.includes('Host page') && !text.includes('Host page footer'), text.slice(0, 160));
        R.check(engine, 'print media: no builder form text', !/Start again|Add a row|Your business/.test(text), text.slice(0, 160));
        R.check(engine, 'print media: the notice prints', text.startsWith(`${PAGE_LINE} Purpose Notice and Consent Form`) && text.includes('Rao Tax Associates'), text.slice(0, 160));
        R.check(engine, 'print media: the form line prints', text.includes(FORM_LINE), text.slice(-200));

        if (engine === 'chromium') {
          const pdf = await page.pdf({ format: 'A4' });
          const { pages, box } = pdfPages(pdf);
          R.check(engine, 'PDF is A4 portrait', box && Math.abs(box[0] - A4[0]) < 1 && Math.abs(box[1] - A4[1]) < 1, JSON.stringify(box));
          R.check(engine, 'PDF: 1 or 2 pages for a typical fill', pages >= 1 && pages <= 2, `${pages} pages`);
        } else {
          R.na(engine, 'PDF is A4 portrait; 1 or 2 pages', 'page.pdf is Chromium only');
        }
        await page.emulateMedia({ media: 'screen' });
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        const left = await page.evaluate(() => document.querySelectorAll('[data-bolday-print]').length);
        R.check(engine, 'afterprint removes the print copy', left === 0, `${left} left`);
        await context.close();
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
