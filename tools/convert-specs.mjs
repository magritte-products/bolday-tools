#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Dev-only, one-off: converts the print forms' block specs into template source.
//
//   node tools/convert-specs.mjs [--site <path to a checkout of the bolday.in site source>] [--out <repository root to write into>]
//
// Reads <site>/src/forms/specs/<code>/v1.json (the printed pages, fields) and <site>/src/forms/forms.mjs (each form's
// slug and name). Writes, for every form:
//   templates/<code>-<slug>/meta.yaml   the metadata, in the strict YAML subset (no comments)
//   templates/<code>-<slug>/body.en.md  the printed text, in the template Markdown dialect
//   tools/spec-runs/<code>.json          { runs: the ordered fixed text runs, as the body prints them; leaves: every
//                                        printed string of the spec found by tools/spec-leaves.mjs, a walker that does
//                                        not share this converter's logic; marks: the body's slots, tick boxes and
//                                        write-on blanks, in order }. Conversion fails if a leaf is not among the runs.
//
// Forms the site lists in RETIRED are skipped (not converted, not published). Their codes are read from the site at run
// time and written nowhere in this repository. The converter stops if forms.mjs has no RETIRED export.
//
// The spec's pages already hold the final printed text (its listed edits are applied in the spec itself), so the
// converter prints them as they stand. Fixed text is never reworded: a printed ID names the same words here and on the site.
// Two normalisations, both applied the same way to
// the body and to the run list: a run of four or more underscores (a write-on blank in the printed form) becomes the
// blank marker, and whitespace is collapsed.
//
// The engine's own additions to the printed page are not spec text and are not recorded as runs: the footer (composed
// by the core package), the numbers it draws for steps and clauses, the "Example" tag on example rows.
//
// Not published: tools/ is never part of a package.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { specLeaves, missingLeaves } from './spec-leaves.mjs';
import { bodyMarks } from './check-template-completeness.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BLANK = '…………';

const args = process.argv.slice(2);
const siteArg = args.indexOf('--site');
const SITE = resolve(siteArg >= 0 ? args[siteArg + 1] : join(ROOT, '..', 'bolday-site'));
const outArg = args.indexOf('--out');
const OUT = outArg >= 0 ? resolve(args[outArg + 1]) : ROOT; // where templates/ and tools/ are written (the tests use a scratch folder)

const SPECS = join(SITE, 'src', 'forms', 'specs');
if (!existsSync(SPECS)) {
  console.error(`convert-specs: no specs at ${SPECS} (pass --site <path>)`);
  process.exit(2);
}
const sitePins = await import(pathToFileURL(join(SITE, 'src', 'forms', 'forms.mjs')).href);
const { FORMS, RETIRED } = sitePins;
// Retired forms are not part of the public set. Without the site's list the converter cannot tell which specs to skip,
// so it stops rather than write them.
if (!RETIRED || typeof RETIRED !== 'object' || Array.isArray(RETIRED)) {
  console.error('convert-specs: forms.mjs has no RETIRED export (an object keyed by retired code); refusing to convert');
  process.exit(2);
}
const RETIRED_CODES = Object.keys(RETIRED).sort();

/** Fixed text as printed: blanks of underscores become the marker, whitespace collapsed. */
function norm(text) {
  return String(text).replace(/_{4,}/g, BLANK).replace(/\s+/g, ' ');
}

