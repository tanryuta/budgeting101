'use strict';
/*
 * Runs the whole page (index.html and every js/ file, as the browser would) in jsdom, a simulated
 * browser, with a local storage shared between "tabs", and checks the behaviour from
 * docs/decisions.md end to end: the wheel for a zero-based month, two tabs saving, a full quota,
 * the trend section, and backup check codes. It needs jsdom, which the app and its tests don't, so
 * it isn't part of `node --test`:
 *   npm install --no-save jsdom     (in any folder; then run with NODE_PATH pointing at it)
 *   node eval/page-smoke.js .       # the folder holding index.html
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs'),
  path = require('path');
const root = process.argv[2] || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<link[^>]+fonts.googleapis[^>]*>/, '');
const shared = new Map();
function storage(quota = Infinity) {
  return {
    getItem: (k) => (shared.has(k) ? shared.get(k) : null),
    setItem(k, v) {
      let u = 0;
      for (const [a, b] of shared) if (a !== k) u += a.length + b.length;
      if (u + k.length + String(v).length > quota) {
        const e = new Error('q');
        e.name = 'QuotaExceededError';
        e.code = 22;
        throw e;
      }
      shared.set(k, String(v));
    },
    removeItem: (k) => shared.delete(k),
    clear: () => shared.clear(),
    key: (i) => [...shared.keys()][i],
    get length() {
      return shared.size;
    }
  };
}
function openTab(quota) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(e.message));
  vc.on('error', (e) => errors.push(String(e)));
  const dom = new JSDOM(html, {
    url: 'https://example.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: vc
  });
  const w = dom.window;
  Object.defineProperty(w, 'localStorage', { value: storage(quota), configurable: true });
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, addListener() {} }));
  w.HTMLCanvasElement.prototype.getContext = () => null;
  w.scrollTo = () => {};
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    try {
      w.eval(fs.readFileSync(path.join(root, m[1]), 'utf8'));
    } catch (e) {
      errors.push(m[1] + ': ' + e.message);
    }
  }
  return { w, d: w.document, errors };
}
const ok = (c, m) => {
  console.log((c ? 'PASS ' : 'FAIL ') + m);
  if (!c) process.exitCode = 1;
};

// 1. The page loads without errors and draws the forecast's trend text.
const A = openTab();
ok(A.errors.length === 0, 'page loads without script errors ' + A.errors.slice(0, 3).join(' | '));
const trStatus = A.d.getElementById('trStatus').textContent;
ok(/Projected with/.test(trStatus), 'trend summary names the projection: ' + trStatus.slice(0, 160));
ok(
  /This page’s projection/.test(A.d.getElementById('trBacktest').innerHTML),
  'backtest table has the projection column'
);

// 2. A zero-based month: the wheel says "Left over $0", not "Over by $0".
function addExpense(tab, name, amt) {
  const f = tab.d.getElementById('expForm');
  f.elements.name.value = name;
  f.elements.amt.value = String(amt);
  f.dispatchEvent(new tab.w.Event('submit', { bubbles: true, cancelable: true }));
}
shared.clear();
shared.set(
  'budgetWheel',
  JSON.stringify({
    active: 1,
    months: [
      {
        id: 1,
        ym: '2026-05',
        name: 'May 2026',
        income: [{ id: 2, name: 'Pay', amt: 2450.6 }],
        expenses: [
          { id: 3, name: 'Rent', amt: 1500 },
          { id: 4, name: 'Phone', amt: 10.1 },
          { id: 5, name: 'Groceries', amt: 540.2 },
          { id: 6, name: 'To savings', amt: 400.3 }
        ]
      }
    ]
  })
);
const Z = openTab();
const wheel = Z.d.getElementById('wheel').textContent;
ok(
  /Left over/.test(wheel) && !/Over by/.test(wheel),
  'zero-based month shows "Left over": ' + wheel.replace(/\s+/g, ' ').trim()
);
ok(!/\$-0/.test(Z.d.body.textContent), 'no "$-0" anywhere on the page');

// 3. Two tabs: A adds an expense, then B (opened before A's change) adds one. B must not erase A's.
shared.clear();
const T1 = openTab(),
  T2 = openTab();
addExpense(T1, 'Added in tab A', 11);
ok(
  JSON.parse(shared.get('budgetWheel')).months.some((m) => m.expenses.some((x) => x.name === 'Added in tab A')),
  'tab A saved its change'
);
ok(T1.d.getElementById('saveWarn').hidden, 'tab A shows no warning');
addExpense(T2, 'Added in tab B', 22);
const saved = JSON.parse(shared.get('budgetWheel'));
ok(
  saved.months.some((m) => m.expenses.some((x) => x.name === 'Added in tab A')),
  'tab A’s change survived tab B’s save'
);
const warn = T2.d.getElementById('saveWarn');
ok(
  !warn.hidden && /another tab/.test(warn.textContent),
  'tab B shows the conflict warning: ' + warn.textContent.slice(0, 90)
);
ok(!!warn.querySelector('button[data-save="keep"]'), 'tab B offers "Keep this tab’s version"');
warn.querySelector('button[data-save="keep"]').click();
ok(
  JSON.parse(shared.get('budgetWheel')).months.some((m) => m.expenses.some((x) => x.name === 'Added in tab B')),
  'keeping tab B’s version saves it'
);
ok(warn.hidden, 'the warning goes away after keeping this tab’s version');

// 4. The storage event from another tab shows the warning before this tab even saves.
const T3 = openTab();
const ev = new T3.w.StorageEvent('storage', { key: 'budgetWheel', newValue: '{"months":[]}' });
T3.w.dispatchEvent(ev);
ok(!T3.d.getElementById('saveWarn').hidden, 'a storage event from another tab shows the warning');

// 5. A full quota: the warning says the change was not saved.
shared.clear();
const Q = openTab(50);
addExpense(Q, 'Too big to save', 5);
const qw = Q.d.getElementById('saveWarn');
ok(!qw.hidden && /not saved/.test(qw.textContent), 'full storage shows: ' + qw.textContent.slice(0, 80));

// 6. Backups: the text carries a check code; an edited one is flagged before restoring.
shared.clear();
const B = openTab();
const det = B.d.getElementById('backup');
det.open = true;
det.dispatchEvent(new B.w.Event('toggle'));
const text = B.d.getElementById('backupText').value;
ok(/^\{"check":"[0-9a-f]{8}",/.test(text), 'backup starts with its check code');
B.d.getElementById('backupText').value = text.replace('"amt":1500', '"amt":1600');
B.d.getElementById('backupRestore').click();
ok(
  /does not match/.test(B.d.getElementById('backupMsg').textContent),
  'edited backup is flagged: ' + B.d.getElementById('backupMsg').textContent.slice(0, 100)
);
B.d.getElementById('backupText').value = text;
B.d.getElementById('backupText').dispatchEvent(new B.w.Event('input'));
B.d.getElementById('backupRestore').click();
ok(/matches/.test(B.d.getElementById('backupMsg').textContent), 'unchanged backup matches');
const all = [A, Z, T1, T2, T3, Q, B].flatMap((t) => t.errors);
ok(all.length === 0, 'no script errors in any tab ' + all.slice(0, 3).join(' | '));
