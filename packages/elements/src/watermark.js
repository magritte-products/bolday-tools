// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * <bolday-watermark>: marks a copy of a document with who it is for, why, and until when.
 *
 * Runs entirely in your visitor's browser. The file is read from the picker, marked on a canvas and
 * handed back as a download; the element makes no network request and writes nothing to storage.
 * Re-encoding through a canvas leaves the original's metadata behind.
 *
 * API
 *   el.pdfjs = pdfjsModule   optional: the host's own PDF.js module (with getDocument). Without it, a PDF
 *                            is refused with a message; JPEG, PNG and WebP always work.
 *   el.process(file)         -> Promise<{blob, type, pages, sha256}>, with the element's current settings.
 *   events                   bolday:change (no detail), bolday:output {type, size, pages}, bolday:error {code}.
 *   attributes               lang, nonce, attribution ("on" | "off"), print-mode (accepted; nothing to print).
 *
 * attribution="off" (any case, surrounding spaces ignored, read by ./attribution.js) hides the fixed suffix, the
 * Bolday attribution line burnt into the mark: it is neither shown in the form nor drawn into the preview, the
 * image or the PDF. On, or absent, it is shown and drawn. The SHA-256 line and the typed text are not affected.
 *
 * lang: observed and accepted, but this element's interface and output are English only today, so the value
 * changes nothing. It is not forwarded to the output. The "Hindi line" input is marked lang="hi" for the
 * browser's spell-checker and input methods; whatever is typed there is drawn as typed. No Hindi text ships
 * in this package.
 */

import * as E from './watermark/engine.js';
import { WATERMARK_CSS } from './watermark/styles.js';
import { attributionAttr } from './attribution.js';

// Presets: each fills the purpose and the "not valid for" text. They carry no Hindi text: the Hindi presets are
// held back until a native-speaker reviewer approves them, and none ships in this package (see tests/ and the
// no-Devanagari check). The "Add a line in Hindi" field stays: it carries only what the person types.
export const PRESETS = {
  hotel: { label: 'Hotel check-in', purpose: 'Hotel check-in', notValid: E.DEFAULT_NOT_VALID },
  rental: { label: 'Rental / tenancy', purpose: 'Tenancy verification', notValid: E.DEFAULT_NOT_VALID },
  job: { label: 'Job application', purpose: 'Job application', notValid: E.DEFAULT_NOT_VALID },
  vehicle: { label: 'Vehicle hire', purpose: 'Vehicle hire', notValid: E.DEFAULT_NOT_VALID },
  bank: { label: 'Bank / CA', purpose: 'KYC', notValid: 'Not valid for SIM, loan or GST registration' },
  custom: { label: 'Custom', purpose: '', notValid: E.DEFAULT_NOT_VALID },
};

const SIZE_LABELS = { original: 'Original size', '2mb': 'under 2 MB', '1mb': 'under 1 MB', '500kb': 'under 500 KB' };
const SIZE_ORDER = ['500kb', '1mb', '2mb', 'original'];
const DROP_MAIN = 'Choose a file';
const DROP_SUB = 'or drop it here. It is read here, on this device.';

const fmt = (bytes, up) => {
  const r = (v, k) => (up ? Math.ceil(v * k) : Math.floor(v * k)) / k;
  return bytes >= 1e6 ? `${r(bytes / 1e6, 100).toFixed(2)} MB` : `${Math.max(1, r(bytes / 1e3, 1))} KB`;
};
const fmtUp = b => fmt(b, true);

function message(code, info = '') {
  switch (code) {
    case 'too-large': return `This file is ${info}. The tool takes files up to 20 MB.`;
    case 'unsupported': return 'Choose a photo or a PDF of your document: a JPEG, PNG, WebP or PDF file.';
    case 'heic': return 'For a HEIC photo, export it as JPEG first, then choose the JPEG here.';
    case 'pdf-needs-pdfjs': return 'PDFs do not open on this page. Choose a photo of the document instead: a JPEG, PNG or WebP file.';
    case 'pdf-password': return 'This PDF has a password. Open it, save a copy without the password, and choose that.';
    case 'too-many-pages': return `This PDF has ${info} pages. The tool marks up to ${E.LIMITS.maxPages}: save the pages you are handing over as their own PDF, and choose that.`;
    case 'read-failed': return 'Choose the file again to read it.';
    case 'unsupported-browser': return 'This browser cannot open images here. Update it, or try another browser.';
    case 'no-file': return 'Choose a file first.';
    case 'memory': return 'Making this copy needs more memory than this device has free. Try a smaller size, fewer pages, or another browser.';
    default: return 'Choose another copy of this file, or save it again as a JPEG or a PDF and choose that.';
  }
}

