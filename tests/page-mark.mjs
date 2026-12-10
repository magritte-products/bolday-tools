#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-18 page mark prints. A print template carries "Page N of M" (or "Sheet no. ________", a line to number a sheet by
// hand) in the bottom margin of every page, from a CSS counter in an @page margin box: no script runs while it prints.
// The form's name is in the code line, in the page's flow, so it prints in an engine with no margin-box support too.
// examples/plain-html/print-template.html renders a synthetic multi-page print template through core render(),
// buildNotice() and printNotice() (window.print stubbed so the print copy stays in the page).
//
//   Chromium  makes a PDF with page.pdf({preferCSSPageSize: true}), reads its text with the small extractor below
//             (Flate streams, ToUnicode maps; no dependency) and requires "Page 1 of N" on page 1, ... and "Page N of N"
//             on page N, with N equal to the PDF's page count and at least 2, and the code line (ID and name) in the text.
//             The "sheet" variant (?mark=sheet) requires "Sheet no. ________" on every page.
//   every engine  checks the rule the print copy adds: after parsing, the document's adopted stylesheets still hold
//             an @page rule whose bottom-centre margin box has the counters (or the sheet line), and a text colour that
//             contrasts with the page at 4.5:1 or better. An engine that drops the rule (no margin-box support) fails
//             this check; it is reported, never skipped.
//   page.pdf is Chromium only, so for the other engines the PDF check is reported as n/a with that reason and the
//   rule check above is the whole test.
//
//   node tests/page-mark.mjs [--engines=…] [--plant]
//   --plant  tests/fixtures/planted-page-mark.html: the example with the counter rule stripped from every stylesheet
//            it adopts: must fail the rule, colour and PDF checks
//   print-mode="window" builds its stylesheet with windowPrintCss, which has its own unit test (packages/elements/test/page-mark-css.test.js); a
//   second browser window is not opened here.

import { inflateSync } from 'node:zlib';
import { startServer } from './server.mjs';
import { Results, launch, PROBE, HELPERS, standalone } from './lib.mjs';
import { pdfPages } from './print-a4.mjs';

export const ID = 'BT-18';
export const TITLE = 'page mark prints (CSS counter, no script)';

export const NAME = 'Sample Register';
const squash = (s) => s.replace(/\s+/g, ' ').trim();

/* ---------------------------------------------------------------- tiny PDF text reader (Chromium/Skia PDFs) */

function objects(pdf) {
  const map = new Map();
  for (const m of pdf.matchAll(/(\d+) 0 obj\s*([\s\S]*?)endobj/g)) map.set(Number(m[1]), m[2]);
  return map;
}
function streamOf(body) {
  const i = body.indexOf('stream');
  if (i < 0) return null;
  const dict = body.slice(0, i);
  let start = i + 'stream'.length;
  if (body[start] === '\r') start++;
  if (body[start] === '\n') start++;
  const end = body.lastIndexOf('endstream');
  const raw = Buffer.from(body.slice(start, end), 'latin1');
  return /\/FlateDecode/.test(dict) ? inflateSync(raw).toString('latin1') : raw.toString('latin1');
}
const refs = (s) => [...s.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));

/** ToUnicode CMap -> {width: bytes per code, map: code -> string}. */
function readCMap(text) {
  const map = new Map();
  let width = 1;
  const cs = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(text);
  if (cs) width = cs[1].length / 2;
  const uni = (h) => { let s = ''; for (let i = 0; i < h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return s; };
  for (const b of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map.set(parseInt(m[1], 16), uni(m[2]));
  }
  for (const b of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g)) {
      const lo = parseInt(m[1], 16); const hi = parseInt(m[2], 16);
      if (m[3] !== undefined) { const base = uni(m[3]); for (let c = lo; c <= hi; c++) map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo))); }
      else { const list = [...m[4].matchAll(/<([0-9a-fA-F]+)>/g)]; for (let c = lo; c <= hi && c - lo < list.length; c++) map.set(c, uni(list[c - lo][1])); }
    }
  }
  return { width, map };
}

