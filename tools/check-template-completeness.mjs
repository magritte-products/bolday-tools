#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Checks that each print template's body holds every fixed text run of its source form, in order, with nothing in
// between, and exactly the slots and blanks of the conversion.
//
//   node tools/check-template-completeness.mjs              check templates/ against tools/spec-runs/
//   node tools/check-template-completeness.mjs --fixture    check the planted fixtures (must fail: a run deleted, a label
//                                                           deleted, two slots swapped, blank table rows deleted)
//   node tools/check-template-completeness.mjs --self-test  pass only if the real templates pass and the fixture fails
//
// tools/spec-runs/<code>.json is the committed snapshot the converter wrote: { code, id, runs, leaves, marks }. This
// check reads only that and templates/<code>-<slug>/body.en.md; it never reads the site source.
//
//   leaves  every printed string of the spec, from tools/spec-leaves.mjs (independent of the converter): each must be
//           an entry of runs, in order, so text the converter dropped from both body and runs is caught
//   runs    each must be found in the body after the previous one, on word boundaries (so "on" is not found inside
//           "Done"), and the body between two runs may hold only syntax, slots, tick boxes, blanks and the engine's
//           own numbering ("1.", "/ 20", "Example"): any other letter or digit means a run was deleted or moved
//   marks   the body's slots ({{key}}), tick boxes ([{{key}}] / [{{key=value}}]) and write-on blanks, in order, must
//           equal the snapshot exactly: a deleted, added or swapped slot or blank (a lost table row) fails
//
// Both sides have whitespace collapsed; the body also loses its emphasis markers (*). A run list with no template, a
// template with an empty body, or zero templates checked is a failure, never a pass.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missingLeaves } from './spec-leaves.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(ROOT, 'tools', 'fixtures', 'completeness');

const squash = (s) => s.replace(/\s+/g, ' ').trim();
const MARK = /\[\{\{[^}]*\}\}\]|\{\{[^}]*\}\}|…………/g;

/** The body's slots, tick boxes and blanks in order. */
export function bodyMarks(md) {
  return md.match(MARK) ?? [];
}

/** The body as text to match runs in: no emphasis, no dialect syntax words, marks replaced by a space. */
function bodyText(md) {
  return squash(md
    .replace(/^::: (?:signatures|page)\s*$|^:::\s*$/gm, ' ')
    .replace(/^role: /gm, ' ').replace(/ \| name: /g, ' ')
    .replace(MARK, ' ')
    .replace(/\*/g, ''));
}

const WORD = /[\p{L}\p{N}]/u;
/** Glue between runs may hold no letter or digit except the engine's own numbering and tags. */
function badGlue(glue) {
  const rest = glue.replace(/(^|\s)\d+\.(?=\s|$)/g, ' ').replace(/\/ \d+(?=\s|$)/g, ' ').replace(/(^|\s)Example:?(?=\s|$)/g, ' ');
  const m = /[\p{L}\p{N}]+/u.exec(rest);
  return m ? m[0] : null;
}

function findRun(body, run, from) {
  for (let i = body.indexOf(run, from); i >= 0; i = body.indexOf(run, i + 1)) {
    const before = i > 0 ? body[i - 1] : ' ';
    const after = i + run.length < body.length ? body[i + run.length] : ' ';
    if (WORD.test(run[0]) && WORD.test(before)) continue;
    if (WORD.test(run[run.length - 1]) && WORD.test(after)) continue;
    return i;
  }
  return -1;
}