const TEMPLATE = `
<div class="wm" part="root">
<section class="card" aria-labelledby="s-file">
<div class="title"><span class="step" aria-hidden="true">1</span><div><h2 id="s-file">Your file</h2><p>A photo or a PDF of your document: JPEG, PNG, WebP or PDF, up to 20 MB and 10 pages.</p></div></div>
<label class="drop" id="drop">
<input type="file" id="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf">
<span class="drop-main" id="drop-main"></span>
<span class="drop-sub" id="drop-sub"></span>
</label>
<p class="error" id="file-error" role="alert" hidden></p>
</section>

<section class="card" aria-labelledby="s-purpose">
<div class="title"><span class="step" aria-hidden="true">2</span><div><h2 id="s-purpose">What it is for</h2><p>Pick one to fill the fields. You can change any of them.</p></div></div>
<div class="pills" role="radiogroup" aria-labelledby="s-purpose" id="presets"></div>
</section>

<section class="card" aria-labelledby="s-fields">
<div class="title"><span class="step" aria-hidden="true">3</span><div><h2 id="s-fields">Who it is for</h2><p>Printed on every page of your copy.</p></div></div>
<div class="grid">
<label class="field"><span class="label">Given to <small class="required">Required</small></span><input type="text" id="given-to" maxlength="80" autocomplete="off" aria-required="true" aria-describedby="given-to-error" placeholder="e.g. Green Heights Society"></label>
<p class="field-error" id="given-to-error" hidden>Say who the copy is for.</p>
<label class="field"><span class="label">Purpose <small>Optional</small></span><input type="text" id="purpose" maxlength="80" autocomplete="off" placeholder="e.g. Tenant police verification"></label>
<label class="field"><span class="label">Valid until <small>Optional</small></span><input type="date" id="valid-until" min="2000-01-01" max="2100-12-31"></label>
<div class="field">
<label class="check"><input type="checkbox" id="given-by-on"><span>Add my name as the giver</span></label>
<fieldset class="sub name" id="given-by-row" hidden><legend class="label">Given by</legend>
<div class="name-grid">
<label class="field"><span class="label">First name <small class="required">Required</small></span><input type="text" id="given-by-first" maxlength="40" autocomplete="off" aria-required="true" aria-describedby="given-by-first-error"></label>
<label class="field"><span class="label">Last name <small class="required">Required</small></span><input type="text" id="given-by-last" maxlength="40" autocomplete="off" aria-required="true" aria-describedby="given-by-last-error"></label>
</div>
<p class="field-error" id="given-by-first-error" hidden>Add the first name.</p>
<p class="field-error" id="given-by-last-error" hidden>Add the last name.</p>
</fieldset>
</div>
</div>
</section>

<section class="card" aria-labelledby="s-options">
<div class="title"><span class="step" aria-hidden="true">4</span><div><h2 id="s-options">On your copy</h2><p>Choose what goes on it.</p></div></div>
<div class="options">
<div>
<label class="check"><input type="checkbox" id="not-valid-on" checked><span>Add a “Not valid for” line</span></label>
<label class="field sub" id="not-valid-row"><span class="label">Text</span><input type="text" id="not-valid" maxlength="120" autocomplete="off"></label>
</div>
<fieldset class="size">
<legend class="label">File size, for upload portals</legend>
<div class="pills">
<label class="pill"><input type="radio" name="size" value="original"><span>Original</span></label>
<label class="pill"><input type="radio" name="size" value="2mb" checked><span>Under 2 MB</span></label>
<label class="pill"><input type="radio" name="size" value="1mb"><span>Under 1 MB</span></label>
<label class="pill"><input type="radio" name="size" value="500kb"><span>Under 500 KB</span></label>
</div>
</fieldset>
<div>
<label class="check"><input type="checkbox" id="mask-on"><span>Cover part of a number</span></label>
<p class="hint">Aadhaar's first eight digits are usually covered. Place the bar on the preview: drag it, or use the arrow keys (with Shift to resize).</p>
</div>
<div>
<label class="check"><input type="checkbox" id="sha-on"><span>Add the SHA-256 of the original</span></label>
<p class="hint">The file's fingerprint as you picked it. Anyone holding the same original can work it out again and match it to this copy.</p>
</div>
<div>
<label class="check"><input type="checkbox" id="hindi-on"><span>Add a line in Hindi</span></label>
<label class="field sub" id="hindi-row" hidden><span class="label">Hindi line</span><input type="text" id="hindi" maxlength="120" autocomplete="off" lang="hi"></label>
</div>
</div>
</section>

<section class="card" aria-labelledby="s-preview" id="preview-card">
<div class="title"><span class="step" aria-hidden="true">5</span><div><h2 id="s-preview">Preview</h2><p id="preview-help">Choose a file to see your marked copy here.</p></div></div>
<div class="stage" id="stage">
<canvas id="canvas" class="canvas" role="img" aria-label="Preview of your marked copy" width="0" height="0"></canvas>
<div class="masks" id="masks"></div>
</div>
<p class="sr" id="mask-status" role="status" aria-live="polite"></p>
<div class="pager" id="pager" hidden>
<button type="button" class="btn quiet" id="prev" aria-label="Previous page">‹</button>
<span id="page-label" aria-live="polite">Page 1 of 1</span>
<button type="button" class="btn quiet" id="next" aria-label="Next page">›</button>
</div>
<label class="field text"><span class="label">Text on your copy <small>Edit it as you like</small></span><textarea id="body" rows="6" maxlength="800" spellcheck="false"></textarea></label>
<p class="fixed" id="fixed-suffix"><span>Always printed below it:</span> <span id="suffix"></span></p>
<p class="fixed" id="fixed-sha" hidden><span>And, while ticked:</span> <span>SHA-256 of the original:</span> <code id="sha-preview"></code></p>
<button type="button" class="link" id="reset-body" hidden>Go back to the text from the fields</button>
</section>

<section class="card" aria-labelledby="s-make">
<div class="title"><span class="step" aria-hidden="true">6</span><div><h2 id="s-make">Your marked copy</h2><p>Made here, on this device.</p></div></div>
<button type="button" class="btn primary" id="make">Make my marked copy</button>
<p class="progress" id="progress" role="status" aria-live="polite"></p>
<div class="result" id="result" hidden>
<p class="size-line" id="size"></p>
<p class="refusal" id="refusal" hidden></p>
<div class="actions">
<a class="btn primary" id="download" download>Download</a>
<button type="button" class="btn secondary" id="share" hidden>Share</button>
</div>
<div class="sha-out" id="sha-out" hidden>
<p class="label">SHA-256 of the original</p>
<p class="hint">Anyone holding the same original file can work this out again and match it to your copy. Your copy is a new file, with a fingerprint of its own.</p>
<div class="sha-row"><code id="sha-full"></code><button type="button" class="btn quiet" id="copy">Copy</button></div>
</div>
</div>
</section>
</div>`;

