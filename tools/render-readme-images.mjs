#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Renders the README images: pictures of what the package prints, made by the print path itself.
//
//   node tools/render-readme-images.mjs                    render, then write docs/images/*.png and docs/images/manifest.json
//   node tools/render-readme-images.mjs --check            render in memory and compare with the committed images (exit 1 if stale)
//   node tools/render-readme-images.mjs --only=a.png,b.png only these images
//   node tools/render-readme-images.mjs --manifest-only    keep the committed pictures, write the manifest again (their hash, the inputs hash)
//   node tools/render-readme-images.mjs --out=<dir>        write somewhere else (the manifest goes with them)
//
// How an image is made. A print image is a form printed by the elements package in Chromium (the notice or the template, built
// by buildNotice(), printed by printNotice(), print media, page.pdf() with the page size the print CSS asks for) and one page of
// that PDF drawn by pdf.js at 150 dpi, so it is 1240 px wide for an A4 page. The watermark image is the JPEG that
// <bolday-watermark> hands back for a synthetic document, with attribution on. Nothing else is drawn: no browser frame, no
// annotation.
//
// What makes an image the same every time it is made. The fonts are the two bundled in tools/readme-render/fonts: Chromium runs
// with a fontconfig file that sees nothing else, so the machine's own fonts never reach the picture. The clock is fixed
// (the notice prints a date), the time zone is fixed, and every name, address and number comes from one fixture,
// tools/readme-render/example-data.json. pdf.js and Playwright are the versions in tools/ci/package-lock.json.
//
// Before a page is drawn it must carry the draft line "(draft, under legal review)" and its form ID: the DOM of the print copy
// and the text of that very PDF page are both checked, and a page without it is not drawn (every page of a form carries the line
// at its top, and the form's last page prints it again in the flow). The text of each page that is drawn is also read for anything
// shaped like an identity number (tools/check-example-data.mjs), the text printed into the image, not only the sources. The
// watermark tool is not a form and has no such line.
//
// The Chromium that made the images is recorded in the manifest (versions only inform: the hash of the inputs does not include it).

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../tests/server.mjs';
import { playwright } from '../tests/lib.mjs';
import { pdfjsInfo } from '../tests/pdfjs.mjs';
import { findings } from './check-example-data.mjs';
import { compareImages, decodePng, encodePng, rgbaToRgb } from './readme-render/png.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const IMAGE_DIR = 'docs/images';
export const MANIFEST = `${IMAGE_DIR}/manifest.json`;
export const WIDTH = 1240;                       // A4 at 150 dpi
export const MAX_TOTAL_BYTES = 1_500_000;
export const CLOCK = '2026-12-01T05:30:00Z';     // what "today" is while rendering
export const DRAFT = '(draft, under legal review)';

/** How far a re-render may be from the committed image before the image is called stale: no more than `maxFraction` of the
 * pixels differ by more than `perChannel` in any channel, and the mean absolute error stays under `maxMeanAbsError`.
 *
 * Why 0.30% of the pixels. The pictures were made with Chromium 158 and the CI runner has Chromium 153. Measured on the first CI
 * run: the notice and the watermark re-render identically (0.0000%), TD3 differs by 0.111% of its pixels (mean error 0.139), so
 * the limit has to clear that with room. A change that matters is far above it: a margin moved by 3 mm gives 5.5%. A changed
 * word or colour is a few hundredths of a percent and is caught by the inputs hash, not by the pixels (see tests/readme-images.mjs). */
export const TOLERANCE = { perChannel: 24, maxFraction: 0.003, maxMeanAbsError: 0.3 };

const PRINT_SOURCES = [
  'tools/render-readme-images.mjs', 'tools/readme-render/png.mjs', 'tools/readme-render/example-data.json',
  'tools/readme-render/fonts/Inter-Regular.otf', 'tools/readme-render/fonts/Inter-Bold.otf', 'tools/readme-render/fonts/NotoSansSymbols2-Regular.ttf',
  'packages/core/src/*.js',
  'packages/elements/src/print.js', 'packages/elements/src/styles.js', 'packages/elements/src/consent-notice-builder.js',
  'packages/elements/src/attribution.js', 'packages/elements/src/wordmark.js', 'packages/elements/src/cnb-template.js',
];
const WATERMARK_SOURCES = [
  'tools/render-readme-images.mjs', 'tools/readme-render/png.mjs', 'tools/readme-render/example-data.json',
  'tools/readme-render/fonts/Inter-Regular.otf', 'tools/readme-render/fonts/Inter-Bold.otf',
  'packages/elements/src/watermark.js', 'packages/elements/src/watermark/*.js', 'packages/elements/src/attribution.js', 'packages/elements/src/wordmark.js',
];