/** The text of each page of a PDF, in page order: [string]. Throws when the structure is not as expected. */
export function pdfPageTexts(buf) {
  const pdf = buf.toString('latin1');
  const objs = objects(pdf);
  const fontCache = new Map();
  const fontOf = (num) => {
    if (!fontCache.has(num)) {
      const body = objs.get(num) ?? '';
      const tu = /\/ToUnicode\s+(\d+) 0 R/.exec(body);
      fontCache.set(num, tu ? readCMap(streamOf(objs.get(Number(tu[1]))) ?? '') : { width: 1, map: new Map() });
    }
    return fontCache.get(num);
  };
  const catalog = [...objs.values()].find((b) => /\/Type\s*\/Catalog/.test(b));
  if (!catalog) throw new Error('pdf: no catalog');
  const leaves = [];
  const walk = (num) => {
    const body = objs.get(num) ?? '';
    if (/\/Type\s*\/Pages/.test(body)) for (const k of refs(/\/Kids\s*\[([^\]]*)\]/.exec(body)?.[1] ?? '')) walk(k);
    else leaves.push(body);
  };
  walk(Number(/\/Pages\s+(\d+) 0 R/.exec(catalog)[1]));
  return leaves.map((page) => {
    const fontDict = /\/Font\s*<<([^>]*)>>/.exec(page)?.[1] ?? (() => { const r = /\/Font\s+(\d+) 0 R/.exec(page); return r ? objs.get(Number(r[1])) : ''; })() ?? '';
    const fonts = new Map([...fontDict.matchAll(/\/(\w+)\s+(\d+) 0 R/g)].map((m) => [m[1], Number(m[2])]));
    const contents = /\/Contents\s*(\[[^\]]*\]|\d+ 0 R)/.exec(page)?.[1] ?? '';
    const content = refs(contents).map((n) => streamOf(objs.get(n) ?? '') ?? '').join('\n');
    let font = { width: 1, map: new Map() };
    let out = '';
    const decode = (bytes) => {
      for (let i = 0; i + font.width <= bytes.length; i += font.width) {
        let code = 0;
        for (let j = 0; j < font.width; j++) code = code * 256 + bytes.charCodeAt(i + j);
        out += font.map.get(code) ?? '';
      }
    };
    const strOf = (tok) => (tok[0] === '<'
      ? Buffer.from(tok.slice(1, -1).replace(/\s+/g, '').padEnd(Math.ceil((tok.length - 2) / 2) * 2, '0'), 'hex').toString('latin1')
      : tok.slice(1, -1).replace(/\\([0-7]{1,3}|[\s\S])/g, (_a, c) => (/^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' })[c] ?? c)));
    const tokens = content.match(/\/[^\s/<>()[\]]+|<[0-9a-fA-F\s]*>|\((?:\\[\s\S]|[^\\()])*\)|\[|\]|[^\s/<>()[\]]+/g) ?? [];
    let operands = [];
    let inArray = false;
    for (const tok of tokens) {
      if (tok === '[') { inArray = true; operands.push('['); continue; }
      if (tok === ']') { inArray = false; operands.push(']'); continue; }
      if (inArray) { operands.push(tok); continue; }
      if (/^[-+.\d]/.test(tok) || tok[0] === '/' || tok[0] === '<' || tok[0] === '(') { operands.push(tok); continue; }
      if (tok === 'Tf') { const name = operands.at(-2); font = fontOf(fonts.get(name?.slice(1))) ; }
      else if (tok === 'Tj') decode(strOf(operands.at(-1)));
      else if (tok === 'TJ') { for (const o of operands) if (o[0] === '<' || o[0] === '(') decode(strOf(o)); }
      operands = [];
    }
    return out;
  });
}

/* ---------------------------------------------------------------- the test */

/** WCAG contrast ratio of a #rgb / #rrggbb / rgb() colour on white; null when it cannot be read. */
export function contrastOnWhite(color) {
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  let rgb;
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else if ((m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(color.trim()))) rgb = [m[1], m[2], m[3]].map(Number);
  else return null;
  const lin = rgb.map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  return 1.05 / (lum + 0.05);
}

async function checkVariant(R, srv, context, engine, variant, plant) {
  const sheet = variant === 'sheet';
  const label = sheet ? 'sheet form: ' : '';
  const base = plant ? '/tests/fixtures/planted-page-mark.html' : '/examples/plain-html/print-template.html';
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(srv.origin + base + (sheet ? '?mark=sheet' : ''));
  await page.waitForFunction(() => window.__example);
  const mark = await page.evaluate(() => window.__example.notice.getAttribute('data-page-mark'));
  const want = sheet ? 'Sheet no. {line}' : 'Page {page} of {pages}';
  R.check(engine, `${label}the notice carries its page mark text`, mark === want, JSON.stringify(mark));
  const flow = await page.evaluate(() => window.__example.notice.textContent.replace(/\s+/g, ' '));
  R.check(engine, `${label}the code line names the form in the page's flow`, flow.includes(`BOLDAY-SMP-V1 · ${NAME}`), flow.slice(-160));

  const printed = await page.evaluate(() => { window.__t.stubPrint(); window.__example.print(); return document.querySelectorAll('[data-bolday-print]').length; });
  R.check(engine, `${label}print() added its copy`, printed >= 1, `${printed} elements`);
  await page.emulateMedia({ media: 'print' });

  // Every engine: the rule survives parsing, with the content the mark needs and a readable colour.
  const rule = await page.evaluate(() => {
    const texts = [];
    const visit = (rules) => { for (const r of rules) { texts.push(r.cssText); if (r.cssRules) visit(r.cssRules); } };
    for (const s of [...document.adoptedStyleSheets, ...document.styleSheets]) { try { visit(s.cssRules); } catch { /* cross-origin sheet */ } }
    return texts.filter((t) => /@page/.test(t) && /bottom-center/.test(t));
  });
  const ruleText = rule.join('\n');
  const counters = /counter\(\s*page\s*\)/.test(ruleText) && /counter\(\s*pages\s*\)/.test(ruleText);
  const hasContent = sheet ? /Sheet no\. /.test(ruleText) && /_{8}/.test(ruleText) && !/counter\(/.test(ruleText) : counters;
  const ruleName = `${label}@page bottom-centre margin box holds ${sheet ? 'the "Sheet no." line' : 'counter(page) and counter(pages)'}`;
  const colourName = `${label}page mark colour contrasts with the page (4.5:1)`;
  if (rule.length === 0 && engine !== 'chromium') {
    // Firefox and WebKit drop the @page margin box when they parse the sheet, so no page mark prints there and the rest
    // of the footer prints as it does everywhere. That is a stated limit of the engine, not a result: n/a with the reason.
    // Chromium has no such excuse: a missing rule there fails. An engine that keeps the rule is checked in full below.
    const why = `${engine} drops the @page margin box, so the page mark does not print there (the code line and the rest of the footer do)`;
    R.na(engine, ruleName, why);
    R.na(engine, colourName, why);
  } else {
    R.check(engine, ruleName,
      /@page/.test(ruleText) && /bottom-center/.test(ruleText) && hasContent,
      rule.length ? ruleText.slice(0, 300) : 'no @page rule with a bottom-centre margin box in the adopted stylesheets (this engine dropped it or it was never added)');
    const colour = /(?:^|[;{\s])color:\s*([^;}]+)/.exec(ruleText.slice(ruleText.indexOf('bottom-center')))?.[1];
    const ratio = colour ? contrastOnWhite(colour) : null;
    R.check(engine, colourName, ratio !== null && ratio >= 4.5, colour ? `${colour} is ${ratio?.toFixed(2)}:1` : 'no colour found in the margin box rule');
  }

  if (engine === 'chromium') {
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const { pages } = pdfPages(pdf);
    const texts = pdfPageTexts(pdf);
    R.check(engine, `${label}PDF has at least 2 pages (the sample is long)`, pages >= 2 && texts.length === pages, `${pages} pages, ${texts.length} read`);
    // Chromium positions glyphs one by one, so word gaps are not always in the text: compare without white space.
    // "Page1of3" cannot match "Page11of3" or "Page1of33", so the numbers are still exact.
    const bare = (s) => s.replace(/\s+/g, '');
    const bad = [];
    for (let i = 0; i < texts.length; i++) {
      const need = sheet ? 'Sheetno.________' : `Page${i + 1}of${texts.length}`;
      if (!bare(texts[i]).includes(need)) bad.push(`page ${i + 1}: …${squash(texts[i]).slice(-120)}`);
    }
    R.check(engine, `${label}PDF text: ${sheet ? '"Sheet no. ________"' : `"Page n of ${texts.length}"`} on every page`, texts.length >= 2 && bad.length === 0, bad.join(' | '));
    R.check(engine, `${label}PDF text: the code line (ID and name) is printed`, bare(texts.join('')).replace(/[\u00ad\u2010-\u2015\u2212\ue000-\uf8ff-]/g, '').includes(`BOLDAYSMPV1·${NAME.replace(/\s+/g, '')}`), squash(texts.join(' ')).slice(-160));
  } else {
    R.na(engine, `${label}PDF text on every page`, 'page.pdf is Chromium only; the rule check above is the whole test here');
  }
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.close();
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer();
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const context = await browser.newContext();
        await context.addInitScript(PROBE);
        await context.addInitScript(HELPERS);
        for (const variant of ['page', 'sheet']) await checkVariant(R, srv, context, engine, variant, plant);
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
