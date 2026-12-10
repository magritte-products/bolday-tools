// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The watermark engine. Everything here runs in the visitor's browser: the file is read from the
 * picker, decoded (createImageBitmap for an image, the host's own PDF.js for a PDF), drawn to a
 * canvas with the mark, and encoded back to JPEG (a PDF of one JPEG a page through ./pdf-writer.js).
 * Every output is pixels only: no text layer, annotation, attachment, form field or source metadata
 * survives a canvas re-encode.
 *
 * This module owns the bytes; ../watermark.js owns the form, the preview and the download. It has no
 * DOM dependency beyond canvases and nothing runs at import time, so tests can import it in Node.
 */

import { writePdf, jpegInfo } from './pdf-writer.js';
import { jpegOrientation, orientedSize, orientationMatrix, swapsAxes } from './exif.js';

export const SUFFIX = 'Watermarked with Bolday · bolday.in/tools/watermark';
export const SHA_LABEL = 'SHA-256 of the original';
export const DEFAULT_NOT_VALID = 'Not valid for SIM, loan, bank account or GST registration';

export const LIMITS = {
  maxBytes: 20 * 1000 * 1000,
  maxPages: 10,
  maxLongSide: 4000, // an image's long side, before the footer band
  maxArea: 16000000, // a canvas's pixels, band included: under iOS Safari's 16,777,216 cap
  pdfDpi: 200,
  minPdfDpi: 150, // the size search's floor for a PDF page
  minFooterPx: 12, // the footer text's floor in pixels: the size search stops above it
};

// Size targets in decimal bytes: a portal's "2 MB" is either 2,000,000 or 2,097,152, and the smaller
// meets both.
export const SIZE_TARGETS = { original: null, '2mb': 2000000, '1mb': 1000000, '500kb': 500000 };
const Q_HIGH = 0.92, Q_LOW = 0.4;
// The PDF writer's own bytes around the images, with headroom (header, catalog, xref, trailer; and per page
// its page object, image dictionary, content stream and xref lines).
const PDF_OVERHEAD = 1000, PDF_PAGE_OVERHEAD = 600;

// Errors carry a code: the element turns it into a message and a bolday:error event.
export class WatermarkError extends Error {
  constructor(code, message) { super(message || code); this.name = 'WatermarkError'; this.code = code; }
}

// ---------------------------------------------------------------------------------------------
// The file: its kind from its first bytes (never its name or the browser's guess), and its hash.

export function sniff(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp';
  // %PDF- within the first 1024 bytes, as readers accept it
  const head = b.subarray(0, 1024);
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return 'pdf';
  }
  if (at(4, 0x66, 0x74, 0x79, 0x70)) { // ftyp: the HEIF family
    const brand = String.fromCharCode(...b.subarray(8, 12));
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return null;
}

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
}

export function outputName(fileName, kind) {
  const base = String(fileName || 'document').split(/[\\/]/).pop();
  const dot = base.lastIndexOf('.');
  const stem = (dot > 0 ? base.slice(0, dot) : base).trim() || 'document';
  return `${stem}-marked.${kind === 'pdf' ? 'pdf' : 'jpg'}`;
}

// ---------------------------------------------------------------------------------------------
// Canvases. OffscreenCanvas where there is one, a <canvas> otherwise.

export function makeCanvas(w, h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function release(c) {
  if (!c) return;
  if (typeof c.close === 'function') { c.close(); return; } // ImageBitmap
  c.width = 0; c.height = 0;
}

export function encodeJpeg(canvas, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/jpeg', quality });
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality));
}

// ---------------------------------------------------------------------------------------------
// Sources. A source is { kind, pageCount, fullSize(), page(i, maxW?) -> {canvas, width, height, shared?}, close() }.
// page() renders on demand, so at most one full-resolution page is held at a time.

export function fitScale(w, h, longSide = LIMITS.maxLongSide, area = LIMITS.maxArea) {
  let s = Math.min(1, longSide / Math.max(w, h));
  if (w * h * s * s > area) s = Math.sqrt(area / (w * h));
  return s;
}

