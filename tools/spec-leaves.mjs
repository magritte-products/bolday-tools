// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Dev-only. An extractor independent of tools/convert-specs.mjs: walks every string leaf of a form spec's pages, in
// document order, and returns the printed ones (normalised as the converter normalises fixed text). It knows nothing
// about block types, so text the converter forgets to print still shows up here. Keys that never print (layout,
// field bindings, option values) are skipped.

export const NON_PRINTING = new Set(['block', 'kind', 'field', 'gap', 'line', 'size', 'glyph', 'variant', 'weight', 'headWidth', 'width', 'value']);
const BLANK = '…………';

export const normLeaf = (t) => String(t).replace(/_{4,}/g, BLANK).replace(/\s+/g, ' ').trim();

/** @param {object} spec a parsed v1.json  @returns {string[]} printed string leaves in document order */
export function specLeaves(spec) {
  const out = [];
  const walk = (o, key) => {
    if (typeof o === 'string') {
      if (!NON_PRINTING.has(key)) { const n = normLeaf(o); if (n) out.push(n); }
    } else if (Array.isArray(o)) for (const x of o) walk(x, key);
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, k);
  };
  walk(spec.pages, '');
  return out;
}

/** Leaves not found in `runs` as exact entries, in order (a leaf may be matched only after the previous one). */
export function missingLeaves(leaves, runs) {
  const missing = [];
  let j = 0;
  for (const l of leaves) {
    let k = j;
    while (k < runs.length && runs[k] !== l) k++;
    if (k === runs.length) missing.push(l);
    else j = k + 1;
  }
  return missing;
}