/** The images. `template` is a folder of templates/; `dist` is the bundle the page loads. */
export const IMAGES = [
  { file: 'BOLDAY-CNB-V4-p1.png', kind: 'notice', formId: 'BOLDAY-CNB-V4', template: 'cnb-consent-notice', page: 1, dist: 'consent-notice-builder.js' },
  { file: 'BOLDAY-TD3-V1-p1.png', kind: 'template', formId: 'BOLDAY-TD3-V1', template: 'td3-request-to-a-business', page: 1, dist: 'consent-notice-builder.js' },
  { file: 'bolday-watermark-p1.png', kind: 'watermark', formId: null, template: null, page: 1, dist: 'watermark.js' },
];

const read = (rel) => readFileSync(join(ROOT, rel));

/**
 * A file name against a pattern with at most one '*', which stands for any run of characters but '/'. A plain prefix and suffix
 * comparison, not a RegExp, so no character of the pattern but '*' means anything.
 */
export function globMatch(pattern, name) {
  const star = pattern.indexOf('*');
  if (star < 0) return pattern === name;
  const prefix = pattern.slice(0, star);
  const suffix = pattern.slice(star + 1);
  if (suffix.includes('*')) throw new Error(`glob ${pattern}: one '*' only`);
  return !name.includes('/') && name.length >= prefix.length + suffix.length && name.startsWith(prefix) && name.endsWith(suffix);
}

/** The files an image depends on, as paths relative to the repository root. */
export function inputFiles(img) {
  const globs = [...(img.kind === 'watermark' ? WATERMARK_SOURCES : PRINT_SOURCES)];
  if (img.template) globs.push(`templates/${img.template}/meta.yaml`, `templates/${img.template}/body.en.md`);
  const out = new Set();
  for (const g of globs) {
    if (!g.includes('*')) { out.add(g); continue; }
    const dir = dirname(g);
    const pattern = g.slice(dir.length + 1);
    for (const f of readdirSync(join(ROOT, dir)).sort()) if (globMatch(pattern, f) && statSync(join(ROOT, dir, f)).isFile()) out.add(`${dir}/${f}`);
  }
  return [...out].sort();
}

/** A hash of everything an image is made from. `mutate` maps a path to a function that changes that file's text (a planted
 * stale state for the canaries). */
export function inputsHash(img, { mutate = {}, pdfjsVersion = pdfjsInfo().version } = {}) {
  const h = createHash('sha256');
  h.update(`pdfjs-dist@${pdfjsVersion}\n${CLOCK}\n${WIDTH}\n`);
  for (const rel of inputFiles(img)) {
    let bytes = read(rel);
    if (mutate[rel]) bytes = Buffer.from(mutate[rel](bytes.toString('utf8')), 'utf8');
    h.update(`${rel}\n${bytes.length}\n`).update(bytes).update('\n');
  }
  return h.digest('hex');
}

// ------------------------------------------------------------------------------------------------ tools it needs

const FONT_DIR = join(ROOT, 'tools', 'readme-render', 'fonts');
const FONT_ALIASES = ['system-ui', 'sans-serif', 'serif', 'monospace', 'Segoe UI', 'Roboto', 'Noto Sans', 'Helvetica Neue', 'Arial', 'Helvetica'];

