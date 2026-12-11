// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The print path. window.print() prints the whole host page and a shadow root cannot hide the
 * page around it, so for the length of one print a copy of the notice goes into the light DOM:
 *
 *   inline (default)  one container appended to <body> holding a copy of the notice, plus one
 *                     <style nonce> whose @media print rules hide every other child of <body>.
 *                     Where the browser can adopt constructed stylesheets, the same rules are also
 *                     adopted by the document, so the print still works when the host's
 *                     style-src lists no nonce. Everything added is removed on afterprint, or by
 *                     a timer if afterprint never comes.
 *   window            an about:blank window of the same origin (nothing is loaded into it) gets a
 *                     copy of the notice and prints it. If the window cannot open, inline is used.
 *
 * A print template's notice carries its page mark in `data-page-mark`; the print rules then include an @page margin
 * box that prints it with CSS counters (see styles.js).
 *
 * Every notice carries its page line (the form ID and its state) in `data-page-line`. The print copy is wrapped in a
 * table whose header holds that line: a browser repeats a table's header at the top of every page the table spans, so no
 * printed page of a form is without it, and the header takes its own room, so it never covers the text. (A fixed-position
 * block repeats too, but sits on the text; an @page margin box prints in Chromium only.)
 *
 * Nothing here loads anything, stores anything or writes markup from strings.
 */

import { printCss, windowPrintCss, constructSheet, styleElement } from './styles.js';

/** The marker the notice carries: its page mark text (placeholders {page}, {pages}, {line}), set by buildNotice. */
export const PAGE_MARK_ATTRIBUTE = 'data-page-mark';

const pageMarkOf = (notice) => notice.getAttribute(PAGE_MARK_ATTRIBUTE) || null;

/** The notice's page line (the form ID and its state), set by buildNotice: printed at the top of every page. */
export const PAGE_LINE_ATTRIBUTE = 'data-page-line';

const pageLineOf = (notice) => notice.getAttribute(PAGE_LINE_ATTRIBUTE) || null;

/** The page orientation the template asks for ('portrait' or 'landscape'), set by buildNotice: the print rules use it for @page. */
export const ORIENTATION_ATTRIBUTE = 'data-orientation';

const orientationOf = (notice) => (notice.getAttribute(ORIENTATION_ATTRIBUTE) === 'landscape' ? 'landscape' : 'portrait');

/**
 * The print copy inside a table whose header is the page line; the copy itself when there is no page line.
 * @param {Document} doc
 * @param {Element} copy
 * @param {string|null} line
 */
function withPageLine(doc, copy, line) {
  if (!line) return copy;
  const table = doc.createElement('table');
  table.className = 'bcnb-print-table';
  table.setAttribute('role', 'presentation');
  const head = table.createTHead().insertRow().insertCell();
  head.className = 'bcnb-page-line';
  head.textContent = line;
  table.createTBody().insertRow().insertCell().append(copy);
  return table;
}

/** How long the inline copy may stay if afterprint never fires. */
export const CLEANUP_AFTER_MS = 60000;

/** The marker attribute of the light-DOM print container. */
export const PRINT_ROOT_ATTRIBUTE = 'data-bolday-print';

const pending = new WeakMap(); // document -> cleanup function of the inline print in progress

/**
 * Remove an inline print copy that is still in the page, if any.
 * @param {Document} doc
 */
export function cleanupPrint(doc = globalThis.document) {
  const cleanup = pending.get(doc);
  if (cleanup) cleanup();
}

function printInline(notice, { doc, nonce, onDone }) {
  cleanupPrint(doc);
  const win = doc.defaultView;

  const container = doc.createElement('div');
  container.className = 'bcnb-print-root';
  container.setAttribute(PRINT_ROOT_ATTRIBUTE, '');
  container.append(withPageLine(doc, doc.importNode(notice, true), pageLineOf(notice)));

  const css = printCss(pageMarkOf(notice), Boolean(pageLineOf(notice)), orientationOf(notice));
  const sheet = constructSheet(doc, css);
  // The <style> carries the host's nonce. Without a nonce it is added only where constructed stylesheets are
  // unavailable: a host whose style-src lists no nonce would refuse it, and the adopted copy already applies.
  const style = nonce || !sheet ? styleElement(doc, css, nonce) : null;
  if (style) style.setAttribute(PRINT_ROOT_ATTRIBUTE, '');

  let timer = null;
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    win.removeEventListener('afterprint', cleanup);
    if (timer !== null) win.clearTimeout(timer);
    container.remove();
    if (style) style.remove();
    if (sheet) doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter(s => s !== sheet);
    if (pending.get(doc) === cleanup) pending.delete(doc);
    if (typeof onDone === 'function') onDone();
  };
  pending.set(doc, cleanup);

  if (style) (doc.head ?? doc.documentElement).append(style);
  if (sheet) doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  doc.body.append(container);

  win.addEventListener('afterprint', cleanup);
  timer = win.setTimeout(cleanup, CLEANUP_AFTER_MS);
  try {
    win.print();
  } catch (err) {
    cleanup();
    throw err;
  }
  return 'inline';
}

function printWindow(notice, { doc, nonce, title, lang }) {
  const opener = doc.defaultView;
  let w = null;
  try {
    w = opener.open('', '_blank');
  } catch {
    w = null;
  }
  if (!w) return null;
  try {
    const d = w.document;
    d.documentElement.lang = lang || 'en';
    d.title = title || '';
    const css = windowPrintCss(pageMarkOf(notice), Boolean(pageLineOf(notice)), orientationOf(notice));
    const sheet = constructSheet(d, css);
    if (sheet) d.adoptedStyleSheets = [sheet];
    else (d.head ?? d.documentElement).append(styleElement(d, css, nonce));
    d.body.append(withPageLine(d, d.adoptNode(notice.cloneNode(true)), pageLineOf(notice)));
    w.addEventListener('afterprint', () => w.close());
    w.focus();
    w.print();
    return 'window';
  } catch {
    try { w.close(); } catch { /* already closed */ }
    return null;
  }
}

/**
 * Print a rendered notice.
 * @param {Element} notice the rendered notice (it is copied, never moved)
 * @param {{mode?: 'inline'|'window', nonce?: string, title?: string, lang?: string, onDone?: () => void}} [opts]
 * @returns {'inline'|'window'} the way it was printed
 */
export function printNotice(notice, opts = {}) {
  const doc = notice.ownerDocument;
  if (opts.mode === 'window') {
    const used = printWindow(notice, { doc, nonce: opts.nonce, title: opts.title, lang: opts.lang });
    if (used) return used;
  }
  return printInline(notice, { doc, nonce: opts.nonce, onDone: opts.onDone });
}
