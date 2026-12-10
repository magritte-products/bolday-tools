// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Measures which ways of styling an element take effect under a strict host Content-Security-Policy.
//
// A local HTTP server (127.0.0.1, random port) serves a probe page in two variants:
//   strict  Content-Security-Policy: default-src 'self'; style-src 'self'
//   nonce   Content-Security-Policy: default-src 'self'; style-src 'self' 'nonce-<random>'
// The page loads one module script from 'self'. That script tries each styling method in the light
// DOM and inside an open shadow root, then reads getComputedStyle() on the target element to decide
// whether the style took effect, and records every securitypolicyviolation event. Each style is
// also given a print-only rule, re-read after the browser is switched to print media.
//
// Usage:
//   node tests/csp-probe.mjs [--engines=chromium,firefox,webkit] [--require-all] [--out=tests/results]
//   node tests/csp-probe.mjs --plant=no-csp   canary: serve the page without a CSP; must exit 1
//
// An engine that cannot launch is recorded as "not available locally" (with --require-all, that is
// a failure, for CI where all three are installed). Self-check: in every engine that ran, the
// positive control (a stylesheet linked from 'self') must apply and the inline style= attribute must
// be blocked with a violation event; otherwise the probe itself is broken and the exit code is 1.
// Zero engines run is also a failure, never a pass.

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));
const ALL_ENGINES = ['chromium', 'firefox', 'webkit'];

// Methods, in the order they run. `kind` says how the page applies the style.
const METHODS = [
  { id: 'link-self', kind: 'link', note: 'positive control: <link rel=stylesheet> from the same origin' },
  { id: 'constructable-replaceSync', kind: 'constructable', note: 'new CSSStyleSheet() + replaceSync() + adoptedStyleSheets' },
  { id: 'constructable-replace', kind: 'constructable', note: 'new CSSStyleSheet() + await replace() + adoptedStyleSheets' },
  { id: 'constructable-insertRule', kind: 'constructable', note: 'new CSSStyleSheet() + insertRule() + adoptedStyleSheets' },
  { id: 'style-element', kind: 'style', note: '<style> element without a nonce' },
  { id: 'style-element-nonce', kind: 'style', note: '<style nonce> carrying the page nonce (the strict variant lists no nonce)' },
  { id: 'style-attribute', kind: 'attribute', note: 'inline style= attribute via setAttribute (must be blocked: self-check)' },
  { id: 'cssom-property', kind: 'cssom', note: 'element.style.setProperty() (informative: CSSOM, not markup)' },
];
const SCOPES = ['light', 'shadow'];
const VARIANTS = ['strict', 'nonce'];

// Distinct colours per method, scope and media, so a stray rule cannot pass for another one.
function colour(methodIndex, scope, media) {
  const r = 10 + methodIndex;
  const g = media === 'print' ? 200 : 20;
  const b = scope === 'shadow' ? 130 : 30;
  return `rgb(${r}, ${g}, ${b})`;
}

function cssFor(methodIndex, scope) {
  const prefix = scope === 'shadow' ? 's' : 'l';
  const id = `${prefix}-${METHODS[methodIndex].id}`;
  return `#${id} { color: ${colour(methodIndex, scope, 'screen')}; }\n` +
    `@media print { #${id}-print { color: ${colour(methodIndex, scope, 'print')}; } }\n`;
}

function cspFor(variant, nonce) {
  return variant === 'nonce'
    ? `default-src 'self'; style-src 'self' 'nonce-${nonce}'`
    : "default-src 'self'; style-src 'self'";
}

