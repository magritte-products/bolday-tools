// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * Render a template and its values to a document model: plain data that a printer, a PDF
 * writer or another language's port can draw. Every slot becomes a run carrying its label and
 * its value (null when empty, to be drawn as a write-on line). The footer is always attached.
 */

import { checkMeta, DERIVES } from './meta.js';
import { footer, formLine } from './footer.js';
import { t, hasMessage } from './i18n.js';
import { formatDateEnIn, isIsoDate } from './dates.js';
import { formatPhone, isEmptyValue } from './validate.js';

export class RenderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RenderError';
  }
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const k of Object.keys(value)) deepFreeze(value[k]);
  }
  return value;
}

/** What a key means in a template: a field, a list row's field, or a computed value. */
function scopeOf(meta, lang) {
  const fields = new Map(meta.fields.map(f => [f.key, f]));
  const computed = new Map();
  for (const key of meta.computed) {
    computed.set(key, hasMessage(lang, `slot.${key}`) ? t(lang, `slot.${key}`) : null);
  }
  return { fields, computed };
}

/**
 * Check every slot, each and if of a body against the meta, without values, so a slot inside
 * an {{#if}} that is false today is still checked. Throws RenderError on the first problem.
 */
export function checkSlots(meta, body, lang = 'en') {
  const m = checkMeta(meta);
  if (!isObject(body) || body.type !== 'body' || !Array.isArray(body.blocks)) throw new RenderError('the body must be a parsed body (parseBody)');
  const scope = scopeOf(m, lang);

  const fail = (node, msg) => { throw new RenderError(`line ${node?.line ?? '?'}: ${msg}`); };

  function checkSlot(key, node, list) {
    if (list && list.fields.some(f => f.key === key)) {
      const rf = list.fields.find(f => f.key === key);
      if (rf.kind === 'tick') fail(node, `{{${key}}} is a tick field; use {{#if}} instead of a slot`);
      return;
    }
    const f = scope.fields.get(key);
    if (f) {
      if (f.kind === 'list') fail(node, `{{${key}}} is a list; use {{#each ${key}}}`);
      if (f.kind === 'tick') fail(node, `{{${key}}} is a tick field; use {{#if ${key}}} instead of a slot`);
      return;
    }
    if (scope.computed.has(key)) {
      if (scope.computed.get(key) === null) fail(node, `computed slot {{${key}}} has no label in the "${lang}" dictionary (slot.${key})`);
      return;
    }
    fail(node, `{{${key}}} is not a field${list ? `, a row key of ${list.key}` : ''} or a computed key of this template`);
  }

  function checkTick(bind, node, list) {
    const f = (list && list.fields.find(x => x.key === bind.slot)) || scope.fields.get(bind.slot);
    const shown = `[{{${bind.slot}${bind.value === null ? '' : `=${bind.value}`}}}]`;
    if (!f) fail(node, `${shown}: ${bind.slot} is not a field${list ? ` or a row key of ${list.key}` : ''}`);
    if (f.kind === 'tick') { if (bind.value !== null) fail(node, `${shown}: a tick field takes no =value`); return; }
    if (f.kind === 'choice') {
      if (bind.value === null) fail(node, `${shown}: a choice field needs =<option value>`);
      if (!f.options.some(o => o.value === bind.value)) fail(node, `${shown}: "${bind.value}" is not an option of ${bind.slot}`);
      return;
    }
    fail(node, `${shown}: only tick and choice fields can tick a box`);
  }

  function checkRuns(runs, node, list) {
    if (!Array.isArray(runs)) fail(node, 'malformed runs');
    for (const r of runs) {
      if (r && r.slot !== undefined) checkSlot(r.slot, node, list);
      if (r && r.tickSlot !== undefined) checkTick({ slot: r.tickSlot, value: r.tickValue ?? null }, node, list);
    }
  }

  function checkFlag(key, node, list) {
    if (list && list.fields.some(f => f.key === key && f.kind === 'tick')) return;
    const f = scope.fields.get(key);
    if (f && f.kind === 'tick') return;
    if (scope.computed.has(key)) return;
    fail(node, `{{#if ${key}}} needs a tick field or a computed flag`);
  }

  function checkEach(key, node, list) {
    if (list) fail(node, `{{#each ${key}}} cannot be nested inside {{#each ${list.key}}}`);
    const f = scope.fields.get(key);
    if (!f || f.kind !== 'list') fail(node, `{{#each ${key}}} needs a list field`);
    return f;
  }

  function checkRows(rows, node, list) {
    for (const row of rows) {
      if (row.type === 'row') row.cells.forEach(c => checkRuns(c, row, list));
      else if (row.type === 'item') { if (row.bind) checkTick(row.bind, row, list); checkRuns(row.runs, row, list); }
      else if (row.type === 'each') checkRows(row.items, row, checkEach(row.list, row, list));
      else if (row.type === 'if') { checkFlag(row.flag, row, list); checkRows(row.items, row, list); }
      else fail(row, `unknown row type ${row.type}`);
    }
  }

  function walk(blocks, list) {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading': case 'paragraph': checkRuns(b.runs, b, list); break;
        case 'table': b.head.forEach(c => checkRuns(c, b, list)); checkRows(b.rows, b, list); break;
        case 'list': checkRows(b.items, b, list); break;
        case 'signatures': b.items.forEach(i => checkRuns(i.name, i, list)); break;
        case 'rule': case 'pageBreak': break;
        case 'each': walk(b.blocks, checkEach(b.list, b, list)); break;
        case 'if': checkFlag(b.flag, b, list); walk(b.blocks, list); break;
        default: fail(b, `unknown block type ${b.type}`);
      }
    }
  }
  walk(body.blocks, null);
  return true;
}