/** Returns { checked, problems } for one pair of directories. */
export function check(templatesDir, runsDir) {
  const problems = [];
  let checked = 0;
  if (!existsSync(runsDir)) return { checked, problems: [`no run lists at ${runsDir}`] };
  const dirs = existsSync(templatesDir) ? readdirSync(templatesDir) : [];
  const files = readdirSync(runsDir).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    let list;
    try {
      list = JSON.parse(readFileSync(join(runsDir, file), 'utf8'));
    } catch (e) {
      problems.push(`${file}: not JSON (${e.message})`);
      continue;
    }
    const { code, runs, leaves, marks } = list;
    if (!code || !Array.isArray(runs) || runs.length === 0) { problems.push(`${file}: no code or no runs`); continue; }
    if (!Array.isArray(leaves) || leaves.length === 0) { problems.push(`${code}: no leaves (re-run the converter)`); continue; }
    if (!Array.isArray(marks)) { problems.push(`${code}: no marks (re-run the converter)`); continue; }
    const matches = dirs.filter((d) => d.startsWith(`${code}-`) && existsSync(join(templatesDir, d, 'body.en.md')));
    if (matches.length !== 1) {
      problems.push(`${code}: ${matches.length} template folders with a body.en.md (want exactly 1)`);
      continue;
    }
    const md = readFileSync(join(templatesDir, matches[0], 'body.en.md'), 'utf8');
    const body = bodyText(md);
    if (!body) { problems.push(`${code}: empty body`); continue; }
    const before = problems.length;

    for (const l of missingLeaves(leaves, runs)) problems.push(`${code}: spec text not among the runs: ${JSON.stringify(l)}`);

    let at = 0;
    runs.forEach((raw, i) => {
      const run = squash(String(raw).replace(MARK, ' '));
      if (!run) return;
      const found = findRun(body, run, at);
      if (found < 0) {
        problems.push(`${code}: run ${i + 1} ${findRun(body, run, 0) >= 0 ? 'out of order' : 'missing'}: ${JSON.stringify(run)}`);
        return;
      }
      const extra = badGlue(body.slice(at, found));
      if (extra) problems.push(`${code}: run ${i + 1} ${JSON.stringify(run)} is preceded by text that is not the previous run: ${JSON.stringify(extra)}`);
      at = found + run.length;
    });
    const tail = badGlue(body.slice(at));
    if (tail) problems.push(`${code}: text after the last run: ${JSON.stringify(tail)}`);

    const got = bodyMarks(md);
    if (JSON.stringify(got) !== JSON.stringify(marks)) {
      let k = 0;
      while (k < got.length && k < marks.length && got[k] === marks[k]) k++;
      problems.push(`${code}: slots, tick boxes and blanks differ from the snapshot at #${k + 1}: body ${JSON.stringify(got[k] ?? '(end)')}, snapshot ${JSON.stringify(marks[k] ?? '(end)')} (${got.length} vs ${marks.length})`);
    }
    checked++;
    if (problems.length === before) console.log(`ok ${matches[0]}: ${runs.length} runs, ${leaves.length} leaves, ${marks.length} marks`);
  }
  if (checked === 0) problems.push('zero templates checked');
  return { checked, problems };
}

function report(label, { checked, problems }) {
  for (const p of problems) console.error(`FAIL ${p}`);
  console.log(`${label}: ${checked} template(s) checked, ${problems.length} problem(s)`);
  return problems.length === 0;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const mode = process.argv[2] ?? '';
  if (mode === '--fixture') {
    // Every planted template must fail on its own: exit 1 (the expected failure) only if each one is caught.
    const dirs = readdirSync(join(FIXTURE, 'templates')).sort();
    let caught = 0;
    const one = check(join(FIXTURE, 'templates'), join(FIXTURE, 'spec-runs'));
    for (const d of dirs) {
      const code = d.split('-')[0];
      const mine = one.problems.filter((p) => p.startsWith(`${code}:`));
      console.log(`fixture ${d}: ${mine.length ? `caught (${mine[0]})` : 'NOT CAUGHT'}`);
      if (mine.length) caught++;
    }
    const all = dirs.length > 0 && caught === dirs.length;
    console.log(`fixture: ${caught} of ${dirs.length} planted failures caught`);
    process.exit(all ? 1 : 0);
  } else if (mode === '--self-test') {
    const real = report('templates', check(join(ROOT, 'templates'), join(ROOT, 'tools', 'spec-runs')));
    const fx = check(join(FIXTURE, 'templates'), join(FIXTURE, 'spec-runs'));
    const codes = readdirSync(join(FIXTURE, 'templates')).map((d) => d.split('-')[0]);
    const planted = !codes.every((c) => fx.problems.some((p) => p.startsWith(`${c}:`)));
    const empty = check(join(FIXTURE, 'no-such-dir'), join(FIXTURE, 'no-such-dir'));
    const ok = real && !planted && empty.problems.length > 0;
    console.log(`self-test: real ${real ? 'passes' : 'FAILS'}, planted fixture ${planted ? 'PASSES (bad)' : 'fails (good)'}, empty set ${empty.problems.length ? 'fails (good)' : 'PASSES (bad)'}`);
    process.exit(ok ? 0 : 1);
  } else if (mode === '') {
    process.exit(report('templates', check(join(ROOT, 'templates'), join(ROOT, 'tools', 'spec-runs'))) ? 0 : 1);
  } else {
    console.error(`unknown option ${mode}`);
    process.exit(2);
  }
}
