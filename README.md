<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# Bolday tools

Free tools for Indian businesses that handle their customers' personal data: a consent notice builder, a watermark tool, and 22 printable form templates. The two tools are web components with zero dependencies. They run entirely in your visitor's browser: they make no network requests and write nothing to storage.

> **Every template here is a draft under legal review.** Each print template says so beside its form ID: `Form BOLDAY-T01-V1 (draft, under legal review)`. The page also prints `BOLDAY-T01-V1 · Personal Data Inventory and Processing Record`, `General template, not legal advice. Check it suits your business before use.` (once) and `Page n of N`. The builder's notice prints `Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.` See [Status](#status-draft-under-legal-review).

## What it prints

Pages made by the package's own print path: the consent notice from the builder, a letter a customer fills in to ask a business about their data, and a copy of a document marked by the watermark tool.

![Page 1 of form BOLDAY-CNB-V4, the purpose notice and consent form, filled with made-up example data. A draft under legal review: "Form BOLDAY-CNB-V4 (draft, under legal review)" is printed at the top right of the page.](docs/images/BOLDAY-CNB-V4-p1.png)

![Form BOLDAY-TD3-V1, the request to a business about my personal data, filled in with made-up example data, with its ticked requests and two correction rows. A draft under legal review: the form line "Form BOLDAY-TD3-V1 (draft, under legal review)" is printed at the top right and again at the foot.](docs/images/BOLDAY-TD3-V1-p1.png)

![A made-up identity card, marked by the watermark tool with attribution on: diagonal lines of text name who the copy is for, why, and until when, and a band at the foot repeats those details. Example data: the card is made up.](docs/images/bolday-watermark-p1.png)

Example data. Every template is a draft under legal review.

The pictures are made by `node tools/render-readme-images.mjs` from the templates and the elements in this repository, with the fonts in `tools/readme-render/fonts/` and one fixture of invented data, so they show what the current code prints. CI makes them again and compares them with the committed files, so a change to a template or to the print CSS shows up as a failing check until the pictures are made again.

## What is in this repository

| Path | What | Licence |
|---|---|---|
| `packages/core` (`@bolday/tools-core`) | Pure functions: template parsing, field validation, rendering to a document model, dates, strings. No DOM, no I/O | MIT |
| `packages/elements` (`@bolday/tools-elements`) | The two custom elements below, and the print path | MIT |
| `templates/<code>-<slug>/` | Template text: `meta.yaml` (form ID, status, fields) and `body.en.md` | CC BY 4.0 |
| `assets/bolday-wordmark.svg` | The Bolday wordmark | Not licensed; see [TRADEMARKS.md](TRADEMARKS.md) |
| `docs/images/` | The three pictures above | CC BY 4.0 for the template text they show; the Bolday name and owl in them stay under [TRADEMARKS.md](TRADEMARKS.md) |
| `tools/readme-render/fonts/` | The fonts those pictures are drawn with | SIL OFL 1.1 |
| `tools/`, `tests/`, `examples/` | Build scripts, checks and tests (never published to npm) | MIT |

## The two elements

### `<bolday-consent-notice-builder>`

A form that builds a purpose notice and consent form for one customer: who is asking, which documents, for what purpose, for how long, and who to contact. It prints an A4 notice with form ID `BOLDAY-CNB-V4`.

- Methods: `getTemplate()`, `setTemplate(t)`, `getValues()`, `validate()`, `print()`.
- Events: `bolday:change`, `bolday:print`, `bolday:invalid`, `bolday:reset`.
- `getTemplate()` returns the business's part of the form only, never the customer's details, so a host page can keep a reusable template without keeping anyone's personal data.

### `<bolday-watermark>`

Marks a copy of an ID document or other file with who it is for, why, and until when, so a copy shared for one purpose carries that purpose on its face. Images (JPEG, PNG, WebP) work out of the box. For PDF input, pass your own PDF.js module in the `pdfjs` property; the package never loads one itself. The output is re-encoded, which leaves the original file's metadata behind.