// Decodes an image upright. createImageBitmap with imageOrientation 'from-image' does it where the browser
// supports the option; where it does not (it throws, or a sideways photo comes back unrotated), the EXIF
// orientation is read here and applied by drawing.
async function decodeUpright(blob, bytes, kind) {
  if (typeof createImageBitmap !== 'function') throw new WatermarkError('unsupported-browser');
  const orientation = kind === 'jpeg' ? jpegOrientation(bytes) : 1;
  let bmp, applied = true;
  try {
    bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (err) {
    if (err && err.name === 'TypeError') { bmp = await createImageBitmap(blob); applied = false; } else throw err;
  }
  if (orientation === 1) return bmp;
  if (applied) {
    // 2-4 cannot be told apart by size: a browser that took the option applied them. A sideways photo (5-8)
    // that the decoder turned has its sides swapped relative to the stored frame; one still in the stored
    // frame (and not square) was not turned, and is turned here.
    if (!swapsAxes(orientation)) return bmp;
    const raw = rawJpegSize(bytes);
    if (!raw || raw.width === raw.height || bmp.width !== raw.width || bmp.height !== raw.height) return bmp;
  }
  const size = orientedSize(bmp.width, bmp.height, orientation);
  const c = makeCanvas(size.width, size.height);
  const ctx = c.getContext('2d');
  ctx.setTransform(...orientationMatrix(orientation, bmp.width, bmp.height));
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const upright = await createImageBitmap(c);
  release(c);
  return upright;
}

function rawJpegSize(b) {
  try { return jpegInfo(b); } catch { return null; }
}

export async function openImage(blob, bytes = new Uint8Array(0), kind = 'png') {
  let bmp = await decodeUpright(blob, bytes, kind);
  // The band adds height; keep room for it under the area cap (a band is at most a third of the width).
  const s = fitScale(bmp.width, bmp.height, LIMITS.maxLongSide, LIMITS.maxArea / 1.35);
  const fullW = Math.max(1, Math.round(bmp.width * s)), fullH = Math.max(1, Math.round(bmp.height * s));
  if (s < 1) {
    // Downscale once and drop the full decode, so a 48 MP photo is not held at 48 MP.
    const c = makeCanvas(fullW, fullH);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, fullW, fullH);
    bmp.close();
    bmp = await createImageBitmap(c);
    release(c);
  }
  return {
    kind: 'image',
    pageCount: 1,
    fullSize: () => [{ width: fullW, height: fullH }],
    async page(_i, maxW) {
      if (!maxW || maxW >= fullW) return { canvas: bmp, width: bmp.width, height: bmp.height, shared: true };
      const w = Math.max(1, Math.round(maxW)), h = Math.max(1, Math.round(fullH * (w / fullW)));
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      return { canvas: c, width: w, height: h };
    },
    close() { bmp.close(); },
  };
}

/**
 * Opens a PDF with the host's own PDF.js module (`lib.getDocument`). No URL is given to PDF.js
 * (no standard-font, ICC or WebAssembly location), eval and WebAssembly are off, and the bytes go in
 * as data.
 */
