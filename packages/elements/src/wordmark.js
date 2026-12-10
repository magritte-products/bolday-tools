// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: LicenseRef-Bolday-Trademark
//
// The Bolday owl mark, as drawing instructions for an inline SVG. It is a trademark and is not
// licensed under MIT or CC BY 4.0; see TRADEMARKS.md. It prints only while attribution is on.
// Forks and modified builds remove this file and the code that draws it.

const SVG_NS = 'http://www.w3.org/2000/svg';
const ORANGE = '#f36e21';

const SHAPES = [
  ['path', {
    d: 'M16.12,1.12h-5C5.6,1.12,1.12,5.6,1.12,11.12s4.48,10,10,10h5c-2.76,0-5-2.24-5-5h10c2.76,0,5-2.24,5-5,0-5.52-4.48-10-10-10Z',
    fill: 'none', stroke: ORANGE, 'stroke-linejoin': 'round', 'stroke-width': '2.25',
  }],
  ['circle', { cx: '20.76', cy: '8.97', r: '3', fill: ORANGE }],
  ['circle', { cx: '6.49', cy: '8.97', r: '3', fill: ORANGE }],
  ['polygon', { points: '13.63 12.13 10.16 6.13 17.09 6.13 13.63 12.13', fill: ORANGE }],
];

/**
 * Build the owl mark as an <svg> element in `doc` (createElementNS only; no markup parsing).
 * @param {Document} doc
 * @param {string} className
 * @returns {SVGSVGElement}
 */
export function owlMark(doc, className) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 27.25 22.25');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Bolday');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  for (const [tag, attrs] of SHAPES) {
    const el = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
