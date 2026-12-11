#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-05 attribution="off". Turning attribution off removes exactly three things: the attribution line (text and
// link), the wordmark and the tagline. The form line stays and nothing else in the output changes.
// On <bolday-watermark> it also removes the fixed suffix ("Watermarked with Bolday ..."), in the form and in the
// output: the test records every string the engine draws while process() makes a copy, with attribution on (and
// its spellings) and off (and its spellings), and decodes the output to compare the band's height.
//   in Node      for every template: the text of core render() with attribution on, minus the text with it off,
//                is exactly the attribution line and the tagline (the wordmark has no text there; its flag goes)
//   in the browser   the filled builder's preview, compared node by node (text nodes and the wordmark <svg>), and
//                    the print copy made with attribution off
//
//   node tests/attribution.mjs [--engines=…] [--plant]
//   --plant  tests/fixtures/planted-attribution.html: a builder copy that keeps the tagline when off, and a watermark
//            copy that draws the suffix into its output when off: each must fail its own check

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseMeta, parseBody, render, footer } from '../packages/core/src/index.js';
import { docToText } from '../tools/doc-text.mjs';
import { startServer, ROOT } from './server.mjs';
import { Results, launch, PROBE, HELPERS, FORM_LINE, standalone } from './lib.mjs';

export const ID = 'BT-05';
export const TITLE = 'attribution off removes exactly line, wordmark, tagline, watermark suffix';

// Records every string drawn with fillText, on a page or an OffscreenCanvas, before any page script runs.
const DRAW_LOG = `(() => {
  const log = (window.__drawn = []);
  for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    if (!C) continue;
    const orig = C.prototype.fillText;
    C.prototype.fillText = function (text, ...rest) { log.push(String(text)); return orig.call(this, text, ...rest); };
  }
})();`;

// The print copy starts with the page line (the form ID and its state), which a browser repeats on every printed page.
const PAGE_LINE = 'Form BOLDAY-CNB-V4 (draft, under legal review)';
const SUFFIX_WORDS = /watermarked with bolday/i;
const SUFFIX_URL = /bolday\.in\/tools\/watermark/i;

