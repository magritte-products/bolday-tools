// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * Styles for the elements. One stylesheet string for the builder's shadow root, and the rules the
 * print path adds to the page while it prints. Every class name starts with `bcnb-`, so the print
 * rules, which live in the host page's light DOM for the length of one print, touch nothing else.
 *
 * The stylesheet is applied with a constructed CSSStyleSheet (adoptedStyleSheets) where the browser
 * supports it, otherwise with one <style> element carrying the host's nonce. No inline style=
 * attributes are used anywhere.
 */

/** The printed notice: used inside the shadow root (preview) and in the light-DOM print copy. */
export const NOTICE_CSS = `
.bcnb-notice {
  box-sizing: border-box;
  color: #111;
  background: #fff;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif;
  font-size: 10.5pt;
  line-height: 1.45;
  text-align: start;
}
.bcnb-notice *, .bcnb-notice *::before, .bcnb-notice *::after { box-sizing: border-box; }
.bcnb-notice h1 { font-size: 15pt; line-height: 1.25; margin: 0 0 0.6em; font-weight: 700; color: #111; }
.bcnb-notice h2 { font-size: 11pt; line-height: 1.3; margin: 1.1em 0 0.35em; font-weight: 700; color: #111; break-after: avoid; page-break-after: avoid; }
.bcnb-notice h3, .bcnb-notice h4 { font-size: 10.5pt; margin: 0.9em 0 0.3em; font-weight: 700; color: #111; }
.bcnb-notice p { margin: 0 0 0.55em; }
.bcnb-notice strong { font-weight: 700; }
.bcnb-notice em { font-style: italic; }
.bcnb-notice hr { border: 0; border-top: 1px solid #999; margin: 0.8em 0; }
.bcnb-notice table { width: 100.0%; border-collapse: collapse; margin: 0.3em 0 0.7em; break-inside: auto; }
.bcnb-notice th, .bcnb-notice td { border: 1px solid #777; padding: 0.3em 0.45em; text-align: start; vertical-align: top; }
.bcnb-notice th { font-weight: 700; background: #f2f2f2; }
.bcnb-notice tr { break-inside: avoid; page-break-inside: avoid; }
.bcnb-notice ul { margin: 0 0 0.6em; padding-inline-start: 1.3em; }
.bcnb-notice li.bcnb-tick { list-style: none; position: relative; }
.bcnb-notice .bcnb-box { display: inline-block; inline-size: 0.85em; block-size: 0.85em; border: 1px solid #111; margin-inline-end: 0.45em; vertical-align: -0.1em; }
.bcnb-notice .bcnb-box-on::after { content: "\\2713"; display: block; font-size: 0.8em; line-height: 1; text-align: center; }
.bcnb-notice .bcnb-value { font-weight: inherit; }
.bcnb-notice .bcnb-blank { display: inline-flex; flex-direction: column; vertical-align: bottom; min-inline-size: 11em; margin: 0 0.15em; }
.bcnb-notice td .bcnb-blank { min-inline-size: 8em; }
.bcnb-notice .bcnb-blank-line { display: block; block-size: 1.25em; border-bottom: 1px solid #111; }
.bcnb-notice .bcnb-blank-label { display: block; font-size: 6.5pt; line-height: 1.2; color: #555; font-weight: 400; font-style: normal; white-space: nowrap; }
.bcnb-notice .bcnb-signatures { display: flex; flex-wrap: wrap; gap: 1.2em 2.5em; margin: 1.6em 0 0.6em; break-inside: avoid; page-break-inside: avoid; }
.bcnb-notice .bcnb-sig { flex: 1 1 14em; min-inline-size: 12em; }
.bcnb-notice .bcnb-sig-space { display: block; block-size: 2.6em; border-bottom: 1px solid #111; }
.bcnb-notice .bcnb-sig-name { display: block; margin-top: 0.3em; font-weight: 700; }
.bcnb-notice .bcnb-sig-name .bcnb-blank { margin: 0; }
.bcnb-notice .bcnb-sig-role { display: block; font-size: 9pt; color: #333; }
.bcnb-notice .bcnb-page-break { break-after: page; page-break-after: always; block-size: 0; }
.bcnb-notice .bcnb-footer { margin-top: 1.4em; padding-top: 0.6em; border-top: 1px solid #999; font-size: 8.5pt; color: #333; break-inside: avoid; page-break-inside: avoid; }
.bcnb-notice .bcnb-footer-line { margin: 0; }
.bcnb-notice .bcnb-attribution { display: inline; }
.bcnb-notice .bcnb-attribution-text { margin-inline-start: 0.4em; }
.bcnb-notice .bcnb-owl { inline-size: 1.9em; block-size: auto; vertical-align: middle; margin-inline-end: 0.4em; }
.bcnb-notice .bcnb-attribution a { color: #111; text-decoration: underline; }
.bcnb-notice .bcnb-tagline { font-weight: 700; }
.bcnb-notice .bcnb-form-line { display: inline; }
.bcnb-notice .bcnb-code-line { margin: 0 0 0.3em; font-weight: 700; }
.bcnb-notice .bcnb-usage { margin: 0 0 0.3em; }
`;

