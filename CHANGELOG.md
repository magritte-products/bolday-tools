<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# Changelog

All notable changes to this repository are recorded here. Versions follow [Semantic Versioning](https://semver.org/). Any change to the wording of a template is at least a minor release and is listed under **legal-text**, with the form IDs before and after.

## Unreleased

- Every printed page of a form starts with its form ID and state (`Form BOLDAY-T03-V1 (draft, under legal review)`), not only the last page. The print copy sits in a table whose header holds the line, which a browser repeats on every page it spans and which takes its own room. `footer()` returns it as `pageLine`; `<bolday-consent-notice-builder>` carries it in `data-page-line`; `pageLine()` is exported by `@bolday/tools-core`. The form line at the end of the form is unchanged. The page's top margin is shortened by the height of the line, so a form runs over the same pages as without it.

### Added

- `@bolday/tools-core`: template parsing, field validation, rendering to a document model, dates and strings.
- `@bolday/tools-elements`: `<bolday-consent-notice-builder>` and `<bolday-watermark>`.
- Repository checks: phrase check, internal-reference check, licence lint, secret scan, commit sign-off check.

### legal-text

- `BOLDAY-CNB-V4`: Purpose Notice and Consent Form, first public version. Status `draft`.
- `BOLDAY-T01-V1` to `BOLDAY-TD3-V1`: 22 print templates, first public versions. Status `draft`. Three of them (`BOLDAY-T03-V2`, `BOLDAY-T07-V2`, `BOLDAY-TA-V2`) are at version 2 because their printed text no longer points a reader at a form that is not in the public set: the reference was dropped from the label ("Purpose notice ref."), from the tick-box line ("my data (fill in the details below).") and from the check line ("the purpose notice before handing over documents"). The converter does this for any such pointer and stops on any other mention.
- Print template footer, in the bolday.in words: the usage sentence is `General template, not legal advice. Check it suits your business before use.`; a code line names the form beside its ID (`BOLDAY-T02P-V1 · Counter Poster`); the form line is the ID and the state alone (`Form BOLDAY-T02P-V1 (draft, under legal review)`), so "not legal advice" prints once; the page mark is `Page n of N` or `Sheet no. ________` alone. The form's address line is not printed on its own: the attribution line carries it. The builder's notice footer is unchanged. The page mark is an `@page` margin box: Chromium prints it, Firefox and Safari print without it (the rest of the footer prints everywhere).