export async function openPdf(bytes, lib) {
  if (!lib || typeof lib.getDocument !== 'function') throw new WatermarkError('pdf-needs-pdfjs');
  const task = lib.getDocument({
    data: bytes.slice(), // PDF.js may transfer its buffer to its worker; the caller keeps the original
    isEvalSupported: false,
    useWasm: false,
    enableXfa: false,
    stopAtErrors: false,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    if (err && err.name === 'PasswordException') throw new WatermarkError('pdf-password');
    throw new WatermarkError('pdf-unreadable');
  }
  if (doc.numPages > LIMITS.maxPages) {
    const count = doc.numPages;
    try { task.destroy(); } catch {}
    throw new WatermarkError('too-many-pages', String(count));
  }
  const sizes = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    sizes.push([vp.width, vp.height]);
  }
  const pxScale = (i, dpi) => {
    const [wPt, hPt] = sizes[i];
    const s = dpi / 72;
    return s * fitScale(wPt * s, hPt * s, LIMITS.maxLongSide, LIMITS.maxArea / 1.35);
  };
  const annotationMode = lib.AnnotationMode && lib.AnnotationMode.ENABLE != null ? lib.AnnotationMode.ENABLE : 1;
  let queue = Promise.resolve();
  const renderPage = async (i, maxW) => {
    const page = await doc.getPage(i + 1);
    let s = pxScale(i, LIMITS.pdfDpi);
    if (maxW) s = Math.min(s, maxW / sizes[i][0]);
    const viewport = page.getViewport({ scale: s });
    const w = Math.max(1, Math.round(viewport.width)), h = Math.max(1, Math.round(viewport.height));
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    // Annotations' appearances are drawn as pixels; no form field, link or text survives.
    await page.render({ canvasContext: ctx, canvas: c, viewport, annotationMode, background: '#ffffff' }).promise;
    if (typeof page.cleanup === 'function') page.cleanup();
    // PDF.js keeps a page's decoded images until the document is cleaned up: without this, ten scanned
    // pages hold ten pages of pixels at once.
    if (typeof doc.cleanup === 'function') { try { await doc.cleanup(true); } catch {} }
    return { canvas: c, width: w, height: h };
  };
  return {
    kind: 'pdf',
    pageCount: doc.numPages,
    pagePts: sizes.map(s => s.slice()),
    fullSize: () => sizes.map((pt, i) => {
      const s = pxScale(i, LIMITS.pdfDpi);
      return { width: Math.max(1, Math.round(pt[0] * s)), height: Math.max(1, Math.round(pt[1] * s)) };
    }),
    minWidth: i => Math.round(sizes[i][0] * pxScale(i, LIMITS.minPdfDpi)),
    // One render at a time: PDF.js refuses doc.cleanup() while another page renders, and the preview and the
    // output both ask for pages.
    page(i, maxW) {
      const run = queue.then(() => renderPage(i, maxW));
      queue = run.catch(() => {});
      return run;
    },
    close() { try { task.destroy(); } catch {} },
  };
}

/**
 * Opens a file's bytes as a source. `pdfjs` is the host's PDF.js module, or null.
 * Throws WatermarkError: unsupported | heic | pdf-needs-pdfjs | pdf-password | pdf-unreadable |
 * too-many-pages | decode-failed | unsupported-browser.
 */
export async function openSource(bytes, pdfjs) {
  const kind = sniff(bytes);
  if (!kind) throw new WatermarkError('unsupported');
  if (kind === 'heic') throw new WatermarkError('heic');
  if (kind === 'pdf') return openPdf(bytes, pdfjs);
  const blob = new Blob([bytes], { type: `image/${kind}` });
  try {
    return await openImage(blob, bytes, kind);
  } catch (err) {
    if (err instanceof WatermarkError) throw err;
    throw new WatermarkError('decode-failed');
  }
}

// ---------------------------------------------------------------------------------------------
// The text. The body is the person's to edit; the suffix and the SHA-256 line are not.

// A line is tested in a folded form: compatibility forms folded (NFKC), invisible format characters removed, every
// dash a hyphen, so a look-alike spelling ("SHA‑256" with U+2011, "Bo<U+200B>lday") is caught as the plain one is.
const fold = l => String(l).normalize('NFKC').replace(/[\p{Cf}]/gu, '').replace(/\p{Pd}/gu, '-').replace(/\s+/g, ' ').toLowerCase();
const IMITATIONS = [/sha ?-? ?256/, /watermarked ?with ?bolday/, /bolday ?\. ?in/, /[0-9a-f]{40,}/, /fingerprint/];

// Whether a typed line imitates the fixed lines (the suffix, the SHA-256 line): such a line is never drawn,
// wherever it is typed.
export function isImitation(line) {
  const f = fold(line);
  return IMITATIONS.some(re => re.test(f));
}
const clean = l => String(l || '').replace(/\s+/g, ' ').trim();

// The body as drawn: blank lines dropped, and any line that imitates the fixed lines dropped too.
export function cleanBody(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(clean)
    .filter(l => l && !isImitation(l))
    .slice(0, 8)
    .map(l => l.slice(0, 200));
}

// A one-line free-text value (the Hindi line): kept, trimmed, unless it imitates the fixed lines.
export function cleanLine(text, max = 120) {
  const l = clean(text).slice(0, max);
  return l && !isImitation(l) ? l : null;
}

export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!m) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mi = Number(m[2]) - 1;
  if (mi < 0 || mi > 11) return '';
  return `${Number(m[3])} ${months[mi]} ${m[1]}`;
}

