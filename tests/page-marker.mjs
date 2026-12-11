#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-25 the page line prints on every page. A form that runs over several pages prints its form ID and its state ("Form
// BOLDAY-T03-V1 (draft, under legal review)") at the top of every page, not once at the end, so no page of a form is
// without it. The print copy is wrapped in a table whose header holds that line; a browser repeats a table's header on every
// page the table spans, and the header takes its own room, so it never sits on the text. (A fixed-position block repeats too,
// but lands on the text; an @page margin box prints in Chromium only: see packages/elements/src/print.js.)
//
// What is checked, per engine:
//   structure   (every engine) the print copy holds the line as the header of a table that wraps the notice, in print media
//               that header is a repeating header group, and a table cell of the form keeps its padding;
//   PDF         (Chromium) for all 22 templates and the consent notice, a PDF made with page.pdf() has the line as the FIRST
//               text row of every page (read with pdf.js by position, so the form line that prints in the flow cannot stand in
//               for it), the form line also prints once in the flow, and the line takes no room: the form runs over as many pages
//               as the same form printed without the line. The four named forms (T03 two pages, T06 three, the consent notice two,
//               TD3 one) also have their page counts fixed;
//   window      (Chromium) print-mode="window" opens a popup whose copy is wrapped the same way and passes the same PDF checks;
//   Firefox     the same PDF check, with Firefox printing to a file (print.print_to_file); where Firefox writes no PDF in this
//               setting the check reports n/a and says so;
//   WebKit      has no way to print to a PDF from a test: n/a, with that reason. Whether it repeats the header is not measured.
//
//   node tests/page-marker.mjs [--engines=…] [--plant]
//   --plant  serves a print.js whose page line is in the table's body, not its header (so it prints on page 1 only): must fail
//            the structure check and, in Chromium, the first-row PDF check of every form that runs over two pages

import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, ROOT } from './server.mjs';
import { Results, playwright, standalone } from './lib.mjs';
import { pdfjsInfo } from './pdfjs.mjs';

export const ID = 'BT-25';
export const TITLE = 'the page line prints on every page';

const STATE = '(draft, under legal review)';
const lineOf = (formId) => `Form ${formId} ${STATE}`;
/** Whitespace and every kind of hyphen out, so the comparison survives how a PDF writer lays out text. */
const bare = (s) => s.replace(/[\s­‐-―−--]/g, '');

/** The four forms whose page counts are fixed here (the consent notice is built by the element, every other form from its template). */
const NAMED = {
  't03-optional-consent-form': { name: 'T03', pages: 2 },
  't06-data-protection-annexure': { name: 'T06', pages: 3 },
  'cnb-consent-notice': { name: 'consent notice', pages: 2 },
  'td3-request-to-a-business': { name: 'TD3', pages: 1 },
};

/** Every form in templates/: its ID is read from its meta.yaml. */
export function allCases() {
  const dir = join(ROOT, 'templates');
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().map((name) => {
    const formId = /^id:\s*(\S+)/m.exec(readFileSync(join(dir, name, 'meta.yaml'), 'utf8'))?.[1];
    if (!formId) throw new Error(`templates/${name}/meta.yaml has no id`);
    const named = NAMED[name];
    return { name: named?.name ?? formId.replace(/^BOLDAY-/, '').replace(/-V\d+$/, ''), kind: name === 'cnb-consent-notice' ? 'notice' : 'template', dir: name, formId, pages: named?.pages ?? null };
  });
}

export const CASES = allCases();
/** The forms the slower engines (Firefox, WebKit) and the window check run: the named four. */
const NAMED_CASES = CASES.filter((c) => c.pages !== null);

