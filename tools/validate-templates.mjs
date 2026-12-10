#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

// Checks every template: parses templates/*/meta.yaml and each body.<lang>.md, then renders
// each language with empty values. Every field of meta.yaml (and every row field of a list) must be used by the
// body: a slot, a tick box, an {{#each}} or an {{#if}}; a field nothing prints would accept a value and drop it.
// Fails on any error, and when it checked no template.
//
// Usage: node tools/validate-templates.mjs [templates-dir]   (default: ./templates next to tools/)
//        node tools/validate-templates.mjs --fixture         the planted failure (a field no slot uses): must fail

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMeta, parseBody, render, consentNotice } from '../packages/core/src/index.js';

const DERIVE_INPUTS = { 'consent-notice': consentNotice.inputs };

const arg = process.argv[2];
const root = arg === '--fixture'
  ? fileURLToPath(new URL('./fixtures/validate-templates/templates/', import.meta.url))
  : resolve(arg ?? fileURLToPath(new URL('../templates/', import.meta.url)));

/** Every key a parsed body uses: slots, tick boxes, each lists and if flags. */
export function usedKeys(body) {
  const used = new Set();
  const runs = (rs) => { for (const r of rs ?? []) { if (r.slot !== undefined) used.add(r.slot); if (r.tickSlot !== undefined) used.add(r.tickSlot); } };
  const rows = (items) => {
    for (const it of items ?? []) {
      if (it.type === 'row') it.cells.forEach(runs);
      else if (it.type === 'item') { if (it.bind) used.add(it.bind.slot); runs(it.runs); }
      else if (it.type === 'each') { used.add(it.list); rows(it.items); }
      else if (it.type === 'if') { used.add(it.flag); rows(it.items); }
    }
  };
  const blocks = (bs) => {
    for (const b of bs ?? []) {
      if (b.type === 'heading' || b.type === 'paragraph') runs(b.runs);
      else if (b.type === 'table') { b.head.forEach(runs); rows(b.rows); }
      else if (b.type === 'list') rows(b.items);
      else if (b.type === 'signatures') b.items.forEach((i) => runs(i.name));
      else if (b.type === 'each') { used.add(b.list); blocks(b.blocks); }
      else if (b.type === 'if') { used.add(b.flag); blocks(b.blocks); }
    }
  };
  blocks(body.blocks);
  return used;
}
const errors = [];
let checked = 0;

if (!existsSync(root) || !statSync(root).isDirectory()) {
  console.error(`validate-templates: ${root} is not a directory`);
  process.exit(1);
}

for (const dir of readdirSync(root).sort()) {
  const path = join(root, dir);
  if (!statSync(path).isDirectory()) continue;
  const where = `templates/${dir}`;
  try {
    const metaPath = join(path, 'meta.yaml');
    if (!existsSync(metaPath)) throw new Error('meta.yaml is missing');
    let meta;
    try { meta = parseMeta(readFileSync(metaPath, 'utf8')); } catch (e) { throw new Error(`meta.yaml: ${e.message}`); }
    if (!dir.startsWith(`${meta.code}-`)) throw new Error(`folder name must start with the code "${meta.code}-"`);

    const bodyFiles = readdirSync(path).filter(f => /^body\..+\.md$/.test(f));
    const bodyLangs = bodyFiles.map(f => f.slice(5, -3));
    for (const lang of bodyLangs) if (!meta.languages.includes(lang)) throw new Error(`body.${lang}.md has no entry in languages`);

    const body = {};
    for (const lang of meta.languages) {
      const file = `body.${lang}.md`;
      if (!bodyFiles.includes(file)) throw new Error(`${file} is missing (languages lists ${lang})`);
      try { body[lang] = parseBody(readFileSync(join(path, file), 'utf8')); } catch (e) { throw new Error(`${file}: ${e.message}`); }
    }

    for (const lang of meta.languages) {
      const used = usedKeys(body[lang]);
      for (const k of (meta.derive ? DERIVE_INPUTS[meta.derive] ?? [] : [])) used.add(k);
      const unused = [];
      for (const f of meta.fields) {
        if (!used.has(f.key)) unused.push(f.key);
        for (const rf of f.fields ?? []) if (!used.has(rf.key)) unused.push(`${f.key}.${rf.key}`);
      }
      if (unused.length) throw new Error(`body.${lang}.md never uses field(s) ${unused.join(', ')} (no slot, tick box, each or if)`);
    }

    for (const lang of meta.languages) {
      let model;
      try { model = render({ meta, body }, {}, { lang }); } catch (e) { throw new Error(`render ${lang}: ${e.message}`); }
      if (!model.footer || typeof model.footer.formLine !== 'string' || !model.footer.formLine.includes(meta.id)) {
        throw new Error(`render ${lang}: no form line`);
      }
    }
    checked++;
    console.log(`ok   ${where} ${meta.id} (${meta.status}; ${meta.languages.join(', ')})`);
  } catch (e) {
    errors.push(`${where}: ${e.message}`);
    console.error(`FAIL ${where}: ${e.message}`);
  }
}

if (errors.length) {
  console.error(`validate-templates: ${errors.length} template(s) failed, ${checked} passed`);
  process.exit(1);
}
if (checked === 0) {
  console.error(`validate-templates: checked zero templates in ${root}; that is a failure, not a pass`);
  process.exit(1);
}
console.log(`validate-templates: ${checked} template(s) checked, all passed`);
