// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Browser smoke test for <bolday-consent-notice-builder>, run against the source (no build).
//
//   node packages/elements/test/builder.smoke.mjs
//
// A tiny static server (127.0.0.1, random port) serves the repository. A page imports
// packages/elements/src/consent-notice-builder.js; Playwright (Chromium) fills the form and checks
// the preview, the footer, attribution="off", the state interface, validation on print, the
// print path, Start again, and that nothing after the page load makes a request or writes storage.
// Exit code 0 only when every check ran and passed; a check that did not run is a failure.

import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const TEMPLATE_DIR = join(ROOT, 'templates/cnb-consent-notice');

const FORM_LINE = 'Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.';
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>builder smoke</title></head>
<body><main id="host-content"><h1>Host page</h1></main>
<bolday-consent-notice-builder id="cnb" nonce="smoke-nonce"></bolday-consent-notice-builder>
<script type="module" src="/__smoke__/boot.js"></script></body></html>`;
const BOOT = `
window.__events = [];
for (const type of ['bolday:change', 'bolday:print', 'bolday:invalid', 'bolday:reset']) {
  document.addEventListener(type, e => window.__events.push({ type, detail: JSON.parse(JSON.stringify(e.detail ?? null)) }));
}
await import('/packages/elements/src/consent-notice-builder.js');
window.__ready = true;
`;

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json' };

function serve() {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/' || path === '/index.html') return send(res, 200, TYPES['.html'], PAGE);
    if (path === '/__smoke__/boot.js') return send(res, 200, TYPES['.js'], BOOT);
    const file = normalize(join(ROOT, path));
    if (!file.startsWith(ROOT + sep)) return send(res, 403, 'text/plain', 'forbidden');
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      return send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file));
    } catch {
      return send(res, 404, 'text/plain', 'not found');
    }
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok(server)));
}

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch { /* fall through to the global install */ }
  const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return createRequire(join(globalRoot, 'noop.js'))('playwright');
}

/** Every fixed text fragment of the body, in order: what must appear whatever is typed. */
function fixedFragments(body) {
  const out = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('{{#') || line.startsWith('{{/') || line.startsWith(':::')) continue;
    if (/^\|\s*-+/.test(line)) continue;
    let text = line.replace(/^#+\s*/, '').replace(/\*\*/g, '');
    const sig = /^role:\s*(.*?)\s*\|\s*name:/.exec(text);
    if (sig) text = sig[1];
    for (const cell of text.split('|')) {
      for (const piece of cell.split(/\{\{[^}]+\}\}/)) {
        const p = piece.trim().replace(/^[·:.,]\s*|\s*[·:]$/g, '').trim();
        if (p.length >= 3) out.push(p);
      }
    }
  }
  return out;
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? ` :: ${detail}` : ''}`);
}

const squash = s => s.replace(/\s+/g, ' ').trim();

