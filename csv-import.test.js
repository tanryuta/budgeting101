'use strict';
/*
 * Tests for the CSV import pipeline in Budgeting 101.
 *
 * The app is a single HTML file, so rather than keeping a second copy of the
 * functions, this test pulls the real source out of index.html and runs it in
 * a sandbox (node:vm). If you change the import code, these tests run against
 * the change automatically.
 *
 * Run (Node 18+):
 *   node --test
 *   APP_FILE=path/to/index.html node --test     # use a different file
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appFile = process.env.APP_FILE || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(appFile, 'utf8');

function slice(from, to) {
  const a = html.indexOf(from);
  const b = a < 0 ? -1 : html.indexOf(to, a + 1);
  if (a < 0 || b < 0) {
    throw new Error(`Could not find "${from}" ... "${to}" in ${appFile}. ` +
      'Make sure this is the version of the app that includes the CSV import.');
  }
  return html.slice(a, b);
}

// Build a fresh sandbox for each call so tests never share state.
function load() {
  const code = [
    "var data={months:[{expenses:[]}]};",
    "var document={getElementById:function(){return {innerHTML:''};}};",
    "function esc(s){return String(s);}",
    "function impRender(){}",
    "var imp={rows:[],hdr:[],tx:[],mer:{},auto:{},cat:{},map:null,s:null,dmy:false};",
    slice('var CATS=[', 'function prevMonth'),      // categories + keyword rules
    slice('function parseCSV', 'function impRender') // parsing, cleaning, pipeline
  ].join('\n');
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx);
  return ctx;
}

// Objects created inside the sandbox have a different prototype, so compare
// plain JSON copies instead of the raw values.
const plain = (x) => JSON.parse(JSON.stringify(x));
const months = (ctx) => [...new Set(ctx.imp.tx.map((t) => t.ym))].sort();

/* ---------- parseCSV ---------- */

test('parseCSV: plain rows, trailing newline adds no empty row', () => {
  const { parseCSV } = load();
  assert.deepEqual(plain(parseCSV('a,b\n1,2\n')), [['a', 'b'], ['1', '2']]);
});

test('parseCSV: quoted commas and escaped quotes', () => {
  const { parseCSV } = load();
  assert.deepEqual(
    plain(parseCSV('x,y\n"Smith, J ""Jr""",5\n')),
    [['x', 'y'], ['Smith, J "Jr"', '5']]
  );
});

