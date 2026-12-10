<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# Contributing

Thank you for helping. Please read this before opening a pull request.

## Sign your commits (DCO)

Every commit must carry a `Signed-off-by:` line with your name and email, certifying the [Developer Certificate of Origin 1.1](https://developercertificate.org/):

```sh
git commit -s -m "Fix the watermark's handling of rotated images"
```

The sign-off certifies that you wrote the change or otherwise have the right to submit it under the licence of the files it touches. A check on every pull request refuses commits without one. Merge commits that git generates are exempt; every other commit in the range is checked. We don't ask for a contributor licence agreement: what you contribute is licensed under the same licence as the file you change (MIT for code, CC BY 4.0 for template text).

## What we accept

| Area | Pull requests from outside contributors | How to help instead |
|---|---|---|
| Code (`packages/`, `tools/`, `tests/`, `examples/`) | Welcome | Open an issue first for anything larger than a bug fix |
| English template text (`templates/**/body.en.md`, `meta.yaml`) | **Not accepted** | Open an issue describing the problem. Maintainers change template text after legal review, and each change raises the form's version |
| Translations (`templates/**/body.<lang>.md`) | Welcome | A translation ships with `status: community`, and every printed copy says "community translation, not reviewed" until a reviewer signs it off |

## Rules every change must meet

- **No network, no storage.** The packages make no network requests and write nothing to browser storage. No `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, cookies, `localStorage`, `sessionStorage` or IndexedDB.
- **Strict host pages.** No `eval` or `new Function`, no inline `style=` attributes, no injected `<script>`, no external fonts.
- **Zero runtime dependencies.**
- **Plain wording.** Describe what the tools do, positively and precisely. Make no claim about legal status or readiness. `npm run check` runs a phrase check over the documentation, `package.json` and the elements' strings.
- **Licence headers.** Every new source file starts with an SPDX header, or is covered by `REUSE.toml`.

Run `npm test` and `npm run check` before you push.

## CI tooling

The CI and release workflows use no third-party actions, and every tool they install is pinned:

- **Node** is a tarball from nodejs.org checked against a pinned SHA-256 (`tools/install-node.sh`).
- **reuse** is installed from `tools/ci/requirements-reuse.txt`: the version and every dependency, each with the SHA-256 of every published file, installed with `pip install --require-hashes --no-deps`. To update, generate a new file with `pip-compile --generate-hashes --strip-extras --no-header --no-annotate` in a CPython 3.12 environment from a one-line input (`reuse==<version>`), keep the header comment, and review the diff.
- **Playwright, pdf.js and npm** (the release workflow's publisher; pdf.js is what the tests use to read the text of a printed PDF) are installed with `npm ci` (with `--omit=optional`, so pdf.js's optional native canvas is not installed) from `tools/ci/package.json` and `tools/ci/package-lock.json`, copied to a directory outside the checkout (the licence check scans the whole tree, so the installed packages must not sit in it). The lockfile records an integrity hash for each package. To update, change the version in `tools/ci/package.json`, run `npm install --package-lock-only --ignore-scripts` in `tools/ci`, and keep the Playwright version equal to the one the tests were run with. The tests find the locked Playwright through `NODE_PATH=<that directory>/node_modules`.
- **gitleaks** is a release tarball checked against a pinned SHA-256 in the workflow files.

`tools/check-ci-pins.mjs` fails when a requirement has lost its hash, a locked package its checksum or registry address, or a workflow installs without `--require-hashes` or `npm ci --ignore-scripts` (it also refuses global installs and `npx`). It runs in `npm run check` with a planted fixture and an empty tree.

The public set of templates is the bolday.in site's live set. At each resync with the site, run the register with `BOLDAY_SITE` set to a checkout of the site source (`BOLDAY_SITE=/path/to/site node tests/run.mjs --only=BT-20`): it checks that every live form has a template and nothing else does, and that a form the site retired is named only inside the site's own printed words (templates and their run lists), never in code, docs, tests, checks or pins. The codes are read from the site, never stored here. CI cannot read the site source, so there BT-20 is reported as n/a.

`tools/ci` is not part of either published package. Dependabot proposes updates to `tools/ci` (npm and pip) weekly.

## Code of conduct

Everyone taking part follows our [Code of Conduct](CODE_OF_CONDUCT.md).
