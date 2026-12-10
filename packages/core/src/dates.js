// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * Calendar dates in India Standard Time (UTC+05:30, no daylight saving). Every function takes
 * its moment as an argument; none reads the clock. Dates are exchanged as 'YYYY-MM-DD' strings.
 */

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MONTHS_EN = Object.freeze([
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]);

function assertDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new TypeError('expected a valid Date');
}

function ymd(d) {
  const y = String(d.getUTCFullYear()).padStart(4, '0');
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Parse 'YYYY-MM-DD' into {year, month, day}, or null when it is not a real calendar date. */
export function parseIsoDate(text) {
  if (typeof text !== 'string') return null;
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(text);
  if (!m) return null;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return { year, month, day };
}

/** A date field accepts years from its minYear (default DEFAULT_MIN_YEAR) to MAX_YEAR. */
export const DEFAULT_MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

/** True when `text` is a real calendar date written 'YYYY-MM-DD'. */
export function isIsoDate(text) {
  return parseIsoDate(text) !== null;
}

/** The calendar date in India at the moment `date`, as 'YYYY-MM-DD'. */
export function istDate(date) {
  assertDate(date);
  return ymd(new Date(date.getTime() + IST_OFFSET_MS));
}

/** The calendar date in India `n` days after the moment `date` (n may be negative), as 'YYYY-MM-DD'. */
export function addDaysIst(date, n) {
  assertDate(date);
  if (!Number.isInteger(n)) throw new TypeError('addDaysIst expects a whole number of days');
  return ymd(new Date(date.getTime() + IST_OFFSET_MS + n * DAY_MS));
}

/**
 * A date as written in India in English: '3 December 2026'.
 * @param {string|Date} value 'YYYY-MM-DD', or a Date (its calendar date in India is used)
 */
export function formatDateEnIn(value) {
  const iso = value instanceof Date ? istDate(value) : value;
  const parts = parseIsoDate(iso);
  if (!parts) throw new TypeError(`formatDateEnIn expects a Date or a YYYY-MM-DD date, got ${JSON.stringify(iso)}`);
  return `${parts.day} ${MONTHS_EN[parts.month - 1]} ${parts.year}`;
}
