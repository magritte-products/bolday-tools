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
  let state;
  if (meta.status === 'draft') state = t(lang, 'footer.state.draft');
  else if (meta.status === 'counsel-reviewed') state = t(lang, 'footer.state.counsel-reviewed', { date: formatDateEnIn(meta.reviewedOn) });
  else if (meta.status === 'community') state = t(lang, 'footer.state.community');
  else throw new Error(`footer: unknown status ${JSON.stringify(meta.status)}`);
  // A print template's usage sentence already says "not legal advice", so its form line is the ID and the state alone.
  return t(lang, meta.code === BUILDER_CODE ? 'footer.formLine' : 'footer.formLine.print', { id: meta.id, state });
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
 *   formLine: string, codeLine: string|null, usage: string|null, pageMark: null|{kind: 'page'|'sheet', text: string},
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
    codeLine: print ? t(lang, 'footer.codeLine', { id: m.id, name: m.footerName ?? m.name }) : null,
    usage: print ? t(lang, 'footer.usage') : null,
    pageMark,
    status: m.status,
    id: m.id,
    reviewedOn: m.reviewedOn,
  };
}