/** Characters the dialect would read as syntax inside fixed text. None occur today; refuse rather than escape. */
function guard(text, where) {
  if (/[<*`\\]|\{\{|\}\}/.test(text)) throw new Error(`${where}: fixed text holds dialect syntax: ${JSON.stringify(text)}`);
}

class Converter {
  constructor(spec) {
    this.spec = spec;
    this.code = spec.code;
    this.runs = [];      // the spec's fixed text runs, in body order
    this.out = [];       // Markdown blocks (each a string; joined by blank lines)
    this.titled = false; // the first header gives the document title
  }

  /** Records a fixed text run and returns it as printed. */
  text(raw, ctx = 'text') {
    const t = norm(raw);
    guard(t, `${this.code} ${ctx}`);
    if (ctx === 'cell' && t.includes('|')) throw new Error(`${this.code}: '|' in a table cell: ${t}`);
    const r = t.trim();
    if (r) this.runs.push(r);
    return t;
  }

  /** Inline runs -> pieces [{style, text}] where style is '' | 'b' | 'i'; slots and marks are plain pieces. */
  pieces(runs, ctx) {
    const ps = [];
    for (const run of runs) {
      if (typeof run === 'string') ps.push({ style: '', text: this.text(run, ctx) });
      else if ('b' in run) ps.push({ style: 'b', text: this.text(run.b, ctx) });
      else if ('i' in run) ps.push({ style: 'i', text: this.text(run.i, ctx) });
      else if ('r' in run) ps.push({ style: '', text: this.text(run.r, ctx) });
      else if ('cite' in run) ps.push({ style: '', text: ' ' + this.text(run.cite, ctx).trim() });
      else if ('blank' in run) ps.push({ style: '', text: ' ' + (run.blank.field ? `{{${run.blank.field}}}` : BLANK) + ' ', slot: true });
      else if ('glyph' in run) ps.push({ style: '', text: run.glyph === 'check' ? '✓' : '☐' });
      else if ('br' in run) ps.push({ br: true });
      else if ('ticks' in run) ps.push({ ticks: run.ticks.items.map((it) => ({ text: this.text(it.text, ctx).trim(), box: this.box(run.ticks, it) })) });
      else throw new Error(`${this.code}: unknown run ${JSON.stringify(run)}`);
    }
    return ps;
  }

  /** The tick box of one item: bound to its own tick field, to an option of the group's choice field, or plain. */
  box(group, item) {
    if (item.field) return `[{{${item.field}}}]`;
    if (group?.field && item.value !== undefined) {
      const f = this.spec.fields[group.field];
      if (f?.kind !== 'choice' || !f.options.some((o) => o.value === item.value)) {
        throw new Error(`${this.code}: tick box value ${JSON.stringify(item.value)} is not an option of choice field ${group.field}`);
      }
      return `[{{${group.field}=${item.value}}}]`;
    }
    return null;
  }

  /** Pieces (no br/ticks) -> one line of Markdown. */
  static join(ps) {
    const merged = [];
    for (const p of ps) {
      const last = merged[merged.length - 1];
      if (last && last.style === p.style && p.style) last.text += p.text;
      else merged.push({ ...p });
    }
    let s = '';
    for (const p of merged) {
      if (!p.style) { s += p.text; continue; }
      const m = /^(\s*)(.*?)(\s*)$/s.exec(p.text);
      if (!m[2]) { s += p.text; continue; }
      const mark = p.style === 'b' ? '**' : '*';
      s += `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
    }
    return s.replace(/\s+/g, ' ').trim();
  }

  /** Runs inside one line (a table cell, a label): br is a space, inline ticks are boxes. */
  inline(runs, ctx) {
    const ps = [];
    for (const p of this.pieces(runs, ctx)) {
      if (p.br) ps.push({ style: '', text: ' ' });
      else if (p.ticks) for (const t of p.ticks) ps.push({ style: '', text: ` ${t.box ?? '☐'} ${t.text} ` });
      else ps.push(p);
    }
    return Converter.join(ps);
  }

  /** Runs as paragraph text: a br ends the paragraph; an inline tick row stays in the line, as printed. */
  para(runs, { prefix = '', bold = false } = {}) {
    const blocks = [];
    let cur = [];
    let first = true;
    const flush = () => {
      let line = Converter.join(cur);
      if (bold && line && !line.includes('*') && !line.includes('{{')) line = `**${line}**`;
      if (first && prefix) line = line ? `${prefix} ${line}` : prefix;
      if (line) { checkLineStart(line, this.code); blocks.push(line); first = false; }
      cur = [];
    };
    for (const p of this.pieces(runs, 'text')) {
      if (p.br) flush();
      else if (p.ticks) for (const t of p.ticks) cur.push({ style: '', text: ` ${t.box ?? '☐'} ${t.text} ` });
      else cur.push(p);
    }
    flush();
    if (first && prefix) blocks.push(prefix);
    return blocks;
  }

  emit(...blocks) {
    for (const b of blocks.flat()) {
      if (!b) continue;
      if (b === '---' && this.out[this.out.length - 1] === '---') continue; // one rule between two ruled blocks
      this.out.push(b);
    }
  }

  /** A labelled line: label (+ hint) then the field's slot, a tick list, or the write-on marker. */
  labelled(item) {
    let label = '';
    if (item.label !== undefined) {
      if (typeof item.label === 'string') {
        label = `**${this.text(item.label, 'text').trim()}**`;
      } else {
        // One piece per run. A label's plain strings print in label weight; an {r} tail stays regular.
        const ps = this.pieces(item.label, 'text');
        label = Converter.join(item.label.map((run, i) => (typeof run === 'string' ? { ...ps[i], style: 'b' } : ps[i])));
      }
      if (item.hint) label += ` ${this.text(item.hint, 'text').trim()}`;
      label = /[:?]\**$/.test(label) ? label : addColon(label);
    }
    if (item.ticks) {
      const list = item.ticks.items.map((it) => `- ${this.box(item.ticks, it) ?? '[ ]'} ${this.text(it.text, 'text').trim()}`).join('\n');
      return [label, list];
    }
    const value = item.field ? `{{${item.field}}}` : BLANK;
    return [label ? `${label} ${value}` : value];
  }

  block(b) {
    switch (b.block) {
      case 'header': {
        // The kicker prints above the title on the form, so it comes first here too (runs are recorded in call order).
        this.emit(this.text(b.kicker, 'text').trim());
        const title = this.text(b.title, 'text').trim();
        if (!this.titled) { this.emit(`# ${title}`); this.titled = true; } else this.emit(`## ${title}`);
        if (b.lede) this.emit(this.text(b.lede, 'text').trim());
        if (b.chips?.length) this.emit(b.chips.map((c) => `- ${this.text(c.text, 'text').trim()}`).join('\n'));
        for (const item of b.aside ?? []) this.emit(this.labelled(item));
        return;
      }
      case 'continuation': {
        this.emit(this.text(b.kicker, 'text').trim());
        if (b.line) this.emit(this.para(b.line));
        return;
      }
      case 'section': {
        const number = b.number ? `${this.text(b.number, 'text').trim()} ` : '';
        this.emit(`## ${number}${this.text(b.heading, 'text').trim()}`);
        if (b.aside) this.emit(this.para(b.aside));
        for (const c of b.blocks) this.block(c);
        return;
      }
      case 'fieldGrid':
        for (const item of b.items) this.emit(this.labelled(item));
        return;
      case 'columns':
        for (const c of b.blocks) this.block(c);
        return;
      case 'panel': {
        if (b.title) {
          let head = `**${this.text(b.title, 'text').trim()}**`;
          if (b.role) head += ` ${this.text(b.role, 'text').trim()}`;
          this.emit(head);
        }
        if (b.subtitle) this.emit(this.para(b.subtitle));
        for (const c of b.blocks) this.block(c);
        return;
      }
      case 'table':
        return this.table(b);
      case 'rowTable':
        for (const row of b.rows) {
          const head = addColon(`**${this.text(row.head, 'text').trim()}**`);
          const value = row.value ? this.inline(row.value, 'text') : '';
          const slot = row.field ? `{{${row.field}}}` : (value ? '' : BLANK);
          this.emit([head, value, slot].filter(Boolean).join(' '));
        }
        return;
      case 'terms':
        for (const row of b.rows) {
          const term = addColon(`**${this.text(row.term, 'text').trim()}**`);
          this.emit(this.para(row.body, { prefix: term }));
        }
        return;
      case 'clauses':
        b.items.forEach((item, i) => {
          const lead = `**${b.start + i}. ${this.text(item.lead, 'text').trim()}**`;
          const body = this.para(item.body, { prefix: lead });
          if (item.cite) body[body.length - 1] += ` ${this.text(item.cite, 'text').trim()}`;
          this.emit(body);
        });
        return;
      case 'tickList':
        // A list bound to a choice field (`field` on the list, `value` on each item) prints one bound box per option.
        this.emit(b.items.map((item) => `- ${this.box(b, item) ?? '[ ]'} ${this.inline(item.text, 'text')}`).join('\n'));
        return;
      case 'paragraph':
        this.emit(this.para(b.runs, { bold: b.weight === 'label' }));
        return;
      case 'signatures': {
        const lines = b.items.map((item) => {
          const role = this.text(item.caption, 'text').trim();
          if (role.includes('|')) throw new Error(`${this.code}: '|' in a signature caption`);
          return `role: ${role} | name: ${item.field ? `{{${item.field}}}` : BLANK}`;
        });
        this.emit(['::: signatures', ...lines, ':::'].join('\n'));
        return;
      }
      case 'callout': {
        this.emit(`**${this.text(b.title, 'text').trim()}**`);
        for (const p of b.paragraphs) this.emit(this.para(p));
        return;
      }
      case 'officeUse': {
        this.emit('---');
        if (b.title) this.emit(`**${this.text(b.title, 'text').trim()}**`);
        if (b.runs) this.emit(this.para(b.runs));
        for (const c of b.blocks ?? []) this.block(c);
        this.emit('---');
        return;
      }
      case 'notes':
        for (const item of b.items) this.emit(this.para(item));
        return;
      case 'legend': {
        if (b.title) this.emit(`**${this.text(b.title, 'text').trim()}**`);
        this.emit(b.items.map((item) => {
          const key = item.key ? `**${this.text(item.key, 'text').trim()}** ` : '';
          return `- ${key}${this.text(item.text, 'text').trim()}`;
        }).join('\n'));
        return;
      }
      case 'cutLine':
        this.emit('---', `✂ ${this.text(b.caption, 'text').trim()}`, '---');
        return;
      case 'steps':
        b.items.forEach((item, i) => {
          let line = `**${i + 1}. ${this.text(item.title, 'text').trim()}**`;
          if (item.body) line += ` ${this.text(item.body, 'text').trim()}`;
          this.emit(line);
        });
        return;
      case 'tally': {
        const label = this.text(b.label, 'text').trim();
        const caption = this.text(b.caption, 'text').trim();
        this.emit(`**${label}** ${BLANK} / ${b.of} ${caption}`);
        return;
      }
      default:
        throw new Error(`${this.code}: unknown block ${b.block}`);
    }
  }

  table(b) {
    const n = b.columns.length;
    const cell = (c) => {
      if (c === null) return BLANK;
      if (Array.isArray(c)) return this.inline(c, 'cell') || BLANK;
      const before = c.runs ? this.inline(c.runs, 'cell') : '';
      return [before, `{{${c.field}}}`].filter(Boolean).join(' ');
    };
    const pad = (cells) => {
      if (cells.length > n) throw new Error(`${this.code}: table row wider than its columns`);
      while (cells.length < n) cells.push(BLANK);
      return cells;
    };
    if (b.head === false) {
      // No head row: each row's first cell is its head. Printed as labelled lines.
      for (const row of b.rows ?? []) {
        const [head, ...rest] = row;
        const label = addColon(head === null ? BLANK : this.inline(head, 'text'));
        this.emit([label, ...rest.map(cell)].join(' '));
      }
      for (let i = 0; i < (b.blankRows ?? 0); i++) this.emit(Array(n).fill(BLANK).join(' '));
      return;
    }
    const lines = [];
    const heads = b.columns.map((col) => (typeof col.head === 'string' ? this.text(col.head, 'cell').trim() : this.inline(col.head, 'cell')));
    lines.push(`| ${heads.join(' | ')} |`.replace(/\|\s+\|/g, '|  |'));
    lines.push(`|${' --- |'.repeat(n)}`);
    const examples = b.examples ?? (b.example ? [b.example] : []);
    for (const ex of examples) {
      const cells = pad(ex.map(cell));
      cells[0] = `**Example:** ${cells[0]}`;
      lines.push(`| ${cells.join(' | ')} |`);
    }
    for (const row of b.rows ?? []) lines.push(`| ${pad(row.map(cell)).join(' | ')} |`);
    for (let i = 0; i < (b.blankRows ?? 0); i++) lines.push(`| ${Array(n).fill(BLANK).join(' | ')} |`);
    this.emit(lines.join('\n'));
  }

  convert() {
    this.spec.pages.forEach((page, i) => {
      if (i > 0) this.emit('::: page');
      for (const b of page.blocks) this.block(b);
    });
    return { body: this.out.join('\n\n') + '\n', runs: this.runs };
  }
}

