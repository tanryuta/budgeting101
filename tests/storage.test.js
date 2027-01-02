'use strict';
/*
 * Tests for saving to local storage (js/storage.js, between the storage-logic markers): failed writes
 * are reported, and one tab can't silently overwrite what another tab saved. Decision 3 in
 * docs/decisions.md. The storage here is a fake with the same methods as window.localStorage.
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
  vm.runInContext(between(html, ...MARKERS.storage, appFile), ctx);
  return ctx;
};

// An in-memory local storage with a quota in UTF-16 code units, like a browser's.
function fakeStorage(quotaChars = Infinity) {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      let used = 0;
      for (const [kk, vv] of m) if (kk !== k) used += kk.length + vv.length;
      if (used + k.length + String(v).length > quotaChars) {
        const e = new Error('The quota has been exceeded.');
        e.name = 'QuotaExceededError';
        e.code = 22;
        throw e;
      }
      m.set(k, String(v));
    }
  };
}

test('a normal save writes the data and remembers what it wrote', () => {
  const { saveState } = load();
  const s = fakeStorage();
  const r1 = saveState(s, 'budgetWheel', { months: [1] }, null);
  assert.equal(r1.ok, true);
  assert.equal(r1.wrote, true);
  assert.equal(s.getItem('budgetWheel'), '{"months":[1]}');
  assert.equal(r1.seen, '{"months":[1]}');
  const r2 = saveState(s, 'budgetWheel', { months: [1, 2] }, r1.seen);
  assert.equal(r2.ok, true);
  assert.equal(s.getItem('budgetWheel'), '{"months":[1,2]}');
});

test('two tabs: the second one to save is stopped instead of erasing the first one’s change', () => {
  const { saveState } = load();
  const s = fakeStorage();
  saveState(s, 'budgetWheel', { months: ['original'] }, null);
  // Both tabs open the page now and remember the text they loaded.
  const tabA = s.getItem('budgetWheel'),
    tabB = s.getItem('budgetWheel');
  const a = saveState(s, 'budgetWheel', { months: ['original', 'added in A'] }, tabA);
  assert.equal(a.ok, true);
  const b = saveState(s, 'budgetWheel', { months: ['original', 'edited in B'] }, tabB);
  assert.equal(b.ok, false);
  assert.equal(b.reason, 'conflict');
  assert.equal(JSON.parse(s.getItem('budgetWheel')).months[1], 'added in A', 'A’s change survives');
});

test('a tab that rewrites the same data, as the page does when it opens, is not a conflict', () => {
  const { saveState } = load();
  const s = fakeStorage();
  saveState(s, 'budgetWheel', { months: ['x'] }, null);
  const tabA = s.getItem('budgetWheel');
  // Tab B opens and saves the same data straight away.
  const b = saveState(s, 'budgetWheel', { months: ['x'] }, s.getItem('budgetWheel'));
  assert.equal(b.ok, true);
  assert.equal(b.wrote, false, 'nothing needed writing');
  // Tab A's next change still goes through.
  assert.equal(saveState(s, 'budgetWheel', { months: ['x', 'y'] }, tabA).ok, true);
});

test('“keep this tab’s version” and a restore overwrite on purpose', () => {
  const { saveState } = load();
  const s = fakeStorage();
  saveState(s, 'budgetWheel', { v: 'other tab' }, null);
  const r = saveState(s, 'budgetWheel', { v: 'this tab' }, 'something older', true);
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(s.getItem('budgetWheel')).v, 'this tab');
});

test('a full quota is reported, and what was saved before stays intact', () => {
  const { saveState, saveProblem } = load();
  const s = fakeStorage(200);
  const ok = saveState(s, 'budgetWheel', { note: 'small' }, null);
  assert.equal(ok.ok, true);
  const big = saveState(s, 'budgetWheel', { note: 'x'.repeat(500) }, ok.seen);
  assert.equal(big.ok, false);
  assert.equal(big.reason, 'full');
  assert.equal(JSON.parse(s.getItem('budgetWheel')).note, 'small');
  assert.match(
    saveProblem(big),
    /not saved: this browser’s storage for the page is full \(the budget needs about 1 KB\)/
  );
});

test('storage that refuses to be read counts as blocked, not as a conflict', () => {
  const { saveState } = load();
  const blocked = {
    getItem() {
      const e = new Error('denied');
      e.name = 'SecurityError';
      throw e;
    },
    setItem() {
      throw new Error('should not be called');
    }
  };
  assert.equal(saveState(blocked, 'budgetWheel', {}, null).reason, 'blocked');
  assert.equal(saveState(null, 'budgetWheel', {}, null).reason, 'blocked');
});

test('storageError names the quota error the way each browser throws it', () => {
  const { storageError } = load();
  assert.equal(storageError({ name: 'QuotaExceededError', code: 22 }), 'full');
  assert.equal(storageError({ name: 'NS_ERROR_DOM_QUOTA_REACHED', code: 1014 }), 'full');
  assert.equal(storageError({ name: 'Error', code: 22 }), 'full');
  assert.equal(storageError({ name: 'SecurityError', code: 18 }), 'blocked');
  assert.equal(storageError(new TypeError('x')), 'unknown');
});

test('the page shows the warning and wires every save through saveState', () => {
  assert.match(html, /id="saveWarn" role="alert" hidden/);
  assert.doesNotMatch(
    between(html, '// 1. Saved data', '// 2. Budget wheel'),
    /catch \(e\) \{\}\s*\}\s*function money/
  );
  const app = between(html, '// 1. Saved data', '// 15. Export to SQL');
  assert.equal((app.match(/localStorage\.setItem/g) || []).length, 0, 'no direct writes left');
});
