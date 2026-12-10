#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
# SPDX-License-Identifier: MIT
#
# Runs `reuse lint`: every file must state its copyright and licence (SPDX header or REUSE.toml).
#
#   tools/check-reuse.sh              lint the repository
#   tools/check-reuse.sh <dir>        lint another tree
#   tools/check-reuse.sh --fixture    build a small tree with one unlicensed file in a temp dir and lint it
#                                     (must fail)
#
# Fails when reuse lint fails, when reuse is not installed, or when zero files were checked.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
tmp=""
cleanup() { if [ -n "$tmp" ]; then rm -rf "$tmp"; fi; }
trap cleanup EXIT

if [ "${1:-}" = "--fixture" ]; then
  tmp="$(mktemp -d)"
  mkdir -p "$tmp/LICENSES" "$tmp/src"
  cp "$root/LICENSES/MIT.txt" "$tmp/LICENSES/MIT.txt"
  printf '%s\n' \
    '// SPDX-FileCopyrigh''tText: 2026 Magritte Technologies Private Limited' \
    '// SPDX-License-Identif''ier: MIT' \
    'export const licensed = true;' > "$tmp/src/licensed.js"
  printf '%s\n' '// Planted failure: this file states no copyright and no licence.' \
    'export const unlicensed = true;' > "$tmp/src/unlicensed.js"
  root="$tmp"
elif [ -n "${1:-}" ]; then
  root="$(cd "$1" && pwd)"
fi

if ! command -v reuse >/dev/null 2>&1; then
  echo "check-reuse: reuse is not installed (install it from tools/ci/requirements-reuse.txt with pip install --require-hashes --no-deps -r); not run, so this is a failure" >&2
  exit 1
fi

set +e
out="$(reuse --root "$root" lint 2>&1)"
status=$?
set -e
printf '%s\n' "$out"

total="$(printf '%s\n' "$out" | sed -n 's/^\* Files with license information: [0-9]* \/ \([0-9]*\)$/\1/p' | head -n1)"
if [ -z "$total" ] || [ "$total" -eq 0 ]; then
  echo "check-reuse: zero files checked under $root; that is a failure" >&2
  exit 1
fi
if [ "$status" -ne 0 ]; then
  echo "check-reuse: FAIL, reuse lint exited $status ($total files)" >&2
  exit 1
fi
echo "check-reuse: ok, $total files"
