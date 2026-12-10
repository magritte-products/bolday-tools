// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Browser smoke test for <bolday-watermark>, in Chromium through the Playwright library.
// Run: node packages/elements/test/watermark.smoke.mjs   (skips when Playwright is not installed)
//
// A self-contained static server serves the element's source and one test page under a strict CSP. Every
// request the page makes is recorded; the only ones allowed are the test server's own page and module files.
// Network and storage APIs are wrapped before the page loads, so a call to any of them is caught even
// when it would not reach the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'); // packages/elements
const require = createRequire(import.meta.url);
let playwright = null;
try { playwright = require('playwright'); } catch {
  // A global install (npm install -g playwright) is not on Node's module path unless NODE_PATH says so.
  try {
    const { execSync } = await import('node:child_process');
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    playwright = createRequire(path.join(globalRoot, 'noop.js'))('playwright');
  } catch {}
}

const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'none'; font-src 'none'; base-uri 'none'; form-action 'none'";
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>watermark smoke</title>
<script type="module" src="/src/watermark.js"></script></head>
<body><bolday-watermark id="wm" nonce="n0nce"></bolday-watermark></body></html>`;

function serve() {
  const served = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    served.push(url.pathname);
    // /fallback: a host CSP that allows only nonce'd styles, for the <style nonce> path.
    const csp = url.pathname === '/fallback' ? CSP.replace("style-src 'self'", "style-src 'nonce-n0nce'") : CSP;
    const headers = { 'content-security-policy': csp, 'cache-control': 'no-store' };
    if (url.pathname === '/' || url.pathname === '/fallback') { res.writeHead(200, { ...headers, 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
    const file = path.resolve(ROOT, `.${url.pathname}`);
    if (!file.startsWith(path.join(ROOT, 'src') + path.sep) || !file.endsWith('.js')) { res.writeHead(404, headers); res.end(); return; }
    try {
      const body = await readFile(file);
      res.writeHead(200, { ...headers, 'content-type': 'text/javascript; charset=utf-8' });
      res.end(body);
    } catch { res.writeHead(404, headers); res.end(); }
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, served, origin: `http://127.0.0.1:${server.address().port}` })));
}

// Wraps every API that could send or keep data; each call is noted in window.__calls.
const WATCH = () => {
  const calls = (window.__calls = []);
  const note = name => function wrapped(...args) { calls.push(name); throw new Error(`${name} is not allowed`); };
  window.fetch = note('fetch');
  XMLHttpRequest.prototype.open = note('XMLHttpRequest');
  navigator.sendBeacon = note('sendBeacon');
  window.WebSocket = note('WebSocket');
  window.EventSource = note('EventSource');
  Storage.prototype.setItem = note('Storage.setItem');
  Storage.prototype.getItem = note('Storage.getItem');
  if (window.indexedDB) IDBFactory.prototype.open = note('indexedDB.open');
  Object.defineProperty(Document.prototype, 'cookie', { get() { calls.push('cookie'); return ''; }, set() { calls.push('cookie'); } });
  if (window.caches) CacheStorage.prototype.open = note('caches.open');
  window.addEventListener('securitypolicyviolation', e => calls.push(`csp:${e.violatedDirective}:${e.blockedURI}`), true);
  // Injected scripts would show up here (the test page's own module script is parsed before DOMContentLoaded).
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function createElement(name, ...rest) {
    if (String(name).toLowerCase() === 'script') calls.push('createElement(script)');
    return create.call(this, name, ...rest);
  };
  // eval and new Function: the page's CSP has no 'unsafe-eval', so a use is a securitypolicyviolation, noted above.
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeName === 'SCRIPT') calls.push('script-injected'); })
      .observe(document, { childList: true, subtree: true });
  });
};

