// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Planted failure for the draft-line test (browser side): the element's notice renderer with the footer removed.

import { buildNotice as original } from '../../../packages/elements/dist/consent-notice-builder.js';

export function buildNotice(doc, model) {
  const article = original(doc, model);
  const foot = article.querySelector('.bcnb-footer');
  if (foot) foot.remove();
  return article;
}
