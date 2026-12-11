#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Runs the whole test register and prints it as a table (ID, check, result).
//
//   node tests/run.mjs [--engines=chromium,firefox,webkit] [--only=BT-01,BT-06]
//
//   BT-01..BT-05, BT-17, BT-18  browser tests in tests/*.mjs, once for real (every check must pass) and once with --plant (the
//                 planted fixture must make the named check fail, in every engine: a canary that does not fail
//                 proves nothing)
//   BT-06..BT-12, BT-15, BT-16, BT-19  repository checks through tools/run-checks.mjs (real run must pass; fixture and
//                 empty runs must fail)
//   BT-13         core unit tests (node --test), then the same tests on a copy of core with a planted defect: must fail
//   BT-20         the public set is the site's live set (BOLDAY_SITE; n/a without it), with a canary site
//   BT-14         element tests (node --test and the Chromium smoke tests), then the builder smoke test on a copy
//                 with a planted defect: must fail
//
// Exit code 0 only when every check ran and passed and every canary failed. Zero checks executed is a failure.
// An engine that cannot launch is a failure (never a skip), whether it was asked for with --engines or is the
// default (chromium). The dist bundles are rebuilt first (tools/build.mjs), so the tests always see the source.

import { canaryVerdicts } from './canary-verdicts.mjs';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './server.mjs';
import { parseArgs, table } from './lib.mjs';

const NODE = process.execPath;
const args = parseArgs();
const want = (id) => !args.only || args.only.includes(id);
const rows = [];
const summary = [];

function sh(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: opts.cwd ?? ROOT, encoding: 'utf8', env: { ...process.env, ...(opts.env ?? {}) }, maxBuffer: 128 * 1024 * 1024, timeout: opts.timeout ?? 15 * 60 * 1000 });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}
const tail = (s, n = 15) => s.trim().split('\n').slice(-n).join('\n');

/** Reads node --test TAP totals. */
function tap(out) {
  const num = (k) => { const m = new RegExp(`^# ${k} (\\d+)$`, 'm').exec(out); return m ? Number(m[1]) : null; };
  return { tests: num('tests'), pass: num('pass'), fail: num('fail'), skipped: num('skipped'), todo: num('todo'), cancelled: num('cancelled') };
}
function nodeTestOk(r) {
  const t = tap(r.out);
  const ok = r.status === 0 && t.tests > 0 && t.fail === 0 && t.skipped === 0 && t.cancelled === 0 && t.todo === 0 && t.pass === t.tests;
  return { ok, t };
}
const testFiles = (dir, re) => readdirSync(join(ROOT, dir)).filter((f) => re.test(f)).sort().map((f) => join(dir, f));

// ---------------------------------------------------------------- build
{
  const b = sh(NODE, ['tools/build.mjs']);
  rows.push({ id: 'build', engine: '-', check: 'tools/build.mjs builds the dist bundles', ok: b.status === 0, detail: b.status === 0 ? '' : tail(b.out, 5) });
  if (b.status !== 0) console.error(b.out);
}

