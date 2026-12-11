#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-27. A printed form shows each thing once and carries no stray mark. Three faults that showed on the printed request
// form (TD3), and could on any form, are checked here on every form:
//   - a signature line has one label: the role it was given ("Your signature", "Date (dd/mm/yyyy)"), not that and a generic
//     "Signature & date" under it;
//   - a write-on rule prints with its row label or column head and nothing else: the small caption under a blank (the field's
//     label, a placeholder) does not print. It stays on screen;
//   - a list of one plain item (a legal-basis line such as "Your right · Act s.11–14") prints as a plain line, not a lone bullet.
//
// None of this is a change to a template's text, so no form version changes: V<n> tracks the template's text, and the print chrome
// around it (captions, markers, bullets) is not versioned.
//
// What is checked, per engine (the print copy of every form, in print media):
//   DOM   no signature line carries a second label; every blank's caption is hidden in the print (its room stays); every single plain item list
//         has no marker. For TD3 each of the three has something to test (the form has blanks, signature lines and a
//         one-item list), so none passes by finding nothing.
//   PDF   (Chromium) the text of every page of TD3: no "Signature & date", no placeholder caption under a blank
//         ("(leave blank for all of it)"), "What is wrong" once (the column head), and no bullet on the "Your right" line; and
//         no form's PDF carries "Signature & date".
//
//   node tests/print-quality.mjs [--engines=…] [--plant]
//   --plant  serves a build with the three faults put back: the generic caption under each signature, the blank captions
//            printed, the one-item list's marker kept. Every check must fail.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, ROOT } from './server.mjs';
import { Results, playwright, standalone } from './lib.mjs';
import { pdfjsInfo } from './pdfjs.mjs';
import { CASES } from './page-marker.mjs';

export const ID = 'BT-27';
export const TITLE = 'a printed form shows each label once, no placeholder caption and no lone bullet';

const NAMED_CASES = CASES.filter((c) => c.pages !== null);

