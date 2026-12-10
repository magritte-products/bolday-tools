// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// How the register reads a planted failure (a canary) per engine. 'caught': every named canary fails its own check there.
// 'n/a': each of those checks reports n/a there, a stated limit of that engine with its reason, which is not an uncaught
// canary. 'uncaught': anything else, including a canary whose check passed, one that did not run, and a mix of n/a and
// pass. The register needs at least one engine to have caught it.

/**
 * @param {string[]} engines the engines asked for
 * @param {{engine: string, check: string, ok: boolean, na?: boolean, detail?: string}[]} planted rows of the planted run
 * @param {RegExp[]} canaries one regexp per check the plant must fail
 * @returns {{engine: string, v: 'caught'|'n/a'|'uncaught', why?: string}[]}
 */
export function canaryVerdicts(engines, planted, canaries) {
  return engines.map((engine) => {
    const rowsFor = (re) => planted.filter((r) => r.engine === engine && re.test(r.check));
    if (canaries.every((re) => rowsFor(re).some((r) => !r.ok))) return { engine, v: 'caught' };
    if (canaries.every((re) => rowsFor(re).length > 0 && rowsFor(re).every((r) => r.na))) {
      return { engine, v: 'n/a', why: [...new Set(canaries.flatMap((re) => rowsFor(re).map((r) => r.detail)))].join('; ') };
    }
    return { engine, v: 'uncaught' };
  });
}
