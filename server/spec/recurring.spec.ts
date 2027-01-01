import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRecurring, merchantKey, type Charge } from '../src/recurring.ts';

const charge = (date: string, cents: number, description: string, category = 'Subscriptions'): Charge => ({
  date,
  cents,
  description,
  category,
});

test('merchant names ignore numbers, punctuation and how it was paid', () => {
  assert.equal(merchantKey('NETFLIX.COM 866-579-7172'), 'netflix');
  assert.equal(merchantKey('Netflix.com #4410'), 'netflix');
  assert.equal(merchantKey('VISA DEBIT PURCHASE DROPBOX'), 'dropbox');
  assert.equal(merchantKey('BC HYDRO PAD 00412'), 'bc hydro');
  assert.equal(merchantKey('#1234 / 5678'), '');
});

test('a monthly subscription is found, with its next date', () => {
  const list = ['2026-01-15', '2026-02-15', '2026-03-15', '2026-04-15'].map((d, i) =>
    charge(d, 1699, `NETFLIX.COM ${4400 + i}`),
  );
  const [netflix, ...rest] = findRecurring(list, '2026-04-20');
  assert.deepEqual(rest, []);
  assert.deepEqual(netflix, {
    name: 'Netflix',
    category: 'Subscriptions',
    cadence: 'monthly',
    typicalCents: 1699,
    monthlyCents: 1699,
    varies: false,
    count: 4,
    lastDate: '2026-04-15',
    nextDate: '2026-05-15',
  });
});

test('a bill that changes each month is still regular, and is marked as varying', () => {
  const list = [
    charge('2026-01-03', 8120, 'BC HYDRO PAD', 'Utilities'),
    charge('2026-02-02', 9544, 'BC HYDRO PAD', 'Utilities'),
    charge('2026-03-04', 7010, 'BC HYDRO PAD', 'Utilities'),
  ];
  const [hydro] = findRecurring(list, '2026-03-20');
  assert.equal(hydro.cadence, 'monthly');
  assert.equal(hydro.typicalCents, 8120);
  assert.equal(hydro.varies, true);
});

test('one missed month does not break a schedule', () => {
  const list = ['2026-01-10', '2026-02-10', '2026-04-10', '2026-05-10'].map((d) => charge(d, 999, 'SPOTIFY P1234'));
  assert.equal(findRecurring(list, '2026-05-12')[0]?.cadence, 'monthly');
});

test('weekly, two-weekly and yearly schedules are told apart, and yearly fees are spread per month', () => {
  const weekly = ['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23'].map((d) => charge(d, 500, 'FARM BOX'));
  const biweekly = ['2026-02-06', '2026-02-20', '2026-03-06', '2026-03-20'].map((d) => charge(d, 3000, 'DAYCARE FEES'));
  const yearly = [charge('2025-03-01', 12000, 'AMAZON PRIME'), charge('2026-03-01', 12000, 'AMAZON PRIME')];
  const found = findRecurring([...weekly, ...biweekly, ...yearly], '2026-03-25');
  const by = Object.fromEntries(found.map((r) => [r.name, r]));
  assert.equal(by['Farm Box'].cadence, 'weekly');
  assert.equal(by['Daycare Fees'].cadence, 'every 2 weeks');
  assert.equal(by['Amazon Prime'].cadence, 'yearly');
  assert.equal(by['Amazon Prime'].monthlyCents, 1000);
  assert.equal(by['Amazon Prime'].nextDate, '2027-03-01');
  // Biggest monthly cost first: $30 every 2 weeks is $30 x 30.44 / 14, about $65.22 a month.
  assert.equal(found[0].name, 'Daycare Fees');
  assert.equal(found[0].monthlyCents, 6522);
});

test('irregular spending, one-off charges and cancelled subscriptions are left out', () => {
  const coffee = ['2026-03-01', '2026-03-02', '2026-03-09', '2026-03-30'].map((d) => charge(d, 450, 'JJ BEAN', 'Food'));
  const once = [charge('2026-03-05', 5000, 'IKEA')];
  const cancelled = ['2025-10-01', '2025-11-01', '2025-12-01'].map((d) => charge(d, 1299, 'DISNEY PLUS'));
  assert.deepEqual(findRecurring([...coffee, ...once, ...cancelled], '2026-03-31'), []);
});

test('the next charge after the 31st falls on the last day of a shorter month', () => {
  const list = ['2026-01-31', '2026-03-01', '2026-03-31'].map((d) => charge(d, 2500, 'GYM CLUB'));
  assert.equal(findRecurring(list, '2026-04-01')[0].nextDate, '2026-04-30');
});
