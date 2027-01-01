'use strict';
/*
 * Tests for the spending trends in Budgeting 101 (js/trends.js, between the trend-logic markers).
 * Like finance.test.js, the real functions are pulled out of the app and run in a sandbox.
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
const plain = (x) => JSON.parse(JSON.stringify(x));
const cat = (x) => x.cat;
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

// Months from columns of numbers: spend({ Food: [..], Rent: [..] }, income).
function monthsOf(cols, income, first = '2026-01') {
  const n = Object.values(cols)[0].length;
  const [y0, m0] = first.split('-').map(Number);
  return Array.from({ length: n }, (_, i) => {
    const m = y0 * 12 + m0 - 1 + i;
    const ym = `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
    return {
      ym,
      income: [{ amt: Array.isArray(income) ? income[i] : (income ?? 3000) }],
      expenses: Object.entries(cols)
        .filter(([, v]) => v[i])
        .map(([c, v]) => ({ amt: v[i], cat: c }))
    };
  });
}

test('monthly totals by category: calendar order, no months after the picked one, missing months are $0', () => {
  const { monthlyByCategory } = load();
  const m = monthsOf({ Food: [100, 0, 120, 130], Fun: [0, 40, 0, 999] });
  const d = plain(monthlyByCategory(m.slice().reverse(), cat, '2026-03'));
  assert.deepEqual(d.yms, ['2026-01', '2026-02', '2026-03']);
  assert.deepEqual(d.cats, { Food: [100, 0, 120], Fun: [0, 40, 0] });
  assert.deepEqual(d.spend, [100, 40, 120]);
  assert.deepEqual(d.order, ['Food', 'Fun']);
  // Only the most recent months are kept.
  assert.deepEqual(plain(monthlyByCategory(m, cat, null, 2).yms), ['2026-03', '2026-04']);
});

test('the trend line is ordinary least squares, and "clear" is a t-test at the 90% level', () => {
  const { fitLine } = load();
  assert.equal(fitLine([5, 6]), null); // two months fit any line exactly
  // Worked by hand: x = 0..4, y = 1,3,2,5,4. Sxx = 10, Sxy = 8, so slope 0.8, intercept 1.4,
  // residual sum of squares 3.6 on 3 df, sd = sqrt(1.2), se = sd / sqrt(10), t = 2.309.
  const f = fitLine([1, 3, 2, 5, 4]);
  near(f.slope, 0.8);
  near(f.intercept, 1.4);
  near(f.sd, Math.sqrt(1.2));
  near(f.t, 0.8 / (Math.sqrt(1.2) / Math.sqrt(10)));
  // 2.309 is just under the cut-off for 3 df (2.353): not clear.
  assert.equal(f.clear, false);
  assert.equal(fitLine([1, 3, 2, 5, 4, 6]).clear, true);
  // A perfect line is clear, a flat one is not.
  assert.equal(fitLine([100, 110, 120, 130]).clear, true);
  assert.equal(fitLine([50, 50, 50]).clear, false);
  // Prediction range: t(0.90, 3 df) = 1.638 times sd times the usual widening term.
  near(f.half(5), 1.638 * Math.sqrt(1.2) * Math.sqrt(1 + 1 / 5 + 9 / 10));
});

test('a projection carries the line on, never below $0, and its range widens further out', () => {
  const { trendForecast } = load();
  const up = trendForecast([100, 110, 120, 130], 3);
  assert.deepEqual(plain(up.points.map((p) => p.value)), [140, 150, 160]);
  const down = trendForecast([300, 200, 110, 20], 12);
  assert.ok(down.points.every((p) => p.value >= 0 && p.lo >= 0));
  assert.equal(down.points[11].value, 0);
  const noisy = trendForecast([400, 520, 450, 610, 480, 560], 12).points;
  const width = (p) => p.hi - p.lo;
  assert.ok(width(noisy[11]) > width(noisy[0]));
  assert.equal(trendForecast([1, 2], 12), null);
});

test('the backtest only ever uses months before the one it predicts', () => {
  const { trendBacktest, TREND_MIN } = load();
  const y = [500, 520, 515, 560, 540, 580, 600];
  const bt = trendBacktest(y, 1);
  assert.equal(bt.n, y.length - TREND_MIN);
  // Changing the last month changes only the last row's actual, never an earlier prediction.
  const other = trendBacktest(y.slice(0, -1).concat([9999]), 1);
  for (let i = 0; i < bt.n; i++) {
    assert.equal(other.rows[i].trend, bt.rows[i].trend);
    assert.equal(other.rows[i].same, bt.rows[i].same);
    assert.equal(other.rows[i].mean, bt.rows[i].mean);
  }
  // Three months ahead leaves two fewer months to test.
  assert.equal(trendBacktest(y, 3).n, bt.n - 2);
  assert.equal(trendBacktest([1, 2, 3], 1).n, 0);
});

test('on a steady rise the trend line wins; on noise around a flat level it does not', () => {
  const { trendBacktest } = load();
  const rise = trendBacktest([400, 430, 460, 490, 520, 550, 580, 610], 1);
  assert.equal(rise.best, 'trend');
  assert.equal(rise.mae.trend, 0);
  const flat = trendBacktest([500, 620, 480, 610, 470, 630, 490, 600], 1);
  assert.notEqual(flat.best, 'trend');
  assert.ok(flat.mae.trend > flat.mae.mean);
});

test('spending trends: totals add up, budgets are compared, and the extra is measured against the month the forecast repeats', () => {
  const { spendingTrends } = load();
  const m = monthsOf({
    Food: [500, 530, 560, 590, 620, 650],
    Rent: [1500, 1500, 1500, 1500, 1500, 1500],
    Fun: [90, 80, 100, 70, 95, 85]
  });
  const t = plain(spendingTrends(m, cat, { lastYm: '2026-06', budget: { Food: 600, Fun: 150 } }));
  assert.equal(t.enough, true);
  assert.equal(t.n, 6);
  const food = t.cats.find((c) => c.cat === 'Food');
  assert.equal(food.slope, 30);
  assert.equal(food.direction, 'rising');
  assert.equal(food.last.value, 650 + 30 * 12);
  // 12 months of 680, 710, ..., 1010 against 650 a month: 30 * (1 + 2 + ... + 12).
  assert.equal(food.extra, 30 * 78);
  assert.equal(food.overMonths, 2);
  assert.equal(food.crossesIn, 0); // 650 is already over 600
  const fun = t.cats.find((c) => c.cat === 'Fun');
  assert.equal(fun.direction, 'steady');
  assert.equal(fun.overMonths, 0);
  assert.equal(fun.crossesIn, null);
  assert.equal(t.cats.find((c) => c.cat === 'Rent').budget, null);
  // The total is the sum of the category lines (no category reached $0 here).
  const { trendForecast } = load();
  const lines = ['Food', 'Rent', 'Fun'].map(
    (c) =>
      trendForecast(
        m.map((x) => x.expenses.find((e) => e.cat === c).amt),
        12
      ).points
  );
  t.projected.forEach((p, i) => near(p.value, lines[0][i].value + lines[1][i].value + lines[2][i].value, 0.02));
  assert.equal(t.spend.clear, true);
  assert.equal(t.income.clear, false);
});

test('a budget that the trend will pass says in which month ahead', () => {
  const { spendingTrends } = load();
  const m = monthsOf({ Food: [400, 420, 440, 460] });
  const t = spendingTrends(m, cat, { budget: { Food: 500 } });
  // 480 next month, 500 the month after (not over), 520 in month 3.
  assert.equal(t.cats[0].crossesIn, 3);
});

test('with fewer than 3 months there is no trend to show', () => {
  const { spendingTrends } = load();
  const t = spendingTrends(monthsOf({ Food: [1, 2] }), cat, {});
  assert.equal(t.enough, false);
  assert.deepEqual(plain(t.cats), []);
});

test('the balance if trends continue matches the forecast when spending has no trend', () => {
  const { spendingTrends, trendBalance, series } = load();
  const m = monthsOf({ Rent: [1500, 1500, 1500, 1500], Food: [600, 600, 600, 600] });
  const t = spendingTrends(m, cat, {});
  const trips = [0, 0, 400, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const a = trendBalance(1000, 3200, 2, t.projected, trips);
  const b = series(3200, 2100, 2, 0, 12, 1000, trips);
  a.forEach((v, i) => near(v, b[i], 0.01));
});
