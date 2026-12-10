#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
# SPDX-License-Identifier: MIT
#
# CI only: installs the pinned Node release from nodejs.org, verified against a pinned SHA-256, and puts it first
# on the job's PATH. No third-party action is used. Needs NODE_VERSION and NODE_SHA256 (of
# node-v$NODE_VERSION-linux-x64.tar.xz); the pinned hash must also be the one nodejs.org's SHASUMS256.txt lists.
# Fails if either is missing or anything does not match, and if the installed Node is older than 22 (the
# packages' engines field).
set -euo pipefail
: "${NODE_VERSION:?NODE_VERSION is not set}"
: "${NODE_SHA256:?NODE_SHA256 is not set}"
tmp="${RUNNER_TEMP:-$(mktemp -d)}"
name="node-v${NODE_VERSION}-linux-x64"
base="https://nodejs.org/dist/v${NODE_VERSION}"
curl -fsSL -o "$tmp/$name.tar.xz" "$base/$name.tar.xz"
curl -fsSL -o "$tmp/SHASUMS256.txt" "$base/SHASUMS256.txt"
listed="$(awk -v f="$name.tar.xz" '$2 == f { print $1 }' "$tmp/SHASUMS256.txt")"
if [ "$listed" != "$NODE_SHA256" ]; then
  echo "::error::NODE_SHA256 does not match nodejs.org's SHASUMS256.txt for $name.tar.xz"; exit 1
fi
echo "${NODE_SHA256}  $tmp/$name.tar.xz" | sha256sum -c -
mkdir -p "$tmp/node"
tar -xJf "$tmp/$name.tar.xz" -C "$tmp/node" --strip-components=1
export PATH="$tmp/node/bin:$PATH"
if [ -n "${GITHUB_PATH:-}" ]; then echo "$tmp/node/bin" >> "$GITHUB_PATH"; fi
major="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$major" -lt 22 ]; then echo "::error::Node $major is too old; 22 or later is required (engines)"; exit 1; fi
node --version
npm --version
