// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Where pdf.js is, for the tests and tools that read or draw a PDF in a browser. It is the pinned pdfjs-dist of
// tools/ci/package-lock.json, installed with the other CI tools (npm ci), never a dependency of a package.

import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Looks in BOLDAY_PDFJS_DIR, then the folders of NODE_PATH, then tools/ci/node_modules, then npm's global folder. */
export function pdfjsInfo() {
  const dirs = [];
  if (process.env.BOLDAY_PDFJS_DIR) dirs.push(process.env.BOLDAY_PDFJS_DIR);
  for (const p of (process.env.NODE_PATH ?? '').split(':').filter(Boolean)) dirs.push(join(p, 'pdfjs-dist'));
  dirs.push(join(ROOT, 'tools', 'ci', 'node_modules', 'pdfjs-dist'));
  try { dirs.push(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'pdfjs-dist')); } catch { /* no npm */ }
  for (const dir of dirs) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg) && existsSync(join(dir, 'build', 'pdf.min.mjs'))) {
      return { dir, version: JSON.parse(readFileSync(pkg, 'utf8')).version };
    }
  }
  throw new Error('pdf.js (pdfjs-dist) was not found. Install it from tools/ci (npm ci) and put its node_modules on NODE_PATH, or set BOLDAY_PDFJS_DIR.');
}
