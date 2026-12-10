// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Planted failure for the draft-line test: a renderer patched to drop the footer. Core's render() refuses to
// return a model without the form line, so the patch works on the model after it: exactly what a fork would do.

import { render } from '../../../packages/core/src/index.js';
import { docToText } from '../../../tools/doc-text.mjs';

export function renderText(template, values, opts) {
  const doc = render(template, values, opts);
  return docToText({ ...doc, footer: { ...doc.footer, attribution: null, formLine: '' } });
}
