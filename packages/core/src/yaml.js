// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * A strict YAML subset, small enough to re-implement in any language.
 *
 * Supported: block maps (`key: value`), block lists (`- item`), and scalars: strings (plain,
 * 'single' or "double" quoted), integers, booleans (`true`/`false`), `null`, and the empty
 * list `[]`. Indentation is spaces only. Comments start with `#` at the start of a line or
 * after a space.
 *
 * Not supported, and reported as an error with its line number: anchors, aliases, tags, flow
 * maps, flow lists other than `[]`, multi-line scalars, document markers, duplicate keys,
 * floats, and words some YAML versions read as booleans or null (`yes`, `no`, `on`, `off`,
 * `~`, `True`, `NULL`, ...). Quote such a value to keep it as text.
 */

export class YamlError extends Error {
  constructor(line, reason) {
    super(`line ${line}: ${reason}`);
    this.name = 'YamlError';
    this.line = line;
    this.reason = reason;
  }
}

const KEY_LINE = /^([A-Za-z_][A-Za-z0-9_.-]*)[ ]*:(?:[ ]+(.*))?$/;
const INTEGER = /^-?(?:0|[1-9][0-9]*)$/;
const AMBIGUOUS = /^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF|y|Y|n|N)$/;
const NUMBER_LIKE = /^(?:[-+]?(?:[0-9][0-9_]*)?\.?[0-9][0-9_]*(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN)|0[xXoObB][0-9a-fA-F_]+)$/;
const INDICATOR = /^[&*!|>%@`{}[\],?]/;

/** Strip a trailing comment, respecting quotes. Returns the content with trailing spaces removed. */
function stripComment(text, line) {
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === '"') {
      if (c === '\\') i++;
      else if (c === '"') quote = null;
    } else if (quote === "'") {
      if (c === "'") {
        if (text[i + 1] === "'") i++;
        else quote = null;
      }
    } else if (c === '#' && (i === 0 || text[i - 1] === ' ')) {
      return text.slice(0, i).trimEnd();
    } else if ((c === '"' || c === "'") && (i === 0 || /[ :\-]/.test(text[i - 1]))) {
      quote = c;
    }
  }
  if (quote) throw new YamlError(line, `unterminated ${quote === '"' ? 'double' : 'single'}-quoted string`);
  return text.trimEnd();
}

function tokenize(text) {
  if (typeof text !== 'string') throw new TypeError('parseYaml expects a string');
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const tokens = [];
  source.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const indentMatch = /^[ \t]*/.exec(raw)[0];
    if (indentMatch.includes('\t')) throw new YamlError(line, 'tabs are not allowed for indentation; use spaces');
    const content = stripComment(raw.slice(indentMatch.length), line);
    if (content === '') return;
    if (/^(?:---|\.\.\.)(?:\s|$)/.test(content)) throw new YamlError(line, 'document markers (--- or ...) are not supported');
    if (indentMatch.length === 0 && content.startsWith('%')) throw new YamlError(line, 'directives are not supported');
    tokens.push({ line, indent: indentMatch.length, text: content });
  });
  return tokens;
}

function isDash(text) {
  return text === '-' || text.startsWith('- ');
}

function parseDoubleQuoted(s, line) {
  let out = '';
  let i = 1;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"') break;
    if (c !== '\\') { out += c; continue; }
    const e = s[++i];
    const simple = { '"': '"', '\\': '\\', '/': '/', n: '\n', t: '\t', r: '\r', '0': '\0' };
    if (e in simple) out += simple[e];
    else if (e === 'u' && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 1, i + 5))) {
      out += String.fromCharCode(parseInt(s.slice(i + 1, i + 5), 16));
      i += 4;
    } else throw new YamlError(line, `unsupported escape \\${e ?? ''} in a double-quoted string`);
  }
  if (i >= s.length) throw new YamlError(line, 'unterminated double-quoted string');
  if (i !== s.length - 1) throw new YamlError(line, 'unexpected text after a closing quote');
  return out;
}

function parseSingleQuoted(s, line) {
  let out = '';
  let i = 1;
  for (; i < s.length; i++) {
    if (s[i] === "'") {
      if (s[i + 1] === "'") { out += "'"; i++; continue; }
      break;
    }
    out += s[i];
  }
  if (i >= s.length) throw new YamlError(line, 'unterminated single-quoted string');
  if (i !== s.length - 1) throw new YamlError(line, 'unexpected text after a closing quote');
  return out;
}

function parseScalar(s, line) {
  if (s.startsWith('"')) return parseDoubleQuoted(s, line);
  if (s.startsWith("'")) return parseSingleQuoted(s, line);
  if (s === '[]') return [];
  if (s.startsWith('{')) throw new YamlError(line, 'flow maps ({ ... }) are not supported; use an indented block');
  if (s.startsWith('[')) throw new YamlError(line, 'flow lists ([ ... ]) are not supported except the empty list []; use "- " items');
  if (s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (INTEGER.test(s)) {
    const n = Number(s);
    if (!Number.isSafeInteger(n)) throw new YamlError(line, `integer ${s} is out of range`);
    return n;
  }
  if (AMBIGUOUS.test(s)) throw new YamlError(line, `"${s}" is ambiguous in YAML; quote it if it is text, or write null / true / false`);
  if (NUMBER_LIKE.test(s)) throw new YamlError(line, `"${s}" looks like a number other than an integer; quote it to keep it as text`);
  if (s.startsWith('- ') || s === '-') throw new YamlError(line, 'a list cannot start on the same line as its key; put "- " items on the following lines');
  if (INDICATOR.test(s)) throw new YamlError(line, `a plain value cannot start with "${s[0]}" (anchors, aliases, tags and block scalars are not supported); quote it`);
  if (/:(?: |$)/.test(s)) throw new YamlError(line, 'a plain value cannot contain ": "; quote it');
  return s;
}

/**
 * Parse `text` as the YAML subset described above.
 * @param {string} text
 * @returns {unknown} the value: an object, an array, or a scalar
 * @throws {YamlError} with `line` and a message naming the problem
 */
export function parseYaml(text) {
  const tokens = tokenize(text);
  if (tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];

  function parseNode(indent) {
    const tok = peek();
    return isDash(tok.text) ? parseList(indent) : parseMap(indent);
  }

  function parseList(indent) {
    const out = [];
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.indent < indent) break;
      if (tok.indent > indent) throw new YamlError(tok.line, 'unexpected indentation');
      if (!isDash(tok.text)) break;
      if (tok.text === '-') throw new YamlError(tok.line, 'empty list item; write the value after "- "');
      const rest = tok.text.slice(2).replace(/^ +/, '');
      const innerIndent = indent + (tok.text.length - rest.length);
      if (isDash(rest)) throw new YamlError(tok.line, 'nested lists on one line are not supported');
      if (KEY_LINE.test(rest)) {
        tokens[pos] = { line: tok.line, indent: innerIndent, text: rest };
        out.push(parseMap(innerIndent));
      } else {
        out.push(parseScalar(rest, tok.line));
        pos++;
      }
    }
    return out;
  }

  function parseMap(indent) {
    const out = {};
    while (pos < tokens.length) {
      const tok = peek();
      if (tok.indent < indent) break;
      if (tok.indent > indent) throw new YamlError(tok.line, 'unexpected indentation');
      if (isDash(tok.text)) throw new YamlError(tok.line, 'a list item where a "key: value" line was expected');
      const m = KEY_LINE.exec(tok.text);
      if (!m) throw new YamlError(tok.line, 'expected "key: value"');
      const key = m[1];
      if (Object.prototype.hasOwnProperty.call(out, key)) throw new YamlError(tok.line, `duplicate key "${key}"`);
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new YamlError(tok.line, `key "${key}" is not allowed`);
      pos++;
      if (m[2] !== undefined && m[2] !== '') {
        out[key] = parseScalar(m[2], tok.line);
        continue;
      }
      const next = peek();
      if (next && next.indent > indent) out[key] = parseNode(next.indent);
      else if (next && next.indent === indent && isDash(next.text)) out[key] = parseList(indent);
      else throw new YamlError(tok.line, `"${key}" has no value; write null for an empty value`);
    }
    return out;
  }

  const first = tokens[0];
  if (first.indent !== 0) throw new YamlError(first.line, 'the document must start at column 1');
  let value;
  if (tokens.length === 1 && !isDash(first.text) && !KEY_LINE.test(first.text)) {
    value = parseScalar(first.text, first.line);
    pos = 1;
  } else {
    value = parseNode(0);
  }
  if (pos < tokens.length) throw new YamlError(tokens[pos].line, 'unexpected content; check the indentation');
  return value;
}
