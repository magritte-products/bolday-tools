// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * A template's meta.yaml: its form ID, status, regime and fields. `checkMeta` reports every
 * problem at once and returns a normalised, frozen copy (optional keys filled with their
 * defaults), so later code reads each value exactly once from a plain object.
 */

import { parseYaml } from './yaml.js';
import { isIsoDate, DEFAULT_MIN_YEAR, MAX_YEAR } from './dates.js';
import { consentNotice } from './consent-notice.js';

export const STATUSES = Object.freeze(['draft', 'counsel-reviewed', 'community']);
export const REGIMES = Object.freeze(['spdi-2011', 'dpdp-2023']);
export const ORIENTATIONS = Object.freeze(['portrait', 'landscape']);
export const FOOTER_MARKS = Object.freeze(['page', 'sheet']);
export const FIELD_KINDS = Object.freeze(['text', 'contact', 'phone', 'email', 'date', 'days', 'choice', 'tick', 'list']);

/** Derive functions a template may name, with the slot keys each supplies. */
export const DERIVES = Object.freeze({ [consentNotice.name]: consentNotice });

const TOP_KEYS = ['id', 'code', 'version', 'slug', 'name', 'status', 'regime', 'regimeFrom', 'reviewedOn', 'languages', 'orientation', 'fields', 'derive', 'computed', 'footerName', 'footerMark'];
const REQUIRED_TOP = ['id', 'code', 'version', 'slug', 'name', 'status', 'regime', 'regimeFrom', 'reviewedOn', 'languages', 'orientation', 'fields'];
const FIELD_KEYS = ['key', 'label', 'kind', 'max', 'maxDays', 'minYear', 'long', 'required', 'pair', 'person', 'options', 'default', 'fields'];
const FIELD_KEY = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/;
const ROW_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;
const CODE = /^[a-z0-9]+$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LANG = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;

export class MetaError extends Error {
  constructor(problems) {
    super(`meta.yaml has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n- ${problems.join('\n- ')}`);
    this.name = 'MetaError';
    this.problems = problems;
  }
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isPosInt = v => Number.isSafeInteger(v) && v >= 1;

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const k of Object.keys(value)) deepFreeze(value[k]);
  }
  return value;
}

