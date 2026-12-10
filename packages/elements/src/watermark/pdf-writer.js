// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * A minimal PDF 1.4 writer: one page per JPEG, each page showing its image edge to edge.
 *
 * The JPEG bytes are embedded unchanged with /DCTDecode, so nothing is re-encoded here. The file has
 * no /Info dictionary, no text, no fonts, no annotations and no metadata: only the pixels. Pure code
 * (bytes in, bytes out), so it runs the same in a browser and in Node.
 */

const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/**
 * Reads a JPEG's frame header: its size in pixels and number of colour components.
 * @param {Uint8Array} b
 * @returns {{width:number, height:number, components:number, progressive:boolean}}
 */
export function jpegInfo(b) {
  if (!(b instanceof Uint8Array)) b = new Uint8Array(b);
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('not a JPEG');
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) throw new Error('JPEG marker expected');
    let m = b[i + 1];
    while (m === 0xff && i + 2 < b.length) { i++; m = b[i + 1]; } // fill bytes
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; } // no length
    if (m === 0xd9 || m === 0xda) break; // end of image, or entropy-coded data before any frame header
    const len = (b[i + 2] << 8) | b[i + 3];
    if (SOF_MARKERS.has(m)) {
      if (i + 9 >= b.length) break;
      return {
        height: (b[i + 5] << 8) | b[i + 6],
        width: (b[i + 7] << 8) | b[i + 8],
        components: b[i + 9],
        progressive: m === 0xc2 || m === 0xc6 || m === 0xca || m === 0xce,
      };
    }
    i += 2 + len;
  }
  throw new Error('JPEG frame header not found');
}

// A number as PDF writes it: at most four decimals, no exponent, no trailing zeros.
export function num(n) {
  if (!Number.isFinite(n)) throw new Error('not a finite number');
  const s = (Math.round(n * 10000) / 10000).toFixed(4).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}

const ascii = s => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

/**
 * Writes a PDF of one image per page.
 *
 * @param {Array<{jpeg: Uint8Array, dpi?: number, widthPt?: number, heightPt?: number}>} pages
 *   Each page's JPEG bytes. The page size, in points, is the image's pixel size at `dpi`
 *   (default 72: one pixel a point), unless `widthPt` and `heightPt` are both given.
 * @returns {Uint8Array} the PDF file's bytes
 */
export function writePdf(pages) {
  if (!Array.isArray(pages) || pages.length === 0) throw new Error('at least one page is needed');
  const chunks = [];
  let offset = 0;
  const push = bytes => { chunks.push(bytes); offset += bytes.length; };
  const text = s => push(ascii(s));
  const offsets = []; // offsets[objectNumber] = byte offset of "n 0 obj"

  // Header, then a comment of four bytes above 127 so transfer tools treat the file as binary.
  text('%PDF-1.4\n');
  push(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a));

  const n = pages.length;
  const pageObj = i => 3 + i * 3; // page, then its image, then its content stream
  const obj = (num, body) => { offsets[num] = offset; text(`${num} 0 obj\n${body}\nendobj\n`); };

  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${n} >>`);

  pages.forEach((p, i) => {
    const jpeg = p.jpeg instanceof Uint8Array ? p.jpeg : new Uint8Array(p.jpeg);
    const info = jpegInfo(jpeg);
    const dpi = p.dpi > 0 ? p.dpi : 72;
    const wPt = p.widthPt > 0 && p.heightPt > 0 ? p.widthPt : (info.width * 72) / dpi;
    const hPt = p.widthPt > 0 && p.heightPt > 0 ? p.heightPt : (info.height * 72) / dpi;
    const space = info.components === 1 ? '/DeviceGray' : info.components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    const decode = info.components === 4 ? ' /Decode [1 0 1 0 1 0 1 0]' : ''; // Adobe-style inverted CMYK
    const base = pageObj(i);

    obj(base, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(wPt)} ${num(hPt)}] /Resources << /XObject << /Im0 ${base + 1} 0 R >> /ProcSet [/PDF /ImageB /ImageC] >> /Contents ${base + 2} 0 R >>`);

    offsets[base + 1] = offset;
    text(`${base + 1} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${info.width} /Height ${info.height} /ColorSpace ${space} /BitsPerComponent 8${decode} /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
    push(jpeg);
    text('\nendstream\nendobj\n');

    const content = `q ${num(wPt)} 0 0 ${num(hPt)} 0 0 cm /Im0 Do Q`;
    obj(base + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  const size = 3 + n * 3;
  const xref = offset;
  let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let k = 1; k < size; k++) table += `${String(offsets[k]).padStart(10, '0')} 00000 n \n`;
  text(table);
  text(`trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
