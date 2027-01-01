'use strict';
/*
 * Money is added in whole cents (toCents, sumAmts in js/finance.js), so totals that are equal to the
 * cent compare as equal. Decision 1 in docs/decisions.md explains why; eval/money-rounding.js
 * measures how often plain floating-point sums got the comparison wrong.
 *   node --test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');

const { readApp, between, MARKERS } = require('./app-source');

const appFile = process.env.APP_FILE || path.join(__dirname, '..', 'index.html');
const html = readApp(appFile);
const load = () => {
  const ctx = vm.createContext({});
  vm.runInContext(between(html, ...MARKERS.finance, appFile), ctx);
  vm.runInContext(between(html, ...MARKERS.trends, appFile), ctx);
  return ctx;
};
const cat = (x) => x.cat;

// Seeded random numbers (mulberry32), so a failure can be replayed.
function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A zero-based budget: every dollar of income is given a job, so spending equals income exactly.
const zeroBased = {
  id: 1,
  ym: '2026-05',
  name: 'May',
  income: [{ name: 'Pay', amt: 2450.6 }],
  expenses: [
    { name: 'Rent', amt: 1500, cat: 'Rent & fees' },
    { name: 'Phone', amt: 10.1, cat: 'Utilities' },
    { name: 'Groceries', amt: 540.2, cat: 'Food' },
    { name: 'To savings', amt: 400.3, cat: 'Other' }
  ]
};

test('the example really does trip up plain floating-point addition', () => {
  // The bug this file guards against: added as doubles, the four expenses come to more than the
  // income they were budgeted from, so the budget wheel said "Over by $0".
  let float = 0;
  zeroBased.expenses.forEach((x) => (float += x.amt));
  assert.ok(float > 2450.6, 'if this fails, the example no longer shows the problem');
});

test('sumAmts: a zero-based budget totals exactly its income', () => {
  const { sumAmts } = load();
  assert.equal(sumAmts(zeroBased.expenses), 2450.6);
  assert.equal(sumAmts(zeroBased.expenses) > sumAmts(zeroBased.income), false);
});

test('cashFlow: a zero-based month nets to exactly +0 and keeps its balance', () => {
  const { cashFlow } = load();
  const [row] = cashFlow([zeroBased], 1000.1, cat);
  assert.ok(Object.is(row.net, 0), `net is ${row.net}`);
  assert.ok(Object.is(row.rate, 0), `savings rate is ${row.rate}`);
  assert.equal(row.close, 1000.1);
  assert.equal(row.byCat.Food, 540.2);
});

test('whatIf: with every slider at 0% the month is unchanged to the cent', () => {
  const { whatIf } = load();
  const w = whatIf(zeroBased.income, zeroBased.expenses, cat, 'Rent & fees', { inc: 0, rent: 0, other: 0 });
  assert.equal(w.net, 0);
  assert.equal(w.exp, 2450.6);
});

test('netHistory and spending trends: monthly totals are the exact decimal sums', () => {
  const { netHistory, spendingTrends } = load();
  assert.deepEqual(JSON.parse(JSON.stringify(netHistory([zeroBased]))), [
    { ym: '2026-05', inc: 2450.6, exp: 2450.6, net: 0 }
  ]);
  const three = [0, 1, 2].map((i) => ({ ...zeroBased, id: i + 1, ym: `2026-0${i + 5}` }));
  const t = spendingTrends(three, cat, {});
  assert.equal(t.spend.avg, 2450.6);
});

test('sumAmts matches exact integer arithmetic on 20,000 random budgets', () => {
  const { sumAmts, cashFlow } = load();
  const r = rng(302);
  for (let k = 0; k < 20000; k++) {
    const n = 2 + Math.floor(r() * 12);
    const cents = Array.from({ length: n }, () => 1 + Math.floor(r() * 300000));
    const items = cents.map((c) => ({ amt: c / 100, cat: 'Food' }));
    const exact = cents.reduce((a, b) => a + b, 0);
    assert.equal(sumAmts(items), exact / 100);
    // Income set to the exact total: the month must net to zero, never a hair either side.
    const [row] = cashFlow([{ ym: '2026-01', income: [{ amt: exact / 100 }], expenses: items }], 0, cat);
    assert.ok(Object.is(row.net, 0), `budget ${k}: net ${row.net}`);
  }
});

test('toCents recovers the cent count of amounts typed with two decimals', () => {
  const { toCents } = load();
  for (let c = 0; c <= 1000000; c += 7) assert.equal(toCents(c / 100), c);
  assert.equal(toCents('12.34'), 1234);
  assert.equal(toCents(undefined), 0);
  assert.equal(toCents(-0.1), -10);
});
