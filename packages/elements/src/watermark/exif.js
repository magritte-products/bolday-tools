// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * EXIF orientation, for browsers whose image decoder does not turn a camera photo upright itself.
 *
 * Only the orientation tag (0x0112) of a JPEG's APP1 "Exif" segment is read. Nothing else in the
 * EXIF block is looked at, and nothing of it reaches the output: the copy is re-encoded from pixels.
 */

/**
 * The EXIF orientation of a JPEG: 1 (upright) to 8. 1 when there is none or it cannot be read.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @returns {number}
 */
export function jpegOrientation(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return 1;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 1;
    const m = b[i + 1];
    if (m === 0xda || m === 0xd9) return 1; // image data, or the end: no EXIF before it
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return 1;
    if (m === 0xe1 && len >= 16 && b[i + 4] === 0x45 && b[i + 5] === 0x78 && b[i + 6] === 0x69 && b[i + 7] === 0x66 && b[i + 8] === 0 && b[i + 9] === 0) {
      const o = tiffOrientation(b, i + 10, Math.min(b.length, i + 2 + len));
      if (o) return o;
    }
    i += 2 + len;
  }
  return 1;
}

function tiffOrientation(b, start, end) {
  if (start + 8 > end) return 0;
  const little = b[start] === 0x49 && b[start + 1] === 0x49;
  const big = b[start] === 0x4d && b[start + 1] === 0x4d;
  if (!little && !big) return 0;
  const u16 = p => (p + 2 > end ? -1 : little ? b[p] | (b[p + 1] << 8) : (b[p] << 8) | b[p + 1]);
  const u32 = p => (p + 4 > end ? -1 : little
    ? (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16)) + b[p + 3] * 0x1000000
    : b[p] * 0x1000000 + ((b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]));
  if (u16(start + 2) !== 42) return 0;
  const ifd = u32(start + 4);
  if (ifd < 0) return 0;
  const count = u16(start + ifd);
  if (count < 0) return 0;
  for (let k = 0; k < count; k++) {
    const e = start + ifd + 2 + k * 12;
    if (e + 12 > end) return 0;
    if (u16(e) === 0x0112) {
      const v = u16(e + 8);
      return v >= 1 && v <= 8 ? v : 0;
    }
  }
  return 0;
}

/** Whether an orientation swaps width and height (5 to 8: the photo was taken sideways). */
export const swapsAxes = o => o >= 5 && o <= 8;

/** The upright size of an image stored at w × h with orientation o. */
export function orientedSize(w, h, o) {
  return swapsAxes(o) ? { width: h, height: w } : { width: w, height: h };
}

/**
 * The transform that draws a stored image upright onto a canvas of its oriented size:
 * ctx.setTransform(...orientationMatrix(o, w, h)) then ctx.drawImage(img, 0, 0), where w × h is
 * the stored (raw) size.
 * @returns {[number, number, number, number, number, number]}
 */
export function orientationMatrix(o, w, h) {
  switch (o) {
    case 2: return [-1, 0, 0, 1, w, 0];
    case 3: return [-1, 0, 0, -1, w, h];
    case 4: return [1, 0, 0, -1, 0, h];
    case 5: return [0, 1, 1, 0, 0, 0];
    case 6: return [0, 1, -1, 0, h, 0];
    case 7: return [0, -1, -1, 0, h, w];
    case 8: return [0, -1, 1, 0, 0, w];
    default: return [1, 0, 0, 1, 0, 0];
  }
}