// ---------------------------------------------------------------------------------------------
// The page's module script. Serialised with toString(); it may use only CONFIG and browser APIs.
// ---------------------------------------------------------------------------------------------
function pageMain(CONFIG) {
  const nonce = document.querySelector('meta[name="probe-nonce"]').getAttribute('content');
  const variant = document.documentElement.dataset.variant;
  const violations = [];
  const results = [];
  let current = null;

  function describe(node) {
    if (!node || !node.nodeType) return String(node);
    if (node.nodeType === 9) return '#document';
    const el = node;
    const root = el.getRootNode ? el.getRootNode() : null;
    const where = root && root instanceof ShadowRoot ? 'shadow' : 'light';
    return `${where}:${(el.tagName || '').toLowerCase()}${el.id ? '#' + el.id : ''}` +
      `${el.dataset && el.dataset.method ? '[data-method=' + el.dataset.method + ']' : ''}`;
  }

  document.addEventListener('securitypolicyviolation', (e) => {
    const path = e.composedPath ? e.composedPath() : [];
    violations.push({
      during: current,
      target: describe(path[0] || e.target),
      violatedDirective: e.violatedDirective,
      effectiveDirective: e.effectiveDirective,
      blockedURI: e.blockedURI,
      disposition: e.disposition,
      sample: e.sample,
      lineNumber: e.lineNumber,
      columnNumber: e.columnNumber,
    });
  }, true);

  const settle = () => new Promise((res) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(res, 60))));

  const lightBox = document.getElementById('light');
  const host = document.getElementById('host');
  const shadow = host.attachShadow({ mode: 'open' });

  function makeTargets(scope, methodId) {
    const parent = scope === 'shadow' ? shadow : lightBox;
    const prefix = scope === 'shadow' ? 's' : 'l';
    const a = document.createElement('div');
    a.id = `${prefix}-${methodId}`;
    a.textContent = methodId;
    const b = document.createElement('div');
    b.id = `${prefix}-${methodId}-print`;
    b.textContent = methodId + ' (print)';
    parent.append(a, b);
    return [a, b];
  }

  async function apply(method, index, scope, target) {
    const css = CONFIG.css[scope][index];
    const root = scope === 'shadow' ? shadow : document;
    const container = scope === 'shadow' ? shadow : document.head;
    switch (method.id) {
      case 'link-self': {
        if (scope === 'light') return { detail: 'static <link> in the document head' };
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = '/probe-shadow.css';
        link.dataset.method = method.id;
        const loaded = new Promise((res) => {
          link.addEventListener('load', () => res('load'));
          link.addEventListener('error', () => res('error'));
        });
        container.append(link);
        return { detail: 'link ' + (await loaded) };
      }
      case 'constructable-replaceSync':
      case 'constructable-replace':
      case 'constructable-insertRule': {
        if (typeof CSSStyleSheet !== 'function' || !('adoptedStyleSheets' in root)) {
          return { unsupported: true, detail: 'adoptedStyleSheets not supported' };
        }
        let sheet;
        try { sheet = new CSSStyleSheet(); } catch (err) { return { unsupported: true, detail: String(err) }; }
        if (method.id === 'constructable-replaceSync') sheet.replaceSync(css);
        else if (method.id === 'constructable-replace') await sheet.replace(css);
        else {
          const rules = CONFIG.rules[scope][index];
          for (const r of rules) sheet.insertRule(r, sheet.cssRules.length);
        }
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
        return { detail: `sheet.cssRules.length=${sheet.cssRules.length}` };
      }
      case 'style-element':
      case 'style-element-nonce': {
        const style = document.createElement('style');
        style.dataset.method = method.id;
        if (method.id === 'style-element-nonce') style.setAttribute('nonce', nonce);
        style.textContent = css;
        container.append(style);
        let rules = null;
        try { rules = style.sheet ? style.sheet.cssRules.length : null; } catch (err) { rules = String(err); }
        return { detail: `style.sheet ${style.sheet ? 'present' : 'null'}, cssRules=${rules}` };
      }
      case 'style-attribute': {
        target.setAttribute('style', `color: ${CONFIG.colours[scope][index].screen}`);
        return { detail: 'setAttribute(style)' };
      }
      case 'cssom-property': {
        target.style.setProperty('color', CONFIG.colours[scope][index].screen);
        return { detail: 'style.setProperty(color)' };
      }
      default:
        return { detail: 'unknown method' };
    }
  }

  function read(scope, methodId, media) {
    const root = scope === 'shadow' ? shadow : document;
    const prefix = scope === 'shadow' ? 's' : 'l';
    const id = `${prefix}-${methodId}${media === 'print' ? '-print' : ''}`;
    const el = root.getElementById ? root.getElementById(id) : root.querySelector('#' + id);
    return el ? getComputedStyle(el).color : null;
  }

  async function run() {
    for (let i = 0; i < CONFIG.methods.length; i += 1) {
      const method = CONFIG.methods[i];
      for (const scope of CONFIG.scopes) {
        current = `${method.id}/${scope}`;
        const [target] = makeTargets(scope, method.id);
        let outcome;
        try { outcome = await apply(method, i, scope, target); } catch (err) { outcome = { error: String(err) }; }
        await settle();
        const expected = CONFIG.colours[scope][i].screen;
        const computed = read(scope, method.id, 'screen');
        results.push({
          method: method.id, scope, variant,
          expected, computed,
          applied: computed === expected,
          unsupported: Boolean(outcome && outcome.unsupported),
          error: (outcome && outcome.error) || null,
          detail: (outcome && outcome.detail) || null,
        });
      }
    }
    current = 'after-all';
    await new Promise((res) => setTimeout(res, 300));
    current = 'late';
  }

  function recheckPrint() {
    const out = [];
    for (let i = 0; i < CONFIG.methods.length; i += 1) {
      const method = CONFIG.methods[i];
      if (method.kind === 'attribute' || method.kind === 'cssom') continue; // no media queries there
      for (const scope of CONFIG.scopes) {
        const expected = CONFIG.colours[scope][i].print;
        const computed = read(scope, method.id, 'print');
        out.push({ method: method.id, scope, variant, expected, computed, applied: computed === expected });
      }
    }
    return out;
  }

  const state = { done: false, error: null, variant, results, violations, recheckPrint };
  window.__cspProbe = state;
  run().then(() => { state.done = true; }, (err) => { state.error = String(err); state.done = true; });
}

