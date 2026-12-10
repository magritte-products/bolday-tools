// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Plain text of a DocModel from @bolday/tools-core render(). Used by tools/bundle-templates.mjs (body.en.txt in
// the static bundle) and by the draft-line test. An empty slot prints as a write-on blank with its label.
// Signatures print the same caption the element prints under each signature ("Signature & date"). The footer is
// the code line, the usage sentence and the page mark (print templates only), then the tagline, then one line: attribution · form
// line (as the element prints it); with attribution off, the same lines and the form line. Plain text has
// no pages, so the page mark prints without numbers: a 'page' mark prints nothing, a 'sheet' mark prints "Sheet no."
// with a write-on blank. The placeholders {page}, {pages} and {line} are filled by a
// renderer with a page counter; they never appear in the text.

import { t } from '../packages/core/src/index.js';

export const BLANK = '________';

export function runsText(runs) {
  return runs.map((r) => (r.slot !== undefined ? (r.value ?? `${BLANK} (${r.label})`) : r.text)).join('');
}

/** The page mark as plain text: no page numbers, a blank for a hand-numbered sheet. */
export function pageMarkText(mark) {
  if (mark.kind === 'sheet') return mark.text.replace('{line}', BLANK);
  return null;
}

export function footerLines(footer) {
  const before = [];
  if (footer.codeLine) before.push(footer.codeLine);
  if (footer.usage) before.push(footer.usage);
  const mark = footer.pageMark ? pageMarkText(footer.pageMark) : null;
  if (mark) before.push(mark);
  if (!footer.attribution) return [...before, footer.formLine];
  const a = footer.attribution;
  return [...before, a.tagline, `${a.text} ${a.link.text} · ${footer.formLine}`];
}

/** @param {object} doc a DocModel  @returns {string} */
export function docToText(doc) {
  const out = [];
  for (const b of doc.blocks) {
    switch (b.type) {
      case 'heading': out.push(`${'#'.repeat(b.level)} ${runsText(b.runs)}`); break;
      case 'paragraph': out.push(runsText(b.runs)); break;
      case 'table': out.push([b.head, ...b.rows].map((row) => `| ${row.map(runsText).join(' | ')} |`).join('\n')); break;
      case 'list': out.push(b.items.map((i) => `- ${i.tick === null || i.tick === undefined ? '' : i.tick ? '[x] ' : '[ ] '}${runsText(i.runs)}`).join('\n')); break;
      case 'signatures': out.push(b.items.map((i) => `${BLANK}\n${runsText(i.name)}\n${i.role}\n${t(doc.lang ?? 'en', 'signature.date')}`).join('\n\n')); break;
      case 'rule': out.push('---'); break;
      case 'pageBreak': out.push('\f'); break;
      default: throw new Error(`docToText: unknown block type ${b.type}`);
    }
  }
  out.push('---');
  out.push(...footerLines(doc.footer));
  return out.join('\n\n').replace(/[ \t]+$/gm, '') + '\n';
}
