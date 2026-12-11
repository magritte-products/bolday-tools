// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * <bolday-consent-notice-builder>: a form that fills in the purpose notice and consent form, a
 * live preview of the notice, and a print button. Runs entirely in the visitor's browser.
 *
 * The form is generated from the template's fields; the preview is drawn from the document model
 * of @bolday/tools-core with createElement and textContent only. The state lives in memory: it is
 * never written to storage, to the URL or to the network. A host page can read and set the
 * template part of it from outside with getTemplate(), setTemplate() and the bolday:change event.
 *
 * Attributes: lang (default en), nonce, attribution (on | off), print-mode (inline | window).
 * Events (bubbling, composed): bolday:change {template}, bolday:print {id}, bolday:invalid {faults},
 * bolday:reset.
 */

import { parseMeta, parseBody, render, validate as validateValues, defaultValues } from '../../core/src/index.js';
import { META_YAML, BODY } from './cnb-template.js';
import { BUILDER_CSS, applyStyles } from './styles.js';
import { printNotice, cleanupPrint, PAGE_MARK_ATTRIBUTE, PAGE_LINE_ATTRIBUTE, ORIENTATION_ATTRIBUTE } from './print.js';

export { printNotice };
import { owlMark } from './wordmark.js';
import { attributionAttr } from './attribution.js';

export const TAG_NAME = 'bolday-consent-notice-builder';

/* ---------------------------------------------------------------- template */

let cached = null;

/** The consent notice template, parsed once: {meta, body: {en: BodyAst}}. */
export function cnbTemplate() {
  if (!cached) {
    const meta = parseMeta(META_YAML);
    const body = {};
    for (const lang of meta.languages) {
      if (typeof BODY[lang] === 'string') body[lang] = parseBody(BODY[lang]);
    }
    cached = Object.freeze({ meta, body: Object.freeze(body) });
  }
  return cached;
}

/* ---------------------------------------------------------------- UI strings */

const UI = Object.freeze({
  en: Object.freeze({
    'section.business': 'Your business',
    'section.request': 'What you are asking for',
    'section.officer': 'Grievance officer',
    'section.customer': 'Customer',
    'section.other': 'Other details',
    'note.customer': 'Optional. Leave these blank to write them in by hand after printing.',
    'note.officer': 'The person your customers contact to withdraw consent or raise a concern.',
    optional: '(optional)',
    choose: 'Choose…',
    row: 'Row {n}',
    rowGroup: '{label}, row {n}',
    add: 'Add a row',
    addLabel: 'Add a row to {label}',
    remove: 'Remove',
    removeLabel: 'Remove row {n} of {label}',
    print: 'Print / Save as PDF',
    reset: 'Start again',
    resetAsk: 'Clear every field and start again? This cannot be undone.',
    resetYes: 'Yes, clear everything',
    resetNo: 'Keep editing',
    faultsOne: '1 thing to fix before printing. It is marked in the form.',
    faultsMany: '{n} things to fix before printing. They are marked in the form.',
    preview: 'Preview',
    previewNote: 'This is what prints. Runs entirely in your browser.',
    form: 'Notice details',
  }),
});

function ui(lang, key, vars = {}) {
  const dict = UI[lang] ?? UI.en;
  const text = dict[key] ?? UI.en[key];
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (_, name) => String(vars[name] ?? ''));
}

/* ---------------------------------------------------------------- sections */

const SECTIONS = [
  { id: 'business', match: f => f.key.startsWith('business.') || f.key === 'identifiers' },
  { id: 'request', match: f => ['purpose', 'documents', 'durationDays'].includes(f.key) },
  { id: 'officer', match: f => f.key.startsWith('officer.'), note: 'note.officer' },
  { id: 'customer', match: f => f.person === true, note: 'note.customer' },
];

const SAME_AS_BUSINESS = 'officer.sameAsBusiness';
/** Officer inputs hidden (and left out of validation) while the officer's contact is the business's. */
const isOfficerContact = key => key.startsWith('officer.') && key !== SAME_AS_BUSINESS && key !== 'officer.name';

/* ---------------------------------------------------------------- helpers */

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function blankRow(listField) {
  const row = {};
  for (const f of listField.fields) row[f.key] = f.kind === 'tick' ? false : '';
  return row;
}