// ---------------------------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------------------------
function buildConfig() {
  const css = { light: [], shadow: [] };
  const rules = { light: [], shadow: [] };
  const colours = { light: [], shadow: [] };
  METHODS.forEach((m, i) => {
    for (const scope of SCOPES) {
      css[scope].push(cssFor(i, scope));
      const prefix = scope === 'shadow' ? 's' : 'l';
      rules[scope].push([
        `#${prefix}-${m.id} { color: ${colour(i, scope, 'screen')}; }`,
        `@media print { #${prefix}-${m.id}-print { color: ${colour(i, scope, 'print')}; } }`,
      ]);
      colours[scope].push({ screen: colour(i, scope, 'screen'), print: colour(i, scope, 'print') });
    }
  });
  return { methods: METHODS, scopes: SCOPES, css, rules, colours };
}

const CONFIG = buildConfig();
const LINK_INDEX = METHODS.findIndex((m) => m.id === 'link-self');
const MODULE_SOURCE = `const CONFIG = ${JSON.stringify(CONFIG)};\n(${pageMain.toString()})(CONFIG);\n`;

function pageHtml(variant, nonce) {
  return '<!doctype html>\n' +
    `<html lang="en" data-variant="${variant}">\n<head>\n<meta charset="utf-8">\n` +
    `<meta name="probe-nonce" content="${nonce}">\n<title>CSP probe (${variant})</title>\n` +
    '<link rel="stylesheet" href="/probe.css">\n' +
    '<script type="module" src="/probe.mjs"></script>\n' +
    '</head>\n<body>\n<div id="light"></div>\n<div id="host"></div>\n</body>\n</html>\n';
}

function startServer(plant) {
  const seen = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    seen.push(url.pathname);
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...extra });
      res.end(body);
    };
    if (url.pathname === '/strict' || url.pathname === '/nonce') {
      const variant = url.pathname.slice(1);
      const nonce = randomBytes(16).toString('base64');
      const headers = plant === 'no-csp' ? {} : { 'content-security-policy': cspFor(variant, nonce) };
      return send(200, 'text/html; charset=utf-8', pageHtml(variant, nonce), headers);
    }
    if (url.pathname === '/probe.mjs') return send(200, 'text/javascript; charset=utf-8', MODULE_SOURCE);
    if (url.pathname === '/probe.css') return send(200, 'text/css; charset=utf-8', cssFor(LINK_INDEX, 'light'));
    if (url.pathname === '/probe-shadow.css') return send(200, 'text/css; charset=utf-8', cssFor(LINK_INDEX, 'shadow'));
    return send(404, 'text/plain; charset=utf-8', 'not found');
  });
  return new Promise((res) => {
    server.listen(0, '127.0.0.1', () => res({ server, origin: `http://127.0.0.1:${server.address().port}`, seen }));
  });
}