test('parseCSV: CRLF line endings and a newline inside quotes', () => {
  const { parseCSV } = load();
  assert.deepEqual(plain(parseCSV('a,b\r\n1,2\r\n')), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(plain(parseCSV('a,b\n"l1\nl2",2')), [['a', 'b'], ['l1\nl2', '2']]);
});

test('parseCSV: detects semicolon and tab delimiters', () => {
  const { parseCSV } = load();
  assert.deepEqual(plain(parseCSV('a;b\n1;2')), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(plain(parseCSV('a\tb\n1\t2')), [['a', 'b'], ['1', '2']]);
});

test('parseCSV: strips a byte-order mark from the first header', () => {
  const { parseCSV } = load();
  assert.equal(parseCSV('\uFEFFDate,Amount\n2026-01-01,5')[0][0], 'Date');
});

/* ---------- parseAmt ---------- */

test('parseAmt: currency symbols, commas, parentheses, minus and DR', () => {
  const { parseAmt } = load();
  const cases = [
    ['$1,234.50', 1234.5],
    ['(45.20)', -45.2],
    ['-9.99', -9.99],
    ['12.00 DR', -12],
    ['  7 ', 7],
  ];
  for (const [input, expected] of cases) assert.equal(parseAmt(input), expected, input);
});

test('parseAmt: blank or non-numeric values return null', () => {
  const { parseAmt } = load();
  for (const bad of ['', 'abc', null, undefined]) assert.equal(parseAmt(bad), null);
});

/* ---------- parseDate ---------- */

test('parseDate: ISO formats, with or without a time', () => {
  const { parseDate } = load();
  const want = { y: 2026, m: 11, d: 5 };
  for (const s of ['2026-11-05', '2026/11/05', '2026-11-05 14:32:10']) {
    assert.deepEqual(plain(parseDate(s)), want, s);
  }
});

test('parseDate: MM/DD/YYYY by default, DD/MM/YYYY when detected', () => {
  const ctx = load();
  assert.deepEqual(plain(ctx.parseDate('11/05/2026')), { y: 2026, m: 11, d: 5 });
  ctx.imp.dmy = true;
  assert.deepEqual(plain(ctx.parseDate('11/05/2026')), { y: 2026, m: 5, d: 11 });
  assert.deepEqual(plain(ctx.parseDate('13/11/2026')), { y: 2026, m: 11, d: 13 });
});

test('parseDate: two-digit years and invalid input', () => {
  const { parseDate } = load();
  assert.equal(parseDate('11/05/26').y, 2026);
  for (const bad of ['2026-13-01', '31/12/2026', 'not a date', '']) {
    assert.equal(parseDate(bad), null, bad);
  }
});

/* ---------- norm (merchant normalization) ---------- */

test('norm: strips store numbers, locations, domains and noise words', () => {
  const { norm } = load();
  const cases = [
    ['POS PURCHASE SAFEWAY #1234 VANCOUVER BC', 'Safeway'],
    ['NETFLIX.COM 866-579-7172', 'Netflix'],
    ['SPOTIFY P3A12B', 'Spotify'],
    ['DOORDASH*TACO SHOP', 'Doordash'],
    ['ROGERS MOBILE 12345', 'Rogers Mobile'],
    ['12345', 'Unknown'],
    ['', 'Unknown'],
  ];
  for (const [raw, expected] of cases) assert.equal(norm(raw), expected, raw);
});

/* ---------- end-to-end pipeline ---------- */

test('pipeline: sample statement is cleaned as documented', () => {
  const ctx = load();
  ctx.impLoad(ctx.sampleCSV());
  assert.deepEqual(plain(ctx.imp.s), { read: 59, bad: 1, dup: 1, merchants: 16 });
  assert.equal(ctx.imp.tx.length, 57);
  assert.equal(months(ctx).length, 3);
});

test('pipeline: duplicate removal can be switched off', () => {
  const ctx = load();
  ctx.impLoad(ctx.sampleCSV());
  ctx.imp.map.dup = false;
  ctx.impProcess();
  assert.equal(ctx.imp.s.dup, 0);
  assert.equal(ctx.imp.tx.length, 58); // 59 rows minus the 1 unreadable row
});

test('pipeline: sample merchants get the expected categories', () => {
  const ctx = load();
  ctx.impLoad(ctx.sampleCSV());
  const auto = plain(ctx.imp.auto);
  assert.equal(auto['Etransfer Rent'], 'Rent & fees');
  assert.equal(auto['Visa Payment'], 'Credit card');
  assert.equal(auto['Netflix'], 'Subscriptions');
  assert.equal(auto['Safeway'], 'Food');
  assert.equal(auto['Bc Hydro'], 'Utilities');
  assert.equal(auto['Shell Gas'], 'Transport');
  assert.equal(auto['Amazon'], 'Other'); // no keyword match: left for the user to review
});

test('pipeline: money coming in is treated as income, not an expense', () => {
  const ctx = load();
  ctx.impLoad(ctx.sampleCSV());
  assert.ok(ctx.imp.mer['Payroll Deposit'].net < 0);
  assert.ok(!('Payroll Deposit' in ctx.imp.auto));
});

test('pipeline: categories already used in the budget are reused', () => {
  const ctx = load();
  ctx.data.months[0].expenses.push({ name: 'Amazon', cat: 'Entertainment' });
  ctx.impLoad(ctx.sampleCSV());
  assert.equal(ctx.imp.auto['Amazon'], 'Entertainment');
});

test('pipeline: statements that show spending as positive numbers', () => {
  const ctx = load();
  ctx.impLoad('Date,Description,Amount\n2026-01-05,COFFEE SHOP,4.50\n2026-01-06,PAYROLL DEPOSIT,-2000.00');
  assert.equal(ctx.imp.map.neg, false);
  assert.equal(ctx.imp.mer['Coffee Shop'].net, 4.5);
  assert.equal(ctx.imp.mer['Payroll Deposit'].net, -2000);
});

test('pipeline: separate debit and credit columns', () => {
  const ctx = load();
  ctx.impLoad('Date,Description,Debit,Credit\n2026-01-05,Rent,1000,\n2026-01-06,Salary,,2500');
  assert.equal(ctx.imp.map.c, 3);
  assert.equal(ctx.imp.mer['Rent'].net, 1000);
  assert.equal(ctx.imp.mer['Salary'].net, -2500);
});

test('pipeline: day-first dates are detected from the data', () => {
  const ctx = load();
  ctx.impLoad('Date,Description,Amount\n13/01/2026,A SHOP,-5\n02/01/2026,B SHOP,-6');
  assert.equal(ctx.imp.dmy, true);
  assert.deepEqual(months(ctx), ['2026-01']);
});

test('pipeline: an empty file does not throw and loads nothing', () => {
  const ctx = load();
  ctx.impLoad('');
  assert.equal(ctx.imp.s, null);
});
