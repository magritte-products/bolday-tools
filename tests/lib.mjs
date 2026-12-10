// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Shared helpers for the browser tests: loading Playwright, choosing engines, recording checks, and the
// in-page probe that records network, storage and Content-Security-Policy events.

import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALL_ENGINES = ['chromium', 'firefox', 'webkit'];
export const FORM_LINE = 'Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.';
export const DRAFT = '(draft, under legal review)';

let pw = null;
export function playwright() {
  if (pw) return pw;
  const require = createRequire(import.meta.url);
  try {
    pw = require('playwright');
  } catch {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    pw = createRequire(join(globalRoot, 'noop.js'))('playwright');
  }
  return pw;
}

/** --engines=chromium,firefox  --plant  from argv. `explicit` is true when --engines was given. */
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { engines: ['chromium'], explicit: false, plant: false, only: null };
  for (const a of argv) {
    if (a.startsWith('--engines=')) {
      out.engines = a.slice('--engines='.length).split(',').map((s) => s.trim()).filter(Boolean);
      out.explicit = true;
    } else if (a === '--plant') out.plant = true;
    else if (a.startsWith('--only=')) out.only = a.slice('--only='.length).split(',').map((s) => s.trim()).filter(Boolean);
    else throw new Error(`unknown argument ${a}`);
  }
  for (const e of out.engines) if (!ALL_ENGINES.includes(e)) throw new Error(`unknown engine ${e}`);
  if (out.engines.length === 0) throw new Error('no engines given');
  return out;
}

/** Collects check results for one test ID. */
export class Results {
  constructor(id) { this.id = id; this.rows = []; }
  check(engine, name, ok, detail = '') {
    this.rows.push({ id: this.id, engine, check: name, ok: Boolean(ok), detail: ok ? '' : String(detail).slice(0, 400) });
    return Boolean(ok);
  }
  na(engine, name, why) { this.rows.push({ id: this.id, engine, check: name, ok: true, na: true, detail: why }); }
}

/** Launch an engine. A missing engine is a failed check, never a skip. */
export async function launch(results, engine) {
  try {
    const browser = await playwright()[engine].launch();
    return browser;
  } catch (e) {
    results.check(engine, `${engine} launches`, false, String(e.message).split('\n')[0]);
    return null;
  }
}

/**
 * Runs before any page script: wraps every network and storage API so a call is recorded even when it would
 * never reach the network, and records securitypolicyviolation events (shadow roots included: they are composed).
 */
export const PROBE = `(() => {
  const probe = { calls: [], csp: [] };
  Object.defineProperty(window, '__probe', { value: probe });
  const note = (what) => probe.calls.push(what);
  const wrap = (obj, name, label) => {
    if (!obj) return;
    const orig = obj[name];
    if (typeof orig !== 'function') return;
    Object.defineProperty(obj, name, { configurable: true, writable: true, value: function (...args) { note(label); return orig.apply(this, args); } });
  };
  const wrapCtor = (name) => {
    const C = window[name];
    if (typeof C !== 'function') return;
    window[name] = new Proxy(C, { construct(t, a, n) { note(name); return Reflect.construct(t, a, n); } });
  };
  wrap(window, 'fetch', 'fetch');
  wrap(XMLHttpRequest.prototype, 'open', 'XMLHttpRequest.open');
  wrap(Navigator.prototype, 'sendBeacon', 'navigator.sendBeacon');
  wrapCtor('WebSocket'); wrapCtor('EventSource'); wrapCtor('Worker'); wrapCtor('SharedWorker');
  wrap(Storage.prototype, 'setItem', 'Storage.setItem');
  wrap(Storage.prototype, 'removeItem', 'Storage.removeItem');
  wrap(Storage.prototype, 'clear', 'Storage.clear');
  if (window.IDBFactory) { wrap(IDBFactory.prototype, 'open', 'indexedDB.open'); wrap(IDBFactory.prototype, 'deleteDatabase', 'indexedDB.deleteDatabase'); }
  if (window.CacheStorage) wrap(CacheStorage.prototype, 'open', 'caches.open');
  if (window.ServiceWorkerContainer) wrap(ServiceWorkerContainer.prototype, 'register', 'serviceWorker.register');
  if (window.CookieStore) wrap(CookieStore.prototype, 'set', 'cookieStore.set');
  wrap(History.prototype, 'pushState', 'history.pushState');
  wrap(History.prototype, 'replaceState', 'history.replaceState');
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  if (cookie) Object.defineProperty(Document.prototype, 'cookie', { configurable: true,
    get() { return cookie.get.call(this); }, set(v) { note('document.cookie='); return cookie.set.call(this, v); } });
  document.addEventListener('securitypolicyviolation', (e) => probe.csp.push({ directive: e.violatedDirective, blocked: e.blockedURI, sample: e.sample, source: e.sourceFile }), true);
})();`;

