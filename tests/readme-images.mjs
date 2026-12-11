#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// BT-23 the README images are current. docs/images/ holds pictures of what the package prints (tools/render-readme-images.mjs
// makes them, README.md shows them). This fails when they no longer show what the package prints:
//   manifest   docs/images/manifest.json lists exactly the images the renderer makes, and every file is there;
//   images     each is a valid PNG 1240 px wide whose SHA-256 is the manifest's, and together they are under 1.5 MB;
//   inputs     the hash of what each image is made from (the templates it shows, the print CSS and elements, the fixture,
//              the fonts, the renderer) still equals the manifest's: any change to a template or to the print CSS fails it
//              until the images are made again (node tools/render-readme-images.mjs);
//   re-render  a fresh render is within the tolerance of the committed image: no more than a fraction of the pixels may differ,
//              and not by much (tools/render-readme-images.mjs, TOLERANCE: 0.30% of the pixels, set from the measured difference
//              between Chromium 153 and 158 on TD3, 0.111%). Run-to-run noise is a few dozen pixels, a changed
//              margin or font moves thousands. The pixels catch a moved margin, a reflowed line, a heavier heading or a new
//              background; they do NOT catch a changed accent colour, one changed digit, or a changed font file: those are
//              caught by the inputs hash, so the images must not be made again without reading what changed. The Chromium of
//              a run is printed, and the manifest records the one that made the images;
//   README     every image is embedded with alt text that names its form ID and says it is a draft, under the heading
//              "What it prints", with the caption "Example data. Every template is a draft under legal review.".
// The renderer refuses to draw a page that does not hold the draft line, so a re-render fails when an image's page has lost it.
//
// The images are made by Chromium's print path, so Chromium runs this; Firefox and WebKit report n/a, with that reason.
//
//   node tests/readme-images.mjs [--engines=…] [--plant]
//   --plant  runs three planted failures, which must each fail their own check:
//            a template word changed (inputs), the print margin changed (re-render), the alt text removed (README)

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Results, standalone } from './lib.mjs';
import {
  IMAGES, IMAGE_DIR, MANIFEST, MAX_TOTAL_BYTES, ROOT, WIDTH, TOLERANCE,
  inputsHash, renderImages, withinTolerance,
} from '../tools/render-readme-images.mjs';
import { decodePng } from '../tools/readme-render/png.mjs';
import { createHash } from 'node:crypto';

export const ID = 'BT-23';
export const TITLE = 'README images are current';

export const CAPTION = 'Example data. Every template is a draft under legal review.';
const HEADING = /^##\s+What it prints\s*$/m;

const NAMES = {
  manifest: 'manifest: lists exactly the images the renderer makes, and every file is there',
  images: 'images: valid PNGs 1240 px wide, each the manifest\'s SHA-256, under 1.5 MB together',
  inputs: 'inputs: what each image is made from still equals the manifest',
  rerender: 're-render: a fresh render of each image is within the tolerance (0.30% of the pixels: Chromium 153 and 158 differ by 0.111% on TD3; a changed margin gives 5.5%)',
  readme: 'README: each image is embedded with alt text naming its form ID and "draft", and the caption',
};
export const PLANTED = {
  inputs: `${NAMES.inputs} [planted: a template word changed]`,
  rerender: `${NAMES.rerender} [planted: the print margin changed]`,
  readme: `${NAMES.readme} [planted: the alt text removed]`,
};

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const readManifest = () => JSON.parse(readFileSync(join(ROOT, MANIFEST), 'utf8'));

function checkManifest(m) {
  const want = IMAGES.map((i) => i.file).sort();
  const have = (m.images ?? []).map((i) => i.file).sort();
  const missing = want.filter((f) => !existsSync(join(ROOT, IMAGE_DIR, f)));
  const ok = JSON.stringify(want) === JSON.stringify(have) && missing.length === 0;
  return { ok, detail: `renderer makes ${want.join(', ')}; manifest lists ${have.join(', ')}; missing files: ${missing.join(', ') || 'none'}` };
}

function checkImages(m) {
  const bad = [];
  let total = 0;
  for (const e of m.images) {
    const path = join(ROOT, IMAGE_DIR, e.file);
    if (!existsSync(path)) { bad.push(`${e.file}: missing`); continue; }
    const buf = readFileSync(path);
    total += buf.length;
    try {
      const png = decodePng(buf);
      if (png.width !== WIDTH) bad.push(`${e.file}: ${png.width} px wide`);
    } catch (err) { bad.push(`${e.file}: ${err.message}`); }
    if (sha256(buf) !== e.sha256) bad.push(`${e.file}: SHA-256 differs from the manifest`);
  }
  if (total > MAX_TOTAL_BYTES) bad.push(`together ${total} bytes, over ${MAX_TOTAL_BYTES}`);
  return { ok: bad.length === 0 && m.images.length > 0, detail: bad.join('; ') || 'no images' };
}

export function checkInputs(m, { mutate = {} } = {}) {
  const bad = [];
  for (const img of IMAGES) {
    const e = m.images.find((x) => x.file === img.file);
    if (!e) { bad.push(`${img.file}: not in the manifest`); continue; }
    if (inputsHash(img, { mutate }) !== e.inputsSha256) bad.push(`${img.file}: made from different files than the committed image (make it again: node tools/render-readme-images.mjs)`);
  }
  return { ok: bad.length === 0, detail: bad.join('; ') };
}