// The body's default text from the fields.
export function composeBody(f) {
  const first = [], second = [];
  if (f.givenTo) first.push(`GIVEN TO: ${f.givenTo}`);
  if (f.purpose) first.push(`PURPOSE: ${f.purpose}`);
  if (f.validUntil) second.push(`VALID UNTIL: ${formatDate(f.validUntil)}`);
  if (f.notValidOn && f.notValidFor) {
    const t = f.notValidFor.trim();
    second.push(/^not valid for\b/i.test(t) ? `NOT VALID FOR: ${t.replace(/^not valid for\s*:?\s*/i, '')}` : t);
  }
  const lines = [first.join(' | '), second.join(' | ')];
  if (f.givenByOn && f.givenBy) lines.push(`GIVEN BY: ${f.givenBy}`);
  return lines.filter(Boolean).join('\n');
}

// The diagonal's short line: who, why, until when.
export function composeDiagonal(f) {
  const parts = [];
  if (f.givenTo) parts.push(`For ${f.givenTo}`);
  if (f.purpose) parts.push(f.purpose);
  if (f.validUntil) parts.push(`until ${formatDate(f.validUntil)}`);
  return parts.filter(p => !isImitation(p)).join(' · ').slice(0, 120);
}

// ---------------------------------------------------------------------------------------------
// Drawing. Every size is a fraction of the output width, so the preview (small) and the output
// (full) are the same picture at two scales.

export const STYLE = {
  opacity: 0.22,
  bandBg: '#0f172a',
  bandFg: '#f8fafc',
  bandMuted: '#cbd5e1',
  diagInk: '15,23,42',
  diagHalo: '255,255,255',
  mask: '#000000',
  // The host page's font is used (the element passes its computed font-family as mark.font); these are
  // the fallbacks. No font is bundled or fetched: Devanagari is drawn in whatever the visitor's system has.
  sans: 'system-ui, sans-serif',
  mono: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace',
};

const family = mark => {
  const f = mark && typeof mark.font === 'string' ? mark.font.replace(/[;{}<>]/g, '').trim() : '';
  return f ? `${f}, ${STYLE.sans}` : STYLE.sans;
};

function wrap(ctx, text, maxW) {
  const words = text.split(' ');
  const out = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxW || !line) line = next;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  // a single word wider than the line: break it by characters
  return out.flatMap(l => {
    if (ctx.measureText(l).width <= maxW) return [l];
    const parts = [];
    let cur = '';
    for (const ch of l) {
      if (ctx.measureText(cur + ch).width > maxW && cur) { parts.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) parts.push(cur);
    return parts;
  });
}

// The footer's metrics at width W: font sizes and the lines as wrapped.
// mark.suffix === false leaves out the fixed suffix line (the element's attribution="off").
export function footerLayout(ctx, W, mark) {
  const sans = family(mark);
  const pad = Math.round(W * 0.03);
  const fs = Math.max(W / 52, 1);
  const inner = Math.max(1, W - 2 * pad);
  const rows = [];
  ctx.font = `600 ${fs}px ${sans}`;
  for (const l of mark.body || []) for (const w of wrap(ctx, l, inner)) rows.push({ text: w, font: `600 ${fs}px ${sans}`, size: fs, color: STYLE.bandFg });
  if (mark.hindi) {
    const font = `500 ${fs}px ${sans}`;
    ctx.font = font;
    for (const w of wrap(ctx, mark.hindi, inner)) rows.push({ text: w, font, size: fs * 1.15, color: STYLE.bandFg });
  }
  const small = fs * 0.8;
  if (mark.suffix !== false) {
    ctx.font = `500 ${small}px ${sans}`;
    wrap(ctx, SUFFIX, inner).forEach((w, k) => rows.push({ text: w, font: `500 ${small}px ${sans}`, size: small, color: STYLE.bandMuted, gapBefore: k === 0 ? fs * 0.35 : 0 }));
  }
  if (mark.sha256) {
    rows.push({ text: `${SHA_LABEL}:`, font: `500 ${small}px ${sans}`, size: small, color: STYLE.bandMuted, gapBefore: mark.suffix === false ? fs * 0.35 : 0 });
    // all 64 digits on one line: the face shrinks to fit the width
    let ms = small;
    ctx.font = `500 ${ms}px ${STYLE.mono}`;
    const wHex = ctx.measureText(mark.sha256).width;
    if (wHex > inner) ms *= inner / wHex;
    rows.push({ text: mark.sha256, font: `500 ${ms}px ${STYLE.mono}`, size: ms, color: STYLE.bandFg, mono: true });
  }
  const lead = 1.35;
  let h = pad * 0.8;
  for (const r of rows) h += (r.gapBefore || 0) + r.size * lead;
  h += pad * 0.8;
  return { pad, rows, lead, height: Math.max(1, Math.ceil(h)), minFont: rows.length ? Math.min(...rows.map(r => r.size)) : Infinity };
}