/** A field value as printed, or null when empty. */
function display(field, value) {
  if (isEmptyValue(value, field.kind)) return null;
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
  if (typeof value !== 'string') throw new RenderError(`the value of ${field.key} must be text`);
  const v = value.trim();
  if (field.kind === 'phone') return formatPhone(v);
  if (field.kind === 'contact') return v.includes('@') ? v : formatPhone(v);
  if (field.kind === 'date') return isIsoDate(v) ? formatDateEnIn(v) : v;
  return v;
}

/**
 * @param {{meta: object, body: Record<string, object>}} template body by language: {en: BodyAst}
 * @param {object} values flat values keyed by field key
 * @param {{lang?: string, attribution?: boolean|'on'|'off', now?: Date}} [opts]
 * @returns {object} a deeply frozen DocModel
 */
export function render(template, values = {}, opts = {}) {
  if (!isObject(template)) throw new RenderError('render expects a template {meta, body}');
  const options = isObject(opts) ? opts : {};
  const meta = checkMeta(template.meta);
  const lang = options.lang ?? 'en';
  if (!meta.languages.includes(lang)) throw new RenderError(`template ${meta.id} has no language "${lang}"`);
  const body = isObject(template.body) ? template.body[lang] : undefined;
  checkSlots(meta, body, lang);
  const now = options.now;
  if (now !== undefined && now !== null && (!(now instanceof Date) || Number.isNaN(now.getTime()))) throw new RenderError('opts.now must be a valid Date');
  if (values !== undefined && values !== null && !isObject(values)) throw new RenderError('values must be an object keyed by field key');

  const raw = { ...(values ?? {}) };
  const data = meta.derive ? DERIVES[meta.derive].derive(raw, { now: now ?? undefined, meta }) : raw;
  const scope = scopeOf(meta, lang);

  function slotRun(run, row, list) {
    const key = run.slot;
    const flags = { ...(run.bold ? { bold: true } : {}), ...(run.italic ? { italic: true } : {}) };
    const rowField = list ? list.fields.find(f => f.key === key) : undefined;
    if (rowField) return { slot: key, label: rowField.label, value: display(rowField, row?.[key]), ...flags };
    const field = scope.fields.get(key);
    if (field) return { slot: key, label: field.label, value: display(field, data[key]), ...flags };
    const v = data[key];
    if (v !== undefined && v !== null && typeof v !== 'string') throw new RenderError(`computed slot ${key} must be text, got ${typeof v}`);
    return { slot: key, label: scope.computed.get(key), value: v === undefined || v === null || v.trim() === '' ? null : v, ...flags };
  }

  /** Whether a bound tick box is ticked: a tick field that is true, or a choice field set to this option. */
  function tickOn(bind, row, list) {
    const rowField = list ? list.fields.find(f => f.key === bind.slot) : undefined;
    const field = rowField ?? scope.fields.get(bind.slot);
    const v = rowField ? row?.[bind.slot] : data[bind.slot];
    if (field.kind === 'tick') return v === true;
    return v !== undefined && v !== null && String(v).trim() === bind.value;
  }

  function tickRun(r, row, list) {
    const on = tickOn({ slot: r.tickSlot, value: r.tickValue ?? null }, row, list);
    const flags = { ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) };
    return { text: on ? '☒' : '☐', tick: on, tickSlot: r.tickSlot, ...flags };
  }

  const runsOf = (runs, row, list) => runs.map(r => (r.slot !== undefined ? slotRun(r, row, list)
    : r.tickSlot !== undefined ? tickRun(r, row, list) : { ...r }));

  function flagOn(key, row, list) {
    const rowField = list ? list.fields.find(f => f.key === key) : undefined;
    if (rowField) return row?.[key] === true;
    const field = scope.fields.get(key);
    if (field) return data[key] === true;
    const v = data[key];
    if (v === undefined || v === null) return false;
    if (typeof v !== 'boolean') throw new RenderError(`computed flag ${key} must be true or false`);
    return v;
  }

  function rowsOf(key) {
    const field = scope.fields.get(key);
    const v = data[key];
    if (v !== undefined && v !== null && !Array.isArray(v)) throw new RenderError(`the value of ${key} must be a list of rows`);
    const rows = (v ?? []).filter(r => isObject(r) && !field.fields.every(f => isEmptyValue(r[f.key], f.kind)));
    // A required list with nothing in it prints one row of write-on blanks.
    return { field, rows: rows.length === 0 && field.required ? [{}] : rows };
  }

  function renderRows(items, row, list) {
    const out = [];
    for (const it of items) {
      if (it.type === 'row') out.push(it.cells.map(c => runsOf(c, row, list)));
      else if (it.type === 'item') out.push({ tick: it.bind ? tickOn(it.bind, row, list) : it.tick, runs: runsOf(it.runs, row, list) });
      else if (it.type === 'each') {
        const { field, rows } = rowsOf(it.list);
        for (const r of rows) out.push(...renderRows(it.items, r, field));
      } else if (it.type === 'if') {
        if (flagOn(it.flag, row, list)) out.push(...renderRows(it.items, row, list));
      }
    }
    return out;
  }

  function renderBlocks(blocks, row, list) {
    const out = [];
    for (const b of blocks) {
      switch (b.type) {
        case 'heading': out.push({ type: 'heading', level: b.level, runs: runsOf(b.runs, row, list) }); break;
        case 'paragraph': out.push({ type: 'paragraph', runs: runsOf(b.runs, row, list) }); break;
        case 'table': out.push({ type: 'table', head: b.head.map(c => runsOf(c, row, list)), rows: renderRows(b.rows, row, list) }); break;
        case 'list': out.push({ type: 'list', items: renderRows(b.items, row, list) }); break;
        case 'signatures': out.push({ type: 'signatures', items: b.items.map(i => ({ role: i.role, name: runsOf(i.name, row, list) })) }); break;
        case 'rule': out.push({ type: 'rule' }); break;
        case 'pageBreak': out.push({ type: 'pageBreak' }); break;
        case 'each': {
          const { field, rows } = rowsOf(b.list);
          for (const r of rows) out.push(...renderBlocks(b.blocks, r, field));
          break;
        }
        case 'if': if (flagOn(b.flag, row, list)) out.push(...renderBlocks(b.blocks, row, list)); break;
        default: throw new RenderError(`unknown block type ${b.type}`);
      }
    }
    return out;
  }

  const blocks = renderBlocks(body.blocks, null, null);
  const h1 = blocks.find(b => b.type === 'heading' && b.level === 1);
  const title = h1 && h1.runs.every(r => r.text !== undefined) ? h1.runs.map(r => r.text).join('') : meta.name;

  const foot = footer(meta, { lang, attribution: options.attribution });
  // The form line is not optional: refuse to return a model without it.
  const expected = formLine(meta, lang);
  if (!isObject(foot) || typeof foot.formLine !== 'string' || foot.formLine !== expected || !foot.formLine.includes(meta.id)) {
    throw new RenderError('refusing to render: the footer has no form line');
  }

  return deepFreeze({
    id: meta.id,
    version: meta.version,
    status: meta.status,
    orientation: meta.orientation,
    lang,
    title,
    blocks,
    footer: foot,
  });
}