function copyValues(values, fields) {
  const out = {};
  for (const f of fields) {
    const v = values[f.key];
    out[f.key] = f.kind === 'list' ? (Array.isArray(v) ? v.map(r => ({ ...r })) : []) : v;
  }
  return out;
}

/** Flatten {officer: {name}} to {'officer.name'}; dotted keys pass through. */
function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix + k;
    if (isPlainObject(v)) flatten(v, `${key}.`, out);
    else out[key] = v;
  }
  return out;
}

/** A value from outside, as the field stores it, or undefined to ignore it. */
function coerce(field, v) {
  if (field.kind === 'tick') {
    if (v === true || v === 'true') return true;
    if (v === false || v === 'false') return false;
    return undefined;
  }
  if (field.kind === 'list') return undefined;
  if (v === null || v === undefined) return '';
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const text = String(v);
  if (field.kind === 'choice' && text !== '' && !(field.options ?? []).some(o => o.value === text)) return undefined;
  return text;
}

let uid = 0;

/* ---------------------------------------------------------------- notice DOM */

function appendRuns(doc, parent, runs) {
  for (const run of runs) {
    let node;
    if (run.slot !== undefined) {
      if (run.value === null) {
        node = doc.createElement('span');
        node.className = 'bcnb-blank';
        node.dataset.slot = run.slot;
        const line = doc.createElement('span');
        line.className = 'bcnb-blank-line';
        line.setAttribute('aria-hidden', 'true');
        const label = doc.createElement('span');
        label.className = 'bcnb-blank-label';
        label.textContent = run.label ?? '';
        node.append(line, label);
      } else {
        node = doc.createElement('span');
        node.className = 'bcnb-value';
        node.dataset.slot = run.slot;
        node.textContent = run.value;
      }
    } else {
      node = doc.createTextNode(run.text ?? '');
    }
    if (run.italic) {
      const em = doc.createElement('em');
      em.append(node);
      node = em;
    }
    if (run.bold) {
      const strong = doc.createElement('strong');
      strong.append(node);
      node = strong;
    }
    parent.append(node);
  }
}

/**
 * Draw a DocModel as DOM in `doc`. Text goes in with textContent only.
 * @param {Document} doc
 * @param {object} model a DocModel from render()
 * @returns {HTMLElement} <article class="bcnb-notice">
 */
