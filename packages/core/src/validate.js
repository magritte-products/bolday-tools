// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * Check a template's values against its fields. Values are a flat object keyed by field key
 * (`{'business.name': 'Rao Tax Associates', documents: [{name, purpose}], ...}`).
 * Returns a list of faults, `[]` when every value is acceptable. Never throws on a value.
 */

import { t } from './i18n.js';
import { isIsoDate, DEFAULT_MIN_YEAR, MAX_YEAR } from './dates.js';

const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PHONE = /^(?:\+91|0)?([1-9][0-9]{9})$/;

/** True when `value` reads as an email address. */
export function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value.trim());
}

/** The ten national digits of an Indian phone number (spaces, dashes, dots and brackets ignored; optional +91 or 0), or null. */
export function phoneDigits(value) {
  if (typeof value !== 'string') return null;
  const m = PHONE.exec(value.replace(/[\s\-.()]/g, ''));
  return m ? m[1] : null;
}

/** True when `value` reads as an Indian phone number. */
export function isPhone(value) {
  return phoneDigits(value) !== null;
}

/** An Indian phone number as printed: '+91 98765 43210'. A value that is not one comes back trimmed, as given. */
export function formatPhone(value) {
  const digits = phoneDigits(value);
  if (digits === null) return typeof value === 'string' ? value.trim() : value;
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/** True when a value counts as not filled in for its field kind. */
export function isEmptyValue(value, kind) {
  if (value === undefined || value === null) return true;
  if (kind === 'tick') return value === false;
  if (kind === 'list') return Array.isArray(value) && value.length === 0;
  if (typeof value === 'string') return value.trim() === '';
  return false;
}

function rowIsBlank(row, rowFields) {
  if (row === undefined || row === null) return true;
  if (typeof row !== 'object' || Array.isArray(row)) return false;
  return rowFields.every(f => isEmptyValue(row[f.key], f.kind));
}

/** Check one non-empty scalar value. Returns a fault rule name, or null. */
function checkKind(field, value) {
  switch (field.kind) {
    case 'text':
      if (typeof value !== 'string') return { rule: 'type' };
      if (typeof field.max === 'number' && [...value.trim()].length > field.max) return { rule: 'max', vars: { max: field.max } };
      return null;
    case 'email':
      if (typeof value !== 'string') return { rule: 'type' };
      return isEmail(value) ? null : { rule: 'email' };
    case 'phone':
      if (typeof value !== 'string') return { rule: 'type' };
      return isPhone(value) ? null : { rule: 'phone' };
    case 'contact':
      if (typeof value !== 'string') return { rule: 'type' };
      return isEmail(value) || isPhone(value) ? null : { rule: 'contact' };
    case 'date':
      if (typeof value !== 'string') return { rule: 'type' };
      if (!isIsoDate(value.trim())) return { rule: 'date' };
      {
        const year = Number(value.trim().slice(0, 4));
        const min = Number.isInteger(field.minYear) ? field.minYear : DEFAULT_MIN_YEAR;
        return year >= min && year <= MAX_YEAR ? null : { rule: 'dateRange', vars: { min, max: MAX_YEAR } };
      }
    case 'days': {
      const n = typeof value === 'number' ? value : typeof value === 'string' && /^[0-9]+$/.test(value.trim()) ? Number(value.trim()) : NaN;
      return Number.isInteger(n) && n >= 1 && n <= field.maxDays ? null : { rule: 'days', vars: { max: field.maxDays } };
    }
    case 'choice': {
      if (typeof value !== 'string' && typeof value !== 'number') return { rule: 'type' };
      const v = String(value);
      return (field.options ?? []).some(o => o.value === v) ? null : { rule: 'choice' };
    }
    case 'tick':
      return typeof value === 'boolean' ? null : { rule: 'tick' };
    default:
      return { rule: 'type' };
  }
}

/**
 * Validate `values` against the fields of `meta` (a checked Meta).
 * @returns {{key: string, rule: string, message: string}[]}
 */
export function validate(meta, values, opts = {}) {
  const lang = opts.lang ?? 'en';
  const faults = [];
  const vals = values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  const fault = (key, label, rule, vars = {}) => {
    const messageKey = `validation.${rule}`;
    faults.push({ key, rule, message: t(lang, messageKey, { label, ...vars }) });
  };

  function checkFields(fields, source, keyOf, labelOf) {
    for (const field of fields) {
      const value = source[field.key];
      const key = keyOf(field);
      const label = labelOf(field);
      if (field.kind === 'list') continue;
      if (isEmptyValue(value, field.kind)) {
        if (field.required) fault(key, label, field.kind === 'tick' ? 'tickRequired' : 'required');
        continue;
      }
      const problem = checkKind(field, value);
      if (problem) fault(key, label, problem.rule, problem.vars);
    }
    for (const field of fields) {
      if (!field.pair || field.kind === 'list') continue;
      const other = fields.find(f => f.key === field.pair);
      if (!other || field.key > other.key) continue; // each pair reported once
      const a = isEmptyValue(source[field.key], field.kind);
      const b = isEmptyValue(source[other.key], other.kind);
      if (a !== b) fault(keyOf(a ? field : other), labelOf(a ? field : other), 'pair', { other: labelOf(a ? other : field) });
    }
  }

  checkFields(meta.fields, vals, f => f.key, f => f.label);

  for (const field of meta.fields) {
    if (field.kind !== 'list') continue;
    const value = vals[field.key];
    if (value === undefined || value === null) {
      if (field.required) fault(field.key, field.label, 'requiredRows');
      continue;
    }
    if (!Array.isArray(value)) { fault(field.key, field.label, 'list'); continue; }
    if (typeof field.max === 'number' && value.filter(r => !rowIsBlank(r, field.fields)).length > field.max) {
      fault(field.key, field.label, 'rows', { max: field.max });
    }
    let complete = 0;
    value.forEach((row, i) => {
      if (rowIsBlank(row, field.fields)) return;
      if (typeof row !== 'object' || Array.isArray(row)) { fault(`${field.key}.${i}`, t(lang, 'validation.rowLabel', { label: field.label, n: i + 1 }), 'type'); return; }
      const before = faults.length;
      checkFields(field.fields, row, f => `${field.key}.${i}.${f.key}`, f => t(lang, 'validation.rowLabel', { label: f.label, n: i + 1 }));
      if (faults.length === before) complete++;
    });
    if (field.required && complete === 0) fault(field.key, field.label, 'requiredRows');
  }
  return faults;
}
