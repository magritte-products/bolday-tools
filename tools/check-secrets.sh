#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
# SPDX-License-Identifier: MIT
#
# Runs gitleaks over the working tree (every file, committed or not, except .git and node_modules).
#
#   tools/check-secrets.sh              scan the repository
#   tools/check-secrets.sh <dir>        scan another tree
#   tools/check-secrets.sh --fixture    plant a fake cloud access key and a fake private key in a temp dir and
#                                       scan it (must fail)
#
# Fails when gitleaks reports a finding, when gitleaks is not installed, or when zero files were scanned.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
tmp=""
cleanup() { if [ -n "$tmp" ]; then rm -rf "$tmp"; fi; }
trap cleanup EXIT

if [ "${1:-}" = "--fixture" ]; then
  tmp="$(mktemp -d)"
  # The planted values are assembled here so that this script itself holds no secret-shaped string.
  key_id="AK""IA""Q7RZ4M2XK9PLW3TB"
  key_secret="$(head -c 30 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)"
  begin="-----BEGIN RSA PRI""VATE KEY-----"
  end="-----END RSA PRI""VATE KEY-----"
  {
    echo "aws_access_key_id = $key_id"
    echo "aws_secret_access_key = $key_secret"
  } > "$tmp/credentials.ini"
  {
    echo "$begin"
    head -c 600 /dev/urandom | base64 -w 64
    echo "$end"
  } > "$tmp/deploy_key.pem"
  root="$tmp"
elif [ -n "${1:-}" ]; then
  root="$(cd "$1" && pwd)"
fi

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "check-secrets: gitleaks is not installed; not run, so this is a failure" >&2
  exit 1
fi

count="$(find "$root" \( -name .git -o -name node_modules \) -prune -o -type f -print | wc -l | tr -d ' ')"
if [ "$count" -eq 0 ]; then
  echo "check-secrets: zero files under $root; that is a failure" >&2
  exit 1
fi

# gitleaks dir scans every file under the directory; .git and node_modules are skipped by scanning a list of
# top-level entries instead of the root itself.
config_args=()
if [ -f "$here/../.gitleaks.toml" ]; then config_args=(--config "$here/../.gitleaks.toml"); fi
status=0
for entry in "$root"/* "$root"/.[!.]*; do
  [ -e "$entry" ] || continue
  case "$(basename "$entry")" in .git|node_modules) continue ;; esac
  if ! gitleaks dir "$entry" "${config_args[@]}" --no-banner --redact --verbose --exit-code 1 --log-level warn; then
    status=1
  fi
done

if [ "$status" -ne 0 ]; then
  echo "check-secrets: FAIL, gitleaks reported findings under $root ($count files)" >&2
  exit 1
fi
echo "check-secrets: ok, $count files scanned"
