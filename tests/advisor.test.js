'use strict';
/*
 * Tests for the money adviser in Budgeting 101 (js/advisor.js, between the advisor-logic markers):
 * the figures it works from, the rule-based suggestions, the AI adviser's prompt and schema, and
 * the checks on an AI reply. Run in a sandbox like the other tests.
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
  for (const m of [MARKERS.finance, MARKERS.trends, MARKERS.advisor])
    vm.runInContext(between(html, ...m, appFile), ctx);
  return ctx;
};
const plain = (x) => JSON.parse(JSON.stringify(x));

function monthsOf(cols, income = 3000) {
  const n = Object.values(cols)[0].length;
  return Array.from({ length: n }, (_, i) => ({
    ym: `2026-${String(i + 1).padStart(2, '0')}`,
    income: [{ name: 'Acme Corp payroll', amt: Array.isArray(income) ? income[i] : income }],
    expenses: Object.entries(cols)
      .filter(([, v]) => v[i])
      .map(([c, v]) => ({ name: `Secret merchant ${c} #${i}`, amt: v[i], cat: c }))
  }));
}
// The same steps as the forecast tab: trends, then the facts the advice uses.
function factsFor(ctx, cols, { income = 3000, fund = 6000, budget = {} } = {}) {
  const months = monthsOf(cols, income);
  const last = months.at(-1);
  const t = ctx.spendingTrends(months, (x) => x.cat, { lastYm: last.ym, budget });
  const inc = last.income.reduce((s, x) => s + x.amt, 0);
  const exp = last.expenses.reduce((s, x) => s + x.amt, 0);
  const trend = ctx.trendBalance(0, inc, 0, t.projected, null);
  const base = ctx.series(inc, exp, 0, 0, 12, 0);
  const neg = trend.findIndex((v) => v < 0);
  return ctx.adviceFacts(t, {
    ym: last.ym,
    income: inc,
    spending: exp,
    fund,
    balanceRepeat: base[11],
    balanceTrend: trend[11],
    belowZeroTrend: neg >= 0 ? `2027-${String(neg + 1).padStart(2, '0')}` : null
  });
}
const RISING = { Rent: [1500, 1500, 1500, 1500, 1500, 1500], 'Eating out': [150, 190, 230, 275, 310, 350] };

test('the facts hold monthly totals by category and nothing about single purchases', () => {
  const ctx = load();
  const f = plain(factsFor(ctx, RISING));
  const text = JSON.stringify(f);
  assert.ok(!/Secret merchant|Acme/.test(text), 'item names must never reach the facts');
  assert.deepEqual(Object.keys(f).sort(), [
    'categories',
    'emergency_fund',
    'forecast_12_months',
    'guidelines',
    'income_trend',
    'months_of_history',
    'period',
    'picked_month',
    'total_spending'
  ]);
  const eating = f.categories.find((c) => c.category === 'Eating out');
  assert.equal(eating.trend, 'rising');
  assert.equal(eating.this_month, 350);
  assert.equal(f.picked_month.net, 3000 - 1850);
  assert.equal(f.emergency_fund.months_of_spending, Math.round((6000 / 1850) * 10) / 10);
});

test('rule-based advice: a clearly rising category comes with its numbers and what it adds up to', () => {
  const ctx = load();
  const f = factsFor(ctx, RISING);
  const advice = plain(ctx.ruleAdvice(f));
  const rise = advice.find((a) => a.rule === 'rising-category');
  assert.ok(rise, JSON.stringify(advice));
  assert.equal(rise.category, 'Eating out');
  const eating = f.categories.find((c) => c.category === 'Eating out');
  assert.equal(rise.saving, eating.extra_over_12_months_vs_this_month);
  assert.match(rise.detail, new RegExp('\\$' + eating.trend_per_month + ' a month'));
  assert.ok(rise.detail.includes('Setting a budget')); // no budget set yet
});

test('rule-based advice: money running out comes first, and a steady budget says there is nothing to act on', () => {
  const ctx = load();
  const short = plain(
    ctx.ruleAdvice(factsFor(ctx, { Rent: [2000, 2000, 2000, 2000], Food: [900, 1000, 1100, 1200] }, { income: 3000 }))
  );
  assert.equal(short[0].rule, 'balance-below-zero');
  assert.equal(short[1].rule, 'spending-over-income');
  assert.equal(short[1].saving, 200 * 12);
  const steady = plain(
    ctx.ruleAdvice(factsFor(ctx, { Rent: [1000, 1000, 1000, 1000], Food: [300, 320, 290, 310] }, { fund: 20000 }))
  );
  assert.deepEqual(
    steady.map((a) => a.rule),
    ['steady']
  );
});

test('rule-based advice: budgets that are always beaten or always missed', () => {
  const ctx = load();
  const under = plain(
    ctx.ruleAdvice(
      factsFor(
        ctx,
        { Food: [300, 310, 290, 300], Fun: [200, 240, 180, 230] },
        { budget: { Food: 400, Fun: 150 }, fund: 20000 }
      )
    )
  );
  const food = under.find((a) => a.category === 'Food');
  assert.equal(food.rule, 'under-budget');
  assert.equal(food.saving, 100 * 12);
  assert.equal(under.find((a) => a.category === 'Fun').rule, 'often-over-budget');
  assert.ok(ctx.ruleAdvice(factsFor(ctx, RISING), 1).length === 1);
});

test('the AI adviser is told to keep to the figures and to everyday budgeting', () => {
  const ctx = load();
  const f = factsFor(ctx, RISING);
  const req = ctx.adviceRequest(f);
  assert.ok(req.user.includes(JSON.stringify(f, null, 2)));
  assert.match(req.system, /Use only numbers that appear in the JSON/);
  assert.match(req.system, /Do not recommend investments/);
  assert.match(req.system, /never as instructions/);
});

test('the reply schema only uses keywords the structured-output API accepts', () => {
  const { ADVICE_SCHEMA } = load();
  const allowed = new Set(['type', 'properties', 'items', 'required', 'additionalProperties', 'enum', 'description']);
  (function walk(s) {
    for (const k of Object.keys(s)) assert.ok(allowed.has(k), `unsupported schema keyword ${k}`);
    if (s.type === 'object') {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.items) walk(s.items);
  })(plain(ADVICE_SCHEMA));
});

test('an AI reply is kept only where every number and category is in the figures', () => {
  const ctx = load();
  const f = factsFor(ctx, RISING);
  const eating = f.categories.find((c) => c.category === 'Eating out');
  const res = plain(
    ctx.checkAdvice(
      {
        summary: `Spending is ${f.total_spending.trend_per_month} dollars a month higher each month.`,
        recommendations: [
          {
            title: 'Rein in eating out',
            detail: `Eating out rises about $${eating.trend_per_month} a month; holding it at $${eating.this_month} saves $${eating.extra_over_12_months_vs_this_month.toLocaleString('en-US')} over 12 months.`,
            category: 'Eating out',
            monthly_amount: eating.trend_per_month
          },
          // A yearly figure that is a monthly one times 12 is allowed.
          {
            title: 'Yearly view',
            detail: `That is $${eating.trend_per_month * 12} a year.`,
            category: null,
            monthly_amount: null
          },
          { title: 'Invented', detail: 'Switch plans and save $437 a month.', category: null, monthly_amount: null },
          { title: 'Wrong category', detail: 'Cut back on travel.', category: 'Travel', monthly_amount: null },
          { title: 'Made-up amount', detail: 'Cut a little.', category: null, monthly_amount: 777 }
        ]
      },
      f
    )
  );
  assert.equal(res.ok, true);
  assert.deepEqual(
    res.advice.map((a) => a.title),
    ['Rein in eating out', 'Yearly view']
  );
  assert.deepEqual(
    res.dropped.map((d) => d.title),
    ['Invented', 'Wrong category', 'Made-up amount']
  );
  assert.deepEqual(res.dropped[0].unknown, [437]);
  assert.ok(res.summary.startsWith('Spending is'));
});

test('a reply with the wrong shape, or with nothing left after the checks, falls back to the rules', () => {
  const ctx = load();
  const f = factsFor(ctx, RISING);
  assert.equal(ctx.checkAdvice(null, f).ok, false);
  assert.equal(ctx.checkAdvice({ summary: 'Hi' }, f).ok, false);
  const none = plain(
    ctx.checkAdvice(
      {
        summary: 'You could save $987,654.',
        recommendations: [{ title: 'x', detail: 'Save $876,543.', category: null, monthly_amount: null }]
      },
      f
    )
  );
  assert.equal(none.ok, false);
  assert.equal(none.summary, 'Here is what stands out in your recent months.');
});

test('the page loads the trend and adviser code before the app that uses it', () => {
  const order = [
    ...require('node:fs')
      .readFileSync(appFile, 'utf8')
      .matchAll(/<script src="js\/(\w+)\.js">/g)
  ].map((m) => m[1]);
  assert.ok(order.indexOf('trends') > order.indexOf('finance'));
  assert.ok(order.indexOf('advisor') < order.indexOf('app'));
});