test('<bolday-watermark> in Chromium: images, PDF, refusals, no requests', { skip: !playwright && 'playwright is not installed' }, async () => {
  const { server, origin } = await serve();
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage();
    const requests = [];
    await page.route('**/*', route => {
      const url = route.request().url();
      requests.push(url);
      if (url.startsWith(`${origin}/`)) return route.continue();
      return route.abort();
    });
    page.on('request', r => { if (!requests.includes(r.url())) requests.push(r.url()); });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push({ text: m.text(), url: m.location().url }); });
    await page.addInitScript(WATCH);
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => customElements.get('bolday-watermark') && document.getElementById('wm').shadowRoot.getElementById('make'));

    // Shared helpers inside the page.
    await page.evaluate(() => {
      const el = document.getElementById('wm');
      const sr = el.shadowRoot;
      window.__events = [];
      for (const t of ['bolday:change', 'bolday:output', 'bolday:error']) el.addEventListener(t, e => window.__events.push({ type: t, detail: e.detail }));
      window.__set = (id, value) => { const i = sr.getElementById(id); i.value = value; i.dispatchEvent(new Event('input', { bubbles: true })); };
      window.__canvasBlob = (w, h, type, noise = false) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#2563eb'); g.addColorStop(1, '#f59e0b');
        ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w / 2, h / 4); // a marker in the top-left quarter
        if (noise) {
          const img = ctx.getImageData(0, 0, w, h);
          let s = 12345;
          for (let i = 0; i < img.data.length; i += 4) { s = (s * 1103515245 + 12345) >>> 0; img.data[i] = s & 255; img.data[i + 1] = (s >> 8) & 255; img.data[i + 2] = (s >> 16) & 255; }
          ctx.putImageData(img, 0, 0);
        }
        return new Promise(r => c.toBlob(r, type, 0.9));
      };
      window.__hex = async blob => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), x => x.toString(16).padStart(2, '0')).join('');
      window.__run = async (file, sizeKey = 'original') => {
        sr.querySelector(`input[name="size"][value="${sizeKey}"]`).click();
        try {
          const out = await el.process(file);
          const bytes = new Uint8Array(await out.blob.arrayBuffer());
          let dims = null;
          if (out.type === 'image/jpeg') { const b = await createImageBitmap(out.blob); dims = [b.width, b.height]; b.close(); }
          return { ok: true, type: out.type, blobType: out.blob.type, pages: out.pages, sha256: out.sha256, size: out.blob.size, head: Array.from(bytes.subarray(0, 4)), text: new TextDecoder('latin1').decode(bytes), dims, href: sr.getElementById('download').getAttribute('href') };
        } catch (err) {
          return { ok: false, code: err.code };
        }
      };
    });
    await page.evaluate(() => window.__set('given-to', 'Green Heights Society'));

    // PNG in, JPEG out, at the original size; SHA-256 of the input; download link is a blob: URL.
    const png = await page.evaluate(async () => {
      const blob = await window.__canvasBlob(1200, 900, 'image/png');
      const file = new File([blob], 'id-card.png', { type: 'image/png' });
      const r = await window.__run(file);
      r.expectSha = await window.__hex(blob);
      r.shaLine = document.getElementById('wm').shadowRoot.getElementById('sha-on').checked;
      delete r.text;
      return r;
    });
    assert.equal(png.ok, true, JSON.stringify(png));
    assert.equal(png.type, 'image/jpeg');
    assert.equal(png.blobType, 'image/jpeg');
    assert.deepEqual(png.head.slice(0, 3), [0xff, 0xd8, 0xff]);
    assert.equal(png.pages, 1);
    assert.equal(png.sha256, png.expectSha);
    assert.equal(png.dims[0], 1200);
    assert.ok(png.dims[1] > 900, 'the band is added below the page');
    assert.match(png.href, /^blob:/);

    // JPEG with EXIF orientation 6 (stored 800 × 400, shown upright as 400 × 800); the output has no EXIF.
    const jpeg = await page.evaluate(async () => {
      const blob = await window.__canvasBlob(800, 400, 'image/jpeg');
      const b = new Uint8Array(await blob.arrayBuffer());
      const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
      const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
      const app1 = [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
      const withExif = new Uint8Array(b.length + app1.length);
      withExif.set(b.subarray(0, 2)); withExif.set(app1, 2); withExif.set(b.subarray(2), 2 + app1.length);
      const before = document.getElementById('wm').shadowRoot.getElementById('download').getAttribute('href');
      window.__set('purpose', 'Hotel check-in');
      const r = await window.__run(new File([withExif], 'photo.jpg', { type: 'image/jpeg' }));
      r.exif = r.text.includes('Exif');
      r.probed = before;
      r.previousRevoked = await new Promise(res => { const img = new Image(); img.onload = () => res(false); img.onerror = () => res(true); img.src = before; });
      delete r.text;
      return r;
    });
    assert.equal(jpeg.ok, true, JSON.stringify(jpeg));
    assert.equal(jpeg.type, 'image/jpeg');
    assert.equal(jpeg.dims[0], 400, 'turned upright from the EXIF orientation');
    assert.ok(jpeg.dims[1] > 800);
    assert.equal(jpeg.exif, false, 'no EXIF in the output');
    assert.equal(jpeg.previousRevoked, true, 'the previous download URL was revoked');

    // A wide image is cut down to the 4000-pixel long side.
    const wide = await page.evaluate(async () => {
      const blob = await window.__canvasBlob(5000, 1000, 'image/png');
      const r = await window.__run(new File([blob], 'wide.png'));
      delete r.text;
      return r;
    });
    assert.equal(wide.ok, true, JSON.stringify(wide));
    assert.equal(wide.dims[0], 4000);

    // A size target forces the quality search: a noisy 1600 × 1600 image under 500 KB.
    const small = await page.evaluate(async () => {
      const blob = await window.__canvasBlob(1600, 1600, 'image/png', true);
      const r = await window.__run(new File([blob], 'noise.png'), '500kb');
      delete r.text;
      return r;
    });
    assert.equal(small.ok, true, JSON.stringify(small));
    assert.ok(small.size <= 500000, `under 500 KB: ${small.size}`);

    // Refusals, each with a code and no value in the event.
    const refusals = await page.evaluate(async () => {
      const heic = Uint8Array.of(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0);
      const pdf = new TextEncoder().encode('%PDF-1.4\n%fake\n');
      const sr = document.getElementById('wm').shadowRoot;
      const out = {};
      out.heic = await window.__run(new File([heic], 'p.heic'));
      out.heicMsg = sr.getElementById('file-error').textContent;
      out.pdf = await window.__run(new File([pdf], 'p.pdf'));
      out.pdfMsg = sr.getElementById('file-error').textContent;
      out.junk = await window.__run(new File([new TextEncoder().encode('hello')], 'p.txt'));
      return out;
    });
    assert.deepEqual(refusals.heic, { ok: false, code: 'heic' });
    assert.match(refusals.heicMsg, /HEIC/);
    assert.deepEqual(refusals.pdf, { ok: false, code: 'pdf-needs-pdfjs' });
    assert.match(refusals.pdfMsg, /PDFs do not open on this page/);
    assert.deepEqual(refusals.junk, { ok: false, code: 'unsupported' });

    // A 2-page PDF through a stand-in for the host's PDF.js: the output is our own PDF, which parses.
    const pdf = await page.evaluate(async () => {
      const el = document.getElementById('wm');
      const seen = {};
      el.pdfjs = {
        AnnotationMode: { ENABLE: 1 },
        getDocument(opts) {
          Object.assign(seen, { isEvalSupported: opts.isEvalSupported, useWasm: opts.useWasm, data: opts.data instanceof Uint8Array, url: 'url' in opts });
          const page = n => ({
            getViewport: ({ scale }) => ({ width: 595 * scale, height: 842 * scale, scale }),
            render: ({ canvasContext: ctx, viewport }) => {
              ctx.fillStyle = n === 1 ? '#dbeafe' : '#fde68a';
              ctx.fillRect(0, 0, viewport.width, viewport.height);
              ctx.fillStyle = '#000'; ctx.font = `${40 * viewport.scale}px sans-serif`; ctx.fillText(`Page ${n}`, 50 * viewport.scale, 100 * viewport.scale);
              return { promise: Promise.resolve() };
            },
            cleanup() {},
          });
          return { promise: Promise.resolve({ numPages: 2, getPage: async n => page(n), cleanup: async () => {} }), destroy() {} };
        },
      };
      const r = await window.__run(new File([new TextEncoder().encode('%PDF-1.4\n%fake two pages\n')], 'scan.pdf'), '1mb');
      r.seen = seen;
      const t = r.text || '';
      const sx = /startxref\n(\d+)\n%%EOF\n$/.exec(t);
      r.startxrefOk = !!sx && t.slice(Number(sx[1]), Number(sx[1]) + 4) === 'xref';
      r.count = (/\/Count (\d+)/.exec(t) || [])[1];
      r.images = (t.match(/\/Filter \/DCTDecode/g) || []).length;
      r.mediaBoxes = Array.from(t.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g), m => [Number(m[1]), Number(m[2])]);
      // Every xref entry points at its object.
      const xs = Number(sx[1]);
      const n = Number(/^xref\n0 (\d+)\n/.exec(t.slice(xs))[1]);
      const start = xs + `xref\n0 ${n}\n`.length;
      r.xrefOk = true;
      for (let k = 1; k < n; k++) {
        const off = Number(t.slice(start + k * 20, start + k * 20 + 10));
        if (!t.startsWith(`${k} 0 obj`, off)) r.xrefOk = false;
      }
      r.header = t.slice(0, 8);
      delete r.text;
      el.pdfjs = null;
      return r;
    });
    assert.equal(pdf.ok, true, JSON.stringify(pdf));
    assert.equal(pdf.type, 'application/pdf');
    assert.equal(pdf.blobType, 'application/pdf');
    assert.equal(pdf.header, '%PDF-1.4');
    assert.equal(pdf.pages, 2);
    assert.equal(pdf.count, '2');
    assert.equal(pdf.images, 2);
    assert.equal(pdf.startxrefOk, true);
    assert.equal(pdf.xrefOk, true);
    assert.ok(pdf.size <= 1000000, `under 1 MB: ${pdf.size}`);
    for (const [w, h] of pdf.mediaBoxes) { assert.ok(Math.abs(w - 595) < 0.5, `page width ${w} pt`); assert.ok(h > 842); }
    assert.deepEqual(pdf.seen, { isEvalSupported: false, useWasm: false, data: true, url: false });

    // attribution="off" hides the suffix; styles are adopted, the nonce reaches no attribute, no style= anywhere.
    const ui = await page.evaluate(async () => {
      const el = document.getElementById('wm');
      const sr = el.shadowRoot;
      sr.getElementById('mask-on').click();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const bars = sr.querySelectorAll('.mask').length + sr.querySelectorAll('.mask-add').length;
      const before = sr.getElementById('fixed-suffix').hidden;
      el.setAttribute('attribution', 'off');
      const after = sr.getElementById('fixed-suffix').hidden;
      return {
        bars, before, after,
        adopted: sr.adoptedStyleSheets.length,
        styleAttrs: sr.querySelectorAll('[style]').length + document.querySelectorAll('[style]').length,
        shadowScripts: sr.querySelectorAll('script').length,
        events: window.__events,
      };
    });
    assert.ok(ui.bars >= 1, 'a cover bar or its button is shown');
    assert.equal(ui.before, false);
    assert.equal(ui.after, true);
    assert.equal(ui.adopted, 2);
    assert.equal(ui.styleAttrs, 0);
    assert.equal(ui.shadowScripts, 0);
    const outputs = ui.events.filter(e => e.type === 'bolday:output');
    assert.equal(outputs.length, 5);
    for (const e of outputs) assert.deepEqual(Object.keys(e.detail).sort(), ['pages', 'size', 'type']);
    for (const e of ui.events.filter(e => e.type === 'bolday:error')) assert.deepEqual(Object.keys(e.detail), ['code']);
    for (const e of ui.events.filter(e => e.type === 'bolday:change')) assert.equal(e.detail, null);
    assert.ok(ui.events.some(e => e.type === 'bolday:change'));

    // Nothing sent, nothing kept.
    const calls = await page.evaluate(() => window.__calls);
    assert.deepEqual(calls, [], `network, storage or CSP calls: ${calls.join(', ')}`);
    // The one blob: load is the test's own probe of the revoked URL above; the element itself loads nothing.
    const foreign = requests.filter(u => {
      if (u === jpeg.probed) return false;
      if (!u.startsWith(`${origin}/`)) return true;
      const p = new URL(u).pathname;
      return !(p === '/' || /^\/src\/[\w/.-]+\.js$/.test(p));
    });
    assert.deepEqual(foreign, [], 'only the test server page and module files are requested');
    assert.ok(requests.some(u => u.endsWith('/src/watermark/pdf-writer.js')));
    assert.deepEqual(errors.filter(e => e.url !== jpeg.probed), [], 'no errors, apart from the probe of the revoked URL');
  } finally {
    await browser.close();
    server.close();
  }
});