const constructable = () => {
  try { return typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype && 'adoptedStyleSheets' in Document.prototype; } catch { return false; }
};

// HTMLElement is absent outside a browser (a server-side import): the class still loads, and is not defined.
const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

export class BoldayWatermark extends Base {
  static get observedAttributes() { return ['lang', 'nonce', 'attribution', 'print-mode']; }

  #el = {};
  #st = { file: null, bytes: null, hash: null, source: null, previews: [], page: 0, masks: [], bodyEdited: false, url: null, busy: false, token: 0, gen: 0, dragging: false, shareFile: null };
  #pdfjs = null;
  #dyn = null; // the stylesheet that places the mask bars: constructed, or a <style nonce>
  #pending = 0;
  #changeQueued = false;
  #onFonts = () => this.#schedule();
  #built = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  get pdfjs() { return this.#pdfjs; }
  set pdfjs(lib) { this.#pdfjs = lib || null; }

  connectedCallback() {
    if (!this.#built) this.#build();
    if (typeof document !== 'undefined' && document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', this.#onFonts);
    this.#schedule();
  }

  disconnectedCallback() {
    if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', this.#onFonts);
    this.#clearResult();
  }

  attributeChangedCallback(name) {
    if (!this.#built) return;
    if (name === 'nonce') { this.#applyNonce(); return; }
    if (name === 'attribution') { this.#syncSuffix(); this.#changed(false); }
  }

  // --- building -------------------------------------------------------------------------------------------------------
  #build() {
    this.#built = true;
    const root = this.shadowRoot;
    if (constructable()) {
      const base = new CSSStyleSheet();
      base.replaceSync(WATERMARK_CSS);
      const dyn = new CSSStyleSheet();
      root.adoptedStyleSheets = [base, dyn];
      this.#dyn = dyn;
    } else {
      // The nonce is set before the styles are connected: a host CSP checks it when they are applied.
      const base = document.createElement('style');
      const dyn = document.createElement('style');
      this.#nonceOn(base); this.#nonceOn(dyn);
      base.textContent = WATERMARK_CSS;
      root.append(base, dyn);
      this.#dyn = dyn;
    }
    const tpl = document.createElement('template');
    tpl.innerHTML = TEMPLATE;
    root.append(tpl.content.cloneNode(true));

    const $ = id => root.getElementById(id);
    const ids = ['file', 'drop', 'drop-main', 'drop-sub', 'file-error', 'presets', 'given-to', 'given-to-error', 'purpose', 'valid-until',
      'given-by-on', 'given-by-row', 'given-by-first', 'given-by-last', 'given-by-first-error', 'given-by-last-error',
      'not-valid-on', 'not-valid-row', 'not-valid', 'mask-on', 'sha-on', 'hindi-on', 'hindi-row', 'hindi',
      'preview-card', 'stage', 'canvas', 'masks', 'mask-status', 'pager', 'prev', 'next', 'page-label', 'preview-help',
      'body', 'fixed-suffix', 'suffix', 'fixed-sha', 'sha-preview', 'reset-body',
      'make', 'progress', 'result', 'size', 'refusal', 'download', 'share', 'sha-out', 'sha-full', 'copy'];
    for (const id of ids) this.#el[id.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = $(id);
    const el = this.#el;

    el.dropMain.textContent = DROP_MAIN;
    el.dropSub.textContent = DROP_SUB;
    el.suffix.textContent = E.SUFFIX;
    el.notValid.value = E.DEFAULT_NOT_VALID;
    this.#syncSuffix();

    for (const [key, p] of Object.entries(PRESETS)) {
      const label = document.createElement('label');
      label.className = 'pill';
      const input = document.createElement('input');
      input.type = 'radio'; input.name = 'preset'; input.value = key;
      if (key === 'custom') input.checked = true;
      const span = document.createElement('span');
      span.textContent = p.label;
      label.append(input, span);
      el.presets.append(label);
      input.addEventListener('change', () => {
        el.purpose.value = p.purpose;
        el.notValid.value = p.notValid;
        this.#changed();
      });
    }

    for (const input of [el.givenTo, el.purpose, el.validUntil, el.givenByFirst, el.givenByLast, el.notValid, el.hindi]) {
      input.addEventListener('input', () => this.#changed());
    }
    el.givenTo.addEventListener('input', () => { if (el.givenTo.value.trim()) { el.givenToError.hidden = true; el.givenTo.removeAttribute('aria-invalid'); } });
    for (const [input, error] of [[el.givenByFirst, el.givenByFirstError], [el.givenByLast, el.givenByLastError]]) {
      input.addEventListener('input', () => { if (input.value.trim()) { error.hidden = true; input.removeAttribute('aria-invalid'); } });
    }
    el.givenByOn.addEventListener('change', () => { el.givenByRow.hidden = !el.givenByOn.checked; this.#changed(); });
    el.notValidOn.addEventListener('change', () => { el.notValidRow.hidden = !el.notValidOn.checked; this.#changed(); });
    el.hindiOn.addEventListener('change', () => { el.hindiRow.hidden = !el.hindiOn.checked; this.#changed(); });
    el.shaOn.addEventListener('change', () => this.#changed());
    root.querySelectorAll('input[name="size"]').forEach(r => r.addEventListener('change', () => { this.#st.gen++; this.#clearResult(); this.#emitChange(); }));
    el.maskOn.addEventListener('change', () => {
      const st = this.#st;
      if (el.maskOn.checked && !st.masks.some(m => m.page === st.page)) this.#addMask(st.page);
      if (!el.maskOn.checked) st.masks = [];
      this.#changed(false);
    });
    el.body.addEventListener('input', () => { this.#st.bodyEdited = true; el.resetBody.hidden = false; this.#changed(false); });
    el.resetBody.addEventListener('click', () => { this.#st.bodyEdited = false; el.resetBody.hidden = true; this.#changed(); });

    el.file.addEventListener('change', () => { const f = el.file.files && el.file.files[0]; if (f) this.#pick(f); });
    el.drop.addEventListener('dragover', e => { e.preventDefault(); el.drop.classList.add('is-over'); });
    el.drop.addEventListener('dragleave', () => el.drop.classList.remove('is-over'));
    el.drop.addEventListener('drop', e => {
      e.preventDefault();
      el.drop.classList.remove('is-over');
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) this.#pick(f);
    });

    el.prev.addEventListener('click', () => { if (this.#st.page > 0) { this.#st.page--; this.#draw(); } });
    el.next.addEventListener('click', () => { const st = this.#st; if (st.source && st.page < st.source.pageCount - 1) { st.page++; this.#draw(); } });

    el.make.addEventListener('click', () => this.#makeClicked());
    el.download.addEventListener('click', e => { if (!this.#st.url) e.preventDefault(); });
    el.share.addEventListener('click', async () => {
      const f = this.#st.shareFile;
      if (!f) return;
      try { await navigator.share({ files: [f] }); } catch {}
    });
    el.copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(this.#st.hash || ''); el.copy.textContent = 'Copied'; } catch { el.copy.textContent = 'Select and copy'; }
    });

    this.#syncBody();
  }

  // Browsers hide a nonce attribute's value once the element is connected under a CSP; the nonce property keeps it.
  get #nonce() { return this.nonce || this.getAttribute('nonce') || ''; }

  #nonceOn(style) {
    const nonce = this.#nonce;
    if (nonce) { style.setAttribute('nonce', nonce); style.nonce = nonce; } else style.removeAttribute('nonce');
  }

  // A changed nonce: each style takes it, and its text is set again so the host CSP checks it afresh.
  #applyNonce() {
    for (const s of this.shadowRoot.querySelectorAll('style')) {
      this.#nonceOn(s);
      const text = s.textContent;
      s.textContent = '';
      s.textContent = text;
    }
  }

  #setDynamicCss(css) {
    if (!this.#dyn) return;
    if (typeof this.#dyn.replaceSync === 'function') this.#dyn.replaceSync(css);
    else this.#dyn.textContent = css;
  }

  get #suffixOn() { return attributionAttr(this.getAttribute('attribution')); }
  #syncSuffix() { if (this.#el.fixedSuffix) this.#el.fixedSuffix.hidden = !this.#suffixOn; }

  // --- state ----------------------------------------------------------------------------------------------------------
  #fields() {
    const el = this.#el;
    return {
      givenTo: el.givenTo.value.trim(), purpose: el.purpose.value.trim(), validUntil: el.validUntil.value,
      givenByOn: el.givenByOn.checked, givenBy: [el.givenByFirst.value.trim(), el.givenByLast.value.trim()].filter(Boolean).join(' '),
      notValidOn: el.notValidOn.checked, notValidFor: el.notValid.value.trim(),
    };
  }

  #mark() {
    const el = this.#el, st = this.#st;
    let font = '';
    try { font = getComputedStyle(this).fontFamily || ''; } catch {}
    return {
      body: E.cleanBody(el.body.value),
      hindi: el.hindiOn.checked ? E.cleanLine(el.hindi.value) : null,
      sha256: el.shaOn.checked ? st.hash : null,
      diagonal: E.composeDiagonal(this.#fields()),
      suffix: this.#suffixOn,
      font,
      masks: el.maskOn.checked ? st.masks.map(m => ({ ...m })) : [],
    };
  }

  #syncBody() { if (!this.#st.bodyEdited) this.#el.body.value = E.composeBody(this.#fields()); }

  #emitChange() {
    if (this.#changeQueued) return;
    this.#changeQueued = true;
    queueMicrotask(() => {
      this.#changeQueued = false;
      this.dispatchEvent(new CustomEvent('bolday:change', { bubbles: true, composed: true }));
    });
  }

  #error(code) {
    this.dispatchEvent(new CustomEvent('bolday:error', { bubbles: true, composed: true, detail: { code } }));
  }

  #changed(compose = true) {
    const el = this.#el, st = this.#st;
    st.gen++;
    if (compose) this.#syncBody();
    el.fixedSha.hidden = !(el.shaOn.checked && st.hash);
    el.shaPreview.textContent = st.hash || '';
    this.#clearResult();
    this.#schedule();
    this.#emitChange();
  }

  // --- the file -------------------------------------------------------------------------------------------------------
  #showFileError(msg) { this.#el.fileError.textContent = msg; this.#el.fileError.hidden = !msg; }

  #closeSource() {
    const st = this.#st;
    for (const p of st.previews) if (p && !p.shared) E.release(p.canvas);
    st.previews = [];
    if (st.source) st.source.close();
    st.source = null;
  }

  async #pick(file) {
    try { await this.#load(file); } catch { /* the message is on the page and the event is sent */ }
  }

  // Reads and opens a file; on failure shows the message, sends bolday:error and throws a WatermarkError.
  async #load(file) {
    const el = this.#el, st = this.#st;
    const token = ++st.token;
    this.#showFileError('');
    this.#clearResult();
    this.#closeSource();
    st.file = null; st.bytes = null; st.hash = null; st.page = 0; st.masks = []; st.gen++;
    el.progress.textContent = '';
    el.maskOn.checked = false;
    this.#draw();
    const fail = (code, info) => {
      const err = new E.WatermarkError(code);
      if (token === st.token) {
        this.#showFileError(message(code, info));
        el.dropMain.textContent = DROP_MAIN;
        el.dropSub.textContent = DROP_SUB;
        this.#draw();
      }
      this.#error(code);
      throw err;
    };
    if (!file || typeof file.arrayBuffer !== 'function') return fail('no-file');
    el.dropMain.textContent = 'Reading your file…';
    el.dropSub.textContent = file.name || '';
    if (file.size > E.LIMITS.maxBytes) return fail('too-large', fmtUp(file.size));
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return fail('read-failed'); }
    const kind = E.sniff(bytes);
    if (!kind) return fail('unsupported');
    if (kind === 'heic') return fail('heic');
    if (kind === 'pdf' && !(this.#pdfjs && typeof this.#pdfjs.getDocument === 'function')) return fail('pdf-needs-pdfjs');
    const hashing = E.sha256Hex(bytes);
    let source;
    try {
      source = await E.openSource(bytes, this.#pdfjs);
    } catch (err) {
      return fail(err && err.code ? err.code : 'decode-failed', err && err.code === 'too-many-pages' ? err.message : '');
    }
    if (token !== st.token) { source.close(); throw new E.WatermarkError('superseded'); }
    st.file = file; st.bytes = bytes; st.source = source; st.hash = await hashing;
    if (token !== st.token) throw new E.WatermarkError('superseded');
    el.dropMain.textContent = 'Choose another file';
    el.dropSub.textContent = `${file.name || 'Your file'} · ${source.pageCount === 1 ? '1 page' : `${source.pageCount} pages`} · ${fmtUp(file.size)}`;
    this.#changed();
    await this.#draw();
    return source;
  }

  // --- the preview ----------------------------------------------------------------------------------------------------
  #schedule() {
    if (this.#pending || !this.#built) return;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : f => setTimeout(f, 16);
    this.#pending = raf(() => { this.#pending = 0; this.#draw(); });
  }

  #previewWidth() {
    const w = Math.max(280, this.#el.previewCard.clientWidth - 32);
    return Math.min(1400, Math.round(w * Math.min(2, window.devicePixelRatio || 1)));
  }

  async #previewOf(i) {
    const st = this.#st;
    if (st.previews[i]) return st.previews[i];
    const src = st.source;
    const p = await src.page(i, this.#previewWidth());
    if (src !== st.source) { if (!p.shared) E.release(p.canvas); return null; }
    st.previews[i] = p;
    return p;
  }

  async #draw() {
    const el = this.#el, st = this.#st;
    const src = st.source;
    el.pager.hidden = !src || src.pageCount < 2;
    if (!src) {
      el.canvas.width = 0; el.canvas.height = 0;
      el.masks.replaceChildren();
      el.previewHelp.textContent = 'Choose a file to see your marked copy here.';
      return;
    }
    el.previewHelp.textContent = 'This is how every page of your copy will look.';
    el.pageLabel.textContent = `Page ${st.page + 1} of ${src.pageCount}`;
    el.prev.disabled = st.page === 0;
    el.next.disabled = st.page >= src.pageCount - 1;
    const page = st.page;
    let p;
    try {
      p = await this.#previewOf(page);
    } catch {
      if (src === st.source) el.previewHelp.textContent = `To see page ${page + 1} here, try another copy of the file.`;
      return;
    }
    if (!p || src !== st.source || page !== st.page) return;
    const d = E.drawMarked(p.canvas, p.width, p.height, p.width, this.#mark(), page);
    el.canvas.width = d.width;
    el.canvas.height = d.height;
    el.canvas.getContext('2d').drawImage(d.canvas, 0, 0);
    E.release(d.canvas);
    st.imageFraction = d.imageHeight / d.height;
    if (!st.dragging) this.#renderMasks();
    else this.#placeMasks();
  }

  #redrawCanvasOnly() {
    if (this.#st.canvasPending) return;
    this.#st.canvasPending = requestAnimationFrame(() => {
      const st = this.#st;
      st.canvasPending = 0;
      const p = st.previews[st.page];
      if (!p) return;
      const d = E.drawMarked(p.canvas, p.width, p.height, p.width, this.#mark(), st.page);
      this.#el.canvas.getContext('2d').drawImage(d.canvas, 0, 0);
      E.release(d.canvas);
    });
  }

  // --- mask bars: placed by the person, never found by the tool -----------------------------------------------------
  #addMask(page) { this.#st.masks.push({ page, x: 0.3, y: 0.72, w: 0.42, h: 0.08 }); }

  static #clamp(m) {
    m.w = Math.min(1, Math.max(0.02, m.w)); m.h = Math.min(1, Math.max(0.01, m.h));
    m.x = Math.min(1 - m.w, Math.max(0, m.x)); m.y = Math.min(1 - m.h, Math.max(0, m.y));
  }

  static #where(m) {
    const pc = v => Math.round(v * 100);
    return `${pc(m.x)}% across, ${pc(m.y)}% down, ${pc(m.w)}% wide, ${pc(m.h)}% high`;
  }

  // Positions go in a stylesheet (rules keyed by data-k), never in a style attribute.
  #placeMasks() {
    const st = this.#st;
    const pc = v => `${(v * 100).toFixed(3)}%`;
    let css = `.masks{height:${pc(st.imageFraction || 1)}}`;
    st.masks.filter(m => m.page === st.page).forEach((m, k) => {
      css += `.mask[data-k="${k}"]{left:${pc(m.x)};top:${pc(m.y)};width:${pc(m.w)};height:${pc(m.h)}}`;
    });
    this.#setDynamicCss(css);
  }

  #announce(text) { this.#el.maskStatus.textContent = text; }

  #renderMasks() {
    const el = this.#el, st = this.#st;
    el.masks.replaceChildren();
    this.#placeMasks();
    if (!el.maskOn.checked) return;
    const here = st.masks.filter(m => m.page === st.page);
    if (!here.length) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'btn quiet mask-add'; add.textContent = 'Cover a number on this page';
      add.addEventListener('click', () => { this.#addMask(st.page); this.#changed(false); });
      el.masks.append(add);
      return;
    }
    here.forEach((m, k) => {
      const bar = document.createElement('div');
      bar.className = 'mask';
      bar.dataset.k = String(k);
      bar.tabIndex = 0;
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-roledescription', 'cover bar');
      bar.setAttribute('aria-label', `Cover bar, ${BoldayWatermark.#where(m)}. Arrow keys move it, Shift with the arrow keys resizes it, Delete removes it.`);
      const handle = document.createElement('span');
      handle.className = 'mask-handle';
      handle.setAttribute('aria-hidden', 'true');
      bar.append(handle);
      this.#drag(bar, m, false);
      this.#drag(handle, m, true);
      bar.addEventListener('keydown', e => {
        const step = 0.01, map = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (e.key === 'Delete' || e.key === 'Backspace') {
          st.masks = st.masks.filter(x => x !== m);
          e.preventDefault();
          this.#changed(false);
          this.#announce('Cover bar removed.');
          this.#draw().then(() => { const next = el.masks.querySelector('.mask, .mask-add'); if (next) next.focus(); });
          return;
        }
        const d = map[e.key];
        if (!d) return;
        e.preventDefault();
        if (e.shiftKey) { m.w += d[0]; m.h += d[1]; } else { m.x += d[0]; m.y += d[1]; }
        BoldayWatermark.#clamp(m);
        st.gen++;
        this.#clearResult();
        this.#announce(`Cover bar ${BoldayWatermark.#where(m)}.`);
        this.#draw().then(() => { const b = el.masks.querySelector('.mask'); if (b) b.focus(); });
        this.#emitChange();
      });
      el.masks.append(bar);
    });
  }

  #drag(node, m, resize) {
    node.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      try { node.setPointerCapture(e.pointerId); } catch {}
      const box = this.#el.masks.getBoundingClientRect();
      const start = { x: e.clientX, y: e.clientY, m: { ...m } };
      const st = this.#st;
      const move = ev => {
        const dx = (ev.clientX - start.x) / box.width, dy = (ev.clientY - start.y) / box.height;
        if (resize) { m.w = start.m.w + dx; m.h = start.m.h + dy; } else { m.x = start.m.x + dx; m.y = start.m.y + dy; }
        BoldayWatermark.#clamp(m);
        this.#placeMasks();
        st.gen++;
        this.#clearResult();
        this.#redrawCanvasOnly();
      };
      st.dragging = true;
      const up = () => {
        st.dragging = false;
        node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up);
        this.#draw();
        this.#emitChange();
      };
      node.addEventListener('pointermove', move);
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
    });
  }

  // --- making the copy ------------------------------------------------------------------------------------------------
  #clearResult() {
    const st = this.#st, el = this.#el;
    if (st.url) { URL.revokeObjectURL(st.url); st.url = null; }
    st.shareFile = null;
    if (!el.result) return;
    el.result.hidden = true;
    el.download.removeAttribute('href');
    if (!st.busy) el.progress.textContent = '';
  }

  async #makeClicked() {
    const el = this.#el, st = this.#st;
    if (st.busy) return;
    if (!st.source) { this.#showFileError(message('no-file')); el.file.focus(); return; }
    if (!el.givenTo.value.trim()) {
      el.givenToError.hidden = false;
      el.givenTo.setAttribute('aria-invalid', 'true');
      el.givenTo.focus();
      return;
    }
    if (el.givenByOn.checked) {
      const missing = [[el.givenByFirst, el.givenByFirstError], [el.givenByLast, el.givenByLastError]].filter(([input]) => !input.value.trim());
      for (const [input, error] of missing) { error.hidden = false; input.setAttribute('aria-invalid', 'true'); }
      if (missing.length) { missing[0][0].focus(); return; }
    }
    try { await this.#make(); } catch { /* shown on the page, event sent */ }
  }

  async #make() {
    const el = this.#el, st = this.#st;
    if (st.busy) { this.#error('busy'); throw new E.WatermarkError('busy'); }
    if (!st.source) { this.#error('no-file'); throw new E.WatermarkError('no-file'); }
    const sizeKey = (this.shadowRoot.querySelector('input[name="size"]:checked') || {}).value || '2mb';
    const target = E.SIZE_TARGETS[sizeKey];
    st.busy = true;
    el.make.disabled = true;
    this.#clearResult();
    const src = st.source, file = st.file, hash = st.hash;
    const gen = st.gen, settings = this.#mark();
    try {
      const out = await E.produce(src, settings, target, {
        onProgress: (i, n, again) => {
          if (src === st.source) el.progress.textContent = n > 1 ? `${again ? 'Fitting the size: page' : 'Making page'} ${i + 1} of ${n}…` : 'Making your copy…';
        },
      });
      const pages = Math.min(src.pageCount, E.LIMITS.maxPages);
      if (src === st.source && gen === st.gen) this.#show(out, sizeKey, file, src);
      else if (src === st.source) el.progress.textContent = 'You changed your copy while it was being made. Make it again to get the new one.';
      this.dispatchEvent(new CustomEvent('bolday:output', { bubbles: true, composed: true, detail: { type: out.type, size: out.size, pages } }));
      return { blob: out.blob, type: out.type, pages, sha256: hash };
    } catch (err) {
      if (src === st.source) el.progress.textContent = message('memory');
      this.#error('memory');
      throw new E.WatermarkError('memory');
    } finally {
      st.busy = false;
      el.make.disabled = false;
    }
  }

  #show(out, sizeKey, file, src) {
    const el = this.#el, st = this.#st;
    const name = E.outputName(file && file.name, src.kind);
    st.url = URL.createObjectURL(out.blob);
    el.download.href = st.url;
    el.download.download = name;
    el.progress.textContent = '';
    if (out.met) {
      el.size.classList.remove('is-over');
      el.size.textContent = sizeKey === 'original' ? `Your copy is ready: ${fmt(out.size)}.` : `Your copy is ready: ${fmt(out.size)}, ${SIZE_LABELS[sizeKey]}.`;
      el.refusal.hidden = true;
      el.download.textContent = 'Download';
    } else {
      // The target was not reached: say so, offer the smallest reached, and name the next size that fits.
      el.size.classList.add('is-over');
      el.size.textContent = `This copy is ${fmtUp(out.size)}, over ${SIZE_LABELS[sizeKey].replace('under ', '')}.`;
      const next = SIZE_ORDER.find(k => E.SIZE_TARGETS[k] == null || E.SIZE_TARGETS[k] >= out.size);
      const pages = src.kind === 'pdf' && src.pageCount > 1;
      el.refusal.textContent = `Smallest possible: ${fmtUp(out.size)}. Try ${SIZE_LABELS[next]}${pages ? ', or fewer pages' : ''}.`;
      el.refusal.hidden = false;
      el.download.textContent = `Download the ${fmtUp(out.size)} copy`;
    }
    el.shaOut.hidden = !(el.shaOn.checked && st.hash);
    el.shaFull.textContent = st.hash || '';
    el.copy.textContent = 'Copy';
    let shareable = false;
    try {
      const f = new File([out.blob], name, { type: out.type });
      shareable = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [f] }));
      st.shareFile = shareable ? f : null;
    } catch { shareable = false; }
    el.share.hidden = !shareable;
    el.result.hidden = false;
  }

  /**
   * Marks a file with the element's current settings, shows the result, and resolves with it.
   * Rejects with an Error whose `code` names the reason (also sent as bolday:error).
   * @param {Blob|File} file
   * @returns {Promise<{blob: Blob, type: string, pages: number, sha256: string}>}
   */
  async process(file) {
    if (!this.#built) this.#build();
    await this.#load(file);
    return this.#make();
  }
}

if (typeof customElements !== 'undefined' && !customElements.get('bolday-watermark')) {
  customElements.define('bolday-watermark', BoldayWatermark);
}
