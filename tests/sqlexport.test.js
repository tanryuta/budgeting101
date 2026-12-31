'use strict';
/*
 * Tests for the Export to SQL button (js/sqlexport.js). The CSV it makes is loaded by the
 * budgeting101-sql project (scripts/load_app_export.py), so these tests pin down the format that
 * project relies on: its column order, its strict amount format and exact-match descriptions.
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
  vm.runInContext(between(html, ...MARKERS.sqlExport, appFile), ctx);
  return ctx;
};
const cat = (x) => x.cat;
const plain = (x) => JSON.parse(JSON.stringify(x));
const months = [
  {
    id: 2,
    ym: '2026-02',
    income: [{ name: 'Salary', amt: 3000 }],
    expenses: [{ name: 'Rent', amt: 1500.5, cat: 'Rent & fees' }]
  },
  {
    id: 1,
    ym: '2026-01',
    income: [{ name: 'Salary', amt: 3000 }],
    expenses: [
      { name: 'Rent', amt: 1500.5, cat: 'Rent & fees' },
      { name: 'Coffee, beans & "more"', amt: 12.3, cat: 'Food' }
    ]
  }
];

test('the header and first four columns match the bank exports budgeting101-sql reads', () => {
  const { sqlExport, SQL_EXPORT_HEADER } = load();
  assert.deepEqual(plain(SQL_EXPORT_HEADER), ['Date', 'Description', 'Amount', 'Balance', 'Category']);
  const lines = sqlExport(months, cat, 0).csv.trimEnd().split('\n');
  assert.equal(lines[0], 'Date,Description,Amount,Balance,Category');
  assert.equal(lines.length, 6);
});

test('rows are in month order, signed, dated the 1st, with a running balance from the opening balance', () => {
  const { sqlExport } = load();
  const rows = plain(sqlExport(months, cat, 100).rows);
  assert.deepEqual(rows, [
    ['2026-01-01', 'Salary', '3000.00', '3100.00', 'Income'],
    ['2026-01-01', 'Rent', '-1500.50', '1599.50', 'Rent & fees'],
    ['2026-01-01', 'Coffee, beans & "more"', '-12.30', '1587.20', 'Food'],
    ['2026-02-01', 'Salary', '3000.00', '4587.20', 'Income'],
    ['2026-02-01', 'Rent', '-1500.50', '3086.70', 'Rent & fees']
  ]);
});

test('amounts use the strict [-]digits.dd format, with no rounding drift and no separators', () => {
  const { centsText, sqlExport } = load();
  assert.deepEqual([-123456, -5, 0, 7, 100000000].map(centsText), ['-1234.56', '-0.05', '0.00', '0.07', '1000000.00']);
  const csv = sqlExport([{ ym: '2026-03', income: [{ name: 'Pay', amt: 0.1 + 0.2 }], expenses: [] }], cat, 0).csv;
  assert.match(csv, /2026-03-01,Pay,0\.30,0\.30,Income/); // 0.1 + 0.2 is 0.30000000000000004 in floating point
  assert.match(csv, /^Date/);
  for (const line of sqlExport(months, cat, -50).csv.trimEnd().split('\n').slice(1)) {
    assert.match(line.split(',').slice(-3, -1).join(','), /^-?\d+\.\d\d,-?\d+\.\d\d$/);
  }
});

test('fields with commas or quotes are quoted the CSV way', () => {
  const { sqlExport } = load();
  assert.match(sqlExport(months, cat, 0).csv, /,"Coffee, beans & ""more""",-12\.30,/);
});

test('names stay exact matches in SQL: wildcards removed, and a name used in two categories is split', () => {
  const { sqlExport } = load();
  const x = sqlExport(
    [
      {
        ym: '2026-01',
        income: [],
        expenses: [
          { name: '50%_off  store', amt: 10, cat: 'Shopping' },
          { name: 'Amazon', amt: 20, cat: 'Shopping' },
          { name: 'amazon', amt: 30, cat: 'Food' },
          { name: 'Bonus', amt: 5, cat: 'Income' }
        ]
      }
    ],
    cat,
    0
  );
  assert.deepEqual(plain(x.rows.map((r) => [r[1], r[4]])), [
    ['50 off store', 'Shopping'],
    ['Amazon (Shopping)', 'Shopping'],
    ['amazon (Food)', 'Food'],
    ['Bonus', 'Income (expense)'] // 'Income' is reserved for money in
  ]);
  assert.deepEqual(plain(x.renamed), ['amazon']);
});

test('months without a YYYY-MM date are left out and counted', () => {
  const { sqlExport } = load();
  const x = sqlExport([{ income: [{ name: 'Pay', amt: 1 }], expenses: [] }].concat(months), cat, 0);
  assert.equal(x.skipped, 1);
  assert.equal(x.rows.length, 5);
});
