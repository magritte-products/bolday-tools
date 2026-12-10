#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Builds the published files. Zero dependencies, deterministic (same input, same bytes).
//
//   node tools/build.mjs            build
//   node tools/build.mjs --check    build into a scratch folder and compare with what is on disk (exit 1 on a difference)
//
// Output:
//   packages/elements/dist/consent-notice-builder.js   one self-contained ES module (core, template text and
//   packages/elements/dist/watermark.js                wordmark inlined); it imports nothing at run time
//   packages/elements/LICENSES/*.txt                   the licence texts the bundles carry (MIT, CC-BY-4.0, wordmark)
//   packages/elements/TRADEMARKS.md                    the trademark policy the wordmark licence text points to
//   packages/core/LICENSE, packages/elements/LICENSE   the root MIT LICENSE, copied
//
// @bolday/tools-core is published as its source (package.json "exports" point at src/): the files are plain
// ES modules with no dependencies, so there is nothing to build for it.
//
// How the bundle is made: a small ES module linker. Every module reachable from the entry through relative
// static imports is wrapped in its own function scope (so names cannot collide), evaluated once in dependency
// order, and returns a frozen namespace object. `import { a as b } from './x.js'` becomes
// `const { a: b } = __mN;`, `import * as X` becomes `const X = __mN;`. Only the forms below are accepted;
// anything else (default exports, `export *`, `export let`, dynamic import(), import.meta, bare specifiers,
// import cycles) stops the build with an error rather than producing a wrong bundle.

import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const ID = '[A-Za-z_$][\\w$]*';

export class LinkError extends Error {}

const rel = (p) => relative(ROOT, p).split(sep).join('/');

function parseSpecifiers(list, file) {
  // "a, b as c" -> [[imported, local]]
  return list
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = new RegExp(`^(${ID})(?:\\s+as\\s+(${ID}))?$`).exec(s);
      if (!m) throw new LinkError(`${rel(file)}: cannot read import/export specifier "${s}"`);
      return [m[1], m[2] ?? m[1]];
    });
}