/** The form, the buttons and the preview frame. Shadow root only. */
const UI_CSS = `
:host {
  display: block;
  --bolday-ink: #1b1b1b;
  --bolday-muted: #5a5a5a;
  --bolday-line: #c9c9c9;
  --bolday-surface: #ffffff;
  --bolday-canvas: #f4f4f2;
  --bolday-accent: #f36e21;
  --bolday-button: #1b1b1b;
  --bolday-button-ink: #ffffff;
  --bolday-fault: #b3261e;
  color: var(--bolday-ink);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif;
  font-size: 1rem;
  line-height: 1.5;
}
:host([hidden]) { display: none; }
[hidden] { display: none !important; }
* { box-sizing: border-box; }
.bcnb-root { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1.5rem; }
@media (min-width: 960px) {
  .bcnb-root { grid-template-columns: minmax(0, 26rem) minmax(0, 1fr); align-items: start; }
  .bcnb-preview { position: sticky; top: 1rem; }
}
.bcnb-form { margin: 0; }
.bcnb-section { border: 1px solid var(--bolday-line); border-radius: 0.5rem; margin: 0 0 1rem; padding: 0.75rem 1rem 1rem; background: var(--bolday-surface); min-inline-size: 0; }
.bcnb-section > legend { font-weight: 700; padding: 0 0.35rem; }
.bcnb-note { margin: 0 0 0.75rem; color: var(--bolday-muted); font-size: 0.875rem; }
.bcnb-field { display: flex; flex-direction: column; gap: 0.25rem; margin: 0 0 0.75rem; }
.bcnb-field > label, .bcnb-label { font-size: 0.9rem; font-weight: 600; }
.bcnb-optional { font-weight: 400; color: var(--bolday-muted); }
.bcnb-check { flex-direction: row; align-items: flex-start; gap: 0.5rem; }
.bcnb-check > label { font-weight: 400; }
.bcnb-check input { margin-top: 0.3rem; }
input[type="text"], input[type="email"], input[type="tel"], select {
  font: inherit;
  color: var(--bolday-ink);
  background: #fff;
  border: 1px solid #8a8a8a;
  border-radius: 0.375rem;
  padding: 0.45rem 0.6rem;
  min-block-size: 2.5rem;
  inline-size: auto;
  min-inline-size: 0;
}
input[aria-invalid="true"], select[aria-invalid="true"] { border-color: var(--bolday-fault); border-width: 2px; }
input:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible {
  outline: 3px solid var(--bolday-accent);
  outline-offset: 2px;
}
.bcnb-fault { margin: 0; color: var(--bolday-fault); font-size: 0.875rem; font-weight: 600; }
.bcnb-list { border: 1px dashed var(--bolday-line); border-radius: 0.5rem; margin: 0 0 0.75rem; padding: 0.5rem 0.75rem 0.75rem; min-inline-size: 0; }
.bcnb-list > legend { font-size: 0.9rem; font-weight: 600; padding: 0 0.25rem; }
.bcnb-row { border-top: 1px solid var(--bolday-line); padding-top: 0.6rem; margin-top: 0.4rem; }
.bcnb-row:first-of-type { border-top: 0; margin-top: 0; padding-top: 0; }
.bcnb-row-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.4rem; font-size: 0.85rem; color: var(--bolday-muted); }
button {
  font: inherit;
  cursor: pointer;
  border-radius: 0.375rem;
  min-block-size: 2.5rem;
  padding: 0.45rem 0.9rem;
  border: 1px solid var(--bolday-button);
  background: var(--bolday-surface);
  color: var(--bolday-button);
}
button:disabled { cursor: not-allowed; opacity: 0.5; }
.bcnb-primary { background: var(--bolday-button); color: var(--bolday-button-ink); font-weight: 700; }
.bcnb-small { min-block-size: 2rem; padding: 0.2rem 0.6rem; font-size: 0.85rem; }
.bcnb-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: center; margin: 0 0 0.75rem; }
.bcnb-confirm { border: 1px solid var(--bolday-fault); border-radius: 0.5rem; padding: 0.75rem 1rem; margin: 0 0 0.75rem; background: var(--bolday-surface); }
.bcnb-confirm p { margin: 0 0 0.6rem; }
.bcnb-confirm .bcnb-actions { margin: 0; }
.bcnb-status { margin: 0 0 0.75rem; font-weight: 600; color: var(--bolday-fault); }
.bcnb-status:empty { margin: 0; }
.bcnb-preview { background: var(--bolday-canvas); border-radius: 0.5rem; padding: 1rem; min-inline-size: 0; }
.bcnb-preview-label { margin: 0 0 0.5rem; font-size: 0.85rem; color: var(--bolday-muted); }
.bcnb-preview .bcnb-notice { max-inline-size: 210mm; margin: 0 auto; padding: 14mm 13mm; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18); overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .bcnb-preview { padding: 0.5rem; }
  .bcnb-preview .bcnb-notice { padding: 1.25rem 1rem; }
}
`;