const NOTICE_VALUES = {
  'business.name': 'Sample Stationers', 'business.phone': '5550100100', purpose: 'To hand over a parcel to the right person',
  documents: [{ name: 'Photo ID copy', purpose: 'To check who collects a parcel' }], durationDays: '30', 'officer.sameAsBusiness': true, 'officer.name': 'Asha Example',
};

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>page line</title></head><body style="margin:0"><div id="host"></div>
<script type="module">
import { parseMeta, parseBody, render } from '/packages/core/src/index.js';
import { buildNotice, printNotice } from '/packages/elements/dist/consent-notice-builder.js';
window.__mount = async (c, noticeValues, stub, opts = {}) => {
  const host = document.getElementById('host');
  host.replaceChildren();
  if (stub) window.print = () => {};
  // a popup that stays open and never prints, so the test can read it and make a PDF of it
  if (opts.window) { const open = window.open.bind(window); window.open = (...a) => { const w = open(...a); if (w) { w.print = () => {}; w.close = () => {}; } return w; }; }
  if (c.kind === 'notice') {
    const el = document.createElement('bolday-consent-notice-builder');
    host.append(el);
    for (let i = 0; i < 100 && !el.shadowRoot?.querySelector('[data-key]'); i++) await new Promise((r) => setTimeout(r, 20));
    if (opts.window) el.setAttribute('print-mode', 'window');
    el.setTemplate(noticeValues);
    const f = el.shadowRoot.querySelector('[data-key="customer.name"]');
    if (f) { f.value = 'Ravi Sample'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); }
    if (opts.noLine) el.shadowRoot.querySelector('.bcnb-notice')?.removeAttribute('data-page-line');
    return el.print() === true;
  }
  const [m, b] = await Promise.all(['meta.yaml', 'body.en.md'].map((f) => fetch('/templates/' + c.dir + '/' + f).then((r) => r.text())));
  const model = render({ meta: parseMeta(m), body: { en: parseBody(b) } }, {}, { lang: 'en', attribution: 'on' });
  const notice = buildNotice(document, model);
  host.append(notice);
  if (opts.noLine) notice.removeAttribute('data-page-line');
  printNotice(notice, opts.window ? { mode: 'window' } : {});
  return true;
};
window.__ready = true;
</script></body></html>`;

const PDF_PAGE = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pdf</title></head><body><script>window.__ready = true;</script></body></html>';

/** Served pages; `plant` swaps in a print.js whose page line is in the table's body, so it prints once and does not repeat. */
function pages(plant) {
  const pdfjs = pdfjsInfo();
  const out = {
    '/__marker.html': PAGE, '/__pdf.html': PDF_PAGE,
    '/pdfjs/pdf.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.min.mjs'), 'utf8'),
    '/pdfjs/pdf.worker.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.worker.min.mjs'), 'utf8'),
  };
  if (plant) {
    const bundle = readFileSync(join(ROOT, 'packages/elements/dist/consent-notice-builder.js'), 'utf8');
    const planted = bundle.replace('table.createTHead().insertRow().insertCell()', 'table.createTBody().insertRow().insertCell()');
    if (planted === bundle) throw new Error('could not plant: the page-line header was not found in the built bundle');
    out['/packages/elements/dist/consent-notice-builder.js'] = planted;
  }
  return out;
}

/**
 * The text rows of each page of a PDF, top row first, read by pdf.js in a Chromium page: [[string]]. A row is the text items
 * that share a baseline (within 2 units), left to right.
 */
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
      out.push(rows.map((r) => r.items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')));
    }
    return out;
  }, pdf.toString('base64'));
}

async function newReader(context, srv) {
  const reader = await context.newPage();
  await reader.goto(`${srv.origin}/__pdf.html`);
  return reader;
}

/**
 * The structure of one print copy: the page line is the header of a table that wraps the notice, in print media the header is a
 * repeating header group, and a table cell of the form keeps its padding (the wrapper's own cells are the only ones reset).
 * `where` is the document that holds the copy: the test page (inline) or the popup (print-mode="window"); `rootSel` is the
 * selector of the element that holds the table.
 */
async function structure(R, engine, where, c, { label = '', rootSel = 'body > [data-bolday-print]' } = {}) {
  await where.emulateMedia({ media: 'print' });
  const out = await where.evaluate(([formId, rootSel]) => {
    const root = document.querySelector(rootSel);
    const table = root?.querySelector(':scope > table.bcnb-print-table');
    const cell = table?.querySelector(':scope > thead > tr > td.bcnb-page-line');
    const body = table?.querySelector(':scope > tbody td > article.bcnb-notice');
    const head = table?.querySelector(':scope > thead');
    const inner = body?.querySelector('td');
    return {
      hasTable: Boolean(table), line: cell?.textContent ?? null, wraps: Boolean(body) && body.dataset.formId === formId,
      display: head ? getComputedStyle(head).display : null,
      padding: inner ? getComputedStyle(inner).paddingTop : null,
      wrapperPadding: cell ? getComputedStyle(cell).paddingLeft : null,
    };
  }, [c.formId, rootSel]);
  const ok = out.hasTable && out.line === lineOf(c.formId) && out.wraps && out.display === 'table-header-group';
  R.check(engine, `${c.name}${label}: print copy: the page line is the header of a table that wraps the notice, and it repeats`, ok,
    `table ${out.hasTable}, line ${JSON.stringify(out.line)}, wraps ${out.wraps}, header display ${out.display}`);
  // The wrapper's reset must not reach the form's own tables: a body cell keeps the padding the notice gives it.
  if (out.padding !== null) {
    R.check(engine, `${c.name}${label}: a cell of the form's own table keeps its padding in print`, out.padding !== '0px', `padding-top of the first cell ${out.padding}`);
  }
}