function drawDiagonal(ctx, W, H, text, mark) {
  if (!text) return;
  const fs = W / 26;
  ctx.save();
  ctx.font = `700 ${fs}px ${family(mark)}`;
  ctx.textBaseline = 'middle';
  const unit = `${text}     `;
  const unitW = Math.max(ctx.measureText(unit).width, fs * 4);
  const diag = Math.hypot(W, H);
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-Math.atan2(H, W) * 0.75 - Math.PI / 12);
  const stepY = fs * 3.2;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(1, fs * 0.08);
  for (let y = -diag / 2, row = 0; y < diag / 2 + stepY; y += stepY, row++) {
    const shift = (row % 2) * unitW / 2;
    for (let x = -diag / 2 - unitW + shift; x < diag / 2; x += unitW) {
      ctx.strokeStyle = `rgba(${STYLE.diagHalo},${STYLE.opacity * 0.9})`;
      ctx.strokeText(unit, x, y);
      ctx.fillStyle = `rgba(${STYLE.diagInk},${STYLE.opacity})`;
      ctx.fillText(unit, x, y);
    }
  }
  ctx.restore();
}

function drawFooter(ctx, W, top, layout) {
  ctx.save();
  ctx.fillStyle = STYLE.bandBg;
  ctx.fillRect(0, top, W, layout.height);
  ctx.textBaseline = 'alphabetic';
  let y = top + layout.pad * 0.8;
  for (const r of layout.rows) {
    y += (r.gapBefore || 0) + r.size * layout.lead;
    ctx.font = r.font;
    ctx.fillStyle = r.color;
    ctx.fillText(r.text, layout.pad, y - r.size * 0.32);
  }
  ctx.restore();
}

// The mark on one page: src (a canvas or bitmap of the page) drawn at width W, then the diagonal, then the
// masks (last, so a mask's pixels are uniform), then the band below the page.
// mark = { body: [lines], hindi, sha256, diagonal, suffix: bool, font, masks: [{page, x, y, w, h}] (fractions) }
export function drawMarked(src, srcW, srcH, W, mark, pageIndex = 0) {
  W = Math.max(1, Math.round(W));
  let H = Math.max(1, Math.round(srcH * (W / srcW)));
  const probe = makeCanvas(1, 1).getContext('2d');
  let layout = footerLayout(probe, W, mark);
  // The whole canvas, band included, stays under the area cap: a long text makes a tall band, and the page is
  // drawn narrower to make room for it.
  for (let k = 0; k < 8 && W * (H + layout.height) > LIMITS.maxArea; k++) {
    W = Math.max(1, Math.floor(W * Math.sqrt(LIMITS.maxArea / (W * (H + layout.height))) * 0.995));
    H = Math.max(1, Math.round(srcH * (W / srcW)));
    layout = footerLayout(probe, W, mark);
  }
  const c = makeCanvas(W, H + layout.height);
  const ctx = c.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, W, H);
  drawDiagonal(ctx, W, H, mark.diagonal, mark);
  for (const m of mark.masks || []) {
    if (m.page !== pageIndex) continue;
    ctx.fillStyle = STYLE.mask;
    // pixel-snapped outward, so no blended edge pixel is left inside the bar
    const x0 = Math.floor(m.x * W), y0 = Math.floor(m.y * H);
    const x1 = Math.ceil((m.x + m.w) * W), y1 = Math.ceil((m.y + m.h) * H);
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  }
  drawFooter(ctx, W, H, layout);
  return { canvas: c, width: W, height: H + layout.height, imageHeight: H, minFont: layout.minFont };
}

// The narrowest width at which the footer's smallest text stays at or above the floor.
export function minWidthForFooter(mark) {
  const probe = makeCanvas(1, 1).getContext('2d');
  let lo = 50, hi = 8000;
  while (hi - lo > 4) {
    const mid = (lo + hi) >> 1;
    if (footerLayout(probe, mid, mark).minFont >= LIMITS.minFooterPx) hi = mid; else lo = mid;
  }
  return hi;
}

