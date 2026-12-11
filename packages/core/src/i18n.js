// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The strings the core composes itself: the footer, the signature caption, labels for computed
 * slots, and validation messages. Template wording lives in the templates, not here.
 */

const en = Object.freeze({
  'signature.date': 'Signature & date',

  'footer.attribution.builder': 'Prepared with the consent notice builder at',
  'footer.attribution.templates': "Prepared with Bolday's free templates at",
  'footer.tagline': 'Share boldly.',
  'footer.formLine': 'Form {id} ({state}) · This template is not legal advice.',
  'footer.formLine.print': 'Form {id} ({state})',
  'footer.pageLine': 'Form {id} ({state})',
  'footer.codeLine': '{id} · {name}',
  'footer.usage': 'General template, not legal advice. Check it suits your business before use.',
  'footer.pageMark.page': 'Page {page} of {pages}',
  'footer.pageMark.sheet': 'Sheet no. {line}',
  'footer.state.draft': 'draft, under legal review',
  'footer.state.counsel-reviewed': 'reviewed {date}',
  'footer.state.community': 'community translation, not reviewed',

  'slot.date': 'Date',
  'slot.expiry': 'End of the consent period',
  'slot.business.contactLine': 'Business email or phone',
  'slot.business.addressLine': 'Business address',
  'slot.officer.contactLine': 'Grievance officer email or phone',
  'slot.officer.addressLine': 'Grievance officer address',
  'slot.customer.contactLine': 'Customer email or phone',

  'validation.rowLabel': '{label} (row {n})',
  'validation.required': '{label} is required.',
  'validation.requiredRows': '{label}: add at least one complete row.',
  'validation.tickRequired': '{label} must be ticked.',
  'validation.type': '{label} has a value of the wrong type.',
  'validation.tick': '{label} must be ticked or left unticked.',
  'validation.max': '{label} can be at most {max} characters.',
  'validation.email': '{label} must be an email address.',
  'validation.phone': '{label} must be an Indian phone number of 10 digits.',
  'validation.contact': '{label} must be an email address or an Indian phone number.',
  'validation.date': '{label} must be a date written as YYYY-MM-DD.',
  'validation.dateRange': '{label} must be a date in the years {min} to {max}.',
  'validation.days': '{label} must be a whole number of days from 1 to {max}.',
  'validation.choice': '{label} must be one of the listed options.',
  'validation.list': '{label} must be a list of rows.',
  'validation.rows': '{label} can have at most {max} rows.',
  'validation.pair': 'Fill in both {label} and {other}, or neither.',
});

/** Every dictionary, by language tag. Frozen. */
export const DICTIONARIES = Object.freeze({ en });

/** True when `lang` has a dictionary and it holds `key`. */
export function hasMessage(lang, key) {
  const dict = DICTIONARIES[lang];
  return Boolean(dict) && Object.prototype.hasOwnProperty.call(dict, key);
}

/**
 * Look up `key` in the dictionary for `lang` and fill its `{name}` placeholders from `vars`.
 * @throws {Error} when the language, the key or a placeholder's value is missing
 */
export function t(lang, key, vars = {}) {
  if (!Object.prototype.hasOwnProperty.call(DICTIONARIES, lang)) throw new Error(`i18n: no dictionary for language "${lang}"`);
  const dict = DICTIONARIES[lang];
  if (!Object.prototype.hasOwnProperty.call(dict, key)) throw new Error(`i18n: no message "${key}" for language "${lang}"`);
  return dict[key].replace(/\{([A-Za-z0-9_]+)\}/g, (_, name) => {
    if (vars == null || !Object.prototype.hasOwnProperty.call(vars, name) || vars[name] === undefined || vars[name] === null) {
      throw new Error(`i18n: message "${key}" needs a value for {${name}}`);
    }
    return String(vars[name]);
  });
}
