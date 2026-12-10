// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writePdf, jpegInfo, num } from '../src/watermark/pdf-writer.js';
import { jpegOrientation, orientedSize, orientationMatrix } from '../src/watermark/exif.js';
import { sniff, footerLayout, cleanBody, cleanLine, composeBody, composeDiagonal, formatDate, outputName, isImitation, fitScale, SUFFIX } from '../src/watermark/engine.js';

// A structurally valid JPEG header: SOI, APP0, SOF0 (w × h, 3 components), then EOI. Enough for the writer,
// which embeds the bytes as they are.
function fakeJpeg(w, h, components = 3, extra = []) {
  const sof = [0xff, 0xc0, 0x00, 8 + 3 * components, 8, h >> 8, h & 255, w >> 8, w & 255, components];
  for (let c = 0; c < components; c++) sof.push(c + 1, 0x11, 0);
  return Uint8Array.from([0xff, 0xd8, ...extra, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0, ...sof, 0xff, 0xd9]);
}

// EXIF APP1 with one IFD entry: orientation o.
function exifApp1(o, little = false) {
  const u16 = v => (little ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const u32 = v => (little ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]);
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(o), 0, 0, ...u32(0)];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = body.length + 2;
  return [0xff, 0xe1, len >> 8, len & 255, ...body];
}

const latin1 = bytes => Buffer.from(bytes).toString('latin1');

// Parses the writer's output the way a reader does: startxref -> xref table -> each object at its offset.
function parse(pdf) {
  const s = latin1(pdf);
  assert.ok(s.startsWith('%PDF-1.4\n'), 'header');
  assert.ok(s.endsWith('%%EOF\n'), 'trailer end');
  const sx = /startxref\n(\d+)\n%%EOF\n$/.exec(s);
  assert.ok(sx, 'startxref');
  const xrefAt = Number(sx[1]);
  assert.equal(s.slice(xrefAt, xrefAt + 5), 'xref\n', 'startxref points at the xref table');
  const head = /^xref\n0 (\d+)\n/.exec(s.slice(xrefAt));
  const size = Number(head[1]);
  const entriesAt = xrefAt + head[0].length;
  const offsets = [];
  for (let k = 0; k < size; k++) {
    const e = s.slice(entriesAt + k * 20, entriesAt + (k + 1) * 20);
    assert.match(e, /^\d{10} \d{5} [nf] \n$/, `xref entry ${k} is 20 bytes`);
    offsets.push(Number(e.slice(0, 10)));
  }
  const objects = {};
  for (let k = 1; k < size; k++) {
    assert.equal(s.slice(offsets[k], offsets[k] + `${k} 0 obj`.length), `${k} 0 obj`, `object ${k} at its xref offset`);
    const end = s.indexOf('endobj', offsets[k]);
    objects[k] = s.slice(offsets[k], end);
  }
  const trailer = /trailer\n<< \/Size (\d+) \/Root (\d+) 0 R >>/.exec(s);
  assert.equal(Number(trailer[1]), size);
  return { s, size, offsets, objects, root: Number(trailer[2]) };
}

test('writePdf: header, one page per JPEG, xref offsets that parse back', () => {
  const a = fakeJpeg(1700, 2400), b = fakeJpeg(800, 600);
  const pdf = writePdf([{ jpeg: a, dpi: 200 }, { jpeg: b }]);
  const { objects, root, size } = parse(pdf);
  assert.equal(size, 9);
  assert.match(objects[root], /\/Type \/Catalog \/Pages 2 0 R/);
  assert.match(objects[2], /\/Type \/Pages \/Kids \[3 0 R 6 0 R\] \/Count 2/);
  // MediaBox in points from the pixel size at the page's dpi
  assert.match(objects[3], /\/MediaBox \[0 0 612 864\]/);
  assert.match(objects[6], /\/MediaBox \[0 0 800 600\]/);
  assert.match(objects[4], /\/Subtype \/Image \/Width 1700 \/Height 2400 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length 41 >>/);
  assert.match(objects[5], /q 612 0 0 864 0 0 cm \/Im0 Do Q/);
});

