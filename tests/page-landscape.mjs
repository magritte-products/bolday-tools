#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-26 a form prints in the orientation its template asks for. Five forms (T01, T06A, T13, T14, T15A) are wide tables and say
// `orientation: landscape` in their meta.yaml; they print on A4 landscape, with every column on the page. Printed on A4
// portrait their last columns fell off the page: the text of those columns never reached the paper.
//
// Per engine:
//   rule     (every engine) the print stylesheet's @page rule asks for the page size of the template's orientation: A4
//            landscape for a landscape template, A4 portrait for the others;
//   layout   (every engine) with the viewport as wide as the page the rule asks for, less its margins, no table of the form is
//            more than 1.4 times as wide as that. A print engine shrinks a page that is a little too wide to fit it; measured in
//            Chromium, the five forms are 1.04 to 1.29 times the width of an A4 landscape page and print whole, while T01 on an
//            A4 portrait page is 1.91 times as wide, and its last columns never reached the paper. A rule that asks for
//            portrait gives a landscape form 180 mm, and this fails;
//   PDF      (Chromium) a PDF made with page.pdf() is on landscape pages for a landscape form and every column header of every
//            table in the form's text is in the text of the PDF (read by pdf.js). Firefox and WebKit cannot print to a PDF in a test: n/a, with
//            that reason, and the rule and layout rows are the whole test there.
//
//   node tests/page-landscape.mjs [--engines=…] [--plant]
//   --plant  serves a bundle whose print rules always ask for A4 portrait: must fail the rule and layout checks, and in
//            Chromium the PDF check

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, ROOT } from './server.mjs';
import { Results, playwright, standalone } from './lib.mjs';
import { pdfPages } from './print-a4.mjs';
import { pdfjsInfo } from './pdfjs.mjs';

export const ID = 'BT-26';
export const TITLE = 'a form prints in the orientation its template asks for';

/** The forms that ask for landscape: the test fails when the templates say otherwise, so a new one is added here on purpose. */
export const LANDSCAPE = ['t01-personal-data-inventory', 't06a-vendor-register', 't13-retention-schedule', 't14-disposal-register', 't15a-requests-and-complaints-log'];
const PORTRAIT_SAMPLES = ['t03-optional-consent-form', 'td3-request-to-a-business'];

const MM = 96 / 25.4;                 // CSS px per mm
const MARGIN_MM = 15 + 15;            // left and right page margins of the print rules
const MAX_OVERFLOW = 1.4;             // how many times the page's width a table may be before an engine's shrink-to-fit gives up
const SIZES = { landscape: { w: 297, h: 210 }, portrait: { w: 210, h: 297 } };
const WINDOW = 400;                   // how far apart, in characters of the page's text, the words of one header may be

/**
 * Is a column header in the text of a page? Its words, in order, within a short stretch of the text. A header that wraps in a
 * narrow column is drawn one line at a time, with the lines of its neighbours between, so the phrase is not always in one
 * piece; a column that never reached the page has no such words close together. Punctuation is left out: pdf.js drops some
 * brackets from the text it extracts.
 */
export function hasHeader(pageText, header) {
  const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ');
  const text = norm(pageText);
  const words = norm(header).trim().split(' ').filter(Boolean);
  if (words.length === 0) return true;
  for (let at = text.indexOf(words[0]); at !== -1; at = text.indexOf(words[0], at + 1)) {
    let pos = at + words[0].length;
    let ok = true;
    for (const w of words.slice(1)) {
      const found = text.indexOf(w, pos);
      if (found === -1 || found - pos > WINDOW) { ok = false; break; }
      pos = found + w.length;
    }
    if (ok) return true;
  }
  return false;
}

const orientationOf = (dir) => /^orientation:\s*(\w+)/m.exec(readFileSync(join(ROOT, 'templates', dir, 'meta.yaml'), 'utf8'))?.[1];