export function buildNotice(doc, model) {
  const el = (tag, className) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    return node;
  };
  const article = el('article', 'bcnb-notice');
  article.lang = model.lang;
  article.dataset.formId = model.id;
  if (model.footer.pageMark) article.setAttribute(PAGE_MARK_ATTRIBUTE, model.footer.pageMark.text);
  if (model.footer.pageLine) article.setAttribute(PAGE_LINE_ATTRIBUTE, model.footer.pageLine);
  if (model.orientation) article.setAttribute(ORIENTATION_ATTRIBUTE, model.orientation);

  for (const block of model.blocks) {
    switch (block.type) {
      case 'heading': {
        const h = el(`h${Math.min(Math.max(block.level, 1), 6)}`);
        appendRuns(doc, h, block.runs);
        article.append(h);
        break;
      }
      case 'paragraph': {
        const p = el('p');
        appendRuns(doc, p, block.runs);
        article.append(p);
        break;
      }
      case 'table': {
        const table = el('table');
        const thead = el('thead');
        const hr = el('tr');
        for (const cell of block.head) {
          const th = el('th');
          th.scope = 'col';
          appendRuns(doc, th, cell);
          hr.append(th);
        }
        thead.append(hr);
        const tbody = el('tbody');
        for (const row of block.rows) {
          const tr = el('tr');
          for (const cell of row) {
            const td = el('td');
            appendRuns(doc, td, cell);
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(thead, tbody);
        article.append(table);
        break;
      }
      case 'list': {
        const ul = el('ul');
        // A list of one plain item (a legal-basis line such as "Your right · Act s.11–14") prints as a plain line, not a lone bullet.
        if (block.items.length === 1 && (block.items[0].tick === null || block.items[0].tick === undefined)) ul.className = 'bcnb-single';
        for (const item of block.items) {
          const li = el('li');
          if (item.tick !== null && item.tick !== undefined) {
            li.className = 'bcnb-tick';
            const box = el('span', item.tick ? 'bcnb-box bcnb-box-on' : 'bcnb-box');
            box.setAttribute('aria-hidden', 'true');
            li.append(box);
          }
          appendRuns(doc, li, item.runs);
          ul.append(li);
        }
        article.append(ul);
        break;
      }
      case 'signatures': {
        const wrap = el('div', 'bcnb-signatures');
        for (const item of block.items) {
          const sig = el('div', 'bcnb-sig');
          const space = el('span', 'bcnb-sig-space');
          space.setAttribute('aria-hidden', 'true');
          const name = el('span', 'bcnb-sig-name');
          appendRuns(doc, name, item.name);
          const role = el('span', 'bcnb-sig-role');
          role.textContent = item.role;
          sig.append(space, name, role);
          wrap.append(sig);
        }
        article.append(wrap);
        break;
      }
      case 'rule':
        article.append(el('hr'));
        break;
      case 'pageBreak':
        article.append(el('div', 'bcnb-page-break'));
        break;
      default:
        break;
    }
  }

  // One footer line (M12): [owl] Share boldly. Prepared with … at <link> · Form <ID> (…) · This template is not
  // legal advice. With attribution off only the form line is left; it always prints.
  const foot = el('footer', 'bcnb-footer');
  if (model.footer.codeLine) {
    const code = el('p', 'bcnb-code-line');
    code.textContent = model.footer.codeLine;
    foot.append(code);
  }
  if (model.footer.usage) {
    const usage = el('p', 'bcnb-usage');
    usage.textContent = model.footer.usage;
    foot.append(usage);
  }
  const line = el('p', 'bcnb-footer-line');
  const a = model.footer.attribution;
  if (a) {
    const attribution = el('span', 'bcnb-attribution');
    if (a.wordmark) attribution.append(owlMark(doc, 'bcnb-owl'));
    const tagline = el('span', 'bcnb-tagline');
    tagline.textContent = a.tagline;
    const text = el('span', 'bcnb-attribution-text');
    text.append(doc.createTextNode(`${a.text} `));
    const link = el('a');
    link.href = a.link.href;
    link.rel = 'noopener';
    link.referrerPolicy = 'no-referrer';
    link.textContent = a.link.text;
    text.append(link);
    const sep = el('span', 'bcnb-sep');
    sep.textContent = ' · ';
    attribution.append(tagline, text, sep);
    line.append(attribution);
  }
  const form = el('span', 'bcnb-form-line');
  form.textContent = model.footer.formLine;
  line.append(form);
  foot.append(line);
  article.append(foot);
  return article;
}

/* ---------------------------------------------------------------- element */

const Base = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

export class BoldayConsentNoticeBuilder extends Base {
  static get observedAttributes() {
    return ['lang', 'attribution'];
  }

  constructor() {
    super();
    this._template = cnbTemplate();
    this._meta = this._template.meta;
    this._values = this._initialValues();
    this._controls = new Map(); // fault key -> {input, fault, wrapper}
    this._lists = new Map(); // list key -> {field, rowsEl, addButton, fault, fieldset}
    this._changeQueued = false;
    this._built = false;
    this._styled = false;
    this.attachShadow({ mode: 'open' });
  }

  /** The form ID of the notice this element prints. */
  get templateId() {
    return this._meta.id;
  }

  connectedCallback() {
    if (!this._styled) {
      applyStyles(this.shadowRoot, BUILDER_CSS, this._nonce());
      this._styled = true;
    }
    if (!this._built) {
      this._build();
      this._built = true;
    }
    this._renderPreview();
  }

  disconnectedCallback() {
    cleanupPrint(this.ownerDocument);
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue || !this._built) return;
    if (name === 'lang') {
      this._build();
    }
    this._renderPreview();
  }

  /* ------------------------------------------------ public API */

  /** The template part of the state: every field except the customer's. A deep copy. */
  getTemplate() {
    const fields = this._meta.fields.filter(f => !f.person);
    return copyValues(this._values, fields);
  }

  /** Fill the form from a template. Unknown keys and customer keys are ignored; values are set as text. */
  setTemplate(template) {
    if (!isPlainObject(template)) return;
    const flat = flatten(template);
    for (const field of this._meta.fields) {
      if (field.person || !Object.prototype.hasOwnProperty.call(flat, field.key)) continue;
      const v = flat[field.key];
      if (field.kind === 'list') {
        if (!Array.isArray(v)) continue;
        const max = typeof field.max === 'number' ? field.max : Infinity;
        const rows = v.filter(isPlainObject).slice(0, max).map(src => {
          const row = blankRow(field);
          for (const rf of field.fields) {
            const c = coerce(rf, src[rf.key]);
            if (c !== undefined) row[rf.key] = c;
          }
          return row;
        });
        if (rows.length === 0 && field.required) rows.push(blankRow(field));
        this._values[field.key] = rows;
        continue;
      }
      const c = coerce(field, v);
      if (c !== undefined) this._values[field.key] = c;
    }
    if (this._built) this._build();
    this._renderPreview();
  }

  /** The full state, the customer's details included. A deep copy. */
  getValues() {
    return copyValues(this._values, this._meta.fields);
  }

  /** Faults from @bolday/tools-core; [] when the notice can print. */
  validate() {
    const values = this.getValues();
    if (values[SAME_AS_BUSINESS] === true) {
      for (const f of this._meta.fields) if (isOfficerContact(f.key)) values[f.key] = '';
    }
    return validateValues(this._meta, values, { lang: this._lang() });
  }

  /** Validate, then print. Returns false (and dispatches bolday:invalid) when there are faults. */
  print() {
    const faults = this.validate();
    if (faults.length > 0) {
      if (this._built) this._showFaults(faults);
      this._emit('bolday:invalid', { faults });
      return false;
    }
    if (this._built) this._clearFaults();
    this._renderPreview();
    this._emit('bolday:print', { id: this._meta.id });
    printNotice(this._notice, {
      mode: this.getAttribute('print-mode') === 'window' ? 'window' : 'inline',
      nonce: this._nonce(),
      title: this._lastModel ? this._lastModel.title : this._meta.name,
      lang: this._lang(),
    });
    return true;
  }

  /* ------------------------------------------------ state */

  _initialValues() {
    const values = defaultValues(this._meta);
    for (const f of this._meta.fields) {
      if (f.kind === 'list') values[f.key] = f.required ? [blankRow(f)] : [];
    }
    return values;
  }

  _lang() {
    const lang = (this.getAttribute && this.getAttribute('lang')) || 'en';
    return this._template.body[lang] ? lang : 'en';
  }

  _nonce() {
    return this.nonce || this.getAttribute('nonce') || '';
  }

  _attribution() {
    return attributionAttr(this.getAttribute('attribution'));
  }

  _emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  _queueChange() {
    if (this._changeQueued) return;
    this._changeQueued = true;
    queueMicrotask(() => {
      this._changeQueued = false;
      this._emit('bolday:change', { template: this.getTemplate() });
    });
  }

  /* ------------------------------------------------ building the form */

  _build() {
    const doc = this.ownerDocument;
    const lang = this._lang();
    const root = this.shadowRoot;
    this._controls.clear();
    this._lists.clear();

    const wrap = doc.createElement('div');
    wrap.className = 'bcnb-root';

    const side = doc.createElement('div');
    side.className = 'bcnb-side';

    const form = doc.createElement('form');
    form.className = 'bcnb-form';
    form.noValidate = true;
    form.setAttribute('aria-label', ui(lang, 'form'));
    form.addEventListener('submit', e => e.preventDefault());
    form.addEventListener('input', e => this._onInput(e));
    form.addEventListener('change', e => this._onInput(e));

    const placed = new Set();
    const sections = [...SECTIONS, { id: 'other', match: () => true }];
    for (const section of sections) {
      const fields = this._meta.fields.filter(f => !placed.has(f.key) && section.match(f));
      if (fields.length === 0) continue;
      fields.forEach(f => placed.add(f.key));
      const fieldset = doc.createElement('fieldset');
      fieldset.className = 'bcnb-section';
      fieldset.dataset.section = section.id;
      const legend = doc.createElement('legend');
      legend.textContent = ui(lang, `section.${section.id}`);
      fieldset.append(legend);
      if (section.note) {
        const note = doc.createElement('p');
        note.className = 'bcnb-note';
        note.textContent = ui(lang, section.note);
        fieldset.append(note);
      }
      for (const field of fields) {
        fieldset.append(field.kind === 'list' ? this._listControl(field) : this._fieldControl(field, null, null));
      }
      form.append(fieldset);
    }

    const status = doc.createElement('p');
    status.className = 'bcnb-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    this._status = status;

    const actions = doc.createElement('div');
    actions.className = 'bcnb-actions';
    const printButton = doc.createElement('button');
    printButton.type = 'button';
    printButton.className = 'bcnb-primary';
    printButton.dataset.action = 'print';
    printButton.textContent = ui(lang, 'print');
    printButton.addEventListener('click', () => this.print());
    const resetButton = doc.createElement('button');
    resetButton.type = 'button';
    resetButton.dataset.action = 'reset';
    resetButton.textContent = ui(lang, 'reset');
    resetButton.setAttribute('aria-expanded', 'false');
    actions.append(printButton, resetButton);

    const confirm = doc.createElement('div');
    confirm.className = 'bcnb-confirm';
    confirm.hidden = true;
    confirm.setAttribute('role', 'group');
    const ask = doc.createElement('p');
    ask.id = `bcnb-${++uid}-ask`;
    ask.textContent = ui(lang, 'resetAsk');
    confirm.setAttribute('aria-labelledby', ask.id);
    const confirmActions = doc.createElement('div');
    confirmActions.className = 'bcnb-actions';
    const yes = doc.createElement('button');
    yes.type = 'button';
    yes.className = 'bcnb-primary';
    yes.dataset.action = 'reset-confirm';
    yes.textContent = ui(lang, 'resetYes');
    const no = doc.createElement('button');
    no.type = 'button';
    no.dataset.action = 'reset-cancel';
    no.textContent = ui(lang, 'resetNo');
    confirmActions.append(yes, no);
    confirm.append(ask, confirmActions);
    resetButton.setAttribute('aria-controls', (confirm.id = `bcnb-${++uid}-confirm`));

    resetButton.addEventListener('click', () => {
      confirm.hidden = false;
      resetButton.setAttribute('aria-expanded', 'true');
      no.focus();
    });
    no.addEventListener('click', () => {
      confirm.hidden = true;
      resetButton.setAttribute('aria-expanded', 'false');
      resetButton.focus();
    });
    yes.addEventListener('click', () => this._reset());

    side.append(form, status, actions, confirm);

    const preview = doc.createElement('section');
    preview.className = 'bcnb-preview';
    preview.setAttribute('aria-label', ui(lang, 'preview'));
    const previewLabel = doc.createElement('p');
    previewLabel.className = 'bcnb-preview-label';
    previewLabel.textContent = ui(lang, 'previewNote');
    const slot = doc.createElement('div');
    slot.className = 'bcnb-preview-body';
    preview.append(previewLabel, slot);
    this._previewBody = slot;

    wrap.append(side, preview);
    root.replaceChildren(wrap);
    this._form = form;
    this._syncOfficer();
  }

  _fieldControl(field, list, index) {
    const doc = this.ownerDocument;
    const lang = this._lang();
    const key = list ? `${list.key}.${index}.${field.key}` : field.key;
    const value = list ? this._values[list.key][index][field.key] : this._values[field.key];
    const id = `bcnb-${++uid}`;

    const wrapper = doc.createElement('div');
    wrapper.className = field.kind === 'tick' ? 'bcnb-field bcnb-check' : 'bcnb-field';
    wrapper.dataset.field = key;

    const label = doc.createElement('label');
    label.htmlFor = id;
    label.textContent = field.label;
    if (!field.required && field.kind !== 'tick') {
      const opt = doc.createElement('span');
      opt.className = 'bcnb-optional';
      opt.textContent = ` ${ui(lang, 'optional')}`;
      label.append(opt);
    }

    let input;
    if (field.kind === 'choice') {
      input = doc.createElement('select');
      const hasDefault = !list && field.default !== null && field.default !== undefined;
      if (!hasDefault) {
        const placeholder = doc.createElement('option');
        placeholder.value = '';
        placeholder.textContent = ui(lang, 'choose');
        input.append(placeholder);
      }
      for (const o of field.options ?? []) {
        const option = doc.createElement('option');
        option.value = o.value;
        option.textContent = o.label;
        input.append(option);
      }
      input.value = value ?? '';
    } else if (field.kind === 'tick') {
      input = doc.createElement('input');
      input.type = 'checkbox';
      input.checked = value === true;
    } else {
      input = doc.createElement('input');
      if (field.kind === 'email') {
        input.type = 'email';
        input.inputMode = 'email';
        input.autocomplete = 'off';
      } else if (field.kind === 'phone') {
        input.type = 'tel';
        input.inputMode = 'tel';
        input.autocomplete = 'off';
      } else {
        input.type = 'text';
        if (field.kind === 'date') input.placeholder = 'YYYY-MM-DD';
      }
      input.spellcheck = field.kind === 'text';
      input.value = typeof value === 'string' ? value : '';
    }
    input.id = id;
    input.dataset.key = key;
    if (list) {
      input.dataset.list = list.key;
      input.dataset.index = String(index);
      input.dataset.rowKey = field.key;
    }
    if (field.required && field.kind !== 'tick') input.setAttribute('aria-required', 'true');

    const fault = doc.createElement('p');
    fault.className = 'bcnb-fault';
    fault.id = `${id}-fault`;
    fault.hidden = true;

    if (field.kind === 'tick') wrapper.append(input, label, fault);
    else wrapper.append(label, input, fault);
    this._controls.set(key, { input, fault, wrapper });
    return wrapper;
  }

  _listControl(field) {
    const doc = this.ownerDocument;
    const lang = this._lang();
    const fieldset = doc.createElement('fieldset');
    fieldset.className = 'bcnb-list';
    fieldset.dataset.field = field.key;
    const legend = doc.createElement('legend');
    legend.textContent = field.label;
    if (!field.required) {
      const opt = doc.createElement('span');
      opt.className = 'bcnb-optional';
      opt.textContent = ` ${ui(lang, 'optional')}`;
      legend.append(opt);
    }
    const fault = doc.createElement('p');
    fault.className = 'bcnb-fault';
    fault.id = `bcnb-${++uid}-fault`;
    fault.hidden = true;
    const rowsEl = doc.createElement('div');
    rowsEl.className = 'bcnb-rows';
    const add = doc.createElement('button');
    add.type = 'button';
    add.className = 'bcnb-small';
    add.dataset.action = 'add-row';
    add.textContent = ui(lang, 'add');
    add.setAttribute('aria-label', ui(lang, 'addLabel', { label: field.label }));
    add.addEventListener('click', () => this._addRow(field));
    fieldset.append(legend, fault, rowsEl, add);
    this._lists.set(field.key, { field, rowsEl, addButton: add, fault, fieldset });
    this._renderRows(field);
    return fieldset;
  }

  _renderRows(field) {
    const doc = this.ownerDocument;
    const lang = this._lang();
    const entry = this._lists.get(field.key);
    for (const k of [...this._controls.keys()]) if (k.startsWith(`${field.key}.`)) this._controls.delete(k);
    const rows = this._values[field.key];
    const children = rows.map((row, i) => {
      const rowEl = doc.createElement('div');
      rowEl.className = 'bcnb-row';
      rowEl.setAttribute('role', 'group');
      rowEl.setAttribute('aria-label', ui(lang, 'rowGroup', { label: field.label, n: i + 1 }));
      const head = doc.createElement('div');
      head.className = 'bcnb-row-head';
      const title = doc.createElement('span');
      title.textContent = ui(lang, 'row', { n: i + 1 });
      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.className = 'bcnb-small';
      remove.dataset.action = 'remove-row';
      remove.textContent = ui(lang, 'remove');
      remove.setAttribute('aria-label', ui(lang, 'removeLabel', { label: field.label, n: i + 1 }));
      remove.addEventListener('click', () => this._removeRow(field, i));
      head.append(title, remove);
      rowEl.append(head);
      for (const rf of field.fields) rowEl.append(this._fieldControl(rf, field, i));
      return rowEl;
    });
    entry.rowsEl.replaceChildren(...children);
    const max = typeof field.max === 'number' ? field.max : Infinity;
    entry.addButton.disabled = rows.length >= max;
  }

  _addRow(field) {
    const rows = this._values[field.key];
    const max = typeof field.max === 'number' ? field.max : Infinity;
    if (rows.length >= max) return;
    rows.push(blankRow(field));
    this._clearListFault(field.key);
    this._renderRows(field);
    const first = this._controls.get(`${field.key}.${rows.length - 1}.${field.fields[0].key}`);
    if (first) first.input.focus();
    this._edited();
  }

  _removeRow(field, index) {
    const rows = this._values[field.key];
    rows.splice(index, 1);
    this._renderRows(field);
    const entry = this._lists.get(field.key);
    const next = rows.length > 0 ? this._controls.get(`${field.key}.${Math.min(index, rows.length - 1)}.${field.fields[0].key}`) : null;
    (next ? next.input : entry.addButton).focus();
    this._edited();
  }

  _onInput(event) {
    const input = event.target;
    if (!input || !input.dataset || !input.dataset.key) return;
    const value = input.type === 'checkbox' ? input.checked : input.value;
    const { list, index, rowKey, key } = input.dataset;
    if (list) {
      const row = this._values[list]?.[Number(index)];
      if (!row) return;
      if (row[rowKey] === value) return;
      row[rowKey] = value;
      this._clearListFault(list);
    } else {
      if (this._values[key] === value) return;
      this._values[key] = value;
    }
    this._clearFault(key);
    if (key === SAME_AS_BUSINESS) this._syncOfficer();
    this._edited();
  }

  _edited() {
    this._renderPreview();
    this._queueChange();
  }

  _syncOfficer() {
    const same = this._values[SAME_AS_BUSINESS] === true;
    for (const [key, c] of this._controls) {
      if (isOfficerContact(key)) {
        c.wrapper.hidden = same;
        if (same) this._clearFault(key);
      }
    }
  }

  _reset() {
    this._values = this._initialValues();
    this._build();
    this._renderPreview();
    const first = this._form.querySelector('input, select');
    if (first) first.focus();
    this._emit('bolday:reset', {});
    this._queueChange();
  }

  /* ------------------------------------------------ faults */

  _clearFault(key) {
    const c = this._controls.get(key);
    if (!c) return;
    c.input.removeAttribute('aria-invalid');
    c.input.removeAttribute('aria-describedby');
    c.fault.textContent = '';
    c.fault.hidden = true;
  }

  _clearListFault(listKey) {
    const entry = this._lists.get(listKey);
    if (!entry) return;
    entry.fault.textContent = '';
    entry.fault.hidden = true;
    entry.fieldset.removeAttribute('aria-describedby');
  }

  _clearFaults() {
    for (const key of this._controls.keys()) this._clearFault(key);
    for (const key of this._lists.keys()) this._clearListFault(key);
    if (this._status) this._status.textContent = '';
  }

  _showFaults(faults) {
    this._clearFaults();
    const lang = this._lang();
    const messages = new Map();
    for (const f of faults) messages.set(f.key, [...(messages.get(f.key) ?? []), f.message]);
    const targets = [];
    for (const [key, list] of messages) {
      const c = this._controls.get(key);
      if (c) {
        c.fault.textContent = list.join(' ');
        c.fault.hidden = false;
        c.input.setAttribute('aria-invalid', 'true');
        c.input.setAttribute('aria-describedby', c.fault.id);
        targets.push(c.input);
        continue;
      }
      const entry = this._lists.get(key);
      if (entry) {
        entry.fault.textContent = list.join(' ');
        entry.fault.hidden = false;
        entry.fieldset.setAttribute('aria-describedby', entry.fault.id);
        const rowInput = entry.rowsEl.querySelector('input, select');
        if (rowInput && !rowInput.hasAttribute('aria-invalid')) {
          rowInput.setAttribute('aria-invalid', 'true');
          rowInput.setAttribute('aria-describedby', entry.fault.id);
        }
        targets.push(rowInput ?? entry.addButton);
      }
    }
    this._status.textContent = faults.length === 1 ? ui(lang, 'faultsOne') : ui(lang, 'faultsMany', { n: faults.length });
    targets.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)); // 4: b follows a
    if (targets[0]) targets[0].focus();
  }

  /* ------------------------------------------------ preview */

  _renderPreview() {
    if (!this._previewBody) return;
    const model = render(this._template, this._values, {
      lang: this._lang(),
      attribution: this._attribution(),
      now: new Date(),
    });
    this._lastModel = model;
    const notice = buildNotice(this.ownerDocument, model);
    this._previewBody.replaceChildren(notice);
    this._notice = notice;
  }
}

if (typeof customElements !== 'undefined' && !customElements.get(TAG_NAME)) {
  customElements.define(TAG_NAME, BoldayConsentNoticeBuilder);
}