test('writePdf: the JPEG bytes are embedded unchanged, with the stated length', () => {
  const j = fakeJpeg(10, 20);
  const pdf = writePdf([{ jpeg: j }]);
  const s = latin1(pdf);
  const at = s.indexOf('stream\n', s.indexOf('/DCTDecode')) + 'stream\n'.length;
  assert.deepEqual(pdf.subarray(at, at + j.length), j);
  assert.equal(s.slice(at + j.length, at + j.length + 10), '\nendstream');
});

test('writePdf: no /Info, no text, no fonts, no metadata', () => {
  const s = latin1(writePdf([{ jpeg: fakeJpeg(4, 4) }]));
  for (const word of ['/Info', '/Font', '/Metadata', '/Annots', '/Title', '/Author', '/Producer', 'BT']) assert.ok(!s.includes(word), word);
});

test('writePdf: explicit size in points, grey and CMYK images', () => {
  const pdf = writePdf([{ jpeg: fakeJpeg(100, 50, 1), widthPt: 595.2756, heightPt: 297.63 }, { jpeg: fakeJpeg(100, 50, 4) }]);
  const { objects } = parse(pdf);
  assert.match(objects[3], /\/MediaBox \[0 0 595.2756 297.63\]/);
  assert.match(objects[4], /\/DeviceGray/);
  assert.match(objects[7], /\/DeviceCMYK \/BitsPerComponent 8 \/Decode \[1 0 1 0 1 0 1 0\]/);
});

test('writePdf: ten pages count ten', () => {
  const pages = Array.from({ length: 10 }, (_, i) => ({ jpeg: fakeJpeg(100 + i, 100) }));
  const { objects, size } = parse(writePdf(pages));
  assert.match(objects[2], /\/Count 10 >>/);
  assert.equal(size, 33);
});

test('writePdf: refuses no pages and a non-JPEG', () => {
  assert.throws(() => writePdf([]));
  assert.throws(() => writePdf([{ jpeg: Uint8Array.of(0x89, 0x50, 0x4e, 0x47) }]));
});

test('jpegInfo and num', () => {
  assert.deepEqual(jpegInfo(fakeJpeg(321, 123)), { width: 321, height: 123, components: 3, progressive: false });
  assert.equal(num(612), '612');
  assert.equal(num(0.1 + 0.2), '0.3');
  assert.equal(num(-0.00001), '0');
  assert.equal(num(12.345678), '12.3457');
});

