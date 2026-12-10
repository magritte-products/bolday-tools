#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-17 the form line is visible in print. The text being present is not enough: it must be seen on paper. For
// attribution on and off, and for print-mode inline and window, the builder prints (window.print stubbed) and, in
// print media, the form line of the copy that prints must: hold the exact form line text; pass checkVisibility
// (display, visibility, opacity); have text colour alpha of at least 0.5 and contrast of at least 4.5:1 with its
// effective background; have a font size of at least 8px (6pt); have a non-empty box inside the page; and not be
// clipped away. In Chromium the inline print is also made into a PDF, which must be non-empty.
//
//   node tests/form-line-visible.mjs [--engines=…] [--plant]
//   --plant  tests/fixtures/planted-form-line.html: a builder copy whose form line is hidden with attribution off
//            and printed in transparent ink with it on: must fail

import { startServer } from './server.mjs';
import { Results, launch, PROBE, HELPERS, FORM_LINE, standalone } from './lib.mjs';

export const ID = 'BT-17';
export const TITLE = 'form line visible in print, attribution on and off, inline and window';

/** Runs in the page (or the print window). Returns {ok, text, why}. */
const VISIBLE = (root) => {
  const el = root && root.querySelector('.bcnb-form-line');
  if (!el) return { ok: false, text: '', why: ['no .bcnb-form-line in the printed copy'] };
  const w = el.ownerDocument.defaultView;
  const why = [];
  const text = el.textContent.replace(/\s+/g, ' ').trim();
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })) why.push('checkVisibility is false');
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (n.hidden || w.getComputedStyle(n).display === 'none') { why.push(`hidden at <${n.localName}>`); break; }
  const cs = w.getComputedStyle(el);
  const rgba = (c) => { const m = (c.match(/[\d.]+/g) || []).map(Number); return { r: m[0] ?? 0, g: m[1] ?? 0, b: m[2] ?? 0, a: m.length > 3 ? m[3] : 1 }; };
  const fg = rgba(cs.color);
  if (/transparent/.test(cs.color) || fg.a < 0.5) why.push(`text colour ${cs.color}`);
  let opacity = 1;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) opacity *= Number(w.getComputedStyle(n).opacity);
  if (opacity < 0.5) why.push(`opacity ${opacity}`);
  let bg = { r: 255, g: 255, b: 255, a: 1 };
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const b = rgba(w.getComputedStyle(n).backgroundColor); if (b.a > 0.5 && !/transparent/.test(w.getComputedStyle(n).backgroundColor)) { bg = b; break; } }
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
  if (ratio < 4.5) why.push(`contrast ${ratio.toFixed(2)}:1`);
  if (parseFloat(cs.fontSize) < 8) why.push(`font size ${cs.fontSize}`);
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) why.push(`empty box ${r.width}x${r.height}`);
  const de = el.ownerDocument.documentElement;
  if (r.left + w.scrollX < -1 || r.top + w.scrollY < -1 || r.right + w.scrollX > Math.max(de.scrollWidth, w.innerWidth) + 1) why.push('box outside the page');
  if (cs.clipPath && cs.clipPath !== 'none') why.push(`clip-path ${cs.clipPath}`);
  if (Math.abs(parseFloat(cs.textIndent) || 0) > 200) why.push(`text-indent ${cs.textIndent}`);
  return { ok: why.length === 0, text, why };
};

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer();
  const path = plant ? '/tests/fixtures/planted-form-line.html' : '/examples/plain-html/index.html';
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const context = await browser.newContext();
        await context.addInitScript(PROBE);
        await context.addInitScript(HELPERS);
        await context.addInitScript(`window.__VISIBLE = ${VISIBLE.toString()};`);
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(srv.origin + path);
        await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('[data-key]'));
        await page.evaluate(() => window.__t.fillBuilder(document.getElementById('builder')));

        for (const attribution of ['on', 'off']) {
          // inline: the copy in the host page prints
          const ok = await page.evaluate((a) => {
            const el = document.getElementById('builder');
            el.setAttribute('attribution', a);
            el.removeAttribute('print-mode');
            window.__t.stubPrint();
            return el.print();
          }, attribution);
          await page.emulateMedia({ media: 'print' });
          const inline = await page.evaluate(() => window.__VISIBLE(document.querySelector('body > [data-bolday-print]')));
          R.check(engine, `inline, attribution ${attribution}: form line visible in print media`, ok === true && inline.ok && inline.text === FORM_LINE,
            `${inline.text === FORM_LINE ? '' : `text ${JSON.stringify(inline.text)}; `}${inline.why.join('; ')}`);
          if (engine === 'chromium') {
            const pdf = await page.pdf({ format: 'A4' });
            R.check(engine, `inline, attribution ${attribution}: PDF made`, pdf.length > 1000, `${pdf.length} bytes`);
          }
          await page.emulateMedia({ media: 'screen' });
          await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));

          // window: the copy in an about:blank window prints; its print() is stubbed so the window stays open
          const popupPromise = page.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
          const wok = await page.evaluate((a) => {
            const el = document.getElementById('builder');
            const realOpen = window.open;
            window.open = (...args) => { const w = realOpen.apply(window, args); if (w) w.print = () => {}; return w; };
            el.setAttribute('attribution', a);
            el.setAttribute('print-mode', 'window');
            const before = document.querySelectorAll('[data-bolday-print]').length;
            const res = el.print();
            window.open = realOpen;
            el.removeAttribute('print-mode');
            return { res, inline: document.querySelectorAll('[data-bolday-print]').length - before };
          }, attribution);
          const popup = await popupPromise;
          if (!popup) {
            R.check(engine, `window, attribution ${attribution}: form line visible in print media`, false, 'no print window opened');
          } else {
            await popup.emulateMedia({ media: 'print' });
            const win = await popup.evaluate((src) => (0, eval)(src)(document.body), VISIBLE.toString());
            R.check(engine, `window, attribution ${attribution}: form line visible in print media`, wok.res === true && wok.inline === 0 && win.ok && win.text === FORM_LINE,
              `${JSON.stringify(wok)} ${win.text === FORM_LINE ? '' : `text ${JSON.stringify(win.text)}; `}${win.why.join('; ')}`);
            await popup.close().catch(() => {});
          }
        }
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