function addColon(label) {
  if (/:\**$/.test(label) || /\?\**$/.test(label)) return label;
  return label.endsWith('**') ? `${label.slice(0, -2)}:**` : `${label}:`;
}

function checkLineStart(line, code) {
  if (/^(#|- |\d+\. |:::|---|\|)/.test(line)) throw new Error(`${code}: paragraph starts with dialect syntax: ${line}`);
}

// ---- meta.yaml (strict subset: maps, block lists, plain or quoted scalars; no comments) ----

function scalar(v) {
  if (v === null) return 'null';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  const s = String(v);
  const plain = /^[A-Za-z][^:#'"\n]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|~)$/i.test(s);
  if (plain) return s;
  if (!s.includes("'")) return `'${s}'`;
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

const KINDS = new Set(['text', 'contact', 'phone', 'email', 'date', 'days', 'choice', 'tick']);

function metaYaml(spec, form) {
  const code = spec.code;
  const L = [];
  L.push(`id: BOLDAY-${code.toUpperCase()}-V${spec.version}`);
  L.push(`code: ${code}`);
  L.push(`version: ${spec.version}`);
  L.push(`slug: ${form.slug}`);
  L.push(`name: ${scalar(form.name)}`);
  L.push('status: draft');
  L.push('regime: dpdp-2023');
  L.push('regimeFrom: 2027-05-13');
  L.push('reviewedOn: null');
  L.push('languages:');
  L.push('  - en');
  L.push(`orientation: ${spec.orientation}`);
  if (spec.footerName !== undefined) L.push(`footerName: ${scalar(spec.footerName)}`);
  if (spec.footerMark !== undefined) {
    if (spec.footerMark !== 'sheet' && spec.footerMark !== 'page') throw new Error(`${code}: footerMark is ${JSON.stringify(spec.footerMark)}`);
    L.push(`footerMark: ${spec.footerMark}`);
  }
  L.push('fields:');
  for (const [key, f] of Object.entries(spec.fields)) {
    if (!KINDS.has(f.kind)) throw new Error(`${code}: field ${key} has kind ${f.kind}`);
    L.push(`  - key: ${key}`);
    L.push(`    label: ${scalar(f.label)}`);
    L.push(`    kind: ${f.kind}`);
    if (f.kind === 'text') L.push(`    max: ${f.max}`);
    if (f.kind === 'days') L.push(`    maxDays: ${f.maxDays}`);
    if (f.minYear !== undefined) {
      if (f.kind !== 'date') throw new Error(`${code}: field ${key} has minYear but kind ${f.kind}`);
      L.push(`    minYear: ${f.minYear}`);
    }
    if (f.long !== undefined) {
      if (f.kind !== 'text') throw new Error(`${code}: field ${key} has long but kind ${f.kind}`);
      L.push(`    long: ${f.long === true}`);
    }
    L.push(`    required: ${f.required === true}`);
    if (f.pair) L.push(`    pair: ${f.pair}`);
    if (f.person) L.push('    person: true');
    if (f.kind === 'choice') {
      L.push('    options:');
      for (const o of f.options) {
        L.push(`      - value: ${scalar(o.value)}`);
        L.push(`        label: ${scalar(o.label)}`);
      }
    }
    if (f.initial !== undefined) L.push(`    default: ${scalar(f.initial)}`);
  }
  return L.join('\n') + '\n';
}

// ---- main ----

const allCodes = readdirSync(SPECS).filter((c) => existsSync(join(SPECS, c, 'v1.json'))).sort();
const codes = allCodes.filter((c) => !RETIRED_CODES.includes(c));
const skipped = allCodes.filter((c) => RETIRED_CODES.includes(c));
const byCode = new Map(FORMS.map((f) => [f.code, f]));
mkdirSync(join(OUT, 'tools', 'spec-runs'), { recursive: true });
let written = 0;
for (const code of codes) {
  const spec = JSON.parse(readFileSync(join(SPECS, code, 'v1.json'), 'utf8'));
  const form = byCode.get(code);
  if (!form) throw new Error(`${code}: not in FORMS`);
  if (spec.code !== code) throw new Error(`${code}: spec code is ${spec.code}`);
  const { body, runs } = new Converter(spec).convert();
  if (body.includes('<')) throw new Error(`${code}: '<' in body`);
  const dir = join(OUT, 'templates', `${code}-${form.slug}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'meta.yaml'), metaYaml(spec, form));
  writeFileSync(join(dir, 'body.en.md'), body);
  const leaves = specLeaves(spec);
  const lost = missingLeaves(leaves, runs);
  if (lost.length) throw new Error(`${code}: printed spec text the converter did not print (in order): ${JSON.stringify(lost.slice(0, 5))}`);
  const marks = bodyMarks(body);
  writeFileSync(join(OUT, 'tools', 'spec-runs', `${code}.json`), JSON.stringify({ code, id: `BOLDAY-${code.toUpperCase()}-V${spec.version}`, runs, leaves, marks }, null, 2) + '\n');
  written++;
  console.log(`${code}-${form.slug}: ${runs.length} runs, ${Object.keys(spec.fields).length} fields`);
}
if (written === 0) { console.error('convert-specs: no specs converted'); process.exit(1); }
console.log(`convert-specs: ${written} templates written; skipped retired: ${skipped.join(' ') || '(none)'}`);