/**
 * The checks on the pages of a PDF, as rows from pdfRows(): the line is the first row of every page, the form line prints once
 * more in the flow, the form runs over the pages it should, and the line takes no room (`bare`: the page count of the same form
 * printed without the line).
 */
function everyPage(R, engine, c, pages, source, bare0) {
  const want = bare(lineOf(c.formId));
  const wrong = pages.map((rows, i) => (bare(rows[0] ?? '') === want ? null : i + 1)).filter(Boolean);
  R.check(engine, `${c.name}: PDF${source}: the first line of every page is "${lineOf(c.formId)}"`, wrong.length === 0,
    `${pages.length} page(s); page(s) whose first line is not the page line: ${wrong.join(', ') || 'none'}; first lines: ${pages.map((r) => JSON.stringify(r[0] ?? '')).join(' | ')}`);
  const inFlow = pages.reduce((n, rows) => n + bare(rows.slice(1).join('')).split(want).length - 1, 0);
  R.check(engine, `${c.name}: PDF${source}: the form line prints once in the flow`, inFlow === 1, `${inFlow} time(s) after the first line of each page`);
  if (c.pages !== null) R.check(engine, `${c.name}: PDF${source}: ${c.pages} page(s)`, pages.length === c.pages, `${pages.length} page(s)`);
  if (bare0 !== undefined) R.check(engine, `${c.name}: PDF${source}: the page line takes no room (same page count as without it)`, pages.length === bare0, `${pages.length} page(s) with the line, ${bare0} without`);
}

async function chromiumRun(R, srv, plant) {
  const browser = await playwright().chromium.launch();
  try {
    const reader = await newReader(await browser.newContext(), srv);
    const printInline = async (c, opts = {}) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 1200 } });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      await page.goto(`${srv.origin}/__marker.html`);
      await page.waitForFunction(() => window.__ready === true);
      return { context, page, printed: page.evaluate(([c, v, o]) => window.__mount(c, v, !o.window, o), [c, NOTICE_VALUES, opts]) };
    };
    for (const c of CASES) {
      // the same form without its page line: how many pages it needs on its own
      const plain = await printInline(c, { noLine: true });
      await plain.printed;
      const without = (await pdfRows(reader, await plain.page.pdf({ preferCSSPageSize: true, printBackground: true }))).length;
      await plain.context.close();

      const { context, page, printed } = await printInline(c);
      R.check('chromium', `${c.name}: printed`, (await printed) === true);
      await structure(R, 'chromium', page, c);
      const pages = await pdfRows(reader, await page.pdf({ preferCSSPageSize: true, printBackground: true }));
      everyPage(R, 'chromium', c, pages, '', without);
      await context.close();
    }
    // print-mode="window": the popup holds the same wrapped copy and prints the same pages
    const popupPdf = async (c, opts) => {
      const context = await browser.newContext({ viewport: { width: 900, height: 1200 } });
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      await page.goto(`${srv.origin}/__marker.html`);
      await page.waitForFunction(() => window.__ready === true);
      const [popup] = await Promise.all([
        context.waitForEvent('page'),
        page.evaluate(([c, v, o]) => window.__mount(c, v, true, { window: true, ...o }), [c, NOTICE_VALUES, opts]),
      ]);
      await popup.waitForLoadState();
      return { context, popup };
    };
    for (const c of NAMED_CASES) {
      const plain = await popupPdf(c, { noLine: true });
      const without = (await pdfRows(reader, await plain.popup.pdf({ preferCSSPageSize: true, printBackground: true }))).length;
      await plain.context.close();
      const { context, popup } = await popupPdf(c, {});
      await structure(R, 'chromium', popup, c, { label: ' (window)', rootSel: 'body' });
      const pages = await pdfRows(reader, await popup.pdf({ preferCSSPageSize: true, printBackground: true }));
      everyPage(R, 'chromium', { ...c, pages: null }, pages, ' (window)', without);
      await context.close();
    }
  } finally { await browser.close(); }
}