// ---------------------------------------------------------------- BT-01..05 browser tests
const BROWSER = [
  { id: 'BT-01', file: './no-network.mjs', canary: /^requests:/ },
  { id: 'BT-02', file: './strict-csp.mjs', canary: /zero securitypolicyviolation events$/ },
  { id: 'BT-03', file: './print-a4.mjs', canary: /no host page text/ },
  { id: 'BT-04', file: './draft-line.mjs', canary: /every output carries its form ID/ },
  { id: 'BT-05', file: './attribution.mjs', canary: [/^preview: off removes exactly/, /^watermark output: off draws no suffix/] },
  { id: 'BT-17', file: './form-line-visible.mjs', canary: /form line visible in print media$/ },
  { id: 'BT-23', file: './readme-images.mjs', canary: [/^inputs: .*template word changed\]$/, /^re-render: .*print margin changed\]$/, /^README: .*alt text removed\]$/] },
  { id: 'BT-26', file: './page-landscape.mjs', canary: /^T01: rule: the print stylesheet asks for A4 landscape/ },
  { id: 'BT-27', file: './print-quality.mjs', canary: [/^TD3: print: every signature line has one label/, /^TD3: print: no placeholder caption under a blank/, /^TD3: print: no single-item list prints a bullet/] },
  { id: 'BT-25', file: './page-marker.mjs', canary: [/print copy: the page line is the header of a table/, /^T03: PDF: the first line of every page/, /^T03: PDF \(window\): the first line of every page/] },
  { id: 'BT-21', file: './legal-advice-once.mjs', canary: /^element renderer: .*exactly once/ },
  { id: 'BT-18', file: './page-mark.mjs', canary: [/^@page bottom-centre margin box/, /^page mark colour contrasts/, /^PDF text\b.* on every page$/, /^sheet form: @page bottom-centre/, /^sheet form: PDF text\b.* on every page$/] },
];
for (const t of BROWSER) {
  if (!want(t.id)) continue;
  const mod = await import(t.file);
  let real = [];
  let planted = [];
  try { real = await mod.run({ engines: args.engines, plant: false }); } catch (e) { real = [{ id: t.id, engine: '-', check: 'test ran', ok: false, detail: e.message }]; }
  try { planted = await mod.run({ engines: args.engines, plant: true }); } catch (e) { planted = [{ id: t.id, engine: '-', check: 'canary ran', ok: false, detail: e.message }]; }
  rows.push(...real);
  const ran = real.filter((r) => !r.na);
  const realOk = ran.length > 0 && ran.every((r) => r.ok);
  // The canary must fail its named check in every engine that was asked for.
  // A test may name several canaries (an array): each must fail its own check in every engine.
  const canaries = [].concat(t.canary);
  // Per engine: 'caught' when every named canary fails its own check; 'n/a' when each of those checks reports n/a there (a
  // stated limit of the engine, with its reason), which is not an uncaught canary; otherwise 'uncaught'. At least one engine
  // must have caught it.
  const verdicts = canaryVerdicts(args.engines, planted, canaries);
  const uncaught = verdicts.filter((x) => x.v === 'uncaught');
  const canaryOk = uncaught.length === 0 && verdicts.some((x) => x.v === 'caught');
  const caughtIn = verdicts.filter((x) => x.v === 'caught').map((x) => x.engine);
  rows.push({ id: t.id, engine: caughtIn.join(',') || args.engines.join(','), check: `canary (${mod.TITLE}): planted fixture fails the check`, ok: canaryOk,
    detail: canaryOk ? '' : `not caught in ${uncaught.map((x) => x.engine).join(', ') || 'any engine'}; failed: ${planted.filter((r) => !r.ok).map((r) => `${r.engine}/${r.check}`).join('; ') || 'nothing'}` });
  for (const x of verdicts.filter((v) => v.v === 'n/a')) {
    rows.push({ id: t.id, engine: x.engine, check: `canary (${mod.TITLE}): planted fixture fails the check`, ok: true, na: true, detail: x.why });
  }
  summary.push([t.id, mod.TITLE, realOk && canaryOk]);
}

// ---------------------------------------------------------------- BT-06..12 repository checks
const REPO = [
  ['BT-06', 'claims', 'forbidden claim phrases in public text'],
  ['BT-07', 'internal-refs', 'internal references in public files'],
  ['BT-08', 'reuse', 'REUSE lint (licence of every file)'],
  ['BT-09', 'dco', 'DCO sign-off on every commit of the range'],
  ['BT-10', 'secrets', 'secrets scan (gitleaks)'],
  ['BT-11', 'template-completeness', 'template completeness against the spec run lists'],
  ['BT-12', 'validate-templates', 'template validation (meta, body, slots, every field used)'],
  ['BT-15', 'template-pins', 'template wording pinned by SHA-256 (a change needs a new form version)'],
  ['BT-16', 'spdx-headers', 'SPDX header inside every code, doc and config file'],
  ['BT-19', 'ci-pins', 'CI installs pinned by hash (requirements, lockfile, workflows)'],
  ['BT-24', 'example-data', 'example data holds no identity-number lookalike (Verhoeff-valid 12 digits, PAN, GSTIN)'],
];
for (const [id, name, title] of REPO) {
  if (!want(id)) continue;
  const r = sh(NODE, ['tools/run-checks.mjs', name]);
  const row = r.out.split('\n').find((l) => l.startsWith(name + ' ')) ?? '';
  const cells = row.trim().split(/\s{2,}/);
  const ok = r.status === 0 && cells.at(-1) === 'ok';
  rows.push({ id, engine: '-', check: `${title}: real pass, fixture fail, empty fail`, ok, detail: ok ? '' : `${cells.slice(1).join(' / ')} ${tail(r.out, 6)}` });
  summary.push([id, title, ok]);
}