test('<bolday-watermark> without constructable stylesheets: <style nonce> under a nonce-only style-src', { skip: !playwright && 'playwright is not installed' }, async () => {
  const { server, origin } = await serve();
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage();
    const violations = [];
    await page.exposeFunction('__violation', v => violations.push(v));
    await page.addInitScript(() => {
      delete Document.prototype.adoptedStyleSheets;
      delete ShadowRoot.prototype.adoptedStyleSheets;
      window.addEventListener('securitypolicyviolation', e => window.__violation(`${e.violatedDirective}`), true);
    });
    await page.goto(`${origin}/fallback`);
    await page.waitForFunction(() => customElements.get('bolday-watermark') && document.getElementById('wm').shadowRoot.getElementById('make'));
    const r = await page.evaluate(async () => {
      const el = document.getElementById('wm');
      const sr = el.shadowRoot;
      const styles = [...sr.querySelectorAll('style')];
      const c = document.createElement('canvas');
      c.width = 600; c.height = 400;
      c.getContext('2d').fillRect(0, 0, 300, 200);
      const blob = await new Promise(res => c.toBlob(res, 'image/png'));
      sr.getElementById('hindi-on').click();
      sr.querySelector('input[name="preset"][value="hotel"]').click();
      const out = await el.process(new File([blob], 'a.png'));
      sr.getElementById('mask-on').click(); // after the file: a new file clears the cover bars
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      const bar = sr.querySelector('.mask');
      return {
        styles: styles.length,
        nonces: styles.map(s => s.nonce),
        radius: getComputedStyle(sr.querySelector('.card')).borderRadius,
        barPositioned: bar ? getComputedStyle(bar).position === 'absolute' && parseFloat(getComputedStyle(bar).width) > 0 : false,
        hindi: sr.getElementById('hindi').value,
        type: out.type,
      };
    });
    assert.equal(r.styles, 2);
    assert.deepEqual(r.nonces, ['n0nce', 'n0nce']);
    assert.equal(r.radius, '16px', 'the nonce\'d style applies');
    assert.equal(r.barPositioned, true, 'the cover bar is placed by the nonce\'d dynamic style');
    assert.equal(r.hindi, '', 'no preset fills the Hindi line: none ships');
    assert.equal(r.type, 'image/jpeg');
    assert.deepEqual(violations, []);
  } finally {
    await browser.close();
    server.close();
  }
});