/** Waits until Firefox's print file is complete: its size is the same on two polls and it ends with %%EOF. */
async function settledFile(target) {
  let last = -1;
  for (let i = 0; i < 100; i++) {
    if (existsSync(target)) {
      const size = statSync(target).size;
      if (size > 0 && size === last) {
        const bytes = readFileSync(target);
        if (bytes.subarray(-1024).toString('latin1').includes('%%EOF')) return bytes;
      }
      last = size;
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}

// print-mode="window" (the popup) is run in Chromium only; elsewhere the row says so, so the register can tell a stated limit from a miss.
const WINDOW_NA = 'print-mode="window" is measured in Chromium only; this engine runs the inline print copy';

async function firefoxRun(R, srv) {
  let browser;
  let chromium;
  const dir = mkdtempSync(join(tmpdir(), 'bt25-'));
  try {
    const target = join(dir, 'print.pdf');
    browser = await playwright().firefox.launch({
      firefoxUserPrefs: { 'print.always_print_silent': true, 'print.show_print_progress': false, 'print.print_to_file': true, 'print.print_to_filename': target },
    });
    chromium = await playwright().chromium.launch();
    const reader = await newReader(await chromium.newContext(), srv);
    for (const c of NAMED_CASES) {
      // Structure first, on a page whose window.print() does nothing: a real print removes the print copy again (afterprint)
      // before anything can look at it.
      const check = await browser.newPage({ viewport: { width: 900, height: 1200 } });
      check.setDefaultTimeout(20000);
      await check.goto(`${srv.origin}/__marker.html`);
      await check.waitForFunction(() => window.__ready === true);
      const stubbed = await check.evaluate(([c, v]) => window.__mount(c, v, true), [c, NOTICE_VALUES]);
      R.check('firefox', `${c.name}: printed`, stubbed === true);
      await structure(R, 'firefox', check, c);
      await check.close();
      // Then a second page that prints for real, to a file. window.print() must not be able to hold the whole run.
      const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
      page.setDefaultTimeout(20000);
      await page.goto(`${srv.origin}/__marker.html`);
      await page.waitForFunction(() => window.__ready === true);
      const timeout = new Promise((_r, rej) => setTimeout(() => rej(new Error('window.print() did not return within 60 s')), 60000));
      await Promise.race([page.evaluate(([c, v]) => window.__mount(c, v, false), [c, NOTICE_VALUES]), timeout]);
      // Firefox prints to the file named in print.print_to_filename when window.print() runs silently. Where it writes none
      // (a build with no print backend), the PDF check is n/a and says what happened.
      const pdf = await settledFile(target);
      if (pdf) {
        rmSync(target, { force: true });
        everyPage(R, 'firefox', c, await pdfRows(reader, pdf), ' (Firefox print to file)');
      } else {
        R.na('firefox', `${c.name}: PDF: the first line of every page is the page line`, 'Firefox wrote no PDF when asked to print to a file in this setting, so whether it repeats the header on each page was not measured; the structure check above is the whole test here');
      }
      R.na('firefox', `${c.name}: PDF (window): the first line of every page is the page line`, WINDOW_NA);
      await page.close();
    }
  } finally {
    await browser?.close();
    await chromium?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function webkitRun(R, srv) {
  let browser;
  try {
    browser = await playwright().webkit.launch();
  } catch (e) {
    R.check('webkit', 'webkit launches', false, String(e.message).split('\n')[0]);
    return;
  }
  try {
    for (const c of NAMED_CASES) {
      const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
      page.setDefaultTimeout(20000);
      await page.goto(`${srv.origin}/__marker.html`);
      await page.waitForFunction(() => window.__ready === true);
      const printed = await page.evaluate(([c, v]) => window.__mount(c, v, true), [c, NOTICE_VALUES]);
      R.check('webkit', `${c.name}: printed`, printed === true);
      await structure(R, 'webkit', page, c);
      R.na('webkit', `${c.name}: PDF: the first line of every page is the page line`, 'WebKit cannot print to a PDF from a test, so whether it repeats the header on each page was not measured; the structure check above is the whole test here');
      R.na('webkit', `${c.name}: PDF (window): the first line of every page is the page line`, WINDOW_NA);
      await page.close();
    }
  } finally { await browser.close(); }
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer({ pages: pages(plant) });
  try {
    for (const engine of engines) {
      try {
        if (engine === 'chromium') await chromiumRun(R, srv, plant);
        else if (engine === 'firefox') await firefoxRun(R, srv);
        else if (engine === 'webkit') await webkitRun(R, srv);
      } catch (e) {
        R.check(engine, `${engine} ran`, false, e.message);
      }
    }
  } finally { await srv.close(); }
  return R.rows;
}

await standalone({ ID, run }, import.meta.url);