// ---------------------------------------------------------------- BT-20 public set = the site's live set
if (want('BT-20')) {
  const site = process.env.BOLDAY_SITE;
  if (!site) {
    rows.push({ id: 'BT-20', engine: 'node', check: 'public set equals the site live set, no retired form named (needs BOLDAY_SITE)', na: true, ok: true, detail: 'n/a: BOLDAY_SITE is not set, so there is no site checkout to read the live and retired forms from' });
  } else {
    const file = 'tests/site-parity.test.mjs';
    const r = sh(NODE, ['--test', file]);
    const { ok, t } = nodeTestOk(r);
    rows.push({ id: 'BT-20', engine: 'node', check: 'public set equals the site live set, no retired form named, footer sentence is the site\'s', ok: ok && t.tests >= 3, detail: ok ? '' : `${JSON.stringify(t)} ${tail(r.out, 8)}` });
    // Canary: a site that retires a form this repository does have must fail the scan.
    const scratch = mkdtempSync(join(tmpdir(), 'bt20-'));
    let canaryOk = false;
    let detail = '';
    try {
      mkdirSync(join(scratch, 'src', 'forms'), { recursive: true });
      mkdirSync(join(scratch, 'public', 'assets', 'forms', 'w004'), { recursive: true });
      writeFileSync(join(scratch, 'src', 'forms', 'forms.mjs'), "export const FORMS = [{ code: 't01' }];\nexport const RETIRED = { t01: '/x' };\n");
      writeFileSync(join(scratch, 'public', 'assets', 'forms', 'w004', 'layout.js'), '// nothing\n');
      const p = sh(NODE, ['--test', file], { env: { ...process.env, BOLDAY_SITE: scratch } });
      canaryOk = p.status !== 0 && tap(p.out).fail > 0;
      detail = canaryOk ? '' : `planted site passed: ${tail(p.out, 4)}`;
    } finally { rmSync(scratch, { recursive: true, force: true }); }
    rows.push({ id: 'BT-20', engine: 'node', check: 'canary: a site retiring a form this repository holds fails the test', ok: canaryOk, detail });
    summary.push(['BT-20', 'public set equals the site live set', ok && canaryOk]);
  }
}

