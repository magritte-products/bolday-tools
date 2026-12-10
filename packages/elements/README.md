<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# @bolday/tools-elements

Two web components for your own pages:

- `<bolday-consent-notice-builder>`: a form that fills in a purpose notice and consent form, with a live preview and a Print / Save as PDF button.
- `<bolday-watermark>`: marks a copy of an ID document or other image with who it is for, the purpose and until when.

Runs entirely in your visitor's browser. Both elements are plain custom elements with no dependencies, no network requests and no storage. The element keeps what a visitor types in the page's memory only.

## Add it to a page

From a CDN, pinned to an exact version with its SRI hash:

```html
<script type="module"
  src="https://cdn.jsdelivr.net/npm/@bolday/tools-elements@0.1.0/dist/consent-notice-builder.js"
  integrity="sha384-…"
  crossorigin="anonymous"></script>

<bolday-consent-notice-builder lang="en" nonce="…"></bolday-consent-notice-builder>
```

Replace `sha384-…` with the hash listed for that exact version in the release notes, and keep the version pinned. Never load a floating tag: the printed notice names its form version, and the version you pin is the one your visitors print.

From npm, bundled with your own code:

```sh
npm install @bolday/tools-elements@0.1.0
```

```js
import '@bolday/tools-elements/consent-notice-builder.js';
import '@bolday/tools-elements/watermark.js';
```

Each file defines its element when it loads and carries everything it needs in one module.

## `<bolday-consent-notice-builder>`

### Attributes

| Attribute | Values | Default | What it does |
|---|---|---|---|
| `lang` | `en` | `en` | Language of the form and the notice |
| `nonce` | your page's CSP nonce | none | Set on the one `<style>` the print path adds to the page, and on the element's own `<style>` where the browser cannot adopt constructed stylesheets |
| `attribution` | `on`, `off` | `on` | `off` removes the "Prepared with…" line, the owl mark and the tagline from the notice. Nothing else changes. On `<bolday-watermark>` it also removes the fixed suffix of the mark |
| `print-mode` | `inline`, `window` | `inline` | `inline` prints from your page; `window` prints from a new blank window and falls back to `inline` if the window cannot open |

The form line, `Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.`, always prints, whatever the attributes.

### Methods and properties

| Member | Returns | Notes |
|---|---|---|
| `getTemplate()` | object | The reusable part of the form: the business, its identifiers, the purpose, the documents, the consent period and the grievance officer. Never the customer's details. A copy |
| `setTemplate(template)` | — | Fills the form. Unknown keys and customer keys are ignored; values are set as plain text |
| `getValues()` | object | Everything in the form, the customer's details included. A copy |
| `validate()` | `Fault[]` | `[{key, rule, message}]`; an empty list means the notice can print |
| `print()` | boolean | Validates first. With faults, marks them in the form, moves focus to the first one, dispatches `bolday:invalid` and returns `false`; otherwise prints and returns `true` |
| `templateId` | string | `BOLDAY-CNB-V4`, read-only |

Values are a flat object keyed by field key, for example `{'business.name': 'Rao Tax Associates', purpose: '…', documents: [{name: 'PAN card', purpose: '…'}], durationDays: '30', 'officer.sameAsBusiness': true, 'officer.name': '…'}`. `setTemplate()` also accepts the nested form `{business: {name: '…'}}`.

### Events

All events bubble and cross the shadow boundary.

| Event | `detail` | When |
|---|---|---|
| `bolday:change` | `{template}` | After an edit; several edits in one go fire it once |
| `bolday:print` | `{id}` | Just before the print dialog opens |
| `bolday:invalid` | `{faults}` | When `print()` finds something to fix |
| `bolday:reset` | `{}` | After the visitor confirms Start again |

### Keeping a visitor's work

The element keeps nothing itself. If your site wants to keep a business's template, do it from outside:

```js
const builder = document.querySelector('bolday-consent-notice-builder');
builder.setTemplate(savedTemplate);              // fill the form
builder.addEventListener('bolday:change', (e) => {
  latestTemplate = e.detail.template;            // never contains the customer's details
});
```

### Printing under a strict Content-Security-Policy

The element uses no inline `style=` attributes, injects no scripts and does not evaluate strings as code. Its styles are a constructed stylesheet where the browser supports one, otherwise one `<style nonce>` in its shadow root.

To print only the notice, the element adds two things to your page for the length of one print: a copy of the notice at the end of `<body>` and one `<style nonce>` whose print rules hide everything else. Both are removed after printing. If your `style-src` lists nonces, pass yours in the `nonce` attribute. If your page cannot allow either, use `print-mode="window"`.

## `<bolday-watermark>`

| Member | Kind | Notes |
|---|---|---|
| `process(file)` | method | Returns a promise of `{blob, type, pages, sha256}` |
| `pdfjs` | property | Optional: your own PDF.js module. Without it, PDF files are refused with a message; JPEG, PNG and WebP images always work. The package never loads PDF.js itself |
| `bolday:change`, `bolday:output`, `bolday:error` | events | `bolday:output` has `{type, size, pages}`; `bolday:error` has `{code}`. Event details carry no document content |

An image comes out as a JPEG; a PDF comes out as a PDF with one image per page. The element's text is English. `lang` is accepted and the element stays in English.

## The notice text

The consent notice is a draft under legal review, and every printout says so beside its form ID. It is a general template, not legal advice: check that it suits your business before you use it. When the text changes, its form version changes with it (`BOLDAY-CNB-V4` today), so a printout always says which text it carries.

## Licence and trademarks

The code is under the MIT License (see `LICENSE`). The notice text is under CC BY 4.0. The Bolday name and the owl mark are trademarks and are not covered by either licence: an unmodified release may show them while attribution is on; a fork or modified build must remove them and ship with `attribution="off"` or its own attribution. See `TRADEMARKS.md` in the repository.
