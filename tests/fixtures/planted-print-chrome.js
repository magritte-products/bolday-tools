// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Planted failure for the A4 print test: print() skips the print copy, so the host page prints as it is.
import { BoldayConsentNoticeBuilder } from '../../packages/elements/dist/consent-notice-builder.js';

class Planted extends BoldayConsentNoticeBuilder {
  print() {
    if (this.validate().length) return false;
    window.print();
    return true;
  }
}
customElements.define('planted-consent-notice-builder', Planted);
