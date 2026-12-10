#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Refuses forbidden phrases in public text.
//
//   node tools/check-claims.mjs              check the repository
//   node tools/check-claims.mjs <dir>        check another tree laid out the same way
//   node tools/check-claims.mjs --fixture    check the planted fixture (must fail)
//
// Text checked:
//   - every *.md file (templates included: they are public text too);
//   - the "description" and "keywords" of every package.json (the root and packages/*);
//   - every string literal (quotes and template literal text) and every comment in the shipped JavaScript:
//     packages/*/src/**/*.js and the built bundles packages/*/dist/**/*.js (comments ship too);
//   - the whole text of every page under examples/ (*.html, *.css).
// Skipped: .git, node_modules, any other dist, and tools/fixtures (planted failures for the checks).
//
// Phrases come from tools/forbidden-phrases.txt; exact phrases in tools/allowed-phrases.txt are blanked
// out first. Matching is case-insensitive on NFKC text with typographic quotes and dashes folded to ASCII,
// format characters (soft hyphen, zero-width, bidi marks) dropped and whitespace runs collapsed, with a word
// boundary on the left only; a space or line break may follow any hyphen in the text.
// Claim patterns (regular expressions, claims about preventing screen capture, compliance or blocking) come from
// tools/forbidden-claims.txt, matched the same way; a line starting "outside-quotes: " is matched with quoted
// spans blanked (reported speech). Zero files checked is a failure.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SKIP_DIRS = new Set(['.git', 'node_modules']);
// dist folders are skipped except a package's own built bundles, which ship.
const skipDist = (rel) => /(^|\/)dist$/.test(rel) && !/^packages\/[^/]+\/dist$/.test(rel);