/** The one stylesheet string of the builder's shadow root. */
export const BUILDER_CSS = UI_CSS + NOTICE_CSS;

/** A CSS string literal holding `text`: quotes, backslashes and line breaks escaped. */
export function cssString(text) {
  return `"${String(text).replace(/[\\"]/g, '\\$&').replace(/\r?\n|\r/g, '\\A ')}"`;
}

/**
 * The page mark as a CSS `content` value. `text` is a page mark's text from @bolday/tools-core footer(): final
 * characters plus the placeholders {page}, {pages} (replaced by the page counters) and {line} (a write-on blank).
 * The counters are CSS counters, so the numbers come from the print engine and need no script.
 * @param {string} text
 * @returns {string} e.g. `"Page " counter(page) " of " counter(pages)`
 */
export function pageMarkContent(text) {
  const parts = [];
  for (const piece of String(text).split(/(\{page\}|\{pages\}|\{line\})/)) {
    if (piece === '') continue;
    if (piece === '{page}') parts.push('counter(page)');
    else if (piece === '{pages}') parts.push('counter(pages)');
    else if (piece === '{line}') parts.push(cssString('________'));
    else parts.push(cssString(piece));
  }
  return parts.join(' ');
}

/**
 * The @page rule that prints a page mark in the bottom margin of every page. counter(pages) is defined only in
 * @page margin boxes, which is why the mark is not an element of the notice. Engines without margin-box support
 * ignore the rule and print no mark; the form's name and ID are in the code line, which prints in the page's flow.
 * @param {string|null|undefined} text
 */
export function pageMarkRule(text) {
  if (!text) return '';
  return `@page { @bottom-center { content: ${pageMarkContent(text)}; font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif; font-size: 8.5pt; color: #333; } }\n`;
}

const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif';

/** The height of the page line's header row; the page's top margin is shortened by this much, so the text of a form starts where it would without the line. */
const PAGE_LINE_HEIGHT = '6mm';
/** The page size a template asks for: A4, in the orientation of its `orientation` (anything but 'landscape' is portrait). */
export const pageSize = (orientation) => (orientation === 'landscape' ? 'A4 landscape' : 'A4 portrait');
const PAGE_MARGIN = (pageLine) => (pageLine ? `calc(16mm - ${PAGE_LINE_HEIGHT}) 15mm 16mm 15mm` : '16mm 15mm 16mm 15mm');

/**
 * The table that carries the page line (see print.js). Its header repeats on every printed page and takes its own room.
 * @param {string} [scope] a selector prefix
 */
function pageLineRules(scope = '') {
  return `${scope}.bcnb-print-table { inline-size: 100%; table-layout: fixed; border-collapse: collapse; border-spacing: 0; }
${scope}.bcnb-print-table > thead { display: table-header-group; }
${scope}.bcnb-print-table > tbody { display: table-row-group; }
${scope}.bcnb-print-table > thead > tr > td, ${scope}.bcnb-print-table > tbody > tr > td { padding: 0; vertical-align: top; }
${scope}.bcnb-print-table > thead > tr > .bcnb-page-line { block-size: ${PAGE_LINE_HEIGHT}; padding: 0; vertical-align: top; text-align: right; font-family: ${SANS}; font-size: 8pt; line-height: 1.2; color: #333; }
`;
}

