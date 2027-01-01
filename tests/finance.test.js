'use strict';
/*
 * Tests for the cash-flow, trip and flight price logic in Budgeting 101.
 * Like csv-import.test.js, this pulls the real functions out of the app
 * (js/finance.js, between the finance-logic markers) and runs them in a sandbox.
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
  return ctx;
};
const plain = (x) => JSON.parse(JSON.stringify(x));
const tag = (id) =>
  JSON.parse(
    html
      .match(new RegExp(`<script type="application/json" id="${id}">([\\s\\S]*?)</script>`))[1]
      .replace(/<\\\//g, '</')
  );
const cat = (x) => x.cat;

const months = [
  {
    id: 2,
    ym: '2026-02',
    name: 'Feb',
    income: [{ amt: 3000 }],
    expenses: [
      { amt: 1500, cat: 'Rent & fees' },
      { amt: 700, cat: 'Food' },
      { amt: 100, cat: 'Subscriptions' }
    ]
  },
  {
    id: 1,
    ym: '2026-01',
    name: 'Jan',
    income: [{ amt: 3000 }, { amt: 400 }],
    expenses: [
      { amt: 1500, cat: 'Rent & fees' },
      { amt: 600, cat: 'Food' }
    ]
  }
];

/* ---------- cash flow ---------- */

test('cashFlow: sorts months, splits fixed and variable, carries the balance', () => {
  const { cashFlow } = load();
  const r = plain(cashFlow(months, 1000, cat, {}));
  assert.deepEqual(
    r.map((x) => x.ym),
    ['2026-01', '2026-02']
  );
  assert.deepEqual(
    [r[0].open, r[0].inflow, r[0].outflow, r[0].fixed, r[0].variable, r[0].net, r[0].close],
    [1000, 3400, 2100, 1500, 600, 1300, 2300]
  );
  assert.equal(r[1].open, r[0].close); // closing balance carries into next month
  assert.equal(r[1].fixed, 1600); // Rent + Subscriptions
  assert.equal(r[1].close, 2300 + 3000 - 2300);
  assert.ok(Math.abs(r[0].rate - 1300 / 3400) < 1e-9);
});

test('cashFlow: a category can be switched between fixed and variable', () => {
  const { cashFlow } = load();
  const r = plain(cashFlow(months, 0, cat, { Food: true, 'Rent & fees': false }));
  assert.equal(r[0].fixed, 600);
  assert.equal(r[0].variable, 1500);
});

test('cashFlow: a month with no income has no savings rate', () => {
  const { cashFlow } = load();
  const r = plain(cashFlow([{ id: 1, ym: '2026-01', income: [], expenses: [{ amt: 50, cat: 'Food' }] }], 0, cat, {}));
  assert.equal(r[0].rate, null);
  assert.equal(r[0].close, -50);
});

test('runway: months covered on all spending and on fixed costs only', () => {
  const { runway } = load();
  assert.deepEqual(plain(runway(6000, { outflow: 2000, fixed: 1500 })), { all: 3, fixed: 4 });
  assert.deepEqual(plain(runway(6000, { outflow: 0, fixed: 0 })), { all: null, fixed: null });
});

test('budgetVsActual: variance is actual minus budget, with a status', () => {
  const { budgetVsActual } = load();
  const r = plain(
    budgetVsActual({ Food: 700, Transport: 80 }, { Food: 600, Health: 50, Transport: 80 }, [
      'Food',
      'Transport',
      'Health',
      'Other'
    ])
  );
  assert.deepEqual(
    r.map((x) => [x.cat, x.variance, x.status]),
    [
      ['Food', 100, 'over'],
      ['Transport', 0, 'on'],
      ['Health', -50, 'under']
    ]
  );
  assert.equal(plain(budgetVsActual({ Other: 10 }, {}, ['Other']))[0].status, 'none');
});

test('flowNodes: both sides of the flow diagram total the same', () => {
  const { flowNodes } = load();
  const a = plain(flowNodes([{ name: 'Salary', amt: 3000 }], { Rent: 1500, Food: 500 }));
  assert.deepEqual(
    a.right.map((x) => x.name),
    ['Rent', 'Food', 'Saved']
  );
  assert.equal(a.right[2].v, 1000);
  const b = plain(flowNodes([{ name: 'Salary', amt: 1000 }], { Rent: 1500 }));
  assert.deepEqual(
    b.left.map((x) => [x.name, x.v]),
    [
      ['Salary', 1000],
      ['From savings', 500]
    ]
  );
  for (const f of [a, b]) {
    const s = (xs) => xs.reduce((t, x) => t + x.v, 0);
    assert.equal(s(f.left), s(f.right));
  }
});