export function readList(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

const FOLD = new Map([
  ['‘', "'"], ['’', "'"], ['ʼ', "'"], ['′', "'"], ['“', '"'], ['”', '"'],
  ['‐', '-'], ['‑', '-'], ['‒', '-'], ['–', '-'], ['—', '-'], ['―', '-'], ['−', '-'],
  [' ', ' '], [' ', ' '],
]);

/** Normalises text and keeps, for each output character, the offset it came from. */
export function normalise(text) {
  let out = '';
  const map = [];
  let space = false;
  for (let i = 0; i < text.length; i++) {
    let c = text[i];
    if (/^\p{Cf}$/u.test(c)) continue;
    c = FOLD.get(c) ?? c.normalize('NFKC');
    if (/^\s+$/.test(c)) {
      if (!space) { out += ' '; map.push(i); }
      space = true;
      continue;
    }
    space = false;
    for (const ch of c) { out += ch; map.push(i); }
  }
  return { out, map };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A space or line break may follow any hyphen in the text ("end-\nto-end").
const phraseBody = (p) => normalise(p).out.split(' ').map(escapeRe).join('\\s+').replace(/-/g, '-\\s*');

export function compile(forbidden, allowed, claims = []) {
  return {
    forbidden: forbidden.map((p) => ({ phrase: p, re: new RegExp('(?<![A-Za-z0-9])' + phraseBody(p), 'gi') })),
    allowed: allowed.map((p) => new RegExp(phraseBody(p), 'gi')),
    claims: claims.map((line) => {
      const outside = /^outside-quotes:\s*/.exec(line);
      const source = outside ? line.slice(outside[0].length) : line;
      return { source, outsideQuotes: Boolean(outside), re: new RegExp('(?<![A-Za-z0-9])(?:' + source + ')', 'giu') };
    }),
  };
}

const withoutQuotes = (t) => t.replace(/"[^"]*"/g, (q) => ' '.repeat(q.length));

/** Returns [{offset, phrase}] for one piece of text. */
export function scan(text, rules) {
  const { out, map } = normalise(text);
  let blanked = out;
  for (const re of rules.allowed) blanked = blanked.replace(re, (m) => ' '.repeat(m.length));
  const hits = [];
  for (const { phrase, re } of rules.forbidden) {
    re.lastIndex = 0;
    for (let m; (m = re.exec(blanked)); ) {
      hits.push({ offset: map[m.index] ?? 0, phrase });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  const unquoted = rules.claims?.some((c) => c.outsideQuotes) ? withoutQuotes(blanked) : blanked;
  for (const { source, outsideQuotes, re } of rules.claims ?? []) {
    re.lastIndex = 0;
    const subject = outsideQuotes ? unquoted : blanked;
    for (let m; (m = re.exec(subject)); ) {
      hits.push({ offset: map[m.index] ?? 0, phrase: `claim /${source}/ matched "${m[0]}"` });
      if (m[0].length === 0) re.lastIndex++;
    }
  }
  return hits;
}

// ---- string literals in JavaScript --------------------------------------------------------------

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete',
  'void', 'throw', 'yield', 'await', 'instanceof']);

function decodeEscape(src, i) {
  // src[i] is the character after the backslash; returns [text, nextIndex]
  const c = src[i];
  const simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
  if (c in simple) return [simple[c], i + 1];
  if (c === 'x') return [String.fromCharCode(parseInt(src.slice(i + 1, i + 3), 16)), i + 3];
  if (c === 'u') {
    if (src[i + 1] === '{') {
      const end = src.indexOf('}', i);
      return [String.fromCodePoint(parseInt(src.slice(i + 2, end), 16)), end + 1];
    }
    return [String.fromCharCode(parseInt(src.slice(i + 1, i + 5), 16)), i + 5];
  }
  if (c === '\n') return ['', i + 1];
  return [c, i + 1];
}

/**
 * Returns [{text, offset, kind}] for every string literal and every template literal text part in src, and with
 * {comments: true} every comment too (kind 'comment'). Regular expression literals are skipped. Throws on an
 * unterminated literal.
 */
export function jsStrings(src, { comments = false } = {}) {
  const out = [];
  let i = 0;
  let prev = ''; // last significant token: an operator character, or a word

  function scan(stopAtBrace) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      const n = src[i + 1];
      if (c === '/' && n === '/') {
        const e = src.indexOf('\n', i);
        const end = e < 0 ? src.length : e;
        if (comments) out.push({ text: src.slice(i + 2, end), offset: i, kind: 'comment' });
        i = end; continue;
      }
      if (c === '/' && n === '*') {
        const e = src.indexOf('*/', i + 2);
        if (e < 0) throw new Error(`unterminated comment at offset ${i}`);
        if (comments) out.push({ text: src.slice(i + 2, e), offset: i, kind: 'comment' });
        i = e + 2; continue;
      }
      if (c === '"' || c === "'") { readQuoted(c); prev = 'str'; continue; }
      if (c === '`') { readTemplate(); prev = 'str'; continue; }
      if (c === '/') {
        const word = /^[A-Za-z_$][\w$]*$/.test(prev);
        const regexOk = prev === '' || (!word && !/^[)\]]$/.test(prev) && prev !== 'str' && prev !== 'num') ||
          (word && REGEX_AFTER_WORD.has(prev));
        if (regexOk) { readRegex(); prev = 'str'; continue; }
        prev = '/'; i++; continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      if (/[A-Za-z_$]/.test(c)) {
        const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 200));
        prev = m[0]; i += m[0].length; continue;
      }
      if (/[0-9]/.test(c)) {
        const m = /^[0-9][\w.]*/.exec(src.slice(i, i + 100));
        prev = 'num'; i += m[0].length; continue;
      }
      if (c === '{') depth++;
      if (c === '}') {
        if (stopAtBrace && depth === 0) { i++; return; }
        depth--;
      }
      prev = c; i++;
    }
    if (stopAtBrace) throw new Error('unterminated template expression');
  }

  function readQuoted(q) {
    const start = i;
    i++;
    let text = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') { const [t, j] = decodeEscape(src, i + 1); text += t; i = j; continue; }
      if (src[i] === '\n') throw new Error(`unterminated string at offset ${start}`);
      text += src[i++];
    }
    if (i >= src.length) throw new Error(`unterminated string at offset ${start}`);
    i++;
    out.push({ text, offset: start });
  }

  function readTemplate() {
    let start = i;
    i++;
    let text = '';
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') { const [t, j] = decodeEscape(src, i + 1); text += t; i = j; continue; }
      if (src[i] === '$' && src[i + 1] === '{') {
        out.push({ text, offset: start });
        text = '';
        i += 2;
        prev = '(';
        scan(true);
        start = i;
        continue;
      }
      text += src[i++];
    }
    if (i >= src.length) throw new Error(`unterminated template literal at offset ${start}`);
    i++;
    out.push({ text, offset: start });
  }

  function readRegex() {
    const start = i;
    i++;
    let inClass = false;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '\n') throw new Error(`unterminated regular expression at offset ${start}`);
      if (inClass) { if (c === ']') inClass = false; i++; continue; }
      if (c === '[') { inClass = true; i++; continue; }
      if (c === '/') { i++; break; }
      i++;
    }
    while (i < src.length && /[a-z]/.test(src[i])) i++;
  }

  scan(false);
  return out;
}

