// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT

/**
 * The <bolday-watermark> element's own styles, for its shadow root. No font is loaded: text inherits the
 * host page's font. Colours are custom properties a host can set on the element (--bolday-wm-*).
 */

export const WATERMARK_CSS = `
:host{display:block;font:inherit;color:var(--bolday-wm-ink,#0f172a);
  --wm-surface:var(--bolday-wm-surface,#ffffff);--wm-frame:var(--bolday-wm-frame,#f8fafc);--wm-border:var(--bolday-wm-border,#cbd5e1);
  --wm-ink:var(--bolday-wm-ink,#0f172a);--wm-soft:var(--bolday-wm-soft,#475569);--wm-accent:var(--bolday-wm-accent,#c2410c);
  --wm-accent-ink:var(--bolday-wm-accent-ink,#ffffff);--wm-tint:var(--bolday-wm-tint,rgba(194,65,12,0.10));--wm-ok:var(--bolday-wm-ok,#047857)}
:host([hidden]){display:none}
*{box-sizing:border-box}
[hidden]{display:none !important}
.wm{display:grid;gap:16px}
.card{border:1px solid var(--wm-border);border-radius:16px;background:var(--wm-surface);padding:20px 16px}
.title{display:flex;gap:12px;align-items:flex-start;margin-bottom:16px}
.title h2{margin:2px 0 0;font-size:1.1em;line-height:1.3;font-weight:700}
.title p{margin:4px 0 0;font-size:0.9em;line-height:1.5;color:var(--wm-soft)}
.step{flex:none;width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:var(--wm-tint);color:var(--wm-accent);font-weight:700}
.drop{position:relative;display:flex;flex-direction:column;align-items:center;gap:6px;padding:28px 16px;border:2px dashed var(--wm-border);border-radius:14px;text-align:center;cursor:pointer}
.drop:hover,.drop.is-over,.drop:focus-within{border-color:var(--wm-accent)}
.drop input{position:absolute;inset:0;opacity:0;cursor:pointer}
.drop-main{font-size:1.05em;font-weight:700}
.drop-sub{font-size:0.9em;color:var(--wm-soft);overflow-wrap:anywhere}
.error,.field-error,.refusal{margin:10px 0 0;font-size:0.9em;line-height:1.5;font-weight:600;color:var(--wm-accent)}
.note{margin:10px 0 0;font-size:0.9em;color:var(--wm-soft)}
.pills{display:flex;flex-wrap:wrap;gap:8px}
.pill{position:relative}
.pill input{position:absolute;opacity:0;width:1px;height:1px}
.pill span{display:inline-flex;align-items:center;min-height:44px;padding:10px 14px;border:1px solid var(--wm-border);border-radius:999px;font-size:0.95em;font-weight:600;cursor:pointer}
.pill input:checked + span{border-color:var(--wm-accent);background:var(--wm-tint)}
.pill input:focus-visible + span{outline:2px solid var(--wm-accent);outline-offset:2px}
.grid,.options{display:grid;gap:16px}
.field{display:flex;flex-direction:column;gap:6px;margin:0}
.sub{margin-top:10px}
.name{margin:10px 0 0;padding:0;border:0;min-width:0}
.name legend{padding:0;margin:0 0 8px}
.name-grid{display:grid;gap:16px}
.label{font-size:0.9em;font-weight:600;line-height:1.4}
.label small{margin-left:4px;font-weight:400;color:var(--wm-soft)}
.label .required{color:var(--wm-accent)}
input[type="text"],input[type="date"],textarea{min-height:48px;margin:0;padding:12px 14px;border-radius:12px;border:1px solid var(--wm-border);background:var(--wm-frame);color:var(--wm-ink);font:inherit}
textarea{resize:vertical;line-height:1.5}
input:focus-visible,textarea:focus-visible{outline:2px solid var(--wm-accent);outline-offset:1px}
input[aria-invalid="true"]{border-color:var(--wm-accent)}
.check{display:flex;gap:10px;align-items:center;min-height:44px;font-weight:600;cursor:pointer}
.check input{width:20px;height:20px;accent-color:var(--wm-accent);flex:none}
.hint{margin:4px 0 0 30px;font-size:0.9em;line-height:1.5;color:var(--wm-soft)}
.size{border:0;margin:0;padding:0;display:grid;gap:10px}
.size legend{padding:0;margin-bottom:10px}
.stage{position:relative;margin:0 auto;max-width:calc(50% + 50%);width:fit-content;line-height:0;touch-action:pan-y}
.canvas{display:block;max-width:calc(50% + 50%);height:auto;border-radius:8px;background:#ffffff}
.canvas[width="0"]{display:none}
.masks{position:absolute;left:0;top:0;right:0}
.mask{position:absolute;border:2px dashed var(--wm-accent);background:transparent;cursor:move;touch-action:none}
.mask:focus-visible{outline:3px solid var(--wm-accent);outline-offset:2px}
.mask-handle{position:absolute;right:-12px;bottom:-12px;width:24px;height:24px;border-radius:50%;background:var(--wm-accent);border:2px solid var(--wm-surface);cursor:nwse-resize;touch-action:none}
.mask-add{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);line-height:1.2}
.pager{display:flex;align-items:center;justify-content:center;gap:12px;margin-top:12px}
.text{margin-top:16px}
.fixed{margin:8px 0 0;font-size:0.9em;line-height:1.5;overflow-wrap:anywhere}
.fixed span:first-child{color:var(--wm-soft)}
code{font-family:ui-monospace,"SFMono-Regular",Menlo,Consolas,"Liberation Mono",monospace;font-size:0.85em;overflow-wrap:anywhere;word-break:break-all}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:12px 20px;border-radius:12px;border:1px solid var(--wm-border);background:var(--wm-frame);color:var(--wm-ink);font:inherit;font-weight:700;text-decoration:none;cursor:pointer}
.btn:focus-visible,.link:focus-visible{outline:2px solid var(--wm-accent);outline-offset:2px}
.btn[disabled]{opacity:0.55;cursor:not-allowed}
.primary{background:var(--wm-accent);border-color:var(--wm-accent);color:var(--wm-accent-ink)}
.secondary{background:transparent}
.quiet{min-height:44px;min-width:44px;padding:8px 12px}
.link{margin-top:8px;padding:8px 0;border:0;background:none;color:var(--wm-accent);font:inherit;font-weight:600;text-decoration:underline;cursor:pointer}
.progress{margin:12px 0 0;font-weight:600;min-height:1.5em}
.result{margin-top:8px}
.size-line{margin:0 0 12px;font-weight:600;color:var(--wm-ok)}
.size-line.is-over{color:var(--wm-accent)}
.actions{display:flex;flex-wrap:wrap;gap:10px}
.actions .btn{flex:1 1 160px}
.sha-out{margin-top:20px;padding-top:16px;border-top:1px solid var(--wm-border)}
.sha-out .hint{margin-left:0}
.sha-row{display:flex;gap:10px;align-items:center;margin-top:10px}
.sha-row code{flex:1 1 auto;padding:10px 12px;border-radius:10px;background:var(--wm-frame);border:1px solid var(--wm-border)}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
@media (min-width:560px){.name-grid{grid-template-columns:1fr 1fr}}
@media (min-width:720px){.card{padding:24px 28px}.grid{grid-template-columns:1fr 1fr}.grid .field-error{grid-column:1 / -1;margin-top:-10px}}
`;
