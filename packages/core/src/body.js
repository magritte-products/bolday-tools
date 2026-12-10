// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The template body: a small Markdown dialect with slots.
 *
 *   # Title / ## 01 Heading     headings (levels 1 to 6)
 *   text, blank-line separated  paragraphs (lines of one paragraph are joined with a space)
 *   **bold**, *italic*          emphasis, closed on the same line
 *   | a | b | + | --- | --- |   table with a header row and a delimiter row
 *   - item / - [ ] item         list / tick-box item ([x] for a ticked box)
 *   - [{{key}}] item            tick-box item bound to a tick field: ticked when the value is true
 *   - [{{key=value}}] item      tick-box item bound to one option of a choice field: ticked when it is chosen
 *   [{{key}}] / [{{key=value}}] the same bound tick box inside a line of text (prints as a box)
 *   {{key}}                     slot
 *   {{#each list}} ... {{/each}}  repeat per row (own line each; also between table rows or list items)
 *   {{#if flag}} ... {{/if}}    include when the flag is true (own line each)
 *   ::: signatures ... :::      lines of "role: <label> | name: {{slot}}"
 *   ::: page                    page break
 *   ---                         horizontal rule
 *
 * A backslash escapes the next character (\* \| \{ \\ ...). Raw HTML is not part of the
 * dialect: any "<" is an error.
 */

export class BodyError extends Error {
  constructor(line, reason) {
    super(`line ${line}: ${reason}`);
    this.name = 'BodyError';
    this.line = line;
    this.reason = reason;
  }
}

const SLOT_KEY = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/;
const OPEN = /^\{\{#(each|if)\s+([^}\s]+)\s*\}\}$/;
const CLOSE = /^\{\{\/(each|if)\s*\}\}$/;
const HEADING = /^(#{1,6})(?:\s+(.*))?$/;
const RULE = /^-{3,}$/;
const LIST_ITEM = /^-\s+(.*)$/;
const SIGNATURE_LINE = /^role:\s*(.+?)\s*\|\s*name:\s*(.+)$/;
const DELIMITER_CELL = /^:?-{3,}:?$/;
const TICK_BIND = /^([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*)(?:=([A-Za-z0-9_.-]+))?$/;

/** Reads the inside of a [{{...}}] tick binding: {slot, value} (value null for a tick field). */
function tickBinding(inner, line) {
  const m = TICK_BIND.exec(inner.trim());
  if (!m) throw new BodyError(line, `"${inner}" is not a tick binding such as [{{consent.given}}] or [{{period=30}}]`);
  return { slot: m[1], value: m[2] ?? null };
}

/**
 * Parse one line of inline text into runs: {text, bold?, italic?} | {slot, bold?, italic?}.
 */
export function parseInline(text, line) {
  const runs = [];
  let bold = false, italic = false, buf = '';
  const flags = () => ({ ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}) });
  const flush = () => {
    if (buf === '') return;
    const last = runs[runs.length - 1];
    const f = flags();
    if (last && last.text !== undefined && Boolean(last.bold) === bold && Boolean(last.italic) === italic) last.text += buf;
    else runs.push({ text: buf, ...f });
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') {
      if (i + 1 >= text.length) throw new BodyError(line, 'a backslash at the end of a line escapes nothing');
      buf += text[++i];
    } else if (c === '*') {
      flush();
      if (text[i + 1] === '*') { bold = !bold; i++; } else italic = !italic;
    } else if (c === '[' && text[i + 1] === '{' && text[i + 2] === '{') {
      const end = text.indexOf('}}]', i + 3);
      if (end === -1) throw new BodyError(line, 'a tick box opened with [{{ is not closed with }}]');
      const b = tickBinding(text.slice(i + 3, end), line);
      flush();
      runs.push({ tickSlot: b.slot, tickValue: b.value, ...flags() });
      i = end + 2;
    } else if (c === '{' && text[i + 1] === '{') {
      const end = text.indexOf('}}', i + 2);
      if (end === -1) throw new BodyError(line, 'a slot opened with {{ is not closed with }}');
      const inner = text.slice(i + 2, end).trim();
      if (inner.startsWith('#') || inner.startsWith('/')) throw new BodyError(line, `{{${inner}}} must be on a line of its own`);
      if (!SLOT_KEY.test(inner)) throw new BodyError(line, `"${inner}" is not a slot key such as business.name`);
      flush();
      runs.push({ slot: inner, ...flags() });
      i = end + 1;
    } else if (c === '}' && text[i + 1] === '}') {
      throw new BodyError(line, '}} without a matching {{');
    } else buf += c;
  }
  flush();
  if (bold) throw new BodyError(line, '** is not closed on this line');
  if (italic) throw new BodyError(line, '* is not closed on this line (write \\* for a literal asterisk)');
  return runs;
}

/** Split a table line into its cells' raw text, honouring \| escapes. */
function splitCells(text, line) {
  if (!text.startsWith('|') || !text.endsWith('|') || text.length < 2) throw new BodyError(line, 'a table row must start and end with |');
  const cells = [];
  let buf = '';
  for (let i = 1; i < text.length - 1; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length - 1) { buf += c + text[i + 1]; i++; continue; }
    if (c === '|') { cells.push(buf.trim()); buf = ''; continue; }
    buf += c;
  }
  if (text[text.length - 2] === '\\') throw new BodyError(line, 'a table row must end with an unescaped |');
  cells.push(buf.trim());
  return cells;
}

const isTableLine = s => s.startsWith('|');
const isListLine = s => LIST_ITEM.test(s);
const isBlockStart = s => s === '' || HEADING.test(s) || isTableLine(s) || isListLine(s) || s.startsWith(':::') || RULE.test(s) || OPEN.test(s) || CLOSE.test(s);

/**
 * Parse a template body.
 * @param {string} text
 * @returns {{type: 'body', blocks: object[]}}
 * @throws {BodyError} with the line number of the first problem
 */
export function parseBody(text) {
  if (typeof text !== 'string') throw new TypeError('parseBody expects a string');
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = source.split(/\r?\n/).map(s => s.trim());
  lines.forEach((s, i) => {
    if (s.includes('<')) throw new BodyError(i + 1, 'raw HTML is not allowed: the body contains "<"');
  });
  let pos = 0;
  const lineNo = () => pos + 1;

  /** Rows (table) or items (list) with each/if directives between them. */
  function parseRepeated(isItem, parseItem, closer, openerLine) {
    const out = [];
    while (pos < lines.length) {
      const s = lines[pos];
      if (isItem(s)) { out.push(parseItem(s, lineNo())); pos++; continue; }
      const open = OPEN.exec(s);
      if (open && isItem(lines[pos + 1] ?? '')) {
        const at = lineNo();
        if (!SLOT_KEY.test(open[2])) throw new BodyError(at, `"${open[2]}" is not a key`);
        pos++;
        const inner = parseRepeated(isItem, parseItem, open[1], at);
        out.push({ type: open[1], [open[1] === 'each' ? 'list' : 'flag']: open[2], items: inner, line: at });
        continue;
      }
      const close = CLOSE.exec(s);
      if (close && closer) {
        if (close[1] !== closer) throw new BodyError(lineNo(), `{{/${close[1]}}} closes {{#${closer}}} opened on line ${openerLine}`);
        pos++;
        return out;
      }
      break;
    }
    if (closer) throw new BodyError(openerLine, `{{#${closer}}} inside a table or list is not closed before the table or list ends`);
    return out;
  }

  function parseTable() {
    const start = lineNo();
    const head = splitCells(lines[pos], start);
    pos++;
    if (pos >= lines.length || !isTableLine(lines[pos])) throw new BodyError(start, 'a table needs a delimiter row such as | --- | --- | after its header');
    const delim = splitCells(lines[pos], lineNo());
    if (!delim.every(c => DELIMITER_CELL.test(c))) throw new BodyError(lineNo(), 'the second table row must be a delimiter row such as | --- | --- |');
    if (delim.length !== head.length) throw new BodyError(lineNo(), `the delimiter row has ${delim.length} cells; the header has ${head.length}`);
    pos++;
    const parseRow = (s, line) => {
      const cells = splitCells(s, line);
      if (cells.length !== head.length) throw new BodyError(line, `this row has ${cells.length} cells; the header has ${head.length}`);
      return { type: 'row', cells: cells.map(c => parseInline(c, line)), line };
    };
    const rows = parseRepeated(isTableLine, parseRow, null, start);
    return { type: 'table', head: head.map(c => parseInline(c, start)), rows, line: start };
  }

  function parseList() {
    const start = lineNo();
    const parseItem = (s, line) => {
      const body = LIST_ITEM.exec(s)[1];
      const bound = /^\[\{\{([^}]*)\}\}\](?:\s+(.*))?$/.exec(body);
      if (bound) {
        if (!bound[2]) throw new BodyError(line, 'a tick-box item needs text after its box');
        return { type: 'item', tick: null, bind: tickBinding(bound[1], line), runs: parseInline(bound[2], line), line };
      }
      const tick = /^\[([ xX])\]\s+(.*)$/.exec(body);
      if (tick) return { type: 'item', tick: tick[1] !== ' ', runs: parseInline(tick[2], line), line };
      if (/^\[[ xX]\]$/.test(body)) throw new BodyError(line, 'a tick-box item needs text after [ ]');
      return { type: 'item', tick: null, runs: parseInline(body, line), line };
    };
    return { type: 'list', items: parseRepeated(isListLine, parseItem, null, start), line: start };
  }

  function parseSignatures() {
    const start = lineNo();
    pos++;
    const items = [];
    while (pos < lines.length) {
      const s = lines[pos];
      if (s === ':::') { pos++; if (items.length === 0) throw new BodyError(start, 'a signatures block needs at least one line'); return { type: 'signatures', items, line: start }; }
      if (s !== '') {
        const m = SIGNATURE_LINE.exec(s);
        if (!m) throw new BodyError(lineNo(), 'a signature line must read "role: <label> | name: {{slot}}"');
        const role = parseInline(m[1], lineNo());
        if (role.some(r => r.slot !== undefined || r.bold || r.italic)) throw new BodyError(lineNo(), 'a signature role is plain text');
        items.push({ role: role.map(r => r.text).join(''), name: parseInline(m[2], lineNo()), line: lineNo() });
      }
      pos++;
    }
    throw new BodyError(start, '::: signatures is not closed with :::');
  }

  function parseBlocks(closer, openerLine) {
    const blocks = [];
    while (pos < lines.length) {
      const s = lines[pos];
      if (s === '') { pos++; continue; }
      const close = CLOSE.exec(s);
      if (close) {
        if (!closer) throw new BodyError(lineNo(), `{{/${close[1]}}} without a matching {{#${close[1]}}}`);
        if (close[1] !== closer) throw new BodyError(lineNo(), `{{/${close[1]}}} closes {{#${closer}}} opened on line ${openerLine}`);
        pos++;
        return blocks;
      }
      const open = OPEN.exec(s);
      if (open) {
        const at = lineNo();
        if (!SLOT_KEY.test(open[2])) throw new BodyError(at, `"${open[2]}" is not a key`);
        pos++;
        const inner = parseBlocks(open[1], at);
        blocks.push({ type: open[1], [open[1] === 'each' ? 'list' : 'flag']: open[2], blocks: inner, line: at });
        continue;
      }
      if (s.startsWith('{{#') || s.startsWith('{{/')) throw new BodyError(lineNo(), `"${s}" is not a valid {{#each key}}, {{#if key}}, {{/each}} or {{/if}} line`);
      const heading = HEADING.exec(s);
      if (heading) {
        if (heading[2] === undefined || heading[2].trim() === '') throw new BodyError(lineNo(), 'a heading needs text after #');
        if (!/^#{1,6}\s/.test(s)) throw new BodyError(lineNo(), 'a heading needs a space after #');
        blocks.push({ type: 'heading', level: heading[1].length, runs: parseInline(heading[2], lineNo()), line: lineNo() });
        pos++;
        continue;
      }
      if (s.startsWith('#')) throw new BodyError(lineNo(), 'a heading has at most six # and a space after them');
      if (RULE.test(s)) { blocks.push({ type: 'rule', line: lineNo() }); pos++; continue; }
      if (s.startsWith(':::')) {
        const kind = s.slice(3).trim();
        if (kind === 'signatures') { blocks.push(parseSignatures()); continue; }
        if (kind === 'page') { blocks.push({ type: 'pageBreak', line: lineNo() }); pos++; continue; }
        throw new BodyError(lineNo(), kind === '' ? '::: without an open ::: signatures block' : `unknown block "::: ${kind}"`);
      }
      if (isTableLine(s)) { blocks.push(parseTable()); continue; }
      if (isListLine(s)) { blocks.push(parseList()); continue; }
      // paragraph
      const start = lineNo();
      const runs = [];
      while (pos < lines.length && (pos === start - 1 || !isBlockStart(lines[pos]))) {
        const part = parseInline(lines[pos], lineNo());
        if (runs.length && part.length) runs.push({ text: ' ' });
        runs.push(...part);
        pos++;
      }
      blocks.push({ type: 'paragraph', runs: mergeRuns(runs), line: start });
    }
    if (closer) throw new BodyError(openerLine, `{{#${closer}}} is not closed with {{/${closer}}}`);
    return blocks;
  }

  const blocks = parseBlocks(null, 0);
  return { type: 'body', blocks };
}

function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (r.text !== undefined && last && last.text !== undefined && Boolean(last.bold) === Boolean(r.bold) && Boolean(last.italic) === Boolean(r.italic)) {
      out[out.length - 1] = { ...last, text: last.text + r.text };
    } else out.push({ ...r });
  }
  return out;
}