/** In-page helpers, installed with page.addInitScript after PROBE. Test code calls window.__t.*. */
export const HELPERS = `(() => {
  const fire = (c) => { c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); };
  const valueFor = (key, c) => {
    if (/email/i.test(key)) return 'office@example.com';
    if (/phone/i.test(key)) return '9876543210';
    if (/\\.pin$/.test(key)) return '411001';
    if (/^identifiers\\.\\d+\\.value$/.test(key)) return '27ABCDE1234F1Z5';
    if (/^documents\\.0\\.name$/.test(key)) return 'Aadhaar card';
    if (/^documents\\.\\d+\\.name$/.test(key)) return 'PAN card';
    if (key === 'customer.name') return 'Asha Kumar';
    if (key === 'business.name') return 'Rao Tax Associates';
    if (key === 'officer.name') return 'Meena Rao';
    if (key === 'purpose') return 'Filing your income tax return';
    const label = (c.labels && c.labels[0] && c.labels[0].textContent.trim()) || key;
    return ('Sample ' + label).slice(0, c.maxLength > 0 ? c.maxLength : 60);
  };
  const t = {
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    // Fill every control of a consent notice builder: one extra row per list, own officer contact.
    async fillBuilder(el) {
      const sr = el.shadowRoot;
      for (const b of [...sr.querySelectorAll('[data-action="add-row"]')]) b.click();
      const same = sr.querySelector('[data-key="officer.sameAsBusiness"]');
      if (same && same.checked) same.click();
      await t.sleep(0);
      let n = 0;
      for (const c of sr.querySelectorAll('input[data-key], select[data-key], textarea[data-key]')) {
        const key = c.dataset.key;
        if (c.type === 'checkbox') continue;
        if (c.tagName === 'SELECT') {
          const opts = [...c.options].filter((o) => o.value);
          c.value = opts[opts.length - 1].value;
        } else c.value = valueFor(key, c);
        fire(c);
        n++;
      }
      await t.sleep(0);
      return n;
    },
    stubPrint() {
      window.__printCalls = 0;
      window.print = () => { window.__printCalls++; };
    },
    pngBlob(w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#2563eb'); g.addColorStop(1, '#f59e0b');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w / 2, h / 4);
      return new Promise((r) => c.toBlob(r, 'image/png'));
    },
    async watermark(el) {
      const sr = el.shadowRoot;
      for (const [id, v] of [['given-to', 'Green Heights Society'], ['purpose', 'Tenant verification'], ['valid-until', '2026-12-31']]) {
        const i = sr.getElementById(id);
        if (!i) return { ok: false, error: 'no #' + id };
        i.value = v; fire(i);
      }
      const blob = await t.pngBlob(800, 600);
      try {
        const out = await el.process(new File([blob], 'sample.png', { type: 'image/png' }));
        return { ok: true, type: out.type, size: out.blob.size, pages: out.pages };
      } catch (e) {
        return { ok: false, error: String(e && (e.code || e.message)) };
      }
    },
    // Drive the watermark's whole UI the way a visitor would, so code in its handlers runs: the file picker (by
    // setting its files), every preset, toggle, text field and select, then Make, Download, Copy and Share.
    async exerciseWatermark(el) {
      const sr = el.shadowRoot;
      const done = [];
      const file = sr.getElementById('file');
      const blob = await t.pngBlob(640, 480);
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'visitor.png', { type: 'image/png' }));
      file.files = dt.files;
      file.dispatchEvent(new Event('change', { bubbles: true }));
      done.push('file');
      await t.sleep(300);
      const skip = new Set(['make', 'download', 'copy', 'share', 'drop']);
      for (const c of sr.querySelectorAll('input, select, textarea')) {
        if (c.type === 'file') continue;
        if (c.type === 'checkbox' || c.type === 'radio') { c.click(); done.push('#' + (c.id || c.name || c.type)); continue; }
        if (c.tagName === 'SELECT') { const o = [...c.options].filter((x) => x.value); if (o.length) c.value = o[o.length - 1].value; }
        else if (c.type === 'date') c.value = '2026-12-31';
        else if (c.id === 'body') c.value = c.value + ' (checked)';
        else c.value = 'Sample';
        fire(c);
        done.push('#' + (c.id || c.name || c.tagName.toLowerCase()));
      }
      for (const b of sr.querySelectorAll('button')) {
        if (skip.has(b.id)) continue;
        b.click(); done.push('button#' + (b.id || b.textContent.trim().slice(0, 12)));
        await t.sleep(0);
      }
      for (const c of sr.querySelectorAll('input[type=checkbox]')) if (!c.checked) { c.click(); }
      const make = sr.getElementById('make');
      if (make) { make.click(); done.push('make'); }
      for (let i = 0; i < 100; i++) {
        const r = sr.getElementById('result');
        if (r && !r.hidden) { done.push('result'); break; }
        await t.sleep(100);
      }
      for (const id of ['download', 'copy', 'share']) { const b = sr.getElementById(id); if (b) { b.click(); done.push(id); await t.sleep(50); } }
      return done;
    },
  };
  Object.defineProperty(window, '__t', { value: t });
})();`;

/** Prints a register table for result rows. */
export function table(rows) {
  const head = ['ID', 'engine', 'check', 'result'];
  const body = rows.map((r) => [r.id, r.engine, r.check, r.na ? `n/a (${r.detail})` : r.ok ? 'pass' : `FAIL ${r.detail}`]);
  const widths = head.map((h, i) => Math.min(90, Math.max(h.length, ...body.map((b) => b[i].length))));
  const line = (r) => r.map((c, i) => (i === 3 ? c : c.padEnd(widths[i]))).join('  ');
  return [line(head), widths.map((w) => '-'.repeat(w)).join('  '), ...body.map(line)].join('\n');
}

/** Standalone entry for one test module: run it and exit 0 only when at least one check ran and all passed. */
export async function standalone(mod, metaUrl) {
  if (!process.argv[1] || resolve(process.argv[1]) !== fileURLToPath(metaUrl)) return;
  try {
    const args = parseArgs();
    const rows = await mod.run(args);
    console.log(table(rows));
    const real = rows.filter((r) => !r.na);
    const failed = real.filter((r) => !r.ok);
    if (real.length === 0) { console.error(`${mod.ID}: zero checks ran; that is a failure`); process.exitCode = 1; }
    else if (failed.length) { console.error(`${mod.ID}: ${failed.length} check(s) failed`); process.exitCode = 1; }
    else console.log(`${mod.ID}: ${real.length} checks passed`);
  } catch (e) {
    console.error(`${mod.ID}: ${e.stack || e.message}`);
    process.exitCode = 1;
  }
}