// ---- file discovery -----------------------------------------------------------------------------

function walk(dir, root, files = []) {
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    const rel = relative(root, path).split(sep).join('/');
    if (SKIP_DIRS.has(name) || rel === 'tools/fixtures' || skipDist(rel)) continue;
    const st = statSync(path);
    if (st.isDirectory()) walk(path, root, files);
    else if (st.isFile()) files.push(rel);
  }
  return files;
}

const lineOf = (text, offset) => text.slice(0, offset).split('\n').length;

/** Checks one tree. Returns { checked, hits: [string], errors: [string] }. */
export function checkTree(root, rules) {
  const files = walk(root, root);
  const hits = [];
  const errors = [];
  let checked = 0;
  const report = (file, text, offset, phrase, what = '') =>
    hits.push(`${file}:${lineOf(text, offset)}: "${phrase}"${what}`);

  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    if (file.endsWith('.md')) {
      checked++;
      for (const h of scan(text, rules)) report(file, text, h.offset, h.phrase);
    } else if (file === 'package.json' || /^packages\/[^/]+\/package\.json$/.test(file)) {
      checked++;
      let pkg;
      try { pkg = JSON.parse(text); } catch (e) { errors.push(`${file}: not JSON (${e.message})`); continue; }
      const parts = [['description', pkg.description], ...(pkg.keywords ?? []).map((k) => ['keywords', k])];
      for (const [field, value] of parts) {
        if (typeof value !== 'string') continue;
        for (const h of scan(value, rules)) {
          const at = text.indexOf(JSON.stringify(value).slice(1, -1));
          report(file, text, at < 0 ? 0 : at, h.phrase, ` in ${field}`);
        }
      }
    } else if (/^packages\/[^/]+\/(?:src|dist)\/.+\.js$/.test(file)) {
      checked++;
      let strings;
      try { strings = jsStrings(text, { comments: true }); } catch (e) { errors.push(`${file}: cannot read string literals (${e.message})`); continue; }
      for (const s of strings) {
        for (const h of scan(s.text, rules)) report(file, text, s.offset, h.phrase, s.kind === 'comment' ? ' in a comment' : ' in a string literal');
      }
    } else if (/^examples\/.+\.(?:html|css)$/.test(file)) {
      checked++;
      for (const h of scan(text, rules)) report(file, text, h.offset, h.phrase);
    }
  }
  return { checked, hits, errors };
}

function main(argv) {
  let root = ROOT;
  for (const a of argv) {
    if (a === '--fixture') root = join(HERE, 'fixtures', 'claims');
    else if (a.startsWith('-')) { console.error(`check-claims: unknown option ${a}`); return 2; }
    else root = resolve(a);
  }
  const forbidden = readList(join(HERE, 'forbidden-phrases.txt'));
  const allowed = readList(join(HERE, 'allowed-phrases.txt'));
  if (!forbidden.length) { console.error('check-claims: tools/forbidden-phrases.txt is missing or empty'); return 1; }
  if (!existsSync(root) || !statSync(root).isDirectory()) { console.error(`check-claims: no directory ${root}`); return 1; }
  const claims = readList(join(HERE, 'forbidden-claims.txt'));
  if (!claims.length) { console.error('check-claims: tools/forbidden-claims.txt is missing or empty'); return 1; }
  const { checked, hits, errors } = checkTree(root, compile(forbidden, allowed, claims));
  for (const e of errors) console.error(`check-claims: ${e}`);
  for (const h of hits) console.error(`check-claims: ${h}`);
  if (checked === 0) { console.error(`check-claims: zero files checked under ${root}; that is a failure`); return 1; }
  if (hits.length || errors.length) {
    console.error(`check-claims: FAIL, ${hits.length} forbidden phrase(s), ${errors.length} error(s) in ${checked} files`);
    return 1;
  }
  console.log(`check-claims: ok, ${checked} files, ${forbidden.length} phrases, ${claims.length} claim patterns`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