// ---------------------------------------------------------------- BT-24 each rule of the example-data check, alone
// A planted tree trips the check as a whole; these show every pattern catches its own kind, and that the +91 form of a
// phone number is read. The canary is a copy of the check with that +91 rule taken out.
if (want('BT-24')) {
  const r = sh(NODE, ['--test', 'tests/example-data.test.mjs']);
  const { ok, t } = nodeTestOk(r);
  rows.push({ id: 'BT-24', engine: 'node', check: 'example-data rules, each pattern on its own', ok: ok && t.tests >= 8, detail: ok ? '' : `${JSON.stringify(t)} ${tail(r.out, 8)}` });
  const scratch = mkdtempSync(join(tmpdir(), 'bt24-'));
  let canaryOk = false;
  let detail = '';
  try {
    mkdirSync(join(scratch, 'tools'), { recursive: true });
    mkdirSync(join(scratch, 'tests'), { recursive: true });
    cpSync(join(ROOT, 'tools', 'check-example-data.mjs'), join(scratch, 'tools', 'check-example-data.mjs'));
    cpSync(join(ROOT, 'tests', 'example-data.test.mjs'), join(scratch, 'tests', 'example-data.test.mjs'));
    const src = readFileSync(join(scratch, 'tools', 'check-example-data.mjs'), 'utf8');
    const planted = src.replace("if (digits.length === 10) windows.add(`91${digits}`);", '');
    if (planted === src) detail = 'could not plant: the +91 rule was not found';
    else {
      writeFileSync(join(scratch, 'tools', 'check-example-data.mjs'), planted);
      const p = sh(NODE, ['--test', join(scratch, 'tests', 'example-data.test.mjs')]);
      canaryOk = p.status !== 0 && tap(p.out).fail > 0;
      detail = canaryOk ? '' : `planted copy passed: ${tail(p.out, 4)}`;
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  rows.push({ id: 'BT-24', engine: 'node', check: 'canary: a check that ignores the +91 form fails its rule tests', ok: canaryOk, detail });
  summary.push(['BT-24', 'example-data rules, each pattern on its own', ok && canaryOk]);
}

// ---------------------------------------------------------------- BT-22 the register's reading of a canary
// A canary that shows n/a on an engine is a stated limit of that engine; it must never turn a check that passed, or one that did
// not run, into an n/a. The unit test pins that, and its canary is a copy of the logic that lets n/a swallow a passing check.
if (want('BT-22')) {
  const r = sh(NODE, ['--test', 'tests/canary-verdicts.test.mjs']);
  const { ok, t } = nodeTestOk(r);
  rows.push({ id: 'BT-22', engine: 'node', check: 'canary verdicts: n/a never hides a passed or missing check', ok: ok && t.tests >= 6, detail: ok ? '' : `${JSON.stringify(t)} ${tail(r.out, 8)}` });
  const scratch = mkdtempSync(join(tmpdir(), 'bt22-'));
  let canaryOk = false;
  let detail = '';
  try {
    for (const f of ['canary-verdicts.mjs', 'canary-verdicts.test.mjs']) cpSync(join(ROOT, 'tests', f), join(scratch, f));
    const src = readFileSync(join(scratch, 'canary-verdicts.mjs'), 'utf8');
    const planted = src.replace('rows.every((r) => r.na)', 'true');
    if (planted === src) detail = 'could not plant: the n/a condition was not found';
    else {
      writeFileSync(join(scratch, 'canary-verdicts.mjs'), planted);
      const p = sh(NODE, ['--test', join(scratch, 'canary-verdicts.test.mjs')]);
      canaryOk = p.status !== 0 && tap(p.out).fail > 0;
      detail = canaryOk ? '' : `planted copy passed: ${tail(p.out, 4)}`;
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  rows.push({ id: 'BT-22', engine: 'node', check: 'canary: an n/a that swallows a passed check fails the test', ok: canaryOk, detail });
  summary.push(['BT-22', 'canary verdicts: n/a never hides a passed or missing check', ok && canaryOk]);
}

// ---------------------------------------------------------------- BT-13 core unit tests
if (want('BT-13')) {
  const files = testFiles('packages/core/test', /\.test\.js$/);
  const r = sh(NODE, ['--test', ...files]);
  const { ok, t } = nodeTestOk(r);
  rows.push({ id: 'BT-13', engine: 'node', check: `core unit tests (${files.length} files)`, ok, detail: ok ? `${t.pass}/${t.tests}` : `${JSON.stringify(t)} ${tail(r.out, 8)}` });
  if (ok) rows.at(-1).detail = '';
  // Canary: a copy of core whose draft state text is emptied must fail its own tests.
  const scratch = mkdtempSync(join(tmpdir(), 'bt13-'));
  let canaryOk = false;
  let detail = '';
  try {
    cpSync(join(ROOT, 'packages/core'), join(scratch, 'core'), { recursive: true });
    const i18n = join(scratch, 'core/src/i18n.js');
    const src = readFileSync(i18n, 'utf8');
    const planted = src.replace("'draft, under legal review'", "'draft'");
    if (planted === src) detail = 'could not plant: draft text not found in i18n.js';
    else {
      writeFileSync(i18n, planted);
      const p = sh(NODE, ['--test', ...files.map((f) => f.replace('packages/core/', ''))], { cwd: join(scratch, 'core') });
      const pt = tap(p.out);
      canaryOk = p.status !== 0 && pt.fail > 0;
      detail = canaryOk ? '' : `planted copy passed: ${JSON.stringify(pt)}`;
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  rows.push({ id: 'BT-13', engine: 'node', check: 'canary: core with the draft text changed fails its tests', ok: canaryOk, detail });
  summary.push(['BT-13', 'core unit tests', ok && canaryOk]);
}

// ---------------------------------------------------------------- BT-14 element tests
if (want('BT-14')) {
  const unit = testFiles('packages/elements/test', /\.test\.js$/);
  const u = sh(NODE, ['--test', ...unit]);
  const uo = nodeTestOk(u);
  rows.push({ id: 'BT-14', engine: 'node', check: `element unit tests (${unit.length} files)`, ok: uo.ok, detail: uo.ok ? '' : `${JSON.stringify(uo.t)} ${tail(u.out, 8)}` });
  const w = sh(NODE, ['--test', 'packages/elements/test/watermark.smoke.mjs']);
  const wo = nodeTestOk(w);
  rows.push({ id: 'BT-14', engine: 'chromium', check: 'watermark smoke test (no test skipped)', ok: wo.ok, detail: wo.ok ? '' : `${JSON.stringify(wo.t)} ${tail(w.out, 8)}` });
  const b = sh(NODE, ['packages/elements/test/builder.smoke.mjs']);
  const checks = (b.out.match(/^ok {2}/gm) || []).length;
  const fails = (b.out.match(/^FAIL /gm) || []).length;
  const bOk = b.status === 0 && checks > 0 && fails === 0;
  rows.push({ id: 'BT-14', engine: 'chromium', check: 'builder smoke test', ok: bOk, detail: bOk ? '' : `${checks} ok, ${fails} FAIL, exit ${b.status} ${tail(b.out, 6)}` });
  // Canary: the builder smoke test on a copy whose notice renderer drops the form line must fail.
  const scratch = mkdtempSync(join(tmpdir(), 'bt14-'));
  let canaryOk = false;
  let detail = '';
  try {
    cpSync(join(ROOT, 'packages'), join(scratch, 'packages'), { recursive: true });
    cpSync(join(ROOT, 'templates'), join(scratch, 'templates'), { recursive: true });
    const f = join(scratch, 'packages/elements/src/consent-notice-builder.js');
    const src = readFileSync(f, 'utf8');
    const planted = src.replace('form.textContent = model.footer.formLine;', "form.textContent = '';");
    if (planted === src) detail = 'could not plant: form line assignment not found';
    else {
      writeFileSync(f, planted);
      const p = sh(NODE, [join(scratch, 'packages/elements/test/builder.smoke.mjs')], { cwd: scratch });
      canaryOk = p.status !== 0 && /^FAIL /m.test(p.out);
      detail = canaryOk ? '' : `planted copy passed (exit ${p.status})`;
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  rows.push({ id: 'BT-14', engine: 'chromium', check: 'canary: builder without its form line fails the smoke test', ok: canaryOk, detail });
  summary.push(['BT-14', 'element tests', uo.ok && wo.ok && bOk && canaryOk]);
}

// ---------------------------------------------------------------- report
console.log(table(rows.map((r) => ({ ...r, engine: r.engine ?? '-' }))));
console.log('');
for (const [id, title, ok] of summary) console.log(`${id}  ${ok ? 'PASS' : 'FAIL'}  ${title}`);
const executed = rows.filter((r) => !r.na);
const failed = executed.filter((r) => !r.ok);
if (summary.length === 0 || executed.length === 0) {
  console.error('\nrun: zero tests executed; that is a failure');
  process.exitCode = 1;
} else if (failed.length) {
  console.error(`\nrun: ${failed.length} of ${executed.length} checks FAILED (engines: ${args.engines.join(', ')})`);
  process.exitCode = 1;
} else {
  console.log(`\nrun: all ${executed.length} checks passed and every canary failed as it should (engines: ${args.engines.join(', ')})`);
}