/** Tokens of `on` that are not in `off`, assuming `off` is `on` with one contiguous run removed. */
export function removedRun(on, off) {
  let p = 0;
  while (p < on.length && p < off.length && on[p] === off[p]) p++;
  let s = 0;
  while (s < on.length - p && s < off.length - p && on[on.length - 1 - s] === off[off.length - 1 - s]) s++;
  return { removed: on.slice(p, on.length - s), added: off.slice(p, off.length - s) };
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const dir = join(ROOT, 'templates');
  const names = readdirSync(dir).sort().filter((n) => statSync(join(dir, n)).isDirectory());
  const bad = [];
  for (const name of names) {
    const template = { meta: parseMeta(readFileSync(join(dir, name, 'meta.yaml'), 'utf8')), body: { en: parseBody(readFileSync(join(dir, name, 'body.en.md'), 'utf8')) } };
    const onDoc = render(template, {}, { attribution: true });
    const offDoc = render(template, {}, { attribution: false });
    const a = onDoc.footer.attribution;
    const lines = (t) => t.split('\n').filter((l) => l.trim());
    // On: ... tagline, "attribution · form line". Off: ... form line. Everything before is identical.
    const on = lines(docToText(onDoc));
    const off = lines(docToText(offDoc));
    const f = onDoc.footer.formLine;
    const ok = a && a.wordmark === true && offDoc.footer.attribution === null && offDoc.footer.formLine === f &&
      on.length === off.length + 1 &&
      JSON.stringify(on.slice(0, -2)) === JSON.stringify(off.slice(0, -1)) &&
      on[on.length - 2] === a.tagline && on[on.length - 1] === `${a.text} ${a.link.text} · ${f}` && off[off.length - 1] === f;
    if (!ok) bad.push(`${name}: on ends ${JSON.stringify(on.slice(-2))}, off ends ${JSON.stringify(off.slice(-1))}`);
  }
  R.check('node', `core render, ${names.length} templates: off removes exactly the attribution, its separator and the tagline`, names.length > 0 && bad.length === 0, bad.slice(0, 2).join(' | '));

  const cnb = parseMeta(readFileSync(join(ROOT, 'templates/cnb-consent-notice/meta.yaml'), 'utf8'));
  const a = footer(cnb, { attribution: true }).attribution;
  const expected = ['[svg]', a.tagline, a.text, a.link.text, '·'];

  const srv = await startServer();
  const path = plant ? '/tests/fixtures/planted-attribution.html' : '/examples/plain-html/index.html';
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const context = await browser.newContext();
        await context.addInitScript(PROBE);
        await context.addInitScript(HELPERS);
        await context.addInitScript(DRAW_LOG);
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await page.goto(srv.origin + path);
        await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('[data-key]'));
        await page.evaluate(() => window.__t.fillBuilder(document.getElementById('builder')));
        const res = await page.evaluate(() => {
          const el = document.getElementById('builder');
          const tokens = (root) => {
            const out = [];
            const walk = (n) => {
              if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) out.push(t); return; }
              if (n.nodeType !== 1) return;
              if (n.localName === 'svg') { out.push('[svg]'); return; }
              for (const c of n.childNodes) walk(c);
            };
            walk(root);
            return out;
          };
          const notice = () => el.shadowRoot.querySelector('.bcnb-notice');
          el.setAttribute('attribution', 'on');
          const on = tokens(notice());
          el.setAttribute('attribution', 'off');
          const off = tokens(notice());
          window.__t.stubPrint();
          const printed = el.print();
          const copy = document.querySelector('body > [data-bolday-print]');
          const printTokens = copy ? tokens(copy) : [];
          window.dispatchEvent(new Event('afterprint'));
          el.setAttribute('attribution', 'on');
          const back = tokens(notice());
          return { on, off, printed, printTokens, back };
        });
        const { removed, added } = removedRun(res.on, res.off);
        R.check(engine, 'preview: off removes exactly wordmark, attribution text, link, tagline', JSON.stringify(removed) === JSON.stringify(expected) && added.length === 0,
          `removed ${JSON.stringify(removed)} added ${JSON.stringify(added)}`);
        R.check(engine, 'preview: form line stays with attribution off', res.off.includes(FORM_LINE) && res.on.includes(FORM_LINE));
        R.check(engine, 'print copy with attribution off equals the off preview', res.printed && JSON.stringify(res.printTokens.slice(res.printTokens.indexOf(PAGE_LINE) + 1)) === JSON.stringify(res.off) && res.printTokens.indexOf(PAGE_LINE) === 0,
          `printed ${res.printed}; ${removedRun(res.printTokens, res.off).removed.join(' | ')}`);
        R.check(engine, 'attribution back on restores the same output', JSON.stringify(res.back) === JSON.stringify(res.on));
        if (!plant) {
          // Both elements read the attribute the same way: case and surrounding spaces do not matter.
          const variants = await page.evaluate(() => {
            const b = document.getElementById('builder');
            const w = document.getElementById('watermark');
            if (!b || !w) return null;
            const out = {};
            for (const v of ['off', 'OFF', ' off ', 'Off', 'on', 'ON', '']) {
              b.setAttribute('attribution', v);
              w.setAttribute('attribution', v);
              out[JSON.stringify(v)] = {
                builder: !!b.shadowRoot.querySelector('.bcnb-notice .bcnb-attribution'),
                watermark: !w.shadowRoot.getElementById('fixed-suffix').hidden,
              };
            }
            b.setAttribute('attribution', 'on');
            w.removeAttribute('attribution');
            return out;
          });
          const wrong = variants ? Object.entries(variants).filter(([v, r]) => {
            const want = JSON.parse(v).trim().toLowerCase() !== 'off';
            return r.builder !== want || r.watermark !== want;
          }) : [['page', 'no builder or watermark']];
          R.check(engine, 'builder and watermark read attribution alike (off, OFF, " off ", Off, on, ON, empty)', wrong.length === 0,
            wrong.map(([v, r]) => `${v}: ${JSON.stringify(r)}`).join(' | '));
        }
        // <bolday-watermark>: what the engine draws into the output, per attribution value.
        const wm = await page.evaluate(async () => {
          const el = document.getElementById('watermark');
          if (!el || !el.shadowRoot) return null;
          const sr = el.shadowRoot;
          const set = (id, v) => { const i = sr.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
          set('given-to', 'Green Heights Society'); set('purpose', 'Tenant verification');
          const c = document.createElement('canvas');
          c.width = 1200; c.height = 800;
          const g = c.getContext('2d');
          g.fillStyle = '#9ec5fe'; g.fillRect(0, 0, 1200, 800);
          const png = await new Promise((r) => c.toBlob(r, 'image/png'));
          const out = {};
          for (const v of [null, 'on', 'ON', '', 'off', 'OFF', ' off ', 'Off']) {
            if (v === null) el.removeAttribute('attribution'); else el.setAttribute('attribution', v);
            window.__drawn.length = 0;
            let err = null, height = 0;
            try {
              const res = await el.process(new File([png], 'a.png', { type: 'image/png' }));
              const bmp = await createImageBitmap(res.blob);
              height = bmp.height; bmp.close();
            } catch (e) { err = String((e && (e.code || e.message)) || e); }
            const drawn = window.__drawn.join(' ').replace(/\s+/g, ' ');
            out[JSON.stringify(v)] = { err, height, drawn, uiHidden: sr.getElementById('fixed-suffix').hidden };
          }
          el.removeAttribute('attribution');
          return out;
        });
        {
          const want = (k) => JSON.parse(k) === null || JSON.parse(k).trim().toLowerCase() !== 'off';
          const rows = wm ? Object.entries(wm) : [];
          const onRows = rows.filter(([k]) => want(k)), offRows = rows.filter(([k]) => !want(k));
          const errors = rows.filter(([, r]) => r.err);
          R.check(engine, 'watermark output: on draws the suffix, in every spelling of on (and the typed text)',
            rows.length === 8 && errors.length === 0 && onRows.every(([, r]) => SUFFIX_WORDS.test(r.drawn) && SUFFIX_URL.test(r.drawn) && /GIVEN TO: Green Heights Society/.test(r.drawn) && r.uiHidden === false),
            errors.map(([k, r]) => `${k}: ${r.err}`).join(' | ') || onRows.map(([k, r]) => `${k}: ${r.drawn.slice(0, 120)}`).join(' | '));
          R.check(engine, 'watermark output: off draws no suffix, in every spelling of off, and the form hides it',
            rows.length === 8 && errors.length === 0 && offRows.length === 4 && offRows.every(([, r]) => !SUFFIX_WORDS.test(r.drawn) && !SUFFIX_URL.test(r.drawn) && /GIVEN TO: Green Heights Society/.test(r.drawn) && r.uiHidden === true),
            offRows.map(([k, r]) => `${k}: hidden ${r.uiHidden}, drew ${JSON.stringify(r.drawn.slice(0, 160))}`).join(' | '));
          const hOn = onRows[0] && onRows[0][1].height, hOff = offRows[0] && offRows[0][1].height;
          R.check(engine, 'watermark output: the image without the suffix has a shorter band than with it',
            Boolean(hOn && hOff) && onRows.every(([, r]) => r.height === hOn) && offRows.every(([, r]) => r.height === hOff) && hOff < hOn,
            `heights on ${onRows.map(([, r]) => r.height)} off ${offRows.map(([, r]) => r.height)}`);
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