/* ---------- trips ---------- */

const trip = {
  name: 'Tokyo',
  depart: '2027-04-01',
  ret: '2027-04-10',
  people: 2,
  saved: 500,
  lines: {
    flights: { p: 2400, a: 2300 },
    housing: { p: 1200 },
    food: { p: 600, a: 100 },
    fun: { p: 300 },
    shop: { p: 0 }
  }
};

test('tripCalc: planned vs actual, per day, and monthly set-aside', () => {
  const { tripCalc } = load();
  const c = plain(tripCalc(trip, '2026-12-31', 1000));
  assert.deepEqual(
    [c.plan, c.actual, c.variance, c.days, c.perDay, c.perPerson, c.toSave],
    [4500, 2400, -2100, 10, 450, 2250, 4000]
  );
  assert.equal(c.monthsLeft, 4); // Jan, Feb, Mar, Apr
  assert.equal(c.perMonth, 1000);
  assert.equal(c.fits, true);
  assert.equal(c.share, 1);
  assert.equal(c.daysOut, 91);
  assert.equal(plain(tripCalc(trip, '2026-12-31', 900)).fits, false);
  assert.equal(plain(tripCalc(trip, '2026-12-31', -50)).fits, false);
});

test('tripCalc: without dates nothing is divided by zero', () => {
  const { tripCalc } = load();
  const c = plain(tripCalc({ lines: { food: { p: 100 } } }, '2026-12-31', 500));
  assert.equal(c.days, null);
  assert.equal(c.perMonth, null);
  assert.equal(c.fits, null);
});

test('tripOutflows: the larger of planned and actual lands in the departure month', () => {
  const { tripOutflows } = load();
  const t2 = { depart: '2027-02-10', lines: { flights: { p: 300, a: 450 } } };
  assert.deepEqual(
    plain(tripOutflows([trip, t2, { depart: '2030-01-01', lines: {} }], ['2027-01', '2027-02', '2027-03', '2027-04'])),
    [0, 450, 0, 4500]
  );
});

/* ---------- flight price check ---------- */

const F = {
  routes: {
    'LAX-SEA': {
      d: 954,
      q: { '2025Q2': [140, 900, 110], '2025Q3': [150, 1000, 115], '2025Q4': [120, 800, 95], '2026Q1': [110, 700, 90] }
    },
    'BOS-SEA': { d: 2496, q: { '2026Q1': [230, 300, 190] } },
    'PDX-SEA': { d: 129, q: { '2026Q1': [95, 200, 80] } }
  }
};
const AP = {
  airports: {
    SEA: ['', '', 'US', 47.45, -122.31],
    LAX: ['', '', 'US', 33.94, -118.41],
    YVR: ['', '', 'CA', 49.19, -123.18],
    HND: ['', '', 'JP', 35.55, 139.78]
  }
};

test('haversineMi: Seattle to Los Angeles is about 954 miles', () => {
  const { haversineMi } = load();
  assert.ok(Math.abs(haversineMi([47.45, -122.31], [33.94, -118.41]) - 954) < 15);
});

test('fareRef: uses the route and the travel quarter when the data has the route', () => {
  const { fareRef, fitFareModel } = load();
  const r = plain(fareRef(F, AP, 'sea', 'LAX', '2026-08-15', fitFareModel(F)));
  assert.equal(r.kind, 'route');
  assert.equal(r.season, 3);
  assert.equal(r.avg, 150); // only the Q3 quarter
  assert.equal(r.low, 90); // latest quarter's low-fare carriers
  assert.deepEqual([r.min, r.max, r.n], [110, 150, 4]);
  assert.equal(r.overall, Math.round(((140 * 900 + 150 * 1000 + 120 * 800 + 110 * 700) / 3400) * 100) / 100);
});

