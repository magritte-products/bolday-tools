<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# @bolday/tools-core

Template parsing, validation and rendering for the Bolday consent notice builder and print templates.

Pure functions: text and values in, plain data out. The same code runs in your visitor's browser and in Node, with no dependencies. Nothing here touches the page, the network, storage or the clock, so a port to another language can follow it function by function.

## Install

```sh
npm install @bolday/tools-core@0.1.0
```

## Use

```js
import { parseMeta, parseBody, validate, render } from '@bolday/tools-core';

const meta = parseMeta(metaYamlText);          // templates/<code>-<slug>/meta.yaml
const body = { en: parseBody(bodyMarkdownText) }; // templates/<code>-<slug>/body.en.md

const values = {
  'business.name': 'Rao Tax Associates',
  purpose: 'Filing your income tax return',
  documents: [{ name: 'PAN card', purpose: 'Identity on the return' }],
  durationDays: '30',
  'officer.sameAsBusiness': true,
  'officer.name': 'Meera Rao',
};

const faults = validate(meta, values);         // [] when every value is acceptable
const model = render({ meta, body }, values, { now: new Date(), attribution: true });
```

`render` returns a frozen document model: blocks (headings, paragraphs, tables, lists, signatures, rules, page breaks) made of runs. A run is either text (`{text, bold?, italic?}`) or a slot (`{slot, label, value}`); a slot whose `value` is `null` is drawn as a blank line to write on, labelled with `label`.

Every model carries a footer. Its form line is always present: `Form BOLDAY-CNB-V4 (draft, under legal review) · This template is not legal advice.` for the builder's notice, and `Form BOLDAY-T01-V1 (draft, under legal review)` for a print template, whose usage sentence already says it is not legal advice, so the phrase prints once. `attribution: false` removes the attribution line, wordmark and tagline together, and nothing else.

### Footer model

`footer(meta, opts)` returns `{ attribution, formLine, codeLine, usage, pageMark, status, id, reviewedOn }`.

| Key | Print templates | The consent notice builder (`code: cnb`) |
|---|---|---|
| `formLine` | always | always |
| `codeLine` | `BOLDAY-T02P-V1 · Counter Poster`: the form ID, then its `footerName`, else its `name` (the bolday.in print code line) | `null` |
| `usage` | `General template, not legal advice. Check it suits your business before use.` (the bolday.in print words, word for word) | `null` |
| `pageMark` | `{ kind, text }`, below | `null` |

`codeLine`, `usage` and `pageMark` do not depend on `attribution`.

`pageMark` is data for a renderer that has a page counter (a CSS counter in print; no script). `text` holds placeholders the renderer fills; everything else in it is final:

| `kind` | `text` | Placeholders |
|---|---|---|
| `page` (default) | `Page {page} of {pages}` | `{page}` the page number, `{pages}` the page count |
| `sheet` | `Sheet no. {line}` | `{line}` a short line to write the sheet's number on by hand |

The form's name is not in the mark: it is in `codeLine`, which prints in the page's flow, so it survives an engine that draws no page-margin boxes. The form's own address line (`bolday.in/tools/<slug>`) is not printed as a separate line: the attribution line carries it, and `attribution: false` removes it. A name cannot contain `{` or `}`. `tools/doc-text.mjs`, which writes each template's plain-text copy, has no pages: it prints no line for a `page` mark and `Sheet no. ________` for `sheet`, and prints the usage sentence and the mark before the tagline and the form line.

## API

| Function | Returns |
|---|---|
| `parseYaml(text)` | the value of a strict YAML subset; throws `YamlError` with a line number |
| `parseMeta(text)` / `checkMeta(meta)` | a checked, frozen meta; throws `MetaError` listing every problem |
| `parseBody(text)` | the body as a tree; throws `BodyError` with a line number |
| `validate(meta, values)` | `[{key, rule, message}]`, `[]` when valid |
| `render(template, values, opts)` | the document model; `opts`: `lang` (`'en'`), `attribution` (`true`), `now` (a `Date`; without it, dates print as blanks) |
| `footer(meta, opts)` | the footer model on its own (form line, code line, usage sentence, page mark, attribution) |
| `istDate(date)`, `addDaysIst(date, n)`, `formatDateEnIn(value)` | calendar dates in India, for example `'3 December 2026'` |
| `t(lang, key, vars)` | a message from the built-in dictionary; throws on a missing key |
| `consentNotice.derive(values, {now})` | the consent notice values plus its computed lines |
| `defaultValues(meta)` | each field's initial value |
| `VERSION` | this package's version |

Values are a flat object keyed by field key. A list field holds an array of row objects keyed by the row's field keys.

## Template format

`meta.yaml` names the form ID (`BOLDAY-<CODE>-V<version>`), its status (`draft`, `counsel-reviewed` or `community`), its legal regime, its languages and its fields. Two optional keys shape the printed page mark (see Footer model): `footerName`, a shorter or fuller name for the footer than `name`, and `footerMark`, `page` (default) or `sheet`. The body is Markdown with slots (`{{business.name}}`), repeats (`{{#each documents}}`), conditions (`{{#if aadhaar}}`), signature blocks (`::: signatures`) and page breaks (`::: page`). Raw HTML is not part of the format.

## Licence

Code: MIT. The template texts in the repository's `templates/` folder are licensed separately under CC BY 4.0. The Bolday name and wordmark are not licensed; see the repository's trademark policy.