// ---------------------------------------------------------------------------------------------
// The size search on one page: quality first (0.92 down to 0.4), then width at 0.4, never below the
// footer's floor (or 150 dpi for a PDF page). Each step is aimed by interpolating the sizes already
// measured (log size against quality, size against area), and a page starts from the settings the page
// before it settled on. Each guess is checked by encoding it: the size used is always a real Blob's.
// Returns the largest result found within budget, or, when none is, the result at the floor with met: false.

const QUALITY_STEPS = 4, WIDTH_STEPS = 5;

export async function fitPage(srcCanvas, srcW, srcH, fullW, minW, mark, pageIndex, budget, stats, hint) {
  const enc = async (c, q) => { const b = await encodeJpeg(c, q); if (stats) stats.encodes++; return b; };
  const at = async (w, q) => {
    const d = drawMarked(srcCanvas, srcW, srcH, w, mark, pageIndex);
    try { return { blob: await enc(d.canvas, q), width: d.width, height: d.height, quality: q }; } finally { release(d.canvas); }
  };
  if (budget == null) return { ...(await at(fullW, Q_HIGH)), met: true };
  const floorW = Math.min(fullW, Math.max(minW, minWidthForFooter(mark)));
  const fits = r => r.blob.size <= budget;
  const near = r => fits(r) && r.blob.size >= budget * 0.85;

  if (hint) {
    const r = await at(Math.min(fullW, Math.max(floorW, hint.width)), hint.quality);
    if (near(r) || (fits(r) && hint.width >= fullW && hint.quality >= Q_HIGH)) return { ...r, met: true };
    if (!fits(r) && hint.met === false && r.width <= floorW) return { ...r, met: false, atFloor: true };
  }

  // Quality, at full width.
  const full = drawMarked(srcCanvas, srcW, srcH, fullW, mark, pageIndex);
  let best = null, low = null;
  try {
    const encF = async q => ({ blob: await enc(full.canvas, q), width: full.width, height: full.height, quality: q });
    const hi = await encF(Q_HIGH);
    if (fits(hi)) return { ...hi, met: true };
    low = await encF(Q_LOW);
    if (fits(low)) {
      best = low;
      let a = low, b = hi; // a fits, b does not
      for (let k = 0; k < QUALITY_STEPS && b.quality - a.quality > 0.02; k++) {
        const la = Math.log(a.blob.size), lb = Math.log(b.blob.size), lt = Math.log(budget * 0.97);
        let q = a.quality + (b.quality - a.quality) * ((lt - la) / (lb - la));
        q = Math.min(b.quality - 0.01, Math.max(a.quality + 0.01, q));
        const r = await encF(Math.round(q * 1000) / 1000);
        if (fits(r)) { a = r; best = r; if (near(r) && r.blob.size >= budget * 0.93) break; } else b = r;
      }
      return { ...best, met: true };
    }
  } finally {
    release(full.canvas);
  }

  // Width, at quality 0.4: size goes roughly with area.
  let a = null, b = low; // a fits, b does not
  let w = Math.round(fullW * Math.sqrt((budget * 0.95) / low.blob.size));
  for (let k = 0; k < WIDTH_STEPS; k++) {
    w = Math.min(fullW - 1, Math.max(floorW, w));
    const r = await at(w, Q_LOW);
    if (fits(r)) { a = r; if (near(r) && r.blob.size >= budget * 0.9) break; } else b = r;
    if (!fits(r) && w <= floorW) return { ...r, met: false, atFloor: true };
    const ref = a && b ? null : r;
    if (ref) w = Math.round(r.width * Math.sqrt((budget * 0.95) / r.blob.size) * (fits(r) ? 1 : 0.98));
    else {
      const sa = a.blob.size, sb = b.blob.size, aa = a.width ** 2, ab = b.width ** 2;
      const t = Math.min(0.9, Math.max(0.1, (budget * 0.97 - sa) / (sb - sa)));
      w = Math.round(Math.sqrt(aa + (ab - aa) * t));
      if (Math.abs(w - a.width) < Math.max(8, fullW * 0.01)) break;
    }
  }
  if (a) return { ...a, met: true };
  const floor = await at(floorW, Q_LOW);
  return { ...floor, met: fits(floor), atFloor: true };
}