test('fareRef: falls back to a distance estimate, or says why it cannot', () => {
  const { fareRef, fitFareModel, fareVerdict } = load();
  const fareVerdict_text = (ref) => fareVerdict(ref.avg * 3, false, ref, 30, false).text;
  const m = fitFareModel(F);
  assert.ok(m.b > 0, 'longer routes cost more');
  const e = plain(fareRef(F, AP, 'YVR', 'HND', '2027-04-01', m));
  assert.equal(e.kind, 'estimate');
  assert.equal(e.intl, true);
  assert.ok(e.lo < e.avg && e.avg < e.hi);
  assert.ok(e.miles > 4500 && e.miles < 4900);
  AP.airports.YLW = ['', '', 'CA', 49.96, -119.38];
  const dom = plain(fareRef(F, AP, 'YVR', 'YLW', '', m));
  assert.equal(dom.intl, false); // Canadian domestic: same country
  assert.match(fareVerdict_text(dom), /U.S. routes of this length/);
  assert.deepEqual(plain(fareRef(F, AP, 'YVR', 'XXX', '', m)), { kind: 'none', missing: 'XXX' });
  assert.equal(fareRef(F, AP, 'YV', 'HND', '', m).kind, 'none');
});

test('fareVerdict: compares with the typical fare and the booking window', () => {
  const { fareVerdict } = load();
  const ref = { kind: 'route', avg: 150, low: 100, n: 4 };
  assert.equal(fareVerdict(190, true, ref, 40, false).level, 'good'); // round trip: typical 300
  const fair = fareVerdict(300, true, ref, 80, false);
  assert.deepEqual([fair.level, fair.timing, fair.typical, fair.target], ['fair', 'early', 300, 270]);
  assert.deepEqual(
    [fareVerdict(200, false, ref, 10, false).level, fareVerdict(200, false, ref, 10, false).timing],
    ['high', 'late']
  );
  assert.equal(fareVerdict(200, false, ref, 60, true).timing, 'window'); // international window starts at 50 days
  assert.equal(fareVerdict(200, false, { kind: 'estimate', avg: 150 }, 60, true).confidence, 'low');
  assert.equal(fareVerdict(0, true, ref, 40, false), null);
});

test('series: forecast balances grow a twelfth of the yearly rate each month and take out one-off costs', () => {
  const { series } = load();
  const flat = plain(series(3000, 2000, 0, 0, 3, 500));
  assert.deepEqual(flat, [1500, 2500, 3500]); // no growth: +1,000 a month from 500
  const grown = series(1200, 0, 12, 0, 12, 0);
  assert.ok(Math.abs(grown[11] - grown[10] - 1200 * 1.12) < 1e-9); // month 12 income is exactly one year of growth
  assert.deepEqual(plain(series(1000, 1000, 0, 0, 3, 0, [0, 400, 0])), [0, -400, -400]); // trip in month 2
});

test('priceLog: newest, lowest and change since the first check', () => {
  const { priceLog } = load();
  const l = plain(
    priceLog([
      { d: '2027-01-05', p: 620 },
      { d: '2027-01-01', p: 700 },
      { d: '2027-01-09', p: 650 }
    ])
  );
  assert.deepEqual([l.first.p, l.last.p, l.lowest.p, l.change, l.n], [700, 650, 620, -50, 3]);
  assert.equal(priceLog([]), null);
});

test('embedded data: the page ships fare and airport data the check can use', () => {
  const { fitFareModel, fareRef } = load();
  const fares = tag('fareData'),
    ap = tag('airportData');
  assert.ok(Object.keys(fares.routes).length > 100);
  assert.ok(ap.airports.YVR && ap.airports.HND);
  if (fares.sample) assert.match(fares.source, /SAMPLE/);
  const m = fitFareModel(fares);
  assert.ok(m && m.b > 0 && m.n > 100);
  assert.equal(fareRef(fares, ap, 'YVR', 'LAX', '2027-03-01', m).kind, 'estimate'); // DOT covers U.S. domestic routes only
});

// ---- Forecast range, backtest and what-if ----
const hist = (nets) =>
  nets.map((net, i) => ({
    id: i + 1,
    ym: '2026-0' + (i + 1),
    name: 'M' + (i + 1),
    income: [{ amt: 3000 }],
    expenses: [{ amt: 3000 - net, cat: i % 2 ? 'Food' : 'Rent & fees' }]
  }));

test('netHistory: months in date order, and nothing after the picked month', () => {
  const { netHistory } = load();
  const m = hist([1000, 800, 1200]).reverse();
  assert.deepEqual(
    plain(netHistory(m)).map((r) => [r.ym, r.net]),
    [
      ['2026-01', 1000],
      ['2026-02', 800],
      ['2026-03', 1200]
    ]
  );
  assert.equal(netHistory(m, '2026-02').length, 2); // no look-ahead past the picked month
});

