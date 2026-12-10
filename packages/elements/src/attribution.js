// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * Reads the `attribution` attribute the same way in every element: absent or any value other than "off"
 * (ignoring case and surrounding spaces) means on.
 * @param {string|null} value  the attribute value, as getAttribute returns it
 * @returns {boolean}
 */
export function attributionAttr(value) {
  return String(value ?? 'on').trim().toLowerCase() !== 'off';
}
