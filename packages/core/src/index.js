// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * @bolday/tools-core: template parsing, validation and rendering to a document model.
 * Pure functions: text and values in, plain data out. No DOM, no I/O, no clock.
 */

export { parseYaml, YamlError } from './yaml.js';
export { parseMeta, checkMeta, defaultValues, MetaError, STATUSES, REGIMES, ORIENTATIONS, FOOTER_MARKS, FIELD_KINDS, DERIVES } from './meta.js';
export { parseBody, parseInline, BodyError } from './body.js';
export { render, checkSlots, RenderError } from './render.js';
export { validate, isEmail, isPhone, formatPhone, phoneDigits, isEmptyValue } from './validate.js';
export { istDate, addDaysIst, formatDateEnIn, parseIsoDate, isIsoDate, MONTHS_EN } from './dates.js';
export { t, hasMessage, DICTIONARIES } from './i18n.js';
export { footer, formLine, pageLine, attributionOn } from './footer.js';
export { consentNotice, AADHAAR } from './consent-notice.js';

/** The package version. */
export const VERSION = '0.1.0';
