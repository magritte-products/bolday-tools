// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The values the consent notice computes from what the business typed: the date, the end of
 * the consent period, whether an Aadhaar line is needed, and the one-line contact and address
 * of each party. Pure: the moment comes in as `opts.now`; nothing reads the clock.
 */

import { istDate, addDaysIst, formatDateEnIn } from './dates.js';
import { formatPhone } from './validate.js';

/** The slot keys `derive` supplies. */
export const COMPUTED = Object.freeze([
  'date',
  'expiry',
  'aadhaar',
  'business.contactLine',
  'business.addressLine',
  'officer.contactLine',
  'officer.addressLine',
  'customer.contactLine',
]);

/** A document name that mentions Aadhaar, with or without the second a, in any case. */
/** The fields derive() reads to make the computed lines (they print only through those lines). */
export const INPUTS = Object.freeze([
  'business.email', 'business.phone', 'business.address1', 'business.address2', 'business.city', 'business.state',
  'business.pin', 'officer.sameAsBusiness', 'officer.email', 'officer.phone', 'officer.address1', 'customer.email',
  'customer.phone',
]);

export const AADHAAR = /aadhaa?r/i;

const CONTACT_SEPARATOR = ' · ';
const ADDRESS_SEPARATOR = ', ';

function clean(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

const orNull = text => (text === '' ? null : text);

function contactLine(email, phone) {
  return orNull([clean(email), clean(formatPhone(clean(phone)))].filter(Boolean).join(CONTACT_SEPARATOR));
}

function addressLine(parts) {
  return orNull(parts.map(clean).filter(Boolean).join(ADDRESS_SEPARATOR));
}

function durationOf(value) {
  const text = clean(value);
  if (!/^[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && Number.isSafeInteger(n) ? n : null;
}

function optionLabel(meta, listKey, rowKey, value) {
  const list = meta?.fields?.find(f => f.key === listKey);
  const field = list?.fields?.find(f => f.key === rowKey);
  const option = field?.options?.find(o => o.value === value);
  return option ? option.label : value;
}

/**
 * @param {object} values flat values keyed by field key
 * @param {{now?: Date, meta?: object}} [opts] `now`: the moment of the notice (its date is the
 *   calendar date in India); without it, `date` and `expiry` are null. `meta`: used to print an
 *   identifier type by its option label.
 * @returns {object} a new object: the values plus every key in COMPUTED
 */
export function derive(values, opts = {}) {
  const v = values && typeof values === 'object' && !Array.isArray(values) ? values : {};
  const now = opts.now;
  if (now !== undefined && now !== null && (!(now instanceof Date) || Number.isNaN(now.getTime()))) {
    throw new TypeError('consent notice: opts.now must be a valid Date');
  }
  const out = { ...v };

  const days = durationOf(v.durationDays);
  out.date = now ? formatDateEnIn(istDate(now)) : null;
  out.expiry = now && days !== null ? formatDateEnIn(addDaysIst(now, days)) : null;

  const documents = Array.isArray(v.documents) ? v.documents : [];
  out.aadhaar = documents.some(row => row && typeof row === 'object' && AADHAAR.test(clean(row.name)));

  out['business.contactLine'] = contactLine(v['business.email'], v['business.phone']);
  out['business.addressLine'] = addressLine([
    v['business.address1'], v['business.address2'], v['business.city'], v['business.state'], v['business.pin'],
  ]);

  if (v['officer.sameAsBusiness'] === true) {
    out['officer.contactLine'] = out['business.contactLine'];
    out['officer.addressLine'] = out['business.addressLine'];
  } else {
    out['officer.contactLine'] = contactLine(v['officer.email'], v['officer.phone']);
    out['officer.addressLine'] = addressLine([v['officer.address1']]);
  }

  out['customer.contactLine'] = contactLine(v['customer.email'], v['customer.phone']);

  const identifiers = Array.isArray(v.identifiers) ? v.identifiers : [];
  out.identifiers = identifiers
    .filter(row => row && typeof row === 'object' && clean(row.value) !== '')
    .map(row => {
      const type = clean(row.type);
      return { type: type === '' ? null : optionLabel(opts.meta, 'identifiers', 'type', type), value: clean(row.value) };
    });

  return out;
}

/** The consent notice's derive function, as named by `derive: consent-notice` in meta.yaml. */
export const consentNotice = Object.freeze({ name: 'consent-notice', derive, computed: COMPUTED, inputs: INPUTS });