// The source scan (watermark-no-devanagari.test.js) reads literal and \u-escaped characters. It cannot see text built at
// run time (String.fromCodePoint and the like), so this test reads what the element holds once it is running: every text
// node, attribute value and field value in its shadow tree, with every preset applied, and every preset value.
test('<bolday-watermark> in Chromium: no Devanagari text at run time, in any preset', { skip: !playwright && 'playwright is not installed' }, async () => {
  const { server, origin } = await serve();
  const browser = await playwright.chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${origin}/`);
    await page.waitForFunction(() => customElements.get('bolday-watermark') && document.getElementById('wm').shadowRoot.getElementById('make'));
    const result = await page.evaluate(async () => {
      const DEV = /[ऀ-ॿ]/u;
      const sr = document.getElementById('wm').shadowRoot;
      const strings = () => {
        const out = [];
        const walk = (node) => {
          if (node.nodeType === 3) out.push(node.nodeValue);
          if (node.nodeType === 1) {
            for (const a of node.attributes) { out.push(a.name, a.value); }
            if ('value' in node && typeof node.value === 'string') out.push(node.value);
          }
          for (const c of node.childNodes) walk(c);
        };
        walk(sr);
        return out;
      };
      const { PRESETS } = await import('/src/watermark.js');
      const seen = [];
      const hits = [];
      const collect = (where) => { for (const s of strings()) { seen.push(s); if (DEV.test(s)) hits.push(`${where}: ${s.slice(0, 40)}`); } };
      collect('initial');
      for (const [key, p] of Object.entries(PRESETS)) {
        for (const s of Object.values(p)) { seen.push(String(s)); if (DEV.test(String(s))) hits.push(`PRESETS.${key}: ${s}`); }
        const radio = sr.querySelector(`input[name="preset"][value="${key}"]`);
        radio.click();
        collect(`preset ${key}`);
      }
      // Canary: text built at run time, the way the source scan cannot see, must be caught by this scanner.
      const planted = document.createElement('span');
      planted.textContent = String.fromCodePoint(0x0915, 0x0947);
      sr.append(planted);
      const before = hits.length;
      collect('planted');
      return { checked: seen.length, hits, plantedCaught: hits.length > before, presets: Object.keys(PRESETS).length };
    });
    assert.ok(result.checked > 100, `${result.checked} strings checked: a scan that reads nothing proves nothing`);
    assert.ok(result.presets >= 6);
    assert.equal(result.plantedCaught, true, 'the run-time scan flags text built at run time');
    assert.deepEqual(result.hits.filter(h => !h.startsWith('planted:')), []);
  } finally {
    await browser.close();
    server.close();
  }
});
