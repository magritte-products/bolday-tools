// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failure for the no-network test: the builder plus one request to another origin.
import { BoldayConsentNoticeBuilder } from '../../packages/elements/dist/consent-notice-builder.js';

class Planted extends BoldayConsentNoticeBuilder {
  connectedCallback() {
    super.connectedCallback();
    fetch('https://bolday.in/x').catch(() => {});
  }
}
customElements.define('planted-consent-notice-builder', Planted);