/** The header cells of every GFM table of a template body. */
export function columnHeaders(dir) {
  const lines = readFileSync(join(ROOT, 'templates', dir, 'body.en.md'), 'utf8').split('\n');
  const out = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (/^\|/.test(lines[i]) && /^\|\s*:?-{3,}/.test(lines[i + 1])) {
      for (const cell of lines[i].replace(/^\||\|$/g, '').split('|')) {
        const text = cell.replace(/\{\{[^}]*\}\}/g, '').replace(/[*`]/g, '').trim();
        if (text) out.push(text);
      }
    }
  }
  return out;
}

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>landscape</title></head><body style="margin:0"><div id="host"></div>
<script type="module">
import { parseMeta, parseBody, render } from '/packages/core/src/index.js';
import { buildNotice, printNotice } from '/packages/elements/dist/consent-notice-builder.js';
window.__mount = async (dir) => {
  const host = document.getElementById('host');
  host.replaceChildren();
  window.print = () => {};
  const [m, b] = await Promise.all(['meta.yaml', 'body.en.md'].map((f) => fetch('/templates/' + dir + '/' + f).then((r) => r.text())));
  const model = render({ meta: parseMeta(m), body: { en: parseBody(b) } }, {}, { lang: 'en', attribution: 'on' });
  const notice = buildNotice(document, model);
  host.append(notice);
  printNotice(notice);
  return model.orientation;
};
window.__ready = true;
</script></body></html>`;

const PDF_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pdf</title></head><body><script>window.__ready = true;</script></body></html>';

function pages(plant) {
  const pdfjs = pdfjsInfo();
  const out = {
    '/__landscape.html': PAGE, '/__pdf.html': PDF_PAGE,
    '/pdfjs/pdf.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.min.mjs'), 'utf8'),
    '/pdfjs/pdf.worker.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.worker.min.mjs'), 'utf8'),
  };
  if (plant) {
    const file = 'packages/elements/dist/consent-notice-builder.js';
    const bundle = readFileSync(join(ROOT, file), 'utf8');
    const planted = bundle.replace(/orientation === 'landscape' \? 'A4 landscape' : 'A4 portrait'/g, "'A4 portrait'");
    if (planted === bundle) throw new Error('could not plant: the page-size rule was not found in the built bundle');
    out[`/${file}`] = planted;
  }
  return out;
}

/** The size the print stylesheets ask for in @page, read from the page's style sheets ('' when there is none). */
const READ_PAGE_SIZE = () => {
  const sizes = [];
  const visit = (rules) => {
    for (const r of rules) {
      const text = r.cssText || '';
      if (/^@page/i.test(text)) { const m = /(?<![-\w])size:\s*([^;}]+)/i.exec(text); if (m) sizes.push(m[1].trim().toLowerCase()); }
      if (r.cssRules) visit(r.cssRules);
    }
  };
  for (const s of [...document.adoptedStyleSheets, ...document.styleSheets]) { try { visit(s.cssRules); } catch { /* a cross-origin sheet */ } }
  return sizes;
};

async function engineRun(R, engine, srv, dirs) {
  let browser;
  try {
    browser = await playwright()[engine].launch();
  } catch (e) {
    R.check(engine, `${engine} launches`, false, String(e.message).split('\n')[0]);
    return;
  }
  try {
    for (const dir of dirs) {
      const want = orientationOf(dir);
      const context = await browser.newContext({ viewport: { width: 900, height: 1200 } });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      await page.goto(`${srv.origin}/__landscape.html`);
      await page.waitForFunction(() => window.__ready === true);
      const model = await page.evaluate((d) => window.__mount(d), dir);
      const label = dir.split('-')[0].toUpperCase();
      R.check(engine, `${label}: the template asks for ${want}, and the document model carries it`, model === want, `template ${want}, model ${model}`);
      const sizes = await page.evaluate(READ_PAGE_SIZE);
      // An engine may write A4 portrait as a4: portrait is the default.
      const isSize = (s) => (want === 'landscape' ? s === 'a4 landscape' : s === 'a4' || s === 'a4 portrait');
      R.check(engine, `${label}: rule: the print stylesheet asks for ${want === 'landscape' ? 'A4 landscape' : 'A4 portrait'}`, sizes.length > 0 && sizes.every(isSize), `@page size ${JSON.stringify(sizes)}`);
      // The page the rule asks for, less its margins, is what the form has to fit into.
      const asked = sizes.some((s) => s.includes('landscape')) ? 'landscape' : 'portrait';
      const widthPx = Math.floor((SIZES[asked].w - MARGIN_MM) * MM);
      await page.setViewportSize({ width: widthPx, height: Math.floor(SIZES[asked].h * MM) });
      await page.emulateMedia({ media: 'print' });
      const fit = await page.evaluate((width) => {
        const root = document.querySelector('body > [data-bolday-print]');
        let widest = 0;
        for (const t of root.querySelectorAll('article table')) widest = Math.max(widest, t.getBoundingClientRect().right);
        return { ratio: widest / width, widest: Math.round(widest), headers: root.querySelectorAll('article th').length };
      }, widthPx);
      const needsTables = want === 'landscape';
      R.check(engine, `${label}: layout: no table is more than ${MAX_OVERFLOW} times the ${Math.round(widthPx / MM)} mm width of the page the rule asks for`,
        fit.ratio <= MAX_OVERFLOW && (!needsTables || fit.headers > 0), `${fit.headers} header cell(s); the widest table reaches ${fit.widest} px of ${widthPx}: ${fit.ratio.toFixed(2)} times`);
      await context.close();
    }
  } finally { await browser.close(); }
}

