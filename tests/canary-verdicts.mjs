// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// How the register reads a planted failure (a canary) per engine, check by check.
//   caught    every named canary check failed there, or is n/a there (a stated limit of the engine, such as no PDF), and at
//             least one failed: the plant was seen.
//   n/a       every named canary check is n/a there: a stated limit with its reason, which is not an uncaught canary.
//   uncaught  anything else: a canary check that passed or did not run is a miss, and a miss is never covered by another
//             check's failure or by an n/a.
// The register needs at least one engine to have caught it.

/**
 * @param {string[]} engines the engines asked for
 * @param {{engine: string, check: string, ok: boolean, na?: boolean, detail?: string}[]} planted rows of the planted run
 * @param {RegExp[]} canaries one regexp per check the plant must fail
 * @returns {{engine: string, v: 'caught'|'n/a'|'uncaught', why?: string}[]}
 */
export function canaryVerdicts(engines, planted, canaries) {
  return engines.map((engine) => {
    const rowsFor = (re) => planted.filter((r) => r.engine === engine && re.test(r.check));
    // Each named check on its own: failed (the plant was seen), n/a (a stated limit of this engine), or neither (a miss).
    const each = canaries.map((re) => {
      const rows = rowsFor(re);
      if (rows.some((r) => !r.ok)) return 'fail';
      if (rows.length > 0 && rows.every((r) => r.na)) return 'na';
      return 'miss';
    });
    if (each.includes('miss')) return { engine, v: 'uncaught' };
    if (each.every((x) => x === 'na')) {
      return { engine, v: 'n/a', why: [...new Set(canaries.flatMap((re) => rowsFor(re).map((r) => r.detail)))].join('; ') };
    }
    return { engine, v: 'caught' };
  });
}
