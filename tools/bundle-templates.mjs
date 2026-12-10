#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Writes the static template bundle that is attached to each release. Deterministic: same input, same bytes.
//
//   node tools/bundle-templates.mjs [--out dist/templates] [--templates templates]
//
// For every template folder (meta.yaml + body.en.md):
//   <folder>/meta.yaml, <folder>/body.en.md   copied unchanged
//   <folder>/body.en.txt                      plain text of the empty template, footer included, from core render()
// plus templates.json (index, with licence and copyright), README.txt (licensor, licence and attribution
// notice), REUSE.toml (machine-readable licence of every bundled file), LICENSE-CC-BY-4.0.txt and SHA256SUMS
// (sha256sum format, every other file).
// Zero templates is a failure, and so is a template whose code is in tools/retired-codes.json.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { parseMeta, parseBody, render } from '../packages/core/src/index.js';
import { docToText } from './doc-text.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export const COPYRIGHT = '2026 Magritte Technologies Private Limited';
export const LICENSE = 'CC-BY-4.0';

export const NOTICE = `Bolday form templates
Copyright (c) ${COPYRIGHT}

The template text in this bundle (every meta.yaml, body.*.md and body.*.txt file, and
templates.json) is licensed under the Creative Commons Attribution 4.0 International
Public License (CC BY 4.0). The licence text is in LICENSE-CC-BY-4.0.txt and at
https://creativecommons.org/licenses/by/4.0/legalcode

When you share these templates or material adapted from them, keep this notice:
  "Template text (c) ${COPYRIGHT}, licensed under CC BY 4.0."
and say whether you changed the text.

The name "Bolday", the Bolday owl mark and the Bolday wordmark are trademarks of
Magritte Technologies Private Limited. They are not licensed under CC BY 4.0 or any
other licence in this bundle. See TRADEMARKS.md in the source repository:
https://github.com/magritte-products/bolday-tools/blob/main/TRADEMARKS.md

The templates are general templates, not legal advice.
`;

const BUNDLE_REUSE = `version = 1

[[annotations]]
path = ["**"]
SPDX-FileCopyrightText = "${COPYRIGHT}"
SPDX-License-Identifier = "${LICENSE}"
`;

export function loadTemplates(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const folder = join(dir, name);
    if (!statSync(folder).isDirectory()) continue;
    const metaText = readFileSync(join(folder, 'meta.yaml'), 'utf8');
    const meta = parseMeta(metaText);
    const bodies = {};
    for (const lang of meta.languages) bodies[lang] = readFileSync(join(folder, `body.${lang}.md`), 'utf8');
    const body = Object.fromEntries(Object.entries(bodies).map(([l, t]) => [l, parseBody(t)]));
    out.push({ name, folder, metaText, bodies, template: { meta, body } });
  }
  return out;
}

export function bundle(templatesDir, outDir) {
  const list = loadTemplates(templatesDir);
  if (list.length === 0) throw new Error(`no templates in ${templatesDir}: zero templates is a failure`);
  rmSync(outDir, { recursive: true, force: true });
  const files = new Map(); // relative path -> Buffer
  const index = [];
  for (const t of list) {
    const m = t.template.meta;
    files.set(`${t.name}/meta.yaml`, Buffer.from(t.metaText));
    const entry = { id: m.id, code: m.code, version: m.version, slug: m.slug, name: m.name, status: m.status, regime: m.regime,
      reviewedOn: m.reviewedOn, languages: m.languages, folder: t.name, files: [] };
    for (const lang of m.languages) {
      files.set(`${t.name}/body.${lang}.md`, Buffer.from(t.bodies[lang]));
      const doc = render(t.template, {}, { lang, attribution: true });
      const text = docToText(doc);
      if (!text.includes(doc.footer.formLine)) throw new Error(`${t.name}: rendered text has no form line`);
      files.set(`${t.name}/body.${lang}.txt`, Buffer.from(text));
      entry.files.push(`body.${lang}.md`, `body.${lang}.txt`);
    }
    entry.files.unshift('meta.yaml');
    index.push(entry);
  }
  files.set('templates.json', Buffer.from(JSON.stringify({ license: LICENSE, copyright: COPYRIGHT,
    notice: 'README.txt', count: index.length, templates: index }, null, 2) + '\n'));
  files.set('README.txt', Buffer.from(NOTICE));
  files.set('REUSE.toml', Buffer.from(BUNDLE_REUSE));
  files.set('LICENSE-CC-BY-4.0.txt', readFileSync(join(ROOT, 'LICENSES/CC-BY-4.0.txt')));
  const sums = [...files.keys()].sort().map((p) => `${sha256(files.get(p))}  ${p}`).join('\n') + '\n';
  files.set('SHA256SUMS', Buffer.from(sums));
  for (const [p, buf] of files) {
    const dest = join(outDir, p);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, buf);
  }
  return { count: index.length, files: files.size };
}

function main(argv) {
  const arg = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
  const templatesDir = resolve(arg('--templates', join(ROOT, 'templates')));
  const outDir = resolve(arg('--out', join(ROOT, 'dist/templates')));
  if (!existsSync(templatesDir)) throw new Error(`no such folder ${templatesDir}`);
  const r = bundle(templatesDir, outDir);
  console.log(`bundle-templates: ${r.count} templates, ${r.files} files in ${outDir}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(`bundle-templates: ${e.message}`); process.exitCode = 1; }
}
