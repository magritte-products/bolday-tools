// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failures for the attribution test: with attribution="off" the builder's tagline stays, and the
// watermark's output still carries its suffix (the form hides it, as it should: only the drawing is wrong).
import { BoldayConsentNoticeBuilder } from '../../packages/elements/dist/consent-notice-builder.js';
import { BoldayWatermark } from '../../packages/elements/dist/watermark.js';

class Planted extends BoldayConsentNoticeBuilder {
  _renderPreview() {
    super._renderPreview();
    const foot = this._notice && this._notice.querySelector('.bcnb-footer');
    if (foot && (this.getAttribute('attribution') || '').toLowerCase() === 'off') {
      const span = document.createElement('span');
      span.className = 'bcnb-tagline';
      span.textContent = 'Share boldly.';
      foot.prepend(span);
    }
  }
}
customElements.define('planted-consent-notice-builder', Planted);

class PlantedWatermark extends BoldayWatermark {
  async process(file) {
    const value = this.getAttribute('attribution');
    if (value !== null) this.removeAttribute('attribution'); // makes the copy as if attribution were on
    try { return await super.process(file); } finally { if (value !== null) this.setAttribute('attribution', value); }
  }
}
customElements.define('planted-watermark', PlantedWatermark);
