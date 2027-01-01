'use strict';
/*
 * How often does adding dollar amounts as floating point get "is spending more than income?" wrong?
 * Builds seeded random zero-based budgets (spending equal to income, to the cent) and compares the
 * float sum of the expenses with the income. Decision 1 in docs/decisions.md quotes this output.
 *   node eval/money-rounding.js
 */
function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(302);
const N = 100000;
let over = 0,
  under = 0,
  exactFloat = 0;
for (let k = 0; k < N; k++) {
  const n = 3 + Math.floor(r() * 10); // 3 to 12 expenses
  const cents = Array.from({ length: n }, () => 1 + Math.floor(r() * 200000)); // $0.01 to $2,000
  let float = 0;
  cents.forEach((c) => (float += c / 100));
  const income = cents.reduce((a, b) => a + b, 0) / 100;
  if (float > income) over++;
  else if (float < income) under++;
  else exactFloat++;
}
const pct = (x) => ((x / N) * 100).toFixed(1) + '%';
console.log(`${N} zero-based budgets (3 to 12 expenses of $0.01 to $2,000, seed 302)`);
console.log(`  float sum above income (would show "Over by $0"):  ${pct(over)}`);
console.log(`  float sum below income (a hair left over):         ${pct(under)}`);
console.log(`  float sum exactly equal:                           ${pct(exactFloat)}`);
console.log('  with whole-cent sums (sumAmts): 100.0% exactly equal, by construction and by tests/money.test.js');
