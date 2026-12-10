#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-02 strict host Content-Security-Policy. Serves the examples under
//   strict  default-src 'self'; style-src 'self'; script-src 'self'                       (examples/plain-html/index.html)
//   nonce   default-src 'self'; style-src 'self' 'nonce-…'; script-src 'self'             (examples/plain-html/strict-csp.html,
//                                                                                         elements carry nonce="…")
// In each: zero securitypolicyviolation events while the page loads, both elements render styled, the builder
// prints (window.print stubbed) and the watermark marks a generated image.
//
//   node tests/strict-csp.mjs [--engines=…] [--plant]
//   --plant  serves tests/fixtures/planted-inline-style.html (a builder copy that adds a style= attribute): must fail

import { startServer } from './server.mjs';
import { Results, launch, PROBE, HELPERS, standalone } from './lib.mjs';

export const ID = 'BT-02';
export const TITLE = 'strict host CSP';

const NONCE = 'ZXhhbXBsZS1ub25jZQ';
const STRICT = "default-src 'self'; style-src 'self'; script-src 'self'";
const WITH_NONCE = `default-src 'self'; style-src 'self' 'nonce-${NONCE}'; script-src 'self'`;

const VARIANTS = [
  { name: 'strict', page: '/examples/plain-html/index.html', csp: STRICT, nonce: false },
  { name: 'nonce', page: '/examples/plain-html/strict-csp.html', csp: WITH_NONCE, nonce: true },
];
const PLANTED = [{ name: 'strict, planted style=', page: '/tests/fixtures/planted-inline-style.html', csp: STRICT, nonce: false }];

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const variants = plant ? PLANTED : VARIANTS;
  let current = null;
  const srv = await startServer({ csp: () => current });
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        for (const v of variants) {
          current = v.csp;
          const context = await browser.newContext();
          await context.addInitScript(PROBE);
          await context.addInitScript(HELPERS);
          const page = await context.newPage();
          page.setDefaultTimeout(15000);
          const errors = [];
          page.on('pageerror', (e) => errors.push(String(e)));
          const consoleCsp = [];
          page.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) consoleCsp.push(m.text()); });
          const resp = await page.goto(srv.origin + v.page);
          R.check(engine, `${v.name}: page served with the policy`, (await resp.headerValue('content-security-policy')) === v.csp);
          await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('[data-key]') && document.getElementById('watermark')?.shadowRoot?.querySelector('.card'));
          await page.waitForTimeout(200);

          const styled = await page.evaluate(() => {
            const b = document.getElementById('builder').shadowRoot;
            const w = document.getElementById('watermark').shadowRoot;
            const table = b.querySelector('.bcnb-notice table');
            const card = w.querySelector('.card');
            return {
              builderTable: table ? getComputedStyle(table).borderCollapse : null,
              builderNotice: getComputedStyle(b.querySelector('.bcnb-notice')).fontSize,
              watermarkCard: card ? getComputedStyle(card).borderTopLeftRadius : null,
            };
          });
          R.check(engine, `${v.name}: builder renders styled`, styled.builderTable === 'collapse' && styled.builderNotice === '14px', JSON.stringify(styled));
          R.check(engine, `${v.name}: watermark renders styled`, styled.watermarkCard === '16px', JSON.stringify(styled));

          await page.evaluate(() => window.__t.fillBuilder(document.getElementById('builder')));
          const printed = await page.evaluate(() => {
            window.__t.stubPrint();
            const ok = document.getElementById('builder').print();
            const styles = [...document.querySelectorAll('style[data-bolday-print]')];
            const root = document.querySelector('body > [data-bolday-print]');
            const out = { ok, calls: window.__printCalls, styles: styles.length, nonce: styles[0] ? styles[0].nonce : null,
              hidden: [...document.body.children].filter((c) => c !== root).map((c) => c.tagName) };
            return out;
          });
          await page.emulateMedia({ media: 'print' });
          const printView = await page.evaluate(() => {
            const root = document.querySelector('body > [data-bolday-print]');
            const shown = [...document.body.children].filter((c) => getComputedStyle(c).display !== 'none');
            return { rootShown: root ? getComputedStyle(root).display !== 'none' : false, others: shown.filter((c) => c !== root).map((c) => c.tagName) };
          });
          await page.emulateMedia({ media: 'screen' });
          await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
          R.check(engine, `${v.name}: print path runs`, printed.ok && printed.calls === 1, JSON.stringify(printed));
          R.check(engine, `${v.name}: print styles apply (only the notice shows in print media)`, printView.rootShown && printView.others.length === 0, JSON.stringify(printView));
          if (v.nonce) R.check(engine, `${v.name}: the print <style> carries the host nonce`, printed.styles === 1 && printed.nonce === NONCE, JSON.stringify(printed));
          const wm = await page.evaluate(() => window.__t.watermark(document.getElementById('watermark')));
          R.check(engine, `${v.name}: watermark works`, wm.ok, JSON.stringify(wm));
          await page.waitForTimeout(200);

          const csp = await page.evaluate(() => [...window.__probe.csp]);
          R.check(engine, `${v.name}: zero securitypolicyviolation events`, csp.length === 0 && consoleCsp.length === 0,
            JSON.stringify(csp.slice(0, 3)) + consoleCsp.slice(0, 2).join(' | '));
          R.check(engine, `${v.name}: no page errors`, errors.length === 0, errors.join(' | '));
          await context.close();
        }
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