function checkFields(list, where, problems, { row }) {
  const out = [];
  if (!Array.isArray(list) || list.length === 0) {
    problems.push(`${where}: must be a non-empty list of fields`);
    return out;
  }
  const seen = new Set();
  list.forEach((raw, i) => {
    const at = `${where}[${i}]`;
    if (!isObject(raw)) { problems.push(`${at}: must be a map`); return; }
    const f = {};
    for (const k of Object.keys(raw)) if (!FIELD_KEYS.includes(k)) problems.push(`${at}: unknown key "${k}"`);
    for (const k of FIELD_KEYS) f[k] = own(raw, k) ? raw[k] : undefined;
    const name = typeof f.key === 'string' ? `${where} "${f.key}"` : at;

    if (typeof f.key !== 'string' || !(row ? ROW_KEY : FIELD_KEY).test(f.key)) {
      problems.push(`${at}: key must be ${row ? 'a simple name (letters, digits, _)' : 'a dotted name such as business.name'}`);
    } else if (seen.has(f.key)) {
      problems.push(`${name}: duplicate key`);
    } else seen.add(f.key);
    if (typeof f.label !== 'string' || f.label.trim() === '') problems.push(`${name}: label must be non-empty text`);
    if (!FIELD_KINDS.includes(f.kind)) problems.push(`${name}: kind must be one of ${FIELD_KINDS.join(' | ')}`);
    if (row && f.kind === 'list') problems.push(`${name}: a list row cannot hold another list`);
    if (typeof f.required !== 'boolean') problems.push(`${name}: required must be true or false`);
    if (f.person !== undefined && typeof f.person !== 'boolean') problems.push(`${name}: person must be true or false`);

    // max: text (characters, required) and list (rows, optional) only
    if (f.kind === 'text') {
      if (!isPosInt(f.max)) problems.push(`${name}: a text field needs max, a whole number of characters`);
    } else if (f.kind === 'list') {
      if (f.max !== undefined && f.max !== null && !isPosInt(f.max)) problems.push(`${name}: max must be a whole number of rows`);
    } else if (f.max !== undefined && f.max !== null) problems.push(`${name}: max is only for text and list fields`);

    if (f.kind === 'days') {
      if (!isPosInt(f.maxDays)) problems.push(`${name}: a days field needs maxDays, a whole number`);
    } else if (f.maxDays !== undefined && f.maxDays !== null) problems.push(`${name}: maxDays is only for days fields`);

    if (f.kind === 'date') {
      if (f.minYear !== undefined && f.minYear !== null && !(Number.isInteger(f.minYear) && f.minYear >= 1000 && f.minYear <= MAX_YEAR)) {
        problems.push(`${name}: minYear must be a whole year from 1000 to ${MAX_YEAR}`);
      }
    } else if (f.minYear !== undefined && f.minYear !== null) problems.push(`${name}: minYear is only for date fields`);
    if (f.long !== undefined && f.long !== null) {
      if (typeof f.long !== 'boolean') problems.push(`${name}: long must be true or false`);
      else if (f.long && f.kind !== 'text') problems.push(`${name}: long is only for text fields`);
    }

    let options = null;
    if (f.kind === 'choice') {
      if (!Array.isArray(f.options) || f.options.length === 0) problems.push(`${name}: a choice field needs options, a list of {value, label}`);
      else {
        const values = new Set();
        options = [];
        f.options.forEach((o, j) => {
          if (!isObject(o) || typeof o.value !== 'string' || o.value === '' || typeof o.label !== 'string' || o.label.trim() === ''
            || Object.keys(o).some(k => k !== 'value' && k !== 'label')) {
            problems.push(`${name}: options[${j}] must be {value, label} with non-empty text (quote numbers)`);
          } else if (values.has(o.value)) problems.push(`${name}: options[${j}] repeats value "${o.value}"`);
          else { values.add(o.value); options.push({ value: o.value, label: o.label }); }
        });
      }
    } else if (f.options !== undefined && f.options !== null) problems.push(`${name}: options are only for choice fields`);

    let rowFields = null;
    if (f.kind === 'list') rowFields = checkFields(f.fields, `${name} fields`, problems, { row: true });
    else if (f.fields !== undefined && f.fields !== null) problems.push(`${name}: fields are only for list fields`);

    const d = f.default;
    if (d !== undefined && d !== null) {
      if (f.kind === 'list') problems.push(`${name}: a list field cannot have a default`);
      else if (f.kind === 'tick') { if (typeof d !== 'boolean') problems.push(`${name}: a tick default must be true or false`); }
      else if (typeof d !== 'string') problems.push(`${name}: default must be text (quote numbers)`);
      else if (f.kind === 'choice' && options && !options.some(o => o.value === d)) problems.push(`${name}: default "${d}" is not one of the options`);
      else if (f.kind === 'text' && isPosInt(f.max) && [...d].length > f.max) problems.push(`${name}: default is longer than max`);
      else if (f.kind === 'date' && !isIsoDate(d)) problems.push(`${name}: default must be a date YYYY-MM-DD`);
    }

    if (f.pair !== undefined && f.pair !== null && typeof f.pair !== 'string') problems.push(`${name}: pair must be a field key or null`);

    out.push({
      key: f.key,
      label: f.label,
      kind: f.kind,
      required: f.required,
      max: f.kind === 'text' || f.kind === 'list' ? (f.max ?? null) : null,
      maxDays: f.kind === 'days' ? f.maxDays : null,
      minYear: f.kind === 'date' ? (Number.isInteger(f.minYear) ? f.minYear : DEFAULT_MIN_YEAR) : null,
      long: f.kind === 'text' ? f.long === true : false,
      pair: f.pair ?? null,
      person: f.person ?? false,
      options,
      default: d ?? null,
      fields: rowFields,
    });
  });

  // pairs point at a sibling text field that points back
  for (const f of out) {
    if (f.pair === null || typeof f.pair !== 'string') continue;
    const other = out.find(o => o.key === f.pair);
    if (!other) problems.push(`${where} "${f.key}": pair "${f.pair}" is not a field here`);
    else if (other.key === f.key) problems.push(`${where} "${f.key}": a field cannot pair with itself`);
    else if (other.pair !== f.key) problems.push(`${where} "${f.key}": pair "${f.pair}" must name "${f.key}" as its pair too`);
    else if (f.kind !== 'text' || other.kind !== 'text') problems.push(`${where} "${f.key}": only text fields can be paired`);
  }
  return out;
}

/**
 * Check a parsed meta.yaml. Returns a normalised, deeply frozen copy.
 * @throws {MetaError} listing every problem found
 */
