// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failure for the strict-CSP test: the builder plus one inline style= attribute in its shadow root.
import { BoldayConsentNoticeBuilder } from '../../packages/elements/dist/consent-notice-builder.js';

class Planted extends BoldayConsentNoticeBuilder {
  connectedCallback() {
    super.connectedCallback();
    const div = document.createElement('div');
    div.setAttribute('style', 'outline: 1px solid red');
    this.shadowRoot.append(div);
  }
}
customElements.define('planted-consent-notice-builder', Planted);