export async function checkRerender({ only = null, mutate = {}, madeWith = null } = {}) {
  let images;
  let versions = {};
  try {
    ({ images, versions } = await renderImages({ only, mutate }));
  } catch (e) {
    return { ok: false, detail: e.message };
  }
  const bad = [];
  const notes = [];
  for (const r of images) {
    const path = join(ROOT, IMAGE_DIR, r.img.file);
    if (!existsSync(path)) { bad.push(`${r.img.file}: not committed`); continue; }
    const t = withinTolerance(readFileSync(path), r);
    notes.push(`${r.img.file} ${(t.fraction * 100).toFixed(4)}% of pixels, mean error ${t.meanAbsError.toFixed(4)}`);
    if (!t.ok) bad.push(`${r.img.file}: ${(t.fraction * 100).toFixed(3)}% of pixels differ by more than ${TOLERANCE.perChannel} (limit ${(TOLERANCE.maxFraction * 100).toFixed(2)}%), mean error ${t.meanAbsError.toFixed(3)} (limit ${TOLERANCE.maxMeanAbsError})`);
  }
  const browsers = `Chromium ${versions.chromium}${madeWith ? `, the committed images were made with ${madeWith}` : ''}`;
  console.log(`  [${ID}] re-render (${browsers}): ${notes.join('; ')}`);
  // A different Chromium can move text by a sub-pixel: say which one this run used, so a failure is read against it.
  return { ok: bad.length === 0 && images.length > 0, detail: bad.length ? `${bad.join('; ')} (${browsers}; if only the browser differs, render the images again with that browser)` : 'rendered nothing' };
}

export function checkReadme(text) {
  const bad = [];
  if (!HEADING.test(text)) bad.push('no "What it prints" heading');
  if (!text.includes(CAPTION)) bad.push(`no caption "${CAPTION}"`);
  const found = new Map();
  for (const m of text.matchAll(/!\[([^\]]*)\]\((?:\.\/)?docs\/images\/([^)\s]+)\)/g)) found.set(m[2], m[1]);
  for (const img of IMAGES) {
    const alt = found.get(img.file);
    if (alt === undefined) { bad.push(`${img.file} is not embedded`); continue; }
    if (img.formId && !alt.includes(img.formId)) bad.push(`${img.file}: alt text does not name ${img.formId}`);
    if (img.formId && !/\bdraft\b/i.test(alt)) bad.push(`${img.file}: alt text does not say it is a draft`);
    if (!img.formId && alt.trim().length < 20) bad.push(`${img.file}: alt text is too short to describe it`);
  }
  return { ok: bad.length === 0, detail: bad.join('; ') };
}

export async function run({ engines = ['chromium'], plant = false } = {}) {
  const R = new Results(ID);
  const names = plant ? Object.values(PLANTED) : Object.values(NAMES);
  for (const engine of engines) {
    if (engine !== 'chromium') {
      for (const n of names) R.na(engine, n, 'the README images are made by Chromium\'s print path and checked there; this engine does not make them');
      continue;
    }
    if (!existsSync(join(ROOT, MANIFEST))) {
      for (const n of names) R.check(engine, n, false, `${MANIFEST} is missing: run node tools/render-readme-images.mjs`);
      continue;
    }
    const m = readManifest();
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    if (!plant) {
      const a = checkManifest(m); R.check(engine, NAMES.manifest, a.ok, a.detail);
      const b = checkImages(m); R.check(engine, NAMES.images, b.ok, b.detail);
      const c = checkInputs(m); R.check(engine, NAMES.inputs, c.ok, c.detail);
      const d = await checkRerender({ madeWith: m.chromium ? `Chromium ${m.chromium}` : null }); R.check(engine, NAMES.rerender, d.ok, d.detail);
      const e = checkReadme(readme); R.check(engine, NAMES.readme, e.ok, e.detail);
    } else {
      // A template word changed and the images were not made again: the inputs no longer match.
      const tdBody = 'templates/td3-request-to-a-business/body.en.md';
      const c = checkInputs(m, { mutate: { [tdBody]: (t) => t.replace('Request to a Business About', 'Requests to a Business About') } });
      R.check(engine, PLANTED.inputs, c.ok, c.detail);
      // The print margin changed in the bundle the page loads: a fresh render no longer matches.
      const d = await checkRerender({
        only: ['BOLDAY-TD3-V1-p1.png'],
        mutate: { 'packages/elements/dist/consent-notice-builder.js': (t) => t.replace("const PAGE_LINE_HEIGHT = '6mm'", "const PAGE_LINE_HEIGHT = '3mm'") },
      });
      R.check(engine, PLANTED.rerender, d.ok, d.detail);
      // The alt text left out of the README.
      const e = checkReadme(readme.replace(/!\[[^\]]*\]\((docs\/images\/)/g, '![]($1'));
      R.check(engine, PLANTED.readme, e.ok, e.detail);
    }
  }
  return R.rows;
}

await standalone({ ID, run }, import.meta.url);
