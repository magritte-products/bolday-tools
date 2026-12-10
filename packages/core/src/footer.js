// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The printed footer. It is composed here, never in a template body, so the form line (the
 * form ID and its review state) prints on every output. `attribution: false` removes the
 * attribution line, the wordmark and the tagline together, and nothing else.
 */

import { checkMeta } from './meta.js';
import { t } from './i18n.js';
import { formatDateEnIn } from './dates.js';

const BUILDER_CODE = 'cnb';
const BUILDER_URL = 'https://bolday.in/tools/consent-notice-builder';
const TOOLS_URL = 'https://bolday.in/tools/';

/** Read the attribution option: true (default, also 'on') or false (also 'off'). */
export function attributionOn(opts = {}) {
  const a = opts.attribution;
  if (a === undefined || a === true || a === 'on') return true;
  if (a === false || a === 'off') return false;
  throw new TypeError(`attribution must be true, false, 'on' or 'off', not ${JSON.stringify(a)}`);
}

/**
 * The form line for a checked meta. The builder's: 'Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.'
 * A print template's: 'Form BOLDAY-T03-V1 (draft, under legal review)'.
 */
export function formLine(meta, lang = 'en') {
  // A print template's usage sentence already says "not legal advice", so its form line is the ID and the state alone.
  return t(lang, meta.code === BUILDER_CODE ? 'footer.formLine' : 'footer.formLine.print', { id: meta.id, state: stateText(meta, lang) });
}

/** The state of a form as it prints beside its ID: 'draft, under legal review', 'reviewed 3 December 2026', ... */
function stateText(meta, lang) {
  if (meta.status === 'draft') return t(lang, 'footer.state.draft');
  if (meta.status === 'counsel-reviewed') return t(lang, 'footer.state.counsel-reviewed', { date: formatDateEnIn(meta.reviewedOn) });
  if (meta.status === 'community') return t(lang, 'footer.state.community');
  throw new Error(`footer: unknown status ${JSON.stringify(meta.status)}`);
}

/**
 * The page line: the form ID and its state, 'Form BOLDAY-T03-V1 (draft, under legal review)'. A renderer prints it at the
 * top of every page, from a block the browser repeats on each page, so no page of a form shows its text without saying
 * what state the form is in. It is the same for every template, the builder's notice included.
 */
export function pageLine(meta, lang = 'en') {
  return t(lang, 'footer.pageLine', { id: meta.id, state: stateText(meta, lang) });
}

/**
 * The page mark of a print template: the data a renderer fills with its own page counter (a CSS counter in print, no
 * script). `text` is 'Page {page} of {pages}' (kind 'page') or 'Sheet no. {line}' (kind 'sheet', `{line}` a short
 * write-on line to number the sheet by hand); the form's name is not in it, it is in `codeLine`, which prints in the
 * page's flow. The form's own address line (bolday.in/tools/<code>) is not printed on its own: the attribution line
 * carries it, and `attribution: false` removes it.
 *
 * @param {object} meta a template's meta (checked here)
 * @param {{lang?: string, attribution?: boolean|'on'|'off'}} [opts]
 * @returns {{attribution: null|{text: string, link: {text: string, href: string}, tagline: string, wordmark: true},
 *   formLine: string, pageLine: string, codeLine: string|null, usage: string|null, pageMark: null|{kind: 'page'|'sheet', text: string},
 *   status: string, id: string, reviewedOn: string|null}}
 *   `codeLine`, `usage` and `pageMark` are null for the builder's notice (code 'cnb'), which is one page and prints none
 *   of them. `codeLine` is the site's code line, 'BOLDAY-T02P-V1 · Counter Poster' (the form's `footerName`, else its
 *   `name`). None of the three depends on `attribution`.
 */
export function footer(meta, opts = {}) {
  const m = checkMeta(meta);
  const lang = opts.lang ?? 'en';
  const on = attributionOn(opts);
  let attribution = null;
  if (on) {
    const builder = m.code === BUILDER_CODE;
    const href = builder ? BUILDER_URL : `${TOOLS_URL}${m.slug}`;
    attribution = {
      text: t(lang, builder ? 'footer.attribution.builder' : 'footer.attribution.templates'),
      link: { text: href.replace(/^https:\/\//, ''), href },
      tagline: t(lang, 'footer.tagline'),
      wordmark: true,
    };
  }
  const print = m.code !== BUILDER_CODE;
  const kind = m.footerMark;
  const pageMark = print
    ? { kind, text: kind === 'sheet'
      ? t(lang, 'footer.pageMark.sheet', { line: '{line}' })
      : t(lang, 'footer.pageMark.page', { page: '{page}', pages: '{pages}' }) }
    : null;
  return {
    attribution,
    formLine: formLine(m, lang),
    pageLine: pageLine(m, lang),
    codeLine: print ? t(lang, 'footer.codeLine', { id: m.id, name: m.footerName ?? m.name }) : null,
    usage: print ? t(lang, 'footer.usage') : null,
    pageMark,
    status: m.status,
    id: m.id,
    reviewedOn: m.reviewedOn,
  };
}