test('sniff: by first bytes, never by name', () => {
  assert.equal(sniff(fakeJpeg(1, 1)), 'jpeg');
  assert.equal(sniff(Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)), 'png');
  assert.equal(sniff(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(sniff(new TextEncoder().encode('%PDF-1.7\n')), 'pdf');
  assert.equal(sniff(new TextEncoder().encode('junk before it %PDF-1.4')), 'pdf');
  assert.equal(sniff(Uint8Array.of(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63)), 'heic');
  assert.equal(sniff(Uint8Array.of(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31)), 'heic');
  assert.equal(sniff(Uint8Array.of(0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d)), null); // mp4
  assert.equal(sniff(new TextEncoder().encode('GIF89a')), null);
  assert.equal(sniff(new Uint8Array(0)), null);
  assert.equal(sniff(writePdf([{ jpeg: fakeJpeg(2, 2) }])), 'pdf');
});

test('exif: orientation from big- and little-endian APP1, 1 when absent', () => {
  for (const o of [1, 3, 6, 8]) {
    assert.equal(jpegOrientation(fakeJpeg(4, 2, 3, exifApp1(o))), o);
    assert.equal(jpegOrientation(fakeJpeg(4, 2, 3, exifApp1(o, true))), o);
  }
  assert.equal(jpegOrientation(fakeJpeg(4, 2)), 1);
  assert.equal(jpegOrientation(Uint8Array.of(1, 2, 3)), 1);
  assert.deepEqual(orientedSize(4, 2, 6), { width: 2, height: 4 });
  assert.deepEqual(orientedSize(4, 2, 3), { width: 4, height: 2 });
  // orientation 6 (turn clockwise): the stored top-left corner lands top-right
  const [a, b, c, d, e, f] = orientationMatrix(6, 4, 2);
  assert.deepEqual([a * 0 + c * 0 + e, b * 0 + d * 0 + f], [2, 0]);
});

test('text: imitations of the fixed lines are dropped', () => {
  assert.ok(isImitation('SHA‑256 of the original: 00'));
  assert.ok(isImitation('Watermarked with Bo\u200Blday'));
  assert.ok(isImitation('see bolday . in'));
  assert.deepEqual(cleanBody(`GIVEN TO: A\n\n${SUFFIX}\nPURPOSE:  B `), ['GIVEN TO: A', 'PURPOSE: B']);
  // Typed text in another script is kept as typed (written with escapes: no Devanagari literal ships in this package).
  const typed = '\u0915\u0947\u0935\u0932 \u0939\u094b\u091f\u0932';
  assert.equal(cleanLine(`  ${typed} `), typed);
  assert.equal(cleanLine('fingerprint 1234'), null);
});

test('text: body, diagonal, date and output name', () => {
  const f = { givenTo: 'Green Heights', purpose: 'Hotel check-in', validUntil: '2026-12-31', notValidOn: true, notValidFor: 'Not valid for SIM', givenByOn: true, givenBy: 'A B' };
  assert.equal(composeBody(f), 'GIVEN TO: Green Heights | PURPOSE: Hotel check-in\nVALID UNTIL: 31 Dec 2026 | NOT VALID FOR: SIM\nGIVEN BY: A B');
  assert.equal(composeDiagonal(f), 'For Green Heights · Hotel check-in · until 31 Dec 2026');
  assert.equal(formatDate('2026-13-01'), '');
  assert.equal(outputName('C:\\x\\aadhaar.front.HEIC', 'image'), 'aadhaar.front-marked.jpg');
  assert.equal(outputName('', 'pdf'), 'document-marked.pdf');
});

test('limits: long side 4000 and area 16e6', () => {
  assert.equal(fitScale(8000, 2000), 0.5);
  const s = fitScale(4000, 4000);
  assert.ok(Math.abs(4000 * 4000 * s * s - 16e6) < 1);
  assert.equal(fitScale(1000, 800), 1);
});

// A canvas context stand-in: footerLayout only measures text.
const fakeCtx = () => ({ font: '', measureText: t => ({ width: String(t).length * 6 }) });

test('footer: the fixed suffix is a row when suffix is on or absent, and not when it is false (attribution off)', () => {
  const rows = mark => footerLayout(fakeCtx(), 2000, mark).rows.map(r => r.text).join(' ');
  assert.ok(rows({ body: ['GIVEN TO: A'] }).includes('Watermarked with Bolday'), 'absent means on');
  assert.ok(rows({ body: ['GIVEN TO: A'], suffix: true }).includes('Watermarked with Bolday'));
  const off = rows({ body: ['GIVEN TO: A'], suffix: false, sha256: 'ab'.repeat(32) });
  assert.ok(!off.includes('Watermarked') && !off.includes('bolday.in'), off);
  assert.ok(off.includes('GIVEN TO: A') && off.includes('SHA-256 of the original'), 'the body and the SHA-256 line stay');
  const hOn = footerLayout(fakeCtx(), 2000, { body: ['x'], suffix: true }).height;
  const hOff = footerLayout(fakeCtx(), 2000, { body: ['x'], suffix: false }).height;
  assert.ok(hOff < hOn, 'the band is shorter without the suffix row');
});
