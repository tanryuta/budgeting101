'use strict';
/*
 * Tests for the section tabs (js/tabs.js) and their markup in index.html.
 * The tabs script runs against a small stand-in for the page built from the real markup,
 * so these tests need no browser.
 *   node --test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'js', 'tabs.js'), 'utf8');

// Attributes of every opening tag that has the given role.
function tagsWithRole(role) {
  return [...html.matchAll(/<(button|div|section)\b([^>]*)>/g)]
    .map((m) => Object.fromEntries([...m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? ''])))
    .filter((a) => a.role === role);
}

// Run tabs.js on a stand-in page. Returns the tabs, panels and what was saved.
function run({ hash = '', saved = null } = {}) {
  const doc = { activeElement: null };
  const el = (attrs) => ({
    attrs: { ...attrs },
    id: attrs.id,
    hidden: 'hidden' in attrs,
    tabIndex: attrs.tabindex === undefined ? 0 : +attrs.tabindex,
    getAttribute(n) {
      return this.attrs[n] ?? null;
    },
    setAttribute(n, v) {
      this.attrs[n] = String(v);
    },
    focus() {
      doc.activeElement = this;
    },
    closest() {
      return this.attrs.role === 'tab' ? this : null;
    }
  });
  const tabs = tagsWithRole('tab').map(el);
  const panels = tagsWithRole('tabpanel').map(el);
  const byId = Object.fromEntries([...tabs, ...panels].map((e) => [e.id, e]));
  const on = {};
  byId.views = { querySelectorAll: () => tabs, addEventListener: (t, f) => (on[t] = f) };
  doc.getElementById = (id) => byId[id] || null;
  const store = { budgetView: saved };
  vm.runInNewContext(script, {
    document: doc,
    window: { addEventListener: (t, f) => (on['window:' + t] = f) },
    location: { hash },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v) }
  });
  const open = () => panels.filter((p) => !p.hidden).map((p) => p.id);
  const selected = () => tabs.filter((t) => t.attrs['aria-selected'] === 'true').map((t) => t.id);
  const key = (k) => {
    let stopped = false;
    on.keydown({ key: k, preventDefault: () => (stopped = true) });
    return stopped;
  };
  return { tabs, doc, on, store, open, selected, key };
}

test('markup: four tabs, each wired to its own panel and back', () => {
  const tabs = tagsWithRole('tab'),
    panels = tagsWithRole('tabpanel');
  assert.deepEqual(
    tabs.map((t) => t.id),
    ['tab-budget', 'tab-flow', 'tab-trips', 'tab-forecast']
  );
  assert.equal(panels.length, tabs.length);
  for (const t of tabs) {
    const p = panels.find((x) => x.id === t['aria-controls']);
    assert.ok(p, 'no panel for ' + t.id);
    assert.equal(p['aria-labelledby'], t.id);
  }
  // Before the script runs, the page already shows only Budget, so nothing flashes on load.
  assert.deepEqual(
    tabs.filter((t) => t['aria-selected'] === 'true').map((t) => t.id),
    ['tab-budget']
  );
  assert.deepEqual(
    panels.filter((p) => !('hidden' in p)).map((p) => p.id),
    ['budget']
  );
  assert.ok(tabs.filter((t) => t.id !== 'tab-budget').every((t) => t.tabindex === '-1'));
});

test('opens Budget by default with one tab in the Tab order', () => {
  const r = run();
  assert.deepEqual(r.open(), ['budget']);
  assert.deepEqual(r.selected(), ['tab-budget']);
  assert.deepEqual(
    r.tabs.map((t) => t.tabIndex),
    [0, -1, -1, -1]
  );
});

test('arrow keys, Home and End move focus and open the tab, wrapping at the ends', () => {
  const r = run();
  r.tabs[0].focus();
  assert.equal(r.key('ArrowRight'), true);
  assert.deepEqual(r.open(), ['flow']);
  assert.equal(r.doc.activeElement.id, 'tab-flow');
  r.key('End');
  assert.deepEqual(r.open(), ['forecast']);
  r.key('ArrowRight'); // wraps to the first tab
  assert.deepEqual(r.open(), ['budget']);
  r.key('ArrowLeft'); // wraps to the last tab
  assert.equal(r.doc.activeElement.id, 'tab-forecast');
  r.key('Home');
  assert.deepEqual(r.selected(), ['tab-budget']);
  assert.equal(r.key('a'), false, 'other keys are left alone');
});

test('clicking a tab opens it and remembers it', () => {
  const r = run();
  r.on.click({ target: r.tabs[2] });
  assert.deepEqual(r.open(), ['trips']);
  assert.equal(r.store.budgetView, 'tab-trips');
});

test('a #name link opens that tab, then the last tab used, and bad saved values are ignored', () => {
  assert.deepEqual(run({ hash: '#forecast', saved: 'tab-flow' }).open(), ['forecast']);
  assert.deepEqual(run({ saved: 'tab-flow' }).open(), ['flow']);
  assert.deepEqual(run({ saved: 'monthSel' }).open(), ['budget']);
});