async function main() {
  const body = readFileSync(join(TEMPLATE_DIR, 'body.en.md'), 'utf8');
  const fragments = fixedFragments(body);
  check('template has fixed text to look for', fragments.length > 30, `${fragments.length} fragments`);

  const server = await serve();
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const requests = [];
    page.on('request', r => requests.push(r.url()));

    await page.goto(`${origin}/`);
    await page.waitForFunction(() => window.__ready === true);
    const loadRequests = requests.length;
    check('every request during load is same-origin', requests.every(u => u.startsWith(origin)), requests.filter(u => !u.startsWith(origin)).join(', '));

    const el = page.locator('#cnb');
    const q = sel => el.locator(sel);
    const field = key => q(`[data-key="${key}"]`);
    const previewText = async () => squash(await q('.bcnb-notice').innerText());
    const formLineText = async () => ((await q('.bcnb-form-line').count()) === 1 ? squash(await q('.bcnb-form-line').innerText()) : '');

    check('templateId', (await page.evaluate(() => document.getElementById('cnb').templateId)) === 'BOLDAY-CNB-V4');
    check('templateId is read-only', await page.evaluate(() => { const e = document.getElementById('cnb'); try { e.templateId = 'X'; } catch { /* strict */ } return e.templateId === 'BOLDAY-CNB-V4'; }));

    // Form generated from the meta.
    const metaKeys = [...readFileSync(join(TEMPLATE_DIR, 'meta.yaml'), 'utf8').matchAll(/^ {2}- key: (\S+)$/gm)].map(m => m[1]);
    const missing = [];
    for (const key of metaKeys) {
      if (key === 'identifiers' || key === 'documents') {
        if ((await q(`fieldset[data-field="${key}"]`).count()) !== 1) missing.push(key);
      } else if ((await field(key).count()) !== 1) missing.push(key);
    }
    check('a control for every top-level field of meta.yaml', missing.length === 0 && metaKeys.length >= 20, missing.join(', '));
    check('fieldsets per section', (await q('fieldset.bcnb-section').count()) >= 4);
    check('durationDays is a select defaulting to 30', (await field('durationDays').evaluate(n => n.tagName + ':' + n.value)) === 'SELECT:30');
    check('sameAsBusiness ticked by default', await field('officer.sameAsBusiness').isChecked());
    check('officer contact inputs hidden while same as business', !(await field('officer.email').isVisible()) && !(await field('officer.phone').isVisible()) && !(await field('officer.address1').isVisible()) && (await field('officer.name').isVisible()));
    check('labels come from the meta', (await q('label[for]').allInnerTexts()).some(t => t.startsWith('Business name')));

    // Empty preview: labelled write-on blanks and the form line.
    const blanks = await q('.bcnb-notice .bcnb-blank-label').allInnerTexts();
    check('empty slots are labelled write-on blanks', blanks.includes('Business name') && blanks.includes('Overall purpose') && blanks.includes('Customer name'), blanks.slice(0, 6).join(' | '));
    check('form line printed when empty', await formLineText() === FORM_LINE);

    // Fill the form.
    await field('business.name').fill('Rao Tax Associates');
    await field('business.email').fill('office@example.com');
    await field('business.phone').fill('9876543210');
    await field('business.city').fill('Pune');
    await field('purpose').fill('Filing your income tax return');
    await field('documents.0.name').fill('PAN card');
    await field('documents.0.purpose').fill('To file the return in your name');
    await q('fieldset[data-field="documents"] [data-action="add-row"]').click();
    await field('documents.1.name').fill('Aadhaar card');
    await field('documents.1.purpose').fill('To link the return to your PAN');
    await q('fieldset[data-field="identifiers"] [data-action="add-row"]').click();
    await field('identifiers.0.type').selectOption('GSTIN');
    await field('identifiers.0.value').fill('27ABCDE1234F1Z5');
    await field('durationDays').selectOption('60');
    await field('officer.name').fill('Meena Rao');
    await field('customer.name').fill('Asha Kumar');
    await field('customer.email').fill('asha@example.com');
    await field('customer.phone').fill('9123456780');

    const text = await previewText();
    const absent = [];
    let at = 0;
    for (const f of fragments) {
      const i = text.indexOf(f, at);
      if (i < 0) absent.push(f); else at = i + f.length;
    }
    check('every fixed text fragment of body.en.md is in the preview, in order', absent.length === 0, absent.slice(0, 3).join(' || '));
    const sentences = [
      'This notice is given under the Digital Personal Data Protection Act, 2023. Rao Tax Associates is the Data Fiduciary. The person named below is the Data Principal.',
      'Rao Tax Associates asks for the documents below for this purpose only: Filing your income tax return. Each document is used for the purpose written against it and for nothing else.',
      'Sharing Aadhaar is voluntary. A masked Aadhaar, which shows only the last four digits, is accepted for this purpose, and you may give another identity document instead.',
      'Consent period: This consent is valid for 60 days, until',
      'or until the purpose above is complete, whichever comes first.',
      'Withdrawal: You can withdraw this consent at any time by contacting the grievance officer below. Withdrawing is as easy as giving: one message is enough. After withdrawal, Rao Tax Associates stops using the documents, except where a law requires otherwise.',
      'Grievance officer: Meena Rao · office@example.com · +91 98765 43210 · Pune',
      'Complaints: Rao Tax Associates replies within 30 days. If you are not satisfied with the reply, you can complain to the Data Protection Board of India.',
      'By signing below, the Data Principal gives free, specific, informed, unconditional and unambiguous consent to Rao Tax Associates to collect and use the documents listed above, solely for the purposes stated and for the period stated.',
      'Data Principal (Consent Provider): Asha Kumar · asha@example.com · +91 91234 56780',
      'GSTIN: 27ABCDE1234F1Z5',
      'Purpose Notice and Consent Form',
    ];
    const notFound = sentences.filter(s => !text.includes(s));
    check('v0.4 sentences with the typed values are in the preview', notFound.length === 0, notFound.join(' || '));
    check('preview shows the form line', text.includes(FORM_LINE));
    check('no write-on blanks left for filled slots', !(await q('.bcnb-notice .bcnb-blank-label').allInnerTexts()).includes('Business name'));

    // Officer contact of its own.
    await field('officer.sameAsBusiness').uncheck();
    check('unticking same-as-business shows officer contact inputs', await field('officer.email').isVisible());
    await field('officer.email').fill('grievance@example.com');
    check('officer contact line follows its own inputs', (await previewText()).includes('Grievance officer: Meena Rao · grievance@example.com'));
    await field('officer.sameAsBusiness').check();
    check('re-ticking hides them and uses the business contact', !(await field('officer.email').isVisible()) && (await previewText()).includes('Grievance officer: Meena Rao · office@example.com'));

    // Attribution.
    const attr = async () => ({
      line: await q('.bcnb-notice .bcnb-attribution').count(),
      owl: await q('.bcnb-notice .bcnb-footer svg').count(),
      tagline: (await previewText()).includes('Share boldly.'),
      prepared: (await previewText()).includes('Prepared with the consent notice builder at'),
      form: await formLineText(),
      href: await q('.bcnb-attribution a').count() ? await q('.bcnb-attribution a').getAttribute('href') : null,
      rel: await q('.bcnb-attribution a').count() ? await q('.bcnb-attribution a').getAttribute('rel') : null,
    });
    const on = await attr();
    check('attribution on: line, wordmark, tagline, link', on.line === 1 && on.owl === 1 && on.tagline && on.prepared && on.href === 'https://bolday.in/tools/consent-notice-builder' && on.rel === 'noopener', JSON.stringify(on));
    await page.evaluate(() => document.getElementById('cnb').setAttribute('attribution', 'off'));
    const off = await attr();
    check('attribution="off" removes line, wordmark and tagline', off.line === 0 && off.owl === 0 && !off.tagline && !off.prepared && off.href === null, JSON.stringify(off));
    check('attribution="off" keeps the form line', off.form === FORM_LINE, off.form);
    await page.evaluate(() => document.getElementById('cnb').setAttribute('attribution', 'on'));
    check('attribution back on restores it', (await attr()).line === 1);

    // State interface.
    await page.evaluate(() => new Promise(r => setTimeout(r, 0)));
    const state = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      const t = e.getTemplate();
      const v = e.getValues();
      t.documents[0].name = 'mutated';
      return { t: e.getTemplate(), v, events: window.__events };
    });
    const tKeys = Object.keys(state.t);
    check('getTemplate() has no customer keys', tKeys.length > 0 && !tKeys.some(k => k.startsWith('customer')) && !JSON.stringify(state.t).includes('Asha'), tKeys.join(','));
    check('getTemplate() carries the template', state.t['business.name'] === 'Rao Tax Associates' && state.t.durationDays === '60' && state.t.documents.length === 2);
    check('getTemplate() is a deep copy', state.t.documents[0].name === 'PAN card');
    check('getValues() includes the customer', state.v['customer.name'] === 'Asha Kumar');
    const changes = state.events.filter(e => e.type === 'bolday:change');
    check('bolday:change fired with {template}', changes.length > 0 && changes.every(e => e.detail && e.detail.template));
    check('bolday:change details never carry customer keys', changes.every(e => !Object.keys(e.detail.template).some(k => k.startsWith('customer')) && !JSON.stringify(e.detail).includes('Asha')));
    const burst = await page.evaluate(async () => {
      const before = window.__events.filter(e => e.type === 'bolday:change').length;
      const e = document.getElementById('cnb');
      const input = e.shadowRoot.querySelector('[data-key="business.city"]');
      for (const v of ['M', 'Mu', 'Mum']) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); }
      await Promise.resolve();
      await new Promise(r => setTimeout(r, 0));
      return window.__events.filter(x => x.type === 'bolday:change').length - before;
    });
    check('bolday:change debounced to a microtask', burst === 1, `fired ${burst}`);

    // setTemplate: unknown and customer keys ignored, values as text, nested form accepted.
    const set = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      e.setTemplate({ business: { name: '<b>Shah & Co</b>' }, unknownKey: 'x', 'customer.name': 'Not me', durationDays: '7', documents: [{ name: 'Passport', purpose: 'Address check', extra: 1 }] });
      const root = e.shadowRoot;
      return {
        t: e.getTemplate(),
        v: e.getValues(),
        bold: root.querySelectorAll('.bcnb-notice b').length,
        text: root.querySelector('.bcnb-notice').textContent,
      };
    });
    check('setTemplate fills the form as text', set.t['business.name'] === '<b>Shah & Co</b>' && set.bold === 0 && set.text.includes('<b>Shah & Co</b>') && set.t.durationDays === '7' && set.t.documents.length === 1 && !('extra' in set.t.documents[0]));
    check('setTemplate ignores unknown and customer keys', !('unknownKey' in set.t) && set.v['customer.name'] === 'Asha Kumar');

    // Print path.
    await page.evaluate(() => {
      window.__printed = [];
      window.print = () => {
        const root = document.querySelector('body > [data-bolday-print]');
        const styles = [...document.querySelectorAll('style[data-bolday-print]')];
        window.__printed.push({
          container: Boolean(root),
          text: root ? root.textContent : '',
          styleCount: styles.length,
          nonce: styles[0] ? styles[0].nonce || styles[0].getAttribute('nonce') : null,
          printRule: styles[0] ? styles[0].textContent.includes('@media print') : false,
        });
      };
    });
    const printed = await page.evaluate(() => document.getElementById('cnb').print());
    const p = await page.evaluate(() => ({ printed: window.__printed, events: window.__events.filter(e => e.type === 'bolday:print') }));
    check('print() returns true when valid and calls window.print once', printed === true && p.printed.length === 1);
    check('print copy in the light DOM with the notice and form line', p.printed[0]?.container && squash(p.printed[0].text).includes(FORM_LINE) && p.printed[0].text.includes('Shah & Co'));
    check('one light-DOM <style> with the nonce and @media print', p.printed[0]?.styleCount === 1 && p.printed[0].nonce === 'smoke-nonce' && p.printed[0].printRule, JSON.stringify(p.printed[0]));
    check('bolday:print detail {id}', p.events.length === 1 && p.events[0].detail.id === 'BOLDAY-CNB-V4');
    const after = await page.evaluate(() => {
      window.dispatchEvent(new Event('afterprint'));
      return { container: document.querySelectorAll('[data-bolday-print]').length, adopted: document.adoptedStyleSheets.length };
    });
    check('afterprint removes the print copy and style', after.container === 0 && after.adopted === 0, JSON.stringify(after));

    // Validation only on print: Start again, then print empty.
    await q('[data-action="reset"]').click();
    check('Start again asks inside the element', await q('.bcnb-confirm').isVisible());
    await q('[data-action="reset-cancel"]').click();
    check('cancel keeps the values', (await field('business.name').inputValue()) === '<b>Shah & Co</b>');
    await q('[data-action="reset"]').click();
    await q('[data-action="reset-confirm"]').click();
    const reset = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      return { v: e.getValues(), resets: window.__events.filter(x => x.type === 'bolday:reset').length };
    });
    check('Start again clears the state and fires bolday:reset', reset.resets === 1 && reset.v['business.name'] === '' && reset.v['customer.name'] === '' && reset.v.durationDays === '30' && reset.v['officer.sameAsBusiness'] === true);
    check('no aria-invalid before printing', (await q('[aria-invalid="true"]').count()) === 0);

    const invalid = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      const before = window.__printed.length;
      const ok = e.print();
      const root = e.shadowRoot;
      return {
        ok,
        printedMore: window.__printed.length - before,
        events: window.__events.filter(x => x.type === 'bolday:invalid').map(x => x.detail.faults),
        invalidKeys: [...root.querySelectorAll('[aria-invalid="true"]')].map(n => n.dataset.key),
        focused: root.activeElement ? root.activeElement.dataset.key : null,
        status: root.querySelector('[role="status"]').textContent,
        described: [...root.querySelectorAll('[aria-invalid="true"]')].every(n => root.getElementById(n.getAttribute('aria-describedby'))?.textContent.length > 0),
        validate: e.validate(),
      };
    });
    const faultKeys = invalid.events[0]?.map(f => f.key) ?? [];
    check('print() with faults returns false and does not print', invalid.ok === false && invalid.printedMore === 0);
    check('bolday:invalid detail {faults}', invalid.events.length === 1 && faultKeys.includes('business.name') && faultKeys.includes('purpose') && faultKeys.includes('documents') && faultKeys.includes('officer.name'), faultKeys.join(','));
    check('faults marked aria-invalid with a message', invalid.invalidKeys.includes('business.name') && invalid.described, invalid.invalidKeys.join(','));
    check('focus moves to the first fault', invalid.focused === 'business.name', invalid.focused);
    check('live region announces the fault count', /^\d+ things to fix before printing/.test(invalid.status), invalid.status);
    check('validate() returns the same faults', JSON.stringify(invalid.validate) === JSON.stringify(invalid.events[0]));
    await field('business.name').fill('A');
    check('editing a field clears its fault', (await field('business.name').getAttribute('aria-invalid')) === null);

    // Hidden officer contact is not validated while same as business.
    const hiddenFault = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      e.setTemplate({ 'officer.email': 'not an email', 'officer.sameAsBusiness': true });
      return e.validate().some(f => f.key === 'officer.email');
    });
    check('hidden officer contact is not validated', hiddenFault === false);

    // print-mode="window": falls back to inline when the window cannot open.
    const windowMode = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      e.setTemplate({ business: { name: 'B' }, purpose: 'P', documents: [{ name: 'D', purpose: 'Q' }], officer: { name: 'O' } });
      e.setAttribute('print-mode', 'window');
      const realOpen = window.open;
      window.open = () => null;
      const before = window.__printed.length;
      const ok = e.print();
      window.open = realOpen;
      const r = { ok, inline: window.__printed.length - before, container: window.__printed.at(-1)?.container };
      window.dispatchEvent(new Event('afterprint'));
      e.removeAttribute('print-mode');
      return r;
    });
    check('print-mode="window" falls back to inline when window.open returns null', windowMode.ok && windowMode.inline === 1 && windowMode.container);

    // print-mode="window" with a real about:blank window (its print() is wrapped to look inside).
    const popupPromise = page.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
    const windowOk = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      const realOpen = window.open;
      let seen = null;
      window.open = (...args) => {
        const w = realOpen.apply(window, args);
        if (w) {
          w.print = () => {
            seen = {
              url: w.location.href,
              text: w.document.body.textContent,
              styles: w.document.adoptedStyleSheets.length + w.document.querySelectorAll('style').length,
              hasPrintRule: [...w.document.adoptedStyleSheets].some(s => [...s.cssRules].some(r => /size: a4/i.test(r.cssText))),
            };
          };
        }
        return w;
      };
      e.setAttribute('print-mode', 'window');
      const before = window.__printed.length;
      const ok = e.print();
      e.removeAttribute('print-mode');
      window.open = realOpen;
      return { ok, inline: window.__printed.length - before, seen };
    });
    const popup = await popupPromise;
    if (popup) await popup.close().catch(() => {});
    const seen = windowOk.seen ?? {};
    check('print-mode="window" prints a copy in an about:blank window, not inline', windowOk.ok && windowOk.inline === 0 && Boolean(popup) && seen.url === 'about:blank' && squash(seen.text ?? '').includes(FORM_LINE) && seen.styles === 1 && seen.hasPrintRule, JSON.stringify({ ...windowOk, seen: { ...seen, text: undefined } }));

    // Print media: only the copy shows; the host page and the element are hidden.
    await page.evaluate(() => { window.print = () => {}; document.getElementById('cnb').print(); });
    await page.emulateMedia({ media: 'print' });
    const media = await page.evaluate(() => ({
      host: getComputedStyle(document.getElementById('host-content')).display,
      element: getComputedStyle(document.getElementById('cnb')).display,
      copy: getComputedStyle(document.querySelector('body > [data-bolday-print]')).display,
    }));
    check('in print media only the light-DOM copy is displayed', media.host === 'none' && media.element === 'none' && media.copy === 'block', JSON.stringify(media));
    await page.emulateMedia({ media: 'screen' });
    const screenCopy = await page.evaluate(() => getComputedStyle(document.querySelector('body > [data-bolday-print]')).display);
    check('the light-DOM copy is hidden on screen', screenCopy === 'none', screenCopy);
    await page.emulateMedia({ media: 'print' });
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
    const boxes = [...pdf.matchAll(/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)].map(m => [Number(m[1]), Number(m[2])]);
    check('printed pages are A4 portrait', boxes.length >= 1 && boxes.every(([w, h]) => Math.abs(w - 595.28) < 1.5 && Math.abs(h - 841.89) < 1.5), JSON.stringify(boxes.slice(0, 3)));
    await page.emulateMedia({ media: 'screen' });
    check('the copy is removed after the PDF print (afterprint)', (await page.evaluate(() => document.querySelectorAll('[data-bolday-print]').length)) === 0);

    // CSP hygiene and no storage.
    const hygiene = await page.evaluate(() => {
      const e = document.getElementById('cnb');
      const all = [...e.shadowRoot.querySelectorAll('*'), ...document.querySelectorAll('*')];
      return {
        styleAttrs: all.filter(n => n.hasAttribute('style')).length,
        scripts: e.shadowRoot.querySelectorAll('script').length,
        adoptedShadow: e.shadowRoot.adoptedStyleSheets.length,
        shadowStyleEls: e.shadowRoot.querySelectorAll('style').length,
        local: localStorage.length,
        session: sessionStorage.length,
        cookie: document.cookie,
        url: location.href,
      };
    });
    check('no inline style= attributes and no scripts in the element', hygiene.styleAttrs === 0 && hygiene.scripts === 0);
    check('styles adopted as a constructed sheet', hygiene.adoptedShadow === 1 && hygiene.shadowStyleEls === 0);
    check('no storage, cookie or URL writes', hygiene.local === 0 && hygiene.session === 0 && hygiene.cookie === '' && hygiene.url === `${origin}/`, JSON.stringify(hygiene));
    check('no request after load', requests.length === loadRequests, requests.slice(loadRequests).join(', '));
    check('no page errors', errors.length === 0, errors.join(' | '));
  } finally {
    await browser.close();
    server.close();
  }

  const failed = results.filter(r => !r.ok);
  if (results.length === 0) {
    console.error('builder.smoke: zero checks ran');
    process.exit(1);
  }
  console.log(`builder.smoke: ${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