- Method: `process(file)` returns `{ blob, type, pages, sha256 }`.
- Events: `bolday:change`, `bolday:output`, `bolday:error`. No event carries the values typed in or the file's content.

### Attributes both elements take

| Attribute | Default | Effect |
|---|---|---|
| `lang` | `en` | Language of the element and its output |
| `nonce` | none | Applied to the one `<style>` element the print path adds, for hosts with a nonce-based `style-src` |
| `attribution` | `on` | `off` removes the "Prepared with…" line, the wordmark and the tagline from the output, and the fixed suffix of the watermark's mark. The form ID, the status and the "not legal advice" sentence always print |
| `print-mode` | `inline` | `window` prints from a separate window instead of the host page |

## The templates

| Form ID | Template |
|---|---|
| `BOLDAY-CNB-V4` | Purpose Notice and Consent Form (the builder's notice) |
| `BOLDAY-T01-V1` | Personal Data Inventory and Processing Record |
| `BOLDAY-T02P-V1` | Counter Poster |
| `BOLDAY-T03-V2` | Optional Consent Form |
| `BOLDAY-T04-V1` | Parent or Guardian Consent |
| `BOLDAY-T04B-V1` | Lawful Guardian Consent |
| `BOLDAY-T05-V1` | Notice to Existing Clients |
| `BOLDAY-T06-V1` | Data Protection Annexure |
| `BOLDAY-T06A-V1` | Vendor Register |
| `BOLDAY-T07-V2` | Request Form |
| `BOLDAY-T08-V1` | Reply to an Access Request |
| `BOLDAY-T10-V1` | Erasure Checklist |
| `BOLDAY-T10A-V1` | Correction Checklist |
| `BOLDAY-T12-V1` | Nomination Form |
| `BOLDAY-T13-V1` | Retention Schedule |
| `BOLDAY-T14-V1` | Disposal Register |
| `BOLDAY-T15-V1` | Complaint and Request Decision Slip |
| `BOLDAY-T15A-V1` | Requests and Complaints Log |
| `BOLDAY-T16-V1` | Breach Notice to Customers |
| `BOLDAY-T17-V1` | Breach Report to the Data Protection Board |
| `BOLDAY-TA-V2` | Weekend Data Check |
| `BOLDAY-TD1-V1` | Complaint to a Business |
| `BOLDAY-TD3-V1` | Request to a Business |

Each template is plain text you can read, adapt and print without any JavaScript. `meta.yaml` names the law the template is written for (`regime`) and the date its obligations apply from (`regimeFrom`).

Form IDs are `BOLDAY-<code>-V<n>`. Any change to a template's wording raises `V<n>`, and the printed form ID changes with it, so a printed copy always tells you which text it carries.

## Status: draft, under legal review

Every template has a `status` in its `meta.yaml`:

| Status | What prints beside the form ID |
|---|---|
| `draft` | `(draft, under legal review)` |
| `counsel-reviewed` | `(reviewed <date>)` |
| `community` | `(community translation, not reviewed)` |

All templates are `draft` today. The form line and the usage sentence are composed by `@bolday/tools-core`, not by the template text, and they print whether attribution is on or off, so they travel with every copy. A print template's form address (`bolday.in/tools/<slug>`) is not a separate line: the attribution line carries it, and `attribution="off"` removes it. When a template is reviewed, it ships in a new minor release and earlier draft releases are marked deprecated on npm with a message naming the reviewed version. The [CHANGELOG](CHANGELOG.md) lists every change to template wording under `legal-text`.

Nothing in this repository is legal advice. We can't advise on your situation.

## Printing: what each browser prints

The page number on a print template (`Page N of M`, or `Sheet no. ________` on the register forms) is drawn by a CSS counter in an `@page` margin box, so no script runs while it prints. Chromium-based browsers print it. Firefox and Safari do not support that margin box and print without it; the rest of the footer (the form ID and its state, the form's name, the sentence that it is a general template, and the attribution) prints the same in every browser. The test register measures this: the page-mark checks run in full on Chromium and report n/a, with the reason, on Firefox and WebKit.

Every printed page of a form also starts with the form's ID and its state: `Form BOLDAY-T03-V1 (draft, under legal review)`, top right. The print copy is wrapped in a table whose header holds that line, and a browser repeats a table's header on every page the table spans; the header takes its own room, so it never sits on the text. It does not use an `@page` margin box (which only Chromium prints) or a fixed-position block (which lands on the text). Chromium prints it on every page: the test register reads the text of every page of every form, in inline and in window print mode. Firefox and Safari: whether they repeat the header on every printed page has not been measured. The register checks that the header is there and is a repeating header group in print media; it can read printed pages only in Chromium, because Firefox wrote no PDF when asked to print to a file in the test, and WebKit cannot print to a PDF from a test. The form line at the end of the form prints in every browser.

The register forms (T01, T06A, T13, T14 and T15A) are wide tables, and print on A4 landscape, the orientation their templates ask for, with every column on the page. The other forms print on A4 portrait. This is the same in every browser: it is set by the `@page` rule of the print styles, which the test register checks in each engine, and in Chromium it reads the header of every column in a printed PDF.

## Embedding

Use a pinned version with its SRI hash, always. Each release's notes give the hash for each file.

```html
<script type="module"
  src="https://cdn.jsdelivr.net/npm/@bolday/tools-elements@<version>/dist/consent-notice-builder.js"
  integrity="sha384-<hash from the release notes>" crossorigin="anonymous"></script>

<bolday-consent-notice-builder lang="en" attribution="on"></bolday-consent-notice-builder>
```

Don't load `@latest` or a version range: the text your visitors print should change only when you choose to upgrade. With npm, install an exact version (`npm install --save-exact @bolday/tools-elements`).

## Official sources

Only these come from us:

- npm: packages under the `@bolday` scope, published with provenance from this repository's release workflow.
- GitHub: [`magritte-products/bolday-tools`](https://github.com/magritte-products/bolday-tools).

A package or repository anywhere else that uses the Bolday name is not ours. Forks are welcome under the licences, renamed; see [TRADEMARKS.md](TRADEMARKS.md).

## Licences

- Code (`packages/`, `tools/`, `tests/`, `examples/`) and documentation: [MIT](LICENSE).
- Template text (`templates/`): [CC BY 4.0](LICENSES/CC-BY-4.0.txt). If you change a template, say that you changed it.
- The Bolday name, owl mark and wordmark: not licensed. See [TRADEMARKS.md](TRADEMARKS.md). This holds where they appear in the pictures in `docs/images/`, which are otherwise CC BY 4.0.
- The fonts in `tools/readme-render/fonts/`: [SIL Open Font License 1.1](LICENSES/OFL-1.1.txt).

Every file states its licence, in an SPDX header or in [`REUSE.toml`](REUSE.toml).

## Development

Node 22 or later. No dependencies to install. The browser tests use Playwright, installed from the lockfile in `tools/ci`
(see CONTRIBUTING for the locked install); `reuse` and `gitleaks` must be on the path.

```sh
npm run build         # packages/elements/dist and the template bundle in dist/templates
npm run test:unit     # unit tests (node --test)
npm run check         # repository checks: claims, internal references, licences, secrets, sign-offs, package contents
npm test              # the whole test register: browser tests, checks and unit tests, each with a planted failure
node tests/run.mjs --engines=chromium,firefox,webkit   # the register in all three engines
```

`examples/plain-html/` shows both elements on a plain page (open it through any static server from the
repository root after `npm run build`); `strict-csp.html` is the same page for a host with a strict
Content-Security-Policy and a style nonce.

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [SUPPORT.md](SUPPORT.md).
