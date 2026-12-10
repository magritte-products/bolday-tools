// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
// Planted failure for check-claims: this comment and the strings below say what public text must not.
const re = /compliant/g;
export const label = `This notice is ${'fully'} compliant`;
export const ok = 'Runs entirely in your browser';
export { re };
// Shipped comment: this demo is guaranteed.