/** The text of each page of a PDF, read by pdf.js in a page of `browser`. */
async function pdfjsTexts(browser, srv, pdf) {
  const page = await browser.newPage();
  try {
    await page.goto(`${srv.origin}/__pdf.html`);
    return await page.evaluate(async (b64) => {
      const pdfjs = await import('/pdfjs/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), isEvalSupported: false }).promise;
      const out = [];
      for (let n = 1; n <= doc.numPages; n++) out.push((await (await doc.getPage(n)).getTextContent()).items.map((i) => i.str).join(' '));
      return out;
    }, pdf.toString('base64'));
  } finally { await page.close(); }
}

async function chromiumPdf(R, srv, dirs) {
  const browser = await playwright().chromium.launch();
  try {
    for (const dir of dirs) {
      const want = orientationOf(dir);
      const label = dir.split('-')[0].toUpperCase();
      const context = await browser.newContext({ viewport: { width: 900, height: 1200 } });
      const page = await context.newPage();
      await page.goto(`${srv.origin}/__landscape.html`);
      await page.waitForFunction(() => window.__ready === true);
      await page.evaluate((d) => window.__mount(d), dir);
      await page.emulateMedia({ media: 'print' });
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
      const { box, pages: count } = pdfPages(pdf);
      const landscape = box && box[0] > box[1];
      R.check('chromium', `${label}: PDF: ${count} page(s) on A4 ${want}`, Boolean(box) && (want === 'landscape' ? landscape : !landscape) && Math.abs(Math.max(...box) - 841.9) < 2, `page box ${JSON.stringify(box)}`);
      const headers = columnHeaders(dir);
      if (headers.length === 0) { await context.close(); continue; }
      const texts = await pdfjsTexts(browser, srv, pdf);
      const missing = headers.filter((h) => !texts.some((t) => hasHeader(t, h)));
      R.check('chromium', `${label}: PDF: every column header of the form's ${headers.length} is in the text`, missing.length === 0, `missing: ${missing.join(' | ')}`);
      await context.close();
    }
  } finally { await browser.close(); }
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const all = readdirSync(join(ROOT, 'templates')).filter((d) => d !== 'cnb-consent-notice').sort();
  const landscape = all.filter((d) => orientationOf(d) === 'landscape');
  R.check('node', 'the templates that ask for landscape are the five the print tests expect', JSON.stringify(landscape) === JSON.stringify([...LANDSCAPE].sort()), `templates say ${landscape.join(', ')}`);
  const dirs = [...LANDSCAPE, ...PORTRAIT_SAMPLES];
  const srv = await startServer({ pages: pages(plant) });
  try {
    for (const engine of engines) {
      try {
        await engineRun(R, engine, srv, dirs);
        if (engine === 'chromium') await chromiumPdf(R, srv, dirs);
        else R.na(engine, 'PDF: every column header is in the text, on landscape pages', `${engine} cannot print to a PDF from a test; the rule and layout rows above are the whole test here`);
      } catch (e) {
        R.check(engine, `${engine} ran`, false, e.message);
      }
    }
  } finally { await srv.close(); }
  return R.rows;
}

await standalone({ ID, run }, import.meta.url);