// ---------------------------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------------------------
function parseArgs(argv) {
  const args = { engines: ALL_ENGINES, requireAll: false, out: join(HERE, 'results'), plant: null };
  for (const a of argv) {
    if (a.startsWith('--engines=')) {
      args.engines = a.slice('--engines='.length).split(',').map((s) => s.trim()).filter(Boolean);
      const bad = args.engines.filter((e) => !ALL_ENGINES.includes(e));
      if (bad.length || args.engines.length === 0) throw new Error(`--engines: unknown or empty: ${bad.join(',')}`);
    } else if (a === '--require-all') args.requireAll = true;
    else if (a.startsWith('--out=')) args.out = resolve(a.slice('--out='.length));
    else if (a === '--plant=no-csp') args.plant = 'no-csp';
    else if (a === '--help' || a === '-h') {
      console.log('node tests/csp-probe.mjs [--engines=chromium,firefox,webkit] [--require-all] [--out=dir] [--plant=no-csp]');
      process.exit(0);
    } else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { /* fall through */ }
  // Globally installed: resolve against the global node_modules directory.
  const { execSync } = require('node:child_process');
  const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return createRequire(join(globalRoot, 'noop.js'))('playwright');
}

async function probeVariant(context, origin, variant) {
  const page = await context.newPage();
  const consoleMessages = [];
  const pageErrors = [];
  const requests = [];
  page.on('console', (m) => consoleMessages.push({ type: m.type(), text: m.text().replace(/'nonce-[^']+'/g, "'nonce-<random>'") }));
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  const response = await page.goto(`${origin}/${variant}`, { waitUntil: 'load' });
  const cspHeader = response.headers()['content-security-policy'] || null;
  await page.waitForFunction(() => window.__cspProbe && window.__cspProbe.done, null, { timeout: 15000 });
  const screen = await page.evaluate(() => ({
    error: window.__cspProbe.error,
    results: window.__cspProbe.results,
  }));
  await page.emulateMedia({ media: 'print' });
  const print = await page.evaluate(() => window.__cspProbe.recheckPrint());
  await page.emulateMedia({ media: 'screen' });
  const violations = await page.evaluate(() => window.__cspProbe.violations);
  await page.close();
  return {
    variant,
    csp: cspHeader ? cspHeader.replace(/'nonce-[^']+'/, "'nonce-<random>'") : null,
    cspHeaderPresent: Boolean(cspHeader),
    scriptError: screen.error,
    screen: screen.results,
    print,
    violations,
    console: consoleMessages,
    pageErrors,
    requests,
  };
}

function selfCheck(record) {
  const problems = [];
  for (const v of record.variants) {
    if (!v.cspHeaderPresent) problems.push(`${v.variant}: no CSP header on the probe page`);
    if (v.scriptError) problems.push(`${v.variant}: probe script error: ${v.scriptError}`);
    const req = (m, s) => v.screen.find((r) => r.method === m && r.scope === s);
    for (const scope of SCOPES) {
      const ctl = req('link-self', scope);
      if (!ctl || !ctl.applied) problems.push(`${v.variant}/${scope}: positive control (link from self) did not apply`);
      const attr = req('style-attribute', scope);
      if (!attr) problems.push(`${v.variant}/${scope}: style-attribute not measured`);
      else if (attr.applied) problems.push(`${v.variant}/${scope}: inline style= attribute APPLIED: the CSP is not in force`);
      const ev = v.violations.filter((x) => x.during === `style-attribute/${scope}`);
      if (ev.length === 0) problems.push(`${v.variant}/${scope}: no securitypolicyviolation event for the style= attribute`);
      const se = req('style-element', scope);
      if (se && se.applied) problems.push(`${v.variant}/${scope}: <style> without nonce APPLIED: the CSP is not in force`);
    }
  }
  return problems;
}

function printTable(records) {
  const ran = records.filter((r) => r.status === 'ran');
  const cols = [];
  for (const r of ran) for (const v of r.variants) cols.push({ engine: r.engine, v });
  const head = ['method', 'scope', ...cols.map((c) => `${c.engine}/${c.v.variant}`)];
  const rows = [head];
  for (const m of METHODS) {
    for (const scope of SCOPES) {
      const row = [m.id, scope];
      for (const c of cols) {
        const s = c.v.screen.find((x) => x.method === m.id && x.scope === scope);
        const p = c.v.print.find((x) => x.method === m.id && x.scope === scope);
        const n = c.v.violations.filter((x) => x.during === `${m.id}/${scope}`).length;
        let cell = !s ? '?' : s.unsupported ? 'unsupported' : s.applied ? 'APPLIED' : 'blocked';
        if (p) cell += ` print:${p.applied ? 'APPLIED' : 'blocked'}`;
        cell += ` v=${n}`;
        row.push(cell);
      }
      rows.push(row);
    }
  }
  const widths = head.map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => c.padEnd(widths[i])).join(' | ');
  console.log(line(rows[0]));
  console.log(widths.map((w) => '-'.repeat(w)).join('-|-'));
  for (const r of rows.slice(1)) console.log(line(r));
  console.log('(APPLIED/blocked from getComputedStyle; v = securitypolicyviolation events during that step)');
  for (const r of records) {
    if (r.status !== 'ran') console.log(`${r.engine}: ${r.status}${r.reason ? ' (' + r.reason + ')' : ''}`);
    else console.log(`${r.engine}: ${r.browserVersion}, self-check ${r.selfCheck.ok ? 'ok' : 'FAILED'}`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const playwright = loadPlaywright();
  const { server, origin } = await startServer(args.plant);
  // A planted run never overwrites the recorded results.
  if (args.plant && args.out === join(HERE, 'results')) args.out = join(HERE, 'results', 'planted');
  mkdirSync(args.out, { recursive: true });
  const records = [];
  let failed = false;
  try {
    for (const engine of args.engines) {
      let browser;
      try {
        browser = await playwright[engine].launch();
      } catch (err) {
        const reason = String(err && err.message ? err.message : err).split('\n')[0];
        const rec = { engine, status: 'not available locally', reason, measuredAt: new Date().toISOString() };
        records.push(rec);
        writeFileSync(join(args.out, `csp-probe-${engine}.json`), JSON.stringify(rec, null, 2) + '\n');
        if (args.requireAll) failed = true;
        continue;
      }
      try {
        const context = await browser.newContext();
        const variants = [];
        for (const variant of VARIANTS) variants.push(await probeVariant(context, origin, variant));
        await context.close();
        const rec = {
          engine,
          status: 'ran',
          browserVersion: browser.version(),
          measuredAt: new Date().toISOString(),
          planted: args.plant,
          methods: METHODS,
          variants,
        };
        const problems = selfCheck(rec);
        rec.selfCheck = { ok: problems.length === 0, problems };
        if (problems.length) failed = true;
        records.push(rec);
        writeFileSync(join(args.out, `csp-probe-${engine}.json`), JSON.stringify(rec, null, 2) + '\n');
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.close();
  }
  printTable(records);
  const ran = records.filter((r) => r.status === 'ran');
  if (ran.length === 0) {
    console.error('csp-probe: FAIL, zero engines ran; that is a failure, never a pass');
    process.exit(1);
  }
  for (const r of ran) for (const p of r.selfCheck.problems) console.error(`csp-probe: ${r.engine}: ${p}`);
  if (failed) {
    console.error('csp-probe: FAIL');
    process.exit(1);
  }
  console.log(`csp-probe: ok, ${ran.length} engine(s) measured`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