const NOTICE_VALUES = {
  'business.name': 'Sample Stationers', 'business.phone': '5550100100', purpose: 'To hand over a parcel to the right person',
  documents: [{ name: 'Photo ID copy', purpose: 'To check who collects a parcel' }], durationDays: '30', 'officer.sameAsBusiness': true, 'officer.name': 'Asha Example',
};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>print quality</title></head><body style="margin:0"><div id="host"></div>
<script type="module">
import { parseMeta, parseBody, render } from '/packages/core/src/index.js';
import { buildNotice, printNotice } from '/packages/elements/dist/consent-notice-builder.js';
window.__mount = async (c, noticeValues) => {
  const host = document.getElementById('host');
  host.replaceChildren();
  window.print = () => {};
  if (c.kind === 'notice') {
    const el = document.createElement('bolday-consent-notice-builder');
    host.append(el);
    for (let i = 0; i < 100 && !el.shadowRoot?.querySelector('[data-key]'); i++) await new Promise((r) => setTimeout(r, 20));
    el.setTemplate(noticeValues);
    const f = el.shadowRoot.querySelector('[data-key="customer.name"]');
    if (f) { f.value = 'Ravi Sample'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); }
    return el.print() === true;
  }
  const [m, b] = await Promise.all(['meta.yaml', 'body.en.md'].map((f) => fetch('/templates/' + c.dir + '/' + f).then((r) => r.text())));
  const model = render({ meta: parseMeta(m), body: { en: parseBody(b) } }, {}, { lang: 'en', attribution: 'on' });
  const notice = buildNotice(document, model);
  host.append(notice);
  printNotice(notice, {});
  return true;
};
window.__ready = true;
</script></body></html>`;

const PDF_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pdf</title></head><body><script>window.__ready = true;</script></body></html>';

/** The three faults put back in the built bundle; each replacement must find its text, or the plant is not a plant. */
const PLANTS = [
  ['the generic signature caption', 'sig.append(space, name, role);', "const date = doc.createElement('span'); date.className = 'bcnb-sig-date'; date.textContent = 'Signature & date'; sig.append(space, name, role, date);"],
  ['the blank captions printed', '.bcnb-notice .bcnb-blank-label { visibility: hidden; }', '.bcnb-notice .bcnb-blank-label { visibility: visible; }'],
  ['the lone bullet', '.bcnb-notice ul.bcnb-single { list-style: none; padding-inline-start: 0; }', '.bcnb-notice ul.bcnb-single { }'],
];

function pages(plant) {
  const pdfjs = pdfjsInfo();
  const out = {
    '/__quality.html': PAGE, '/__pdf.html': PDF_PAGE,
    '/pdfjs/pdf.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.min.mjs'), 'utf8'),
    '/pdfjs/pdf.worker.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.worker.min.mjs'), 'utf8'),
  };
  if (plant) {
    let bundle = readFileSync(join(ROOT, 'packages/elements/dist/consent-notice-builder.js'), 'utf8');
    for (const [what, from, to] of PLANTS) {
      const next = bundle.replace(from, to);
      if (next === bundle) throw new Error(`could not plant ${what}: its text was not found in the built bundle`);
      bundle = next;
    }
    out['/packages/elements/dist/consent-notice-builder.js'] = bundle;
  }
  return out;
}

/** The text rows of each page of a PDF, top row first: [[{s: the row's text, x: where it starts}]]. */
async function pdfRows(reader, pdf) {
  return reader.evaluate(async (b64) => {
    const pdfjs = await import('/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), isEvalSupported: false }).promise;
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.filter((i) => i.str.trim() !== '').map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5] }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const rows = [];
      for (const it of items) {
        const row = rows.at(-1);
        if (row && Math.abs(row.y - it.y) <= 2) row.items.push(it); else rows.push({ y: it.y, items: [it] });
      }
      out.push(rows.map((r) => ({ s: r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' '), x: r.items[0].x })));
    }
    return out;
  }, pdf.toString('base64'));
}

/** The DOM checks of one printed form, in print media. */
async function domChecks(R, engine, page, c) {
  await page.emulateMedia({ media: 'print' });
  const out = await page.evaluate(() => {
    const root = document.querySelector('body > [data-bolday-print]');
    if (!root) return null;
    const sigs = [...root.querySelectorAll('.bcnb-sig')];
    const labels = [...root.querySelectorAll('.bcnb-blank-label')];
    const lone = [...root.querySelectorAll('ul')].filter((ul) => ul.children.length === 1 && !ul.firstElementChild.classList.contains('bcnb-tick'));
    return {
      sigs: sigs.length,
      sigBad: sigs.filter((s) => s.querySelector('.bcnb-sig-date') || [...s.children].some((x) => x.textContent.trim() === 'Signature & date') || s.children.length !== 3).length,
      labels: labels.length,
      labelsShown: labels.filter((l) => { const st = getComputedStyle(l); return st.display !== 'none' && st.visibility !== 'hidden'; }).length,
      lone: lone.length,
      loneMarked: lone.filter((ul) => getComputedStyle(ul.firstElementChild).listStyleType !== 'none').length,
    };
  });
  if (!out) { R.check(engine, `${c.name}: print: the print copy is there`, false, 'no print copy in the page'); return; }
  const td3 = c.name === 'TD3';
  R.check(engine, `${c.name}: print: every signature line has one label`, out.sigBad === 0 && (!td3 || out.sigs > 0),
    `${out.sigs} signature line(s), ${out.sigBad} with a second label`);
  R.check(engine, `${c.name}: print: no placeholder caption under a blank`, out.labelsShown === 0 && (!td3 || out.labels > 0),
    `${out.labels} blank caption(s), ${out.labelsShown} shown`);
  R.check(engine, `${c.name}: print: no single-item list prints a bullet`, out.loneMarked === 0 && (!td3 || out.lone > 0),
    `${out.lone} one-item list(s), ${out.loneMarked} with a marker`);
}

async function mount(browser, srv, c) {
  const context = await browser.newContext({ viewport: { width: 900, height: 1200 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  await page.goto(`${srv.origin}/__quality.html`);
  await page.waitForFunction(() => window.__ready === true);
  const printed = await page.evaluate(([c, v]) => window.__mount(c, v), [c, NOTICE_VALUES]);
  return { context, page, printed };
}

async function chromiumRun(R, srv) {
  const browser = await playwright().chromium.launch();
  try {
    const readerContext = await browser.newContext();
    const reader = await readerContext.newPage();
    await reader.goto(`${srv.origin}/__pdf.html`);
    for (const c of CASES) {
      const { context, page, printed } = await mount(browser, srv, c);
      R.check('chromium', `${c.name}: printed`, printed === true);
      await domChecks(R, 'chromium', page, c);
      const rows = (await pdfRows(reader, await page.pdf({ preferCSSPageSize: true, printBackground: true }))).flat();
      const text = rows.map((r) => r.s).join('\n');
      R.check('chromium', `${c.name}: PDF: no "Signature & date" under a signature line`, !/Signature & date/.test(text), `${(text.match(/Signature & date/g) ?? []).length} occurrence(s)`);
      if (c.name === 'TD3') {
        const count = (re) => (text.match(re) ?? []).length;
        R.check('chromium', 'TD3: PDF: no placeholder caption under a blank', !/leave blank for all of it/.test(text) && count(/What is wrong/g) === 1 && count(/What it should be/g) === 1,
          `"leave blank for all of it" ${count(/leave blank for all of it/g)}, "What is wrong" ${count(/What is wrong/g)} (the column head: 1), "What it should be" ${count(/What it should be/g)} (1)`);
        // A bullet is a vector mark in the PDF, not text; what shows it is the indent. The "Your right" line starts where the title does.
        const right = rows.find((r) => /Your right/.test(r.s));
        const title = rows.find((r) => /Request to a Business About/.test(r.s));
        R.check('chromium', 'TD3: PDF: the "Your right" line is a plain line, flush with the title (no bullet indent)', Boolean(right && title) && Math.abs(right.x - title.x) < 1,
          `the line starts at x ${right?.x?.toFixed(1)}, the title at x ${title?.x?.toFixed(1)}`);
        R.check('chromium', 'TD3: PDF: the print holds a "Your signature" and a "Date (dd/mm/yyyy)" label', count(/Your signature/g) === 1 && count(/Date \(dd\/mm\/yyyy\)/g) >= 1,
          `"Your signature" ${count(/Your signature/g)}, "Date (dd/mm/yyyy)" ${count(/Date \(dd\/mm\/yyyy\)/g)}`);
      }
      await context.close();
    }
    await readerContext.close();
  } finally { await browser.close(); }
}

async function otherRun(R, srv, engine) {
  let browser;
  try {
    browser = await playwright()[engine].launch();
  } catch (e) {
    R.check(engine, `${engine} launches`, false, String(e.message).split('\n')[0]);
    return;
  }
  try {
    for (const c of NAMED_CASES) {
      const { context, page, printed } = await mount(browser, srv, c);
      R.check(engine, `${c.name}: printed`, printed === true);
      await domChecks(R, engine, page, c);
      await context.close();
    }
  } finally { await browser.close(); }
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer({ pages: pages(plant) });
  try {
    for (const engine of engines) {
      try {
        if (engine === 'chromium') await chromiumRun(R, srv);
        else await otherRun(R, srv, engine);
      } catch (e) {
        R.check(engine, `${engine} ran`, false, e.message);
      }
    }
  } finally { await srv.close(); }
  return R.rows;
}

await standalone({ ID, run }, import.meta.url);