/**
 * Print-only rules for what the page shows twice or as a stray mark: the small caption under a write-on rule (a placeholder:
 * the rule keeps the label around it, or its column head) does not print, and a list of one plain item prints as a plain line.
 * Both stay as they are on screen. The caption is hidden, not removed, so its room stays under the rule for the pen and no
 * form changes its page count.
 */
function printQualityRules(scope = '') {
  return `${scope}.bcnb-notice .bcnb-blank-label { visibility: hidden; }
${scope}.bcnb-notice ul.bcnb-single { list-style: none; padding-inline-start: 0; }
`;
}

/**
 * Rules for the light-DOM print copy: hidden on screen; in print, every other child of <body> is
 * hidden and only the copy shows, on A4 in the template's orientation, with the page mark (if any) in the bottom margin.
 * @param {string|null} [pageMark] a page mark's text
 * @param {boolean} [pageLine] true when the copy is wrapped with a page line (the top margin shrinks by the line's height)
 * @param {'portrait'|'landscape'} [orientation] the page orientation the template asks for
 */
export function printCss(pageMark = null, pageLine = false, orientation = 'portrait') {
  return `
.bcnb-print-root { display: none; }
@media print {
  @page { size: ${pageSize(orientation)}; margin: ${PAGE_MARGIN(pageLine)}; }
  ${pageMarkRule(pageMark)}  html, body { background: #fff !important; }
  body > *:not(.bcnb-print-root) { display: none !important; }
  body > .bcnb-print-root { display: block !important; margin: 0 !important; padding: 0 !important; }
  .bcnb-print-root .bcnb-notice { max-inline-size: none; margin: 0; padding: 0; box-shadow: none; }
  .bcnb-print-root a { color: #111; }
  ${printQualityRules('.bcnb-print-root ')}  ${pageLineRules('.bcnb-print-root ')}}
` + NOTICE_CSS;
}

/** The stylesheet of a print window (print-mode="window"), where the notice is the whole page. */
export function windowPrintCss(pageMark = null, pageLine = false, orientation = 'portrait') {
  return `
@page { size: ${pageSize(orientation)}; margin: ${PAGE_MARGIN(pageLine)}; }
${pageMarkRule(pageMark)}html, body { margin: 0; background: #fff; }
@media screen { body { padding: 16mm 15mm; } }
@media print {
${printQualityRules('body ')}}
${pageLineRules()}` + NOTICE_CSS;
}

/** The print rules without a page mark (the builder's one-page notice). */
export const PRINT_CSS = printCss();
export const WINDOW_PRINT_CSS = windowPrintCss();

/** True when `doc` can adopt constructed stylesheets. */
export function canAdopt(doc) {
  const win = doc && doc.defaultView;
  try {
    return Boolean(win && 'adoptedStyleSheets' in win.Document.prototype && 'replaceSync' in win.CSSStyleSheet.prototype);
  } catch {
    return false;
  }
}

/**
 * A constructed stylesheet holding `css`, made in the realm of `doc`, or null where unsupported.
 * @param {Document} doc
 * @param {string} css
 * @returns {CSSStyleSheet|null}
 */
export function constructSheet(doc, css) {
  if (!canAdopt(doc)) return null;
  try {
    const sheet = new doc.defaultView.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  } catch {
    return null;
  }
}

/**
 * A <style> element holding `css`, with the nonce set when one is given.
 * @param {Document} doc
 * @param {string} css
 * @param {string} [nonce]
 * @returns {HTMLStyleElement}
 */
export function styleElement(doc, css, nonce) {
  const style = doc.createElement('style');
  if (nonce) {
    style.setAttribute('nonce', nonce);
    style.nonce = nonce;
  }
  style.textContent = css;
  return style;
}

/**
 * Apply `css` to a shadow root: adoptedStyleSheets when supported, else a <style nonce> inside it.
 * @param {ShadowRoot} root
 * @param {string} css
 * @param {string} [nonce]
 * @returns {'adopted'|'style'}
 */
export function applyStyles(root, css, nonce) {
  const sheet = constructSheet(root.ownerDocument, css);
  if (sheet) {
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    return 'adopted';
  }
  root.prepend(styleElement(root.ownerDocument, css, nonce));
  return 'style';
}