/** The environment Chromium runs in: a fontconfig file that knows only the bundled fonts, a fixed time zone. */
function browserEnv(scratch) {
  const conf = join(scratch, 'fonts.conf');
  const aliases = FONT_ALIASES.map((f) => `<alias binding="same"><family>${f}</family><prefer><family>Inter</family></prefer></alias>`).join('');
  writeFileSync(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${FONT_DIR}</dir><cachedir>${join(scratch, 'cache')}</cachedir>${aliases}</fontconfig>\n`);
  return { ...process.env, FONTCONFIG_FILE: conf, FONTCONFIG_PATH: scratch, TZ: 'Asia/Kolkata' };
}

// ------------------------------------------------------------------------------------------------ the pages

const RENDER_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>render</title></head><body style="margin:0"><div id="host"></div>
<script type="module">
import { parseMeta, parseBody, render } from '/packages/core/src/index.js';
import { buildNotice, printNotice } from '/packages/elements/dist/consent-notice-builder.js';
window.__api = { parseMeta, parseBody, render, buildNotice, printNotice };
window.__ready = true;
</script></body></html>`;

const WATERMARK_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>render</title></head><body style="margin:0;font-family:sans-serif">
<bolday-watermark id="w" attribution="on"></bolday-watermark>
<script type="module">import '/packages/elements/dist/watermark.js'; window.__ready = true;</script></body></html>`;

const PDF_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>pdf</title></head><body style="margin:0"><canvas id="c"></canvas><script>window.__ready = true;</script></body></html>`;

/** Served files, with any planted change applied. */
function pagesFor({ pdfjs, mutate }) {
  const pages = {
    '/__render.html': RENDER_PAGE, '/__watermark.html': WATERMARK_PAGE, '/__pdf.html': PDF_PAGE,
    '/pdfjs/pdf.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.min.mjs'), 'utf8'),
    '/pdfjs/pdf.worker.min.mjs': readFileSync(join(pdfjs.dir, 'build', 'pdf.worker.min.mjs'), 'utf8'),
  };
  for (const [rel, fn] of Object.entries(mutate)) pages[`/${rel}`] = fn(read(rel).toString('utf8'));
  return pages;
}

const b64 = (buf) => Buffer.from(buf).toString('base64');

// ------------------------------------------------------------------------------------------------ one print image

async function renderPrint(browser, srv, img, data) {
  const context = await browser.newContext({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 1, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  await context.clock.setFixedTime(new Date(CLOCK));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(`${srv.origin}/__render.html`);
    await page.waitForFunction(() => window.__ready === true);
    const dom = await page.evaluate(async ({ img, data, clock, DRAFT }) => {
      const api = window.__api;
      const host = document.getElementById('host');
      window.print = () => {};
      if (img.kind === 'notice') {
        const el = document.createElement('bolday-consent-notice-builder');
        el.setAttribute('attribution', 'on');
        host.append(el);
        for (let i = 0; i < 100 && !el.shadowRoot?.querySelector('[data-key]'); i++) await new Promise((r) => setTimeout(r, 20));
        el.setTemplate(data.consentNotice.values);
        for (const [key, value] of Object.entries(data.consentNotice.customer)) {
          const c = el.shadowRoot.querySelector(`[data-key="${key}"]`);
          if (!c) throw new Error(`the notice has no field ${key}`);
          c.value = value;
          c.dispatchEvent(new Event('input', { bubbles: true }));
          c.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (el.print() !== true) throw new Error(`the notice would not print: ${JSON.stringify(el.validate())}`);
      } else {
        const [meta, body] = await Promise.all(['meta.yaml', 'body.en.md'].map((f) => fetch(`/templates/${img.template}/${f}`).then((r) => r.text())));
        const model = api.render({ meta: api.parseMeta(meta), body: { en: api.parseBody(body) } }, data.requestToABusiness.values, { lang: 'en', attribution: 'on', now: new Date(clock) });
        const notice = api.buildNotice(document, model);
        host.append(notice);
        api.printNotice(notice);
      }
      const copy = document.querySelector('[data-bolday-print]');
      const text = copy ? copy.textContent.replace(/\s+/g, ' ') : '';
      return { printed: Boolean(copy), hasDraft: text.includes(DRAFT), hasId: text.includes(img.formId) };
    }, { img, data, clock: CLOCK, DRAFT });
    if (errors.length) throw new Error(`${img.file}: page errors: ${errors.join('; ')}`);
    if (!dom.printed) throw new Error(`${img.file}: printing made no print copy`);
    // The draft line has to be on the print copy before anything is drawn.
    if (!dom.hasDraft || !dom.hasId) throw new Error(`${img.file}: the print copy does not hold "${DRAFT}" and ${img.formId}; not drawing it`);
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    return await drawPage(browser, srv, pdf, img);
  } finally {
    await context.close();
  }
}

/** Page `img.page` of a PDF, drawn by pdf.js at WIDTH px wide, after checking that very page holds the draft line. */
async function drawPage(browser, srv, pdf, img) {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(`${srv.origin}/__pdf.html`);
    await page.waitForFunction(() => window.__ready === true);
    const out = await page.evaluate(async ({ b64, n, width, formId, DRAFT }) => {
      const pdfjs = await import('/pdfjs/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
      if (n > doc.numPages) return { error: `the PDF has ${doc.numPages} page(s), not ${n}` };
      const pg = await doc.getPage(n);
      const items = (await pg.getTextContent()).items.map((i) => i.str);
      const text = items.join('').replace(/\s+/g, '');
      const want = (s) => s.replace(/\s+/g, '');
      const hasDraft = text.includes(want(DRAFT));
      const hasId = text.includes(want(formId));
      const base = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: width / base.width });
      const c = document.getElementById('c');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      if (hasDraft && hasId) await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let bin = '';
      for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
      return { pages: doc.numPages, text: items.join('\n'), hasDraft, hasId, width: c.width, height: c.height, rgba: hasDraft && hasId ? btoa(bin) : '' };
    }, { b64: b64(pdf), n: img.page, width: WIDTH, formId: img.formId, DRAFT });
    if (errors.length) throw new Error(`${img.file}: pdf.js errors: ${errors.join('; ')}`);
    if (out.error) throw new Error(`${img.file}: ${out.error}`);
    if (!out.hasDraft || !out.hasId) {
      throw new Error(`${img.file}: page ${img.page} of ${out.pages} does not carry "${DRAFT}" and ${img.formId}; not drawing it (every page of a form carries that line at the top)`);
    }
    const lookalikes = findings(out.text);
    if (lookalikes.length) throw new Error(`${img.file}: the text printed on page ${img.page} holds what looks like an identity number: ${lookalikes.join('; ')}`);
    return { rgb: rgbaToRgb(Buffer.from(out.rgba, 'base64')), width: out.width, height: out.height, pdfPages: out.pages };
  } finally {
    await page.close();
  }
}

