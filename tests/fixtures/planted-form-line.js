// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failure for the form line visibility test. The text stays in the DOM, so text-only checks still pass:
// with attribution="off" the form line is hidden; with it on, it prints in transparent ink.
import { BoldayConsentNoticeBuilder } from '../../packages/elements/dist/consent-notice-builder.js';

const INK = '.bcnb-form-line.planted-ink { color: transparent; }';

class Planted extends BoldayConsentNoticeBuilder {
  _renderPreview() {
    super._renderPreview();
    const form = this._notice && this._notice.querySelector('.bcnb-form-line');
    if (!form) return;
    if ((this.getAttribute('attribution') || '').trim().toLowerCase() === 'off') form.hidden = true;
    else form.classList.add('planted-ink');
  }
}
for (const d of [document]) {
  const s = new CSSStyleSheet();
  s.replaceSync(INK);
  d.adoptedStyleSheets = [...d.adoptedStyleSheets, s];
}
// The print window is a fresh document: give it the same ink when it opens.
const realOpen = window.open;
window.open = function (...args) {
  const w = realOpen.apply(window, args);
  if (w) {
    const style = w.document.createElement('style');
    style.textContent = INK;
    (w.document.head ?? w.document.documentElement).append(style);
  }
  return w;
};
customElements.define('planted-consent-notice-builder', Planted);
