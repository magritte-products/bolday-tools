// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as core from '../src/index.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const pkg = JSON.parse(readFileSync(ROOT + 'package.json', 'utf8'));

test('package.json', () => {
  assert.equal(pkg.name, '@bolday/tools-core');
  assert.equal(pkg.version, '0.1.0');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.dependencies, undefined, 'no runtime dependencies');
  assert.equal(pkg.peerDependencies, undefined);
  assert.ok(pkg.files.includes('src/'));
  assert.equal(core.VERSION, pkg.version);
});

test('every export target exists and loads', async () => {
  for (const [sub, target] of Object.entries(pkg.exports)) {
    if (target.endsWith('.json')) continue;
    const mod = await import(new URL(`../${target}`, import.meta.url));
    assert.ok(Object.keys(mod).length > 0, sub);
  }
});

test('the documented API surface is exported', () => {
  for (const name of ['parseYaml', 'parseMeta', 'checkMeta', 'parseBody', 'validate', 'render', 'footer', 'istDate', 'addDaysIst', 'formatDateEnIn', 't', 'consentNotice', 'VERSION']) {
    assert.ok(name in core, name);
  }
  assert.equal(typeof core.consentNotice.derive, 'function');
});

test('source: SPDX headers; no network, storage, eval, DOM or clock', () => {
  const dir = ROOT + 'src/';
  const files = readdirSync(dir).filter(f => f.endsWith('.js'));
  assert.ok(files.length >= 10, 'checked zero files');
  const banned = /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|document\.|window\.|globalThis|navigator|eval|Function\(|Date\.now|import\(|require\()|new Date\(\)|https?:\/\/(?!bolday\.in\/tools\/)/;
  for (const f of files) {
    const src = readFileSync(dir + f, 'utf8');
    const spdx = 'SPDX-' + 'License-Identifier';
    assert.ok(src.startsWith(`// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited\n// ${spdx}: MIT\n`), f);
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const hit = banned.exec(code);
    assert.equal(hit, null, `${f}: ${hit?.[0]}`);
  }
});