/** Rewrites one module's source. Returns {code, deps: [{spec, file}], exports: [[exported, local]]}. */
export function transformModule(source, file) {
  const deps = [];
  const exports = [];
  const depVar = (spec) => {
    if (!spec.startsWith('./') && !spec.startsWith('../')) throw new LinkError(`${rel(file)}: bare specifier "${spec}" (only relative imports are bundled)`);
    const target = resolve(dirname(file), spec);
    let d = deps.find((x) => x.file === target);
    if (!d) { d = { spec, file: target, var: `__dep${deps.length}` }; deps.push(d); }
    return d.var;
  };

  if (/\bimport\s*\(/.test(source.replace(/\/\/.*$/gm, ''))) throw new LinkError(`${rel(file)}: dynamic import() is not supported`);
  if (/\bimport\.meta\b/.test(source)) throw new LinkError(`${rel(file)}: import.meta is not supported`);

  let code = source;
  // import { a, b as c } from './x.js';   import * as X from './x.js';   import './x.js';
  code = code.replace(/^import\s+([^'";]*?)\s*from\s*(['"])([^'"]+)\2\s*;?[ \t]*$/gm, (all, clause, _q, spec) => {
    const v = depVar(spec);
    clause = clause.trim();
    let m;
    if ((m = new RegExp(`^\\*\\s+as\\s+(${ID})$`).exec(clause))) return `const ${m[1]} = ${v};`;
    if ((m = /^\{([^}]*)\}$/.exec(clause))) {
      const specs = parseSpecifiers(m[1], file);
      return `const { ${specs.map(([a, b]) => (a === b ? a : `${a}: ${b}`)).join(', ')} } = ${v};`;
    }
    throw new LinkError(`${rel(file)}: unsupported import form "${all.trim()}" (default imports are not supported)`);
  });
  code = code.replace(/^import\s*(['"])([^'"]+)\1\s*;?[ \t]*$/gm, (_all, _q, spec) => { depVar(spec); return ''; });
  // export { a, b as c } from './x.js';
  code = code.replace(/^export\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\2\s*;?[ \t]*$/gm, (_all, list, _q, spec) => {
    const v = depVar(spec);
    for (const [imported, exported] of parseSpecifiers(list, file)) exports.push([exported, `${v}.${imported}`]);
    return '';
  });
  // export { a, b as c };
  code = code.replace(/^export\s*\{([^}]*)\}\s*;?[ \t]*$/gm, (_all, list) => {
    for (const [local, exported] of parseSpecifiers(list, file)) exports.push([exported, local]);
    return '';
  });
  // export const|function|async function|class name
  code = code.replace(new RegExp(`^export\\s+(const|function\\*?|async\\s+function\\*?|class)\\s+(${ID})`, 'gm'), (_all, kind, name) => {
    exports.push([name, name]);
    return `${kind} ${name}`;
  });

  const left = /^(import|export)\b.*$/m.exec(code);
  if (left) throw new LinkError(`${rel(file)}: unsupported module syntax left after linking: "${left[0].slice(0, 80)}"`);
  return { code, deps, exports };
}

/** Links an entry module and everything it imports into one ES module source. */
export function link(entry) {
  const modules = new Map(); // file -> {code, deps, exports, index}
  const order = [];
  const visiting = new Set();
  const visit = (file, from) => {
    if (modules.has(file)) return;
    if (visiting.has(file)) throw new LinkError(`import cycle through ${rel(file)}`);
    if (!existsSync(file)) throw new LinkError(`${from ? rel(from) : 'entry'}: cannot find ${rel(file)}`);
    visiting.add(file);
    const m = transformModule(readFileSync(file, 'utf8'), file);
    for (const d of m.deps) visit(d.file, file);
    visiting.delete(file);
    m.index = order.length;
    modules.set(file, m);
    order.push(file);
  };
  visit(resolve(entry), null);

  const out = [];
  for (const file of order) {
    const m = modules.get(file);
    const head = m.deps.map((d) => `const ${d.var} = __m${modules.get(d.file).index};`).join('\n');
    const ns = m.exports.map(([exported, local]) => `${JSON.stringify(exported)}: ${local}`).join(',\n  ');
    out.push(
      `// ---- ${rel(file)}\n` +
      `const __m${m.index} = (() => {\n${head ? head + '\n' : ''}${m.code.replace(/\s+$/, '')}\n` +
      `return Object.freeze({ __proto__: null,\n  ${ns} });\n})();\n`,
    );
  }
  const entryModule = modules.get(resolve(entry));
  const names = entryModule.exports.map(([e]) => e);
  out.push(`const { ${names.join(', ')} } = __m${entryModule.index};\nexport { ${names.join(', ')} };\n`);
  return { source: out.join('\n'), files: order.map(rel) };
}

const LICENCE_NOTE = {
  'MIT': 'is MIT',
  'CC-BY-4.0': 'is template text under CC-BY-4.0',
  'LicenseRef-Bolday-Trademark': 'is a Bolday trademark, not licensed under MIT or CC-BY-4.0 (see TRADEMARKS.md)',
};
const LICENCE_ORDER = Object.keys(LICENCE_NOTE);

/** The SPDX licence of one source module, read from its own header. */
export function moduleLicence(file) {
  const m = /^\s*(?:\/\/|\*|#)\s*SPDX-License-Identifier:\s*(\S+)\s*$/m.exec(readFileSync(join(ROOT, file), 'utf8').split('\n').slice(0, 5).join('\n'));
  if (!m) throw new LinkError(`${file}: no SPDX-License-Identifier in its first lines`);
  if (!LICENCE_NOTE[m[1]]) throw new LinkError(`${file}: licence ${m[1]} is not one the bundles may carry`);
  return m[1];
}

/** Banner whose SPDX expression and prose come from the licences of the modules actually bundled. */
export function banner(name, files) {
  const byLicence = new Map();
  for (const f of files) {
    const l = moduleLicence(f);
    if (!byLicence.has(l)) byLicence.set(l, []);
    byLicence.get(l).push(f.split('/').pop());
  }
  const licences = LICENCE_ORDER.filter((l) => byLicence.has(l));
  const prose = licences.length === 1 && licences[0] === 'MIT'
    ? [' * One file, built from the modules listed below, all of them MIT.']
    : [' * One file, built from the modules listed below.',
      ...licences.map((l) => l === 'MIT' ? ' * The code is MIT.' : ` * ${byLicence.get(l).join(', ')} ${LICENCE_NOTE[l]}.`),
      ' * The licence texts are in LICENSES/ in this package.'];
  return `/*!
 * @bolday/tools-elements ${name}
 * SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
 * SPDX-License-Identifier: ${licences.join(' AND ')}
 *
${prose.join('\n')}
 *
${files.map((f) => ` *   ${f}`).join('\n')}
 */
`;
}

const BUNDLES = [
  { entry: 'packages/elements/src/consent-notice-builder.js', out: 'packages/elements/dist/consent-notice-builder.js' },
  { entry: 'packages/elements/src/watermark.js', out: 'packages/elements/dist/watermark.js' },
];

const COPIES = [
  ['LICENSE', 'packages/core/LICENSE'],
  ['LICENSE', 'packages/elements/LICENSE'],
  ['LICENSES/MIT.txt', 'packages/elements/LICENSES/MIT.txt'],
  ['LICENSES/CC-BY-4.0.txt', 'packages/elements/LICENSES/CC-BY-4.0.txt'],
  ['LICENSES/LicenseRef-Bolday-Trademark.txt', 'packages/elements/LICENSES/LicenseRef-Bolday-Trademark.txt'],
  ['TRADEMARKS.md', 'packages/elements/TRADEMARKS.md'],
];

export function buildAll(outRoot = ROOT) {
  const written = [];
  for (const b of BUNDLES) {
    const { source, files } = link(join(ROOT, b.entry));
    const text = banner(b.out.split('/').pop(), files) + source;
    const dest = join(outRoot, b.out);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
    written.push({ path: b.out, bytes: Buffer.byteLength(text), sri: 'sha384-' + createHash('sha384').update(text).digest('base64'), modules: files.length });
  }
  for (const [from, to] of COPIES) {
    const dest = join(outRoot, to);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(join(ROOT, from)));
    written.push({ path: to, bytes: readFileSync(join(ROOT, from)).length });
  }
  return written;
}

function main(argv) {
  if (argv.includes('--check')) {
    const scratch = mkdtempSync(join(tmpdir(), 'bolday-build-'));
    try {
      const built = buildAll(scratch);
      const diffs = built.filter((w) => !existsSync(join(ROOT, w.path)) || !readFileSync(join(ROOT, w.path)).equals(readFileSync(join(scratch, w.path))));
      for (const d of diffs) console.error(`build --check: ${d.path} is missing or out of date (run node tools/build.mjs)`);
      if (diffs.length) process.exitCode = 1;
      else console.log(`build --check: ${built.length} files up to date`);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    return;
  }
  for (const w of buildAll()) {
    console.log(`${w.path}  ${w.bytes} bytes${w.modules ? `  ${w.modules} modules  ${w.sri}` : ''}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (e) { console.error(`build: ${e.message}`); process.exitCode = 1; }
}
