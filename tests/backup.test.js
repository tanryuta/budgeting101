'use strict';
/*
 * Tests for readBackup() in js/backup.js, which checks a pasted backup before it replaces
 * the saved budget.
 *   node --test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'backup.js'), 'utf8');
const { readBackup } = (() => {
  const ctx = vm.createContext({});
  vm.runInContext(source, ctx);
  return ctx;
})();

// A backup in the shape the app saves.
const good = () => ({
  active: 2,
  cats: ['Rent & fees', 'Food', 'Other'],
  months: [
    {
      id: 1,
      ym: '2026-11',
      name: 'November 2026',
      income: [{ id: 3, name: 'Salary', amt: 3200, color: '#1f8a70' }],
      expenses: [{ id: 4, name: 'Rent', amt: 1500, cat: 'Rent & fees' }]
    },
    {
      id: 2,
      ym: '2026-12',
      name: 'December 2026',
      income: [{ id: 5, name: 'Salary', amt: 3200 }],
      expenses: [{ id: 6, name: 'Groceries', amt: 612.4, cat: 'Food' }]
    }
  ],
  trips: [{ id: 7, name: 'Tokyo', depart: '2027-04-01' }],
  fc: { bal: 0, gi: 2, ge: 3, cut: 10 }
});
const check = (obj) => readBackup(typeof obj === 'string' ? obj : JSON.stringify(obj));

test('accepts a backup in the shape the app saves and summarises it', () => {
  const r = check(good());
  assert.equal(r.ok, true);
  assert.equal(r.summary, '2 months, 4 items, 1 trip');
  assert.equal(r.data.active, 2);
  assert.equal(r.data.months[1].expenses[0].amt, 612.4);
});

test('points the active month at the first month when the saved one is missing', () => {
  const b = good();
  b.active = 99;
  assert.equal(check(b).data.active, 1);
});

test('rejects text that is not JSON or has no months', () => {
  assert.match(check('{not json').error, /could not be read as JSON/);
  assert.match(check('').error, /could not be read as JSON/);
  assert.match(check({ months: [] }).error, /no months/);
  assert.match(check([1, 2]).error, /no months/);
});

test('rejects months and items the app could not show', () => {
  const noIncome = good();
  delete noIncome.months[0].income;
  assert.match(check(noIncome).error, /^Month 1 is missing/);

  const sameId = good();
  sameId.months[1].id = 1;
  assert.match(check(sameId).error, /^Month 2 has the same id/);

  const badMonth = good();
  badMonth.months[0].ym = 'Nov 2026';
  assert.match(check(badMonth).error, /YYYY-MM/);

  for (const amt of [0, -5, '12', null]) {
    const b = good();
    b.months[1].expenses[0].amt = amt;
    assert.match(check(b).error, /^Month 2 has an item/, 'amount ' + amt);
  }
  const noName = good();
  noName.months[0].income[0].name = '  ';
  assert.match(check(noName).error, /^Month 1 has an item/);
});

test('rejects trips that are not a list, and accepts a backup with no trips', () => {
  const b = good();
  b.trips = { id: 1 };
  assert.match(check(b).error, /trips/);
  delete b.trips;
  assert.equal(check(b).summary, '2 months, 4 items');
});