test('backtest: each month is predicted from the month before, with MAE and RMSE of the misses', () => {
  const { netHistory, backtest } = load();
  const bt = plain(backtest(netHistory(hist([1000, 800, 1200, 1100])), 0, 0));
  assert.deepEqual(
    bt.rows.map((r) => [r.predicted, r.actual, r.error]),
    [
      [1000, 800, -200],
      [800, 1200, 400],
      [1200, 1100, -100]
    ]
  );
  assert.equal(bt.mae, 233.33); // (200 + 400 + 100) / 3
  assert.equal(bt.rmse, Math.round(Math.sqrt((200 ** 2 + 400 ** 2 + 100 ** 2) / 3) * 100) / 100);
  // Growth rates are applied for one month: 12%/yr income growth on 3,000 adds about 28.5.
  const g = backtest(netHistory(hist([1000, 1000])), 12, 0).rows[0];
  assert.ok(Math.abs(g.predicted - (3000 * Math.pow(1.12, 1 / 12) - 2000)) < 0.01);
  assert.equal(backtest(netHistory(hist([1000])), 0, 0).n, 0);
});

test('backtest: the leave-one-out check judges each month with a range built from the others only', () => {
  const { netHistory, backtest } = load();
  // Misses of 100, -100, 100 and one big 1,000: the big one is outside the range the other three make,
  // and each small one is inside the range that includes the big one.
  const bt = backtest(netHistory(hist([1000, 1100, 1000, 1100, 2100])), 0, 0);
  assert.deepEqual(plain(bt.rows.map((r) => r.error)), [100, -100, 100, 1000]);
  assert.deepEqual(plain(bt.loo), { inside: 3, n: 4 });
  assert.equal(backtest(netHistory(hist([1000, 1100, 1000])), 0, 0).loo, null); // too few months to check
});

test('forecastBand: 80% range widens with the square root of months ahead', () => {
  const { forecastBand } = load();
  const b = plain(forecastBand([1000, 2000, 3000, 4000], 100));
  assert.equal(b[0].hi, 1128.16); // 1.2816 x 100 x sqrt(1)
  assert.equal(b[3].hi, 4256.32); // sqrt(4) = 2, so twice as wide
  assert.ok(
    b.every((x, i) => Math.abs(x.hi - [1000, 2000, 3000, 4000][i] - ([1000, 2000, 3000, 4000][i] - x.lo)) < 0.011)
  ); // symmetric
  assert.deepEqual(plain(forecastBand([5], 0)), [{ lo: 5, hi: 5 }]);
});

test('whatIf: income, rent and other spending scale separately, and savings rate follows', () => {
  const { whatIf } = load();
  const inc = [{ amt: 3000 }, { amt: 1000 }],
    exp = [
      { amt: 1500, cat: 'Rent & fees' },
      { amt: 500, cat: 'Food' },
      { amt: 200, cat: 'Transport' }
    ];
  const same = plain(whatIf(inc, exp, cat, 'Rent & fees', { inc: 0, rent: 0, other: 0 }));
  assert.deepEqual([same.inc, same.rent, same.other, same.net], [4000, 1500, 700, 1800]);
  assert.equal(same.rate, 0.45);
  const w = plain(whatIf(inc, exp, cat, 'Rent & fees', { inc: -10, rent: 20, other: -50 }));
  assert.deepEqual([w.inc, w.rent, w.other, w.exp, w.net], [3600, 1800, 350, 2150, 1450]);
  assert.equal(whatIf([], exp, cat, 'Rent & fees', { inc: 0, rent: 0, other: 0 }).rate, null);
});

test('pctForAmount: a typed dollar amount comes back to the cent through whatIf', () => {
  const { pctForAmount, whatIf } = load();
  for (const [base, amount] of [
    [1500, 1637.45],
    [3600, 3601],
    [973, 0.01],
    [120, 119.99],
    [9.77, 1637.45]
  ]) {
    const w = whatIf([{ amt: base }], [], () => 'x', 'Rent & fees', { inc: pctForAmount(amount, base) });
    assert.equal(w.inc, amount);
  }
  assert.equal(pctForAmount(50000, 1000), 4900); // no upper limit on a typed amount
  assert.equal(pctForAmount(-5, 1000), -100);
  assert.equal(pctForAmount(500, 0), null); // nothing to scale
});