// A page at its floor: the narrowest width allowed, quality 0.4. The smallest the tool makes it.
export async function floorPage(srcCanvas, srcW, srcH, fullW, minW, mark, pageIndex, stats) {
  const floorW = Math.min(fullW, Math.max(minW, minWidthForFooter(mark)));
  const d = drawMarked(srcCanvas, srcW, srcH, floorW, mark, pageIndex);
  try {
    const blob = await encodeJpeg(d.canvas, Q_LOW);
    if (stats) stats.encodes++;
    return { blob, width: d.width, height: d.height, quality: Q_LOW, met: false, atFloor: true };
  } finally { release(d.canvas); }
}

// ---------------------------------------------------------------------------------------------
// The whole output: an image's one JPEG, or a PDF of one JPEG a page. Pages go one at a time (render, mark,
// fit, encode, release), so memory holds one full page, not ten. The result's size is the Blob's own.

export async function produce(source, mark, target, { onProgress, stats } = {}) {
  const budget = target == null ? null : target;
  const sizes = source.fullSize();
  const n = Math.min(source.pageCount, LIMITS.maxPages);
  const isPdf = source.kind === 'pdf';
  const overheadAll = isPdf ? PDF_OVERHEAD + PDF_PAGE_OVERHEAD * n : 0;
  const minWidth = i => (isPdf ? source.minWidth(i) : 1);
  const pages = [];
  let used = 0;
  for (let i = 0; i < n; i++) {
    if (onProgress) onProgress(i, n);
    const { canvas, width, height, shared } = await source.page(i);
    try {
      const share = budget == null ? null : Math.max(1, Math.floor((budget - overheadAll - used) / (n - i)));
      const hint = pages.length ? pages[pages.length - 1] : null;
      const r = await fitPage(canvas, width, height, sizes[i].width, minWidth(i), mark, i, share, stats, hint);
      used += r.blob.size;
      pages.push(r);
    } finally {
      if (!shared) release(canvas);
    }
  }
  // The first pass shares the budget page by page, so an early page can keep quality a later one needed. When the
  // target is missed, every page's floor is measured; if the floors fit, the budget is shared out over them in
  // proportion and the pages fitted again; if not, the floors are the output: the smallest the tool can make.
  if (budget != null && n > 1 && used + overheadAll > budget && pages.some(p => p.quality > Q_LOW || !p.atFloor)) {
    const floors = [];
    for (let i = 0; i < n; i++) {
      if (onProgress) onProgress(i, n, 'again');
      const { canvas, width, height, shared } = await source.page(i);
      try { floors.push(await floorPage(canvas, width, height, sizes[i].width, minWidth(i), mark, i, stats)); } finally { if (!shared) release(canvas); }
    }
    const sumFloor = floors.reduce((a, f) => a + f.blob.size, 0);
    if (sumFloor + overheadAll > budget) {
      pages.splice(0, pages.length, ...floors);
    } else {
      const spare = budget - overheadAll - sumFloor;
      const again = [];
      for (let i = 0; i < n; i++) {
        if (onProgress) onProgress(i, n, 'again');
        const { canvas, width, height, shared } = await source.page(i);
        try {
          const share = Math.floor(floors[i].blob.size + spare * (floors[i].blob.size / sumFloor));
          const r = await fitPage(canvas, width, height, sizes[i].width, minWidth(i), mark, i, share, stats, again[i - 1] || null);
          again.push(r.blob.size <= share ? r : floors[i]);
        } finally { if (!shared) release(canvas); }
      }
      pages.splice(0, pages.length, ...again);
    }
  }
  let blob;
  if (isPdf) {
    const parts = [];
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      // The page keeps the source page's width in points; the band adds to its height.
      const wPt = source.pagePts[i][0];
      parts.push({ jpeg: new Uint8Array(await p.blob.arrayBuffer()), dpi: (p.width * 72) / wPt });
    }
    blob = new Blob([writePdf(parts)], { type: 'application/pdf' });
  } else {
    blob = pages[0].blob;
  }
  const met = budget == null ? true : blob.size <= budget;
  return { blob, size: blob.size, met, type: isPdf ? 'application/pdf' : 'image/jpeg', pages: pages.map(p => ({ width: p.width, height: p.height, quality: p.quality, bytes: p.blob.size })) };
}
