// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// A small PNG codec for the README images, with no dependency: an encoder that picks the best filter for each row and
// deflates at level 9, and a decoder for what it writes (8-bit grey, RGB or RGBA, no interlace). It writes no text
// chunks, no timestamp and no gamma, so the same pixels always give the same bytes.

import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let table = null;
function crc32(buf) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const body = Buffer.concat([head.subarray(4), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head.subarray(0, 4), body, tail]);
}

const paeth = (a, b, c) => {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Apply filter `type` to one row (`row`, with `prev` the unfiltered row above, bpp bytes per pixel). */
function filterRow(type, row, prev, bpp, out, offset) {
  out[offset] = type;
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    const c = prev && i >= bpp ? prev[i - bpp] : 0;
    let predicted = 0;
    if (type === 1) predicted = a;
    else if (type === 2) predicted = b;
    else if (type === 3) predicted = (a + b) >> 1;
    else if (type === 4) predicted = paeth(a, b, c);
    out[offset + 1 + i] = (row[i] - predicted) & 0xff;
  }
}

/**
 * @param {{width: number, height: number, channels: 1|3|4, data: Uint8Array}} image  tightly packed 8-bit rows
 * @returns {Buffer}
 */
export function encodePng({ width, height, channels, data }) {
  if (![1, 3, 4].includes(channels)) throw new Error('png: channels must be 1, 3 or 4');
  if (data.length !== width * height * channels) throw new Error('png: data does not match the size');
  const colorType = { 1: 0, 3: 2, 4: 6 }[channels];
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  const scratch = Buffer.alloc(stride + 1);
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * stride, (y + 1) * stride);
    const prev = y ? data.subarray((y - 1) * stride, y * stride) : null;
    let best = 0, bestScore = Infinity;
    for (let type = 0; type < 5; type++) {
      filterRow(type, row, prev, channels, scratch, 0);
      // The usual heuristic: the filter whose output bytes, read as signed, sum to the least.
      let score = 0;
      for (let i = 1; i <= stride; i++) { const v = scratch[i]; score += v < 128 ? v : 256 - v; }
      if (score < bestScore) { bestScore = score; best = type; }
    }
    filterRow(best, row, prev, channels, raw, y * (stride + 1));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = colorType; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const idat = deflateSync(raw, { level: 9, memLevel: 9 });
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/** @returns {{width: number, height: number, channels: number, data: Uint8Array}} */
export function decodePng(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('png: not a PNG file');
  let pos = 8, width = 0, height = 0, colorType = -1;
  const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (crc32(buf.subarray(pos + 4, pos + 8 + len)) !== buf.readUInt32BE(pos + 8 + len)) throw new Error(`png: bad checksum in ${type}`);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error('png: only 8-bit, non-interlaced files are read');
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 6: 4 }[colorType];
  if (!channels) throw new Error(`png: colour type ${colorType} is not read`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) throw new Error('png: the image data has the wrong length');
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[dst + i - channels] : 0;
      const b = y ? out[dst - stride + i] : 0;
      const c = y && i >= channels ? out[dst - stride + i - channels] : 0;
      let add = 0;
      if (type === 1) add = a; else if (type === 2) add = b; else if (type === 3) add = (a + b) >> 1; else if (type === 4) add = paeth(a, b, c);
      else if (type !== 0) throw new Error(`png: unknown filter ${type}`);
      out[dst + i] = (raw[src + i] + add) & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

/** Drop the alpha channel of RGBA data, over white. */
export function rgbaToRgb(rgba) {
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3] / 255;
    out[j] = Math.round(rgba[i] * a + 255 * (1 - a));
    out[j + 1] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
    out[j + 2] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
  }
  return out;
}

/**
 * How far two images of the same size are apart.
 * @returns {{same: boolean, differingPixels: number, fraction: number, meanAbsError: number, maxChannelDiff: number}}
 *   differingPixels counts pixels where any channel differs by more than `perChannel`.
 */
export function compareImages(a, b, perChannel = 0) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) {
    return { same: false, differingPixels: a.width * a.height, fraction: 1, meanAbsError: 255, maxChannelDiff: 255, sizeMismatch: true };
  }
  let differing = 0, sum = 0, max = 0;
  const n = a.width * a.height;
  for (let p = 0; p < n; p++) {
    let worst = 0;
    for (let c = 0; c < a.channels; c++) {
      const d = Math.abs(a.data[p * a.channels + c] - b.data[p * a.channels + c]);
      sum += d;
      if (d > worst) worst = d;
    }
    if (worst > perChannel) differing++;
    if (worst > max) max = worst;
  }
  return { same: differing === 0, differingPixels: differing, fraction: differing / n, meanAbsError: sum / (n * a.channels), maxChannelDiff: max };
}
