<!--
SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
SPDX-License-Identifier: MIT
-->

# Reporting a vulnerability

Please report vulnerabilities privately, through GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. Don't open a public issue for a vulnerability.

Include the affected package and version, what an attacker could do, and the steps to reproduce it. We will acknowledge your report, keep you informed while we work on a fix, and credit you in the release notes if you wish.

## Scope

- `@bolday/tools-core` and `@bolday/tools-elements`, the latest minor release.
- In particular: any way the elements could make a network request, write to browser storage, run injected script, or carry a visitor's values into an event, a template link or the host page.

Questions about what a template says belong in an ordinary issue, not a vulnerability report.