// ------------------------------------------------------------------------------------------------ the watermark image

async function renderWatermark(browser, srv, img, data) {
  // No fixed clock here: the copy carries no date of its own (the "valid until" date comes from the fixture).
  const context = await browser.newContext({ viewport: { width: 1000, height: 1400 }, deviceScaleFactor: 1, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(`${srv.origin}/__watermark.html`);
    await page.waitForFunction(() => window.__ready === true && document.getElementById('w')?.shadowRoot?.getElementById('file'));
    const out = await page.evaluate(async ({ wm, width }) => {
      const sr = document.getElementById('w').shadowRoot;
      // A synthetic document: an identity card made up for this picture, on a card-sized sheet.
      const c = document.createElement('canvas');
      c.width = width; c.height = 860;
      const g = c.getContext('2d');
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
      const x = 170, y = 120, w = width - 340, h = Math.round(w / 1.586);
      g.fillStyle = '#e8edf4'; g.fillRect(x, y, w, h);
      g.strokeStyle = '#8d9db3'; g.lineWidth = 3; g.strokeRect(x, y, w, h);
      g.fillStyle = '#2f5d8a'; g.fillRect(x, y, w, 90);
      g.fillStyle = '#ffffff'; g.font = '700 40px sans-serif'; g.textBaseline = 'middle'; g.fillText(wm.document.title, x + 36, y + 46);
      g.fillStyle = '#c4ccd8'; g.fillRect(x + 36, y + 140, 230, 280);
      g.fillStyle = '#9aa6b6'; g.beginPath(); g.arc(x + 151, y + 240, 52, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(x + 151, y + 400, 92, 78, 0, Math.PI, 0); g.fill();
      g.fillStyle = '#1f2933'; g.textBaseline = 'alphabetic';
      g.font = '700 46px sans-serif'; g.fillText(wm.document.name, x + 310, y + 215);
      g.font = '400 34px sans-serif'; g.fillText(`Born ${wm.document.born}`, x + 310, y + 275);
      g.fillText(wm.document.card, x + 310, y + 335);
      g.fillStyle = '#4a5663'; g.font = 'italic 400 28px sans-serif'; g.fillText(wm.document.notice, x + 36, y + h - 28);
      const png = await new Promise((r) => c.toBlob(r, 'image/png'));
      const file = new File([png], 'sample-document.png', { type: 'image/png' });
      // Then the element is used as a person uses it: choose the file, pick a purpose, say who it is for, make the copy.
      const input = sr.getElementById('file');
      const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // The element reads the file, then sizes its preview: wait for that before going on.
      for (let i = 0; i < 400 && !(sr.getElementById('canvas').width > 0); i++) await new Promise((r) => setTimeout(r, 25));
      if (!(sr.getElementById('canvas').width > 0)) return { error: 'the element did not open the file' };
      const preset = sr.querySelector(`input[name="preset"][value="${wm.preset}"]`);
      if (!preset) throw new Error(`the watermark has no preset ${wm.preset}`);
      preset.click();
      const set = (id, v) => { const f = sr.getElementById(id); f.value = v; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); };
      set('given-to', wm.givenTo);
      set('valid-until', wm.validUntil);
      for (let i = 0; i < 200 && sr.getElementById('make').disabled; i++) await new Promise((r) => setTimeout(r, 25));
      sr.getElementById('make').click();
      let href = '';
      for (let i = 0; i < 800; i++) {
        const link = sr.getElementById('download');
        if (!sr.getElementById('result').hidden && link.getAttribute('href')?.startsWith('blob:')) { href = link.getAttribute('href'); break; }
        const refusal = sr.getElementById('refusal');
        if (refusal && !refusal.hidden && refusal.textContent.trim()) return { error: `the element refused: ${refusal.textContent.trim()}` };
        await new Promise((r) => setTimeout(r, 25));
      }
      if (!href) return { error: 'the element made no copy in time' };
      const blob = await fetch(href).then((r) => r.blob());
      const bmp = await createImageBitmap(blob);
      const o = document.createElement('canvas'); o.width = bmp.width; o.height = bmp.height;
      const og = o.getContext('2d'); og.drawImage(bmp, 0, 0);
      const px = og.getImageData(0, 0, o.width, o.height).data;
      let bin = '';
      for (let i = 0; i < px.length; i += 0x8000) bin += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
      return { type: blob.type, size: blob.size, width: o.width, height: o.height, rgba: btoa(bin) };
    }, { wm: data.watermark, width: WIDTH });
    if (errors.length) throw new Error(`${img.file}: page errors: ${errors.join('; ')}`);
    if (out.error) throw new Error(`${img.file}: ${out.error}`);
    if (out.type !== 'image/jpeg') throw new Error(`${img.file}: the copy is ${out.type}, expected a JPEG`);
    if (out.width !== WIDTH) throw new Error(`${img.file}: the copy is ${out.width} px wide, expected ${WIDTH}`);
    return { rgb: rgbaToRgb(Buffer.from(out.rgba, 'base64')), width: out.width, height: out.height, jpegBytes: out.size };
  } finally {
    await context.close();
  }
}

// ------------------------------------------------------------------------------------------------ all of it

/**
 * Renders the images in memory.
 * @param {{only?: string[], mutate?: Record<string, (text: string) => string>}} [opts]  `mutate`: planted changes to files the pages load
 * @returns {Promise<{images: {img: object, png: Buffer, rgb: Uint8Array, width: number, height: number}[], versions: object}>}
 */
export async function renderImages({ only = null, mutate = {} } = {}) {
  const pdfjs = pdfjsInfo();
  const data = JSON.parse(read('tools/readme-render/example-data.json').toString('utf8'));
  for (const f of ['consent-notice-builder.js', 'watermark.js']) {
    if (!existsSync(join(ROOT, 'packages/elements/dist', f))) throw new Error(`render-readme-images: packages/elements/dist/${f} is missing; run "npm run build" first`);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'bolday-render-'));
  const srv = await startServer({ pages: pagesFor({ pdfjs, mutate }) });
  let browser;
  try {
    browser = await playwright().chromium.launch({ env: browserEnv(scratch) });
    const list = IMAGES.filter((i) => !only || only.includes(i.file));
    if (list.length === 0) throw new Error('render-readme-images: no image to render');
    const images = [];
    for (const img of list) {
      const r = img.kind === 'watermark' ? await renderWatermark(browser, srv, img, data) : await renderPrint(browser, srv, img, data);
      if (r.width !== WIDTH) throw new Error(`${img.file}: ${r.width} px wide, expected ${WIDTH}`);
      images.push({ img, rgb: r.rgb, width: r.width, height: r.height, png: encodePng({ width: r.width, height: r.height, channels: 3, data: r.rgb }), extra: r });
    }
    return { images, versions: { chromium: browser.version(), pdfjs: pdfjs.version } };
  } finally {
    await browser?.close();
    await srv.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/** The manifest for rendered images. */
export function buildManifest(images, versions) {
  const fonts = {};
  for (const f of readdirSync(FONT_DIR).sort()) if (/\.(?:otf|ttf)$/.test(f)) fonts[f] = sha256(readFileSync(join(FONT_DIR, f)));
  const entries = images.map(({ img, png, width, height }) => ({
    file: img.file, formId: img.formId, page: img.page, width, height, bytes: png.length, sha256: sha256(png), inputsSha256: inputsHash(img),
  }));
  return {
    about: 'Made by tools/render-readme-images.mjs. inputsSha256 hashes the files an image is made from; sha256 is the PNG. The check in tests/readme-images.mjs fails when either no longer matches.',
    width: WIDTH, clock: CLOCK, chromium: versions.chromium, pdfjs: versions.pdfjs, fonts,
    images: entries, totalBytes: entries.reduce((n, e) => n + e.bytes, 0),
  };
}

/** Is a re-render within TOLERANCE of the committed image? */
export function withinTolerance(committedPng, rendered) {
  const a = decodePng(committedPng);
  const b = { width: rendered.width, height: rendered.height, channels: 3, data: rendered.rgb };
  const diff = compareImages(a, b, TOLERANCE.perChannel);
  return { ...diff, ok: !diff.sizeMismatch && diff.fraction <= TOLERANCE.maxFraction && diff.meanAbsError <= TOLERANCE.maxMeanAbsError };
}

async function main(argv) {
  const opts = { check: false, manifestOnly: false, only: null, out: join(ROOT, IMAGE_DIR) };
  for (const a of argv) {
    if (a === '--check') opts.check = true;
    else if (a === '--manifest-only') opts.manifestOnly = true;
    else if (a.startsWith('--only=')) opts.only = a.slice(7).split(',').filter(Boolean);
    else if (a.startsWith('--out=')) opts.out = resolve(a.slice(6));
    else { console.error(`render-readme-images: unknown argument ${a}`); return 2; }
  }
  if (opts.manifestOnly) {
    // The pictures stay as they are (a change that is not to what they show, such as the tolerance, is no reason to make them
    // again); the manifest is written from them, with the browser that made them.
    const old = JSON.parse(readFileSync(join(ROOT, MANIFEST), 'utf8'));
    const kept = IMAGES.map((img) => { const png = readFileSync(join(ROOT, IMAGE_DIR, img.file)); const d = decodePng(png); return { img, png, width: d.width, height: d.height }; });
    const manifest = buildManifest(kept, { chromium: old.chromium, pdfjs: pdfjsInfo().version });
    writeFileSync(join(ROOT, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`render-readme-images: manifest written from the committed pictures (made with Chromium ${old.chromium})`);
    return 0;
  }
  const { images, versions } = await renderImages({ only: opts.only });
  console.log(`render-readme-images: Chromium ${versions.chromium}, pdf.js ${versions.pdfjs}`);
  if (opts.check) {
    let bad = 0;
    for (const { img, ...r } of images) {
      const path = join(ROOT, IMAGE_DIR, img.file);
      if (!existsSync(path)) { console.error(`  ${img.file}: not committed`); bad++; continue; }
      const t = withinTolerance(readFileSync(path), r);
      console.log(`  ${img.file}: ${t.ok ? 'matches' : 'DIFFERS'}  ${(t.fraction * 100).toFixed(3)}% of pixels differ by more than ${TOLERANCE.perChannel}, mean error ${t.meanAbsError.toFixed(3)}, largest ${t.maxChannelDiff}`);
      if (!t.ok) bad++;
    }
    return bad ? 1 : 0;
  }
  mkdirSync(opts.out, { recursive: true });
  for (const { img, png, width, height } of images) {
    writeFileSync(join(opts.out, img.file), png);
    console.log(`  ${img.file}: ${width}x${height}, ${png.length} bytes`);
  }
  if (!opts.only) {
    const all = images.map(({ img, png, width, height }) => ({ img, png, width, height }));
    const manifest = buildManifest(all, versions);
    if (manifest.totalBytes > MAX_TOTAL_BYTES) throw new Error(`render-readme-images: the images are ${manifest.totalBytes} bytes together, over ${MAX_TOTAL_BYTES}`);
    writeFileSync(join(opts.out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`  manifest.json: ${manifest.totalBytes} bytes of images`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(String(e.message ?? e)); process.exitCode = 1; });
}