export function checkMeta(meta) {
  const problems = [];
  if (!isObject(meta)) throw new MetaError(['meta.yaml must be a map of keys to values']);
  const m = {};
  for (const k of Object.keys(meta)) if (!TOP_KEYS.includes(k)) problems.push(`unknown key "${k}"`);
  for (const k of TOP_KEYS) m[k] = own(meta, k) ? meta[k] : undefined;
  for (const k of REQUIRED_TOP) if (m[k] === undefined) problems.push(`${k} is missing`);

  if (m.code !== undefined && (typeof m.code !== 'string' || !CODE.test(m.code))) problems.push('code must be lower-case letters and digits, such as t02p');
  if (m.version !== undefined && !isPosInt(m.version)) problems.push('version must be a whole number from 1');
  if (typeof m.code === 'string' && CODE.test(m.code) && isPosInt(m.version)) {
    const expected = `BOLDAY-${m.code.toUpperCase()}-V${m.version}`;
    if (m.id !== expected) problems.push(`id must be ${expected} (BOLDAY-<CODE>-V<version>), not ${JSON.stringify(m.id)}`);
  } else if (m.id !== undefined && typeof m.id !== 'string') problems.push('id must be text');
  if (m.slug !== undefined && (typeof m.slug !== 'string' || !SLUG.test(m.slug))) problems.push('slug must be lower-case words joined by hyphens');
  // Braces are the page mark's placeholders ({page}, {pages}, {line}); a name holding one could be filled twice.
  if (m.name !== undefined && (typeof m.name !== 'string' || m.name.trim() === '')) problems.push('name must be non-empty text');
  else if (typeof m.name === 'string' && /[{}]/.test(m.name)) problems.push('name must not contain { or }');
  if (m.footerName !== undefined && m.footerName !== null) {
    if (typeof m.footerName !== 'string' || m.footerName.trim() === '') problems.push('footerName must be non-empty text when present');
    else if (/[{}]/.test(m.footerName)) problems.push('footerName must not contain { or }');
  }
  if (m.footerMark !== undefined && m.footerMark !== null && !FOOTER_MARKS.includes(m.footerMark)) problems.push(`footerMark must be one of ${FOOTER_MARKS.join(' | ')}`);
  if (m.status !== undefined && !STATUSES.includes(m.status)) problems.push(`status must be one of ${STATUSES.join(' | ')}`);
  if (m.regime !== undefined && !REGIMES.includes(m.regime)) problems.push(`regime must be one of ${REGIMES.join(' | ')}`);
  if (m.regimeFrom !== undefined && m.regimeFrom !== null && !isIsoDate(m.regimeFrom)) problems.push('regimeFrom must be a date YYYY-MM-DD or null');

  if (m.reviewedOn !== undefined) {
    if (m.reviewedOn !== null && !isIsoDate(m.reviewedOn)) problems.push('reviewedOn must be a date YYYY-MM-DD or null');
    if (m.status === 'draft' && m.reviewedOn !== null) problems.push('reviewedOn must be null while status is draft');
    if (STATUSES.includes(m.status) && m.status !== 'draft' && m.reviewedOn === null) problems.push(`reviewedOn must be a date when status is ${m.status}`);
  }

  let languages = [];
  if (m.languages !== undefined) {
    if (!Array.isArray(m.languages) || m.languages.length === 0) problems.push('languages must be a non-empty list');
    else {
      for (const l of m.languages) if (typeof l !== 'string' || !LANG.test(l)) problems.push(`languages: "${l}" is not a language tag such as en or hi`);
      if (new Set(m.languages).size !== m.languages.length) problems.push('languages: repeated language');
      if (!m.languages.includes('en')) problems.push('languages must include en');
      languages = [...m.languages];
    }
  }
  if (m.orientation !== undefined && !ORIENTATIONS.includes(m.orientation)) problems.push(`orientation must be one of ${ORIENTATIONS.join(' | ')}`);

  const fields = m.fields === undefined ? [] : checkFields(m.fields, 'fields', problems, { row: false });

  const derive = m.derive ?? null;
  const computed = m.computed ?? [];
  if (derive !== null && (typeof derive !== 'string' || !own(DERIVES, derive))) problems.push(`derive must be null or one of ${Object.keys(DERIVES).join(' | ')}`);
  if (!Array.isArray(computed)) problems.push('computed must be a list of slot keys');
  else {
    if (derive === null && computed.length > 0) problems.push('computed keys need a derive function');
    const seen = new Set();
    for (const c of computed) {
      if (typeof c !== 'string' || !FIELD_KEY.test(c)) { problems.push(`computed: "${c}" is not a slot key`); continue; }
      if (seen.has(c)) problems.push(`computed: "${c}" is repeated`);
      seen.add(c);
      if (fields.some(f => f.key === c)) problems.push(`computed: "${c}" is also a field key`);
      if (typeof derive === 'string' && own(DERIVES, derive) && !DERIVES[derive].computed.includes(c)) problems.push(`computed: "${c}" is not supplied by derive ${derive}`);
    }
  }

  if (problems.length) throw new MetaError(problems);
  return deepFreeze({
    id: m.id,
    code: m.code,
    version: m.version,
    slug: m.slug,
    name: m.name,
    status: m.status,
    regime: m.regime,
    regimeFrom: m.regimeFrom,
    reviewedOn: m.reviewedOn,
    languages,
    orientation: m.orientation,
    footerName: m.footerName ?? null,
    footerMark: m.footerMark ?? 'page',
    fields,
    derive,
    computed: [...computed],
  });
}

/** Parse and check a meta.yaml text. Throws YamlError or MetaError. */
export function parseMeta(text) {
  return checkMeta(parseYaml(text));
}

/** Each field's default (or its empty value), as the initial values of a form. Lists start empty. */
export function defaultValues(meta) {
  const checked = checkMeta(meta);
  const out = {};
  for (const f of checked.fields) {
    if (f.kind === 'list') out[f.key] = [];
    else if (f.kind === 'tick') out[f.key] = f.default ?? false;
    else out[f.key] = f.default ?? '';
  }
  return out;
}
