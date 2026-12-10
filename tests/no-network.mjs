#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-01 no network, no storage. Loads examples/plain-html (both elements, from dist), fills every field of the
// builder, prints (window.print stubbed), watermarks a generated image through process(), then drives the
// watermark's whole UI (file picker, presets, toggles, fields, Make, Download, Copy, Share). Every request is
// recorded three ways (page and context 'request' events, and a context route that aborts anything not on the
// list), and every network and storage API is wrapped before the page loads. The page's timers then run two
// minutes ahead on Playwright's clock and the page stays open a further idle window, so a request deferred by a
// timer is still seen. Passes only when the requests are exactly the page's own static files (exact paths) and no
// network or storage API was called.
//
//   node tests/no-network.mjs [--engines=chromium,firefox,webkit] [--plant]
//   --plant  loads tests/fixtures/planted-request.html instead (a builder copy that requests another origin): must fail

import { startServer } from './server.mjs';
import { Results, launch, PROBE, HELPERS, standalone } from './lib.mjs';

export const ID = 'BT-01';
export const TITLE = 'no network, no storage';

const EXAMPLE_FILES = [
  '/examples/plain-html/index.html',
  '/examples/plain-html/host.css',
  '/packages/elements/dist/consent-notice-builder.js',
  '/packages/elements/dist/watermark.js',
];
const PLANT_FILES = ['/tests/fixtures/planted-request.html', '/tests/fixtures/planted-request.js'];
const IDLE_MS = 5000; // real-time idle window after the last action, on top of the clock run

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const srv = await startServer();
  const pagePath = plant ? PLANT_FILES[0] : EXAMPLE_FILES[0];
  const allowed = new Set(plant ? [...EXAMPLE_FILES.slice(1), ...PLANT_FILES] : EXAMPLE_FILES);
  try {
    for (const engine of engines) {
      const browser = await launch(R, engine);
      if (!browser) continue;
      try {
        const context = await browser.newContext();
        const seen = [];
        const offList = [];
        await context.route('**/*', (route) => {
          const url = route.request().url();
          seen.push(url);
          let ok = false;
          try { const u = new URL(url); ok = u.origin === srv.origin && allowed.has(u.pathname) && !u.search; } catch { ok = false; }
          if (!ok) { offList.push(url); return route.abort(); }
          return route.continue();
        });
        await context.addInitScript(PROBE);
        await context.addInitScript(HELPERS);
        const requests = [];
        context.on('request', (r) => requests.push(r.url()));
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on('request', (r) => requests.push(r.url()));
        await page.clock.install();
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));

        await page.goto(srv.origin + pagePath);
        await page.waitForFunction(() => document.getElementById('builder')?.shadowRoot?.querySelector('[data-key]') && document.getElementById('watermark')?.shadowRoot);
        const filled = await page.evaluate(() => window.__t.fillBuilder(document.getElementById('builder')));
        R.check(engine, 'every builder field filled', filled >= 20, `${filled} controls`);
        const faults = await page.evaluate(() => document.getElementById('builder').validate());
        R.check(engine, 'filled notice is valid', faults.length === 0, JSON.stringify(faults).slice(0, 200));
        const printed = await page.evaluate(() => { window.__t.stubPrint(); const ok = document.getElementById('builder').print(); window.dispatchEvent(new Event('afterprint')); return { ok, calls: window.__printCalls }; });
        R.check(engine, 'print() ran (window.print stubbed)', printed.ok === true && printed.calls === 1, JSON.stringify(printed));
        const wm = await page.evaluate(() => window.__t.watermark(document.getElementById('watermark')));
        R.check(engine, 'watermark of a generated image', wm.ok && wm.type === 'image/jpeg' && wm.size > 1000, JSON.stringify(wm));
        if (!plant) {
          const used = await page.evaluate(() => window.__t.exerciseWatermark(document.getElementById('watermark')));
          R.check(engine, 'watermark UI driven: file, presets, toggles, fields, Make, Download, Copy, Share',
            ['file', 'make', 'result', 'download', 'copy', 'share'].every((x) => used.includes(x)) && used.length >= 15, used.join(' '));
        }
        // Anything deferred by a timer goes out now: run the page's timers two minutes ahead, then stay idle.
        await page.clock.runFor(120000);
        await page.waitForTimeout(IDLE_MS);

        const probe = await page.evaluate(() => ({ calls: [...window.__probe.calls] }));
        const httpRequests = requests.filter((u) => !u.startsWith('blob:') && !u.startsWith('data:'));
        const bad = [...new Set([...offList, ...httpRequests.filter((u) => {
          try { const x = new URL(u); return x.origin !== srv.origin || !allowed.has(x.pathname) || x.search; } catch { return true; }
        })])];
        R.check(engine, 'requests: only the page\'s own static files', bad.length === 0, bad.join(', '));
        const paths = new Set(httpRequests.map((u) => new URL(u).pathname));
        const missing = [...allowed].filter((p) => !paths.has(p));
        R.check(engine, 'the example and both dist modules were loaded', missing.length === 0, `not requested: ${missing.join(', ')}`);
        R.check(engine, 'no network or storage API called (fetch, XHR, beacon, sockets, storage, IndexedDB, cookies, history)', probe.calls.length === 0, probe.calls.join(', '));
        const ls = await page.evaluate(() => { try { return localStorage.length + sessionStorage.length; } catch { return 0; } });
        const cookies = await context.cookies();
        R.check(engine, 'storage and cookies empty afterwards', ls === 0 && cookies.length === 0, `storage ${ls}, cookies ${cookies.length}`);
        R.check(engine, 'no page errors', errors.length === 0, errors.join(' | '));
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
