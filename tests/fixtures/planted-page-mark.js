// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failure for the page mark test: every stylesheet the print path builds loses its @page margin box (the
// counter rule) before it is parsed. The notice still carries its mark text, so only a check of what prints notices.
const replaceSync = CSSStyleSheet.prototype.replaceSync;
CSSStyleSheet.prototype.replaceSync = function (css) {
  return replaceSync.call(this, String(css).replace(/@page \{ @bottom-center \{[^}]*\} \}/g, ''));
};
await import('../../examples/plain-html/print-template.js');
