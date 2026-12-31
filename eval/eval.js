'use strict';
// Measures an app version's import pipeline on the labelled test set.
// Usage: node eval.js <app.html> [rulesFrom.html] [--json]
// rulesFrom lets you swap in another version's categories/rules (ablation).
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const args = process.argv.slice(2),
  json = args.includes('--json'),
  files = args.filter((a) => !a.startsWith('--'));
const { readApp, between, MARKERS } = require('../tests/app-source');
const app = readApp(files[0]),
  rulesApp = files[1] ? readApp(files[1]) : app;
const dir = path.join(__dirname, '..', 'testdata');
function load() {
  let pipe = between(app, ...MARKERS.pipeline, files[0]);
  pipe = pipe.replace(
    "imp.tx.push({ym:d.y+'-'+('0'+d.m).slice(-2),nm:nm,sp:sp})",
    "imp.tx.push({ym:d.y+'-'+('0'+d.m).slice(-2),nm:nm,sp:sp,raw:raw})"
  ); // v1 lacks raw on tx
  const code = [
    'var data={months:[{expenses:[]}]};',
    "var document={getElementById:function(){return {innerHTML:'',textContent:''};}};",
    'function esc(s){return String(s);}',
    'function impRender(){}',
    'var imp={rows:[],hdr:[],tx:[],mer:{},auto:{},cat:{},map:null,s:null,dmy:false};',
    between(rulesApp, ...MARKERS.rules, files[1] || files[0]),
    "var guessWhy=typeof guessWhy==='function'?guessWhy:function(n){return [guess(n),'rule'];};",
    pipe,
    "var isInc=typeof isInc==='function'?isInc:function(o){return o.net<0;};"
  ].join('\n');
  const ctx = vm.createContext({});
  vm.runInContext(code, ctx);
  return ctx;
}
function csvRows(t) {
  const out = [];
  let r = [],
    f = '',
    q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      r.push(f);
      f = '';
    } else if (c === '\n') {
      r.push(f);
      out.push(r);
      r = [];
      f = '';
    } else f += c;
  }
  if (f || r.length) {
    r.push(f);
    out.push(r);
  }
  return out;
}
const lab = csvRows(fs.readFileSync(path.join(dir, 'labels.csv'), 'utf8'))
  .slice(1)
  .filter((r) => r.length > 6)
  .map(([file, raw, merchant, category, split, kind, n]) => ({ file, raw, merchant, category, split, kind, n: +n }));
const truth = JSON.parse(fs.readFileSync(path.join(dir, 'truth.json'), 'utf8'));
const CAT = [
  'Rent & fees',
  'Credit card',
  'Food',
  'Entertainment',
  'Transport',
  'Subscriptions',
  'Utilities',
  'Health',
  'Other'
];
const conf = {},
  perFile = {},
  res = { all: [0, 0], dev: [0, 0], holdout: [0, 0], imported: [0, 0] },
  errs = {};
let incomeOk = 0,
  incomeN = 0,
  xferOk = 0,
  xferN = 0;
for (const file of Object.keys(truth)) {
  const ctx = load();
  ctx.impLoad(fs.readFileSync(path.join(dir, file), 'utf8'));
  const imp = ctx.imp,
    kept = {};
  const spend = {};
  for (const t of imp.tx) {
    (kept[t.raw] = kept[t.raw] || []).push(t);
    if (!ctx.isInc(imp.mer[t.nm])) spend[t.ym] = (spend[t.ym] || 0) + t.sp;
  }
  const F = (perFile[file] = {
    truth: truth[file].transactions,
    kept: imp.tx.length,
    dupRemoved: imp.s ? imp.s.dup : 0,
    dupTruth: truth[file].duplicates,
    skipped: imp.s ? imp.s.bad : 0,
    acc: [0, 0],
    unlabelledKept: 0,
    spend: {}
  });
  const seenRaw = new Set();
  for (const l of lab.filter((x) => x.file === file)) {
    seenRaw.add(l.raw);
    const k = kept[l.raw] || [];
    const used = Math.min(k.length, l.n),
      missing = l.n - used;
    if (l.kind === 'income') {
      incomeN += l.n;
      incomeOk += k.slice(0, used).filter((t) => ctx.isInc(imp.mer[t.nm])).length;
      continue;
    }
    if (l.kind === 'card-payment') {
      xferN += l.n;
      xferOk += l.n - used;
      continue;
    }
    const preds = k
      .slice(0, used)
      .map((t) => (ctx.isInc(imp.mer[t.nm]) ? 'Income' : imp.auto[t.nm] || 'Other'))
      .concat(Array(missing).fill('Not imported'));
    for (const p of preds) {
      const ok = p === l.category;
      (conf[l.category] = conf[l.category] || {})[p] = (conf[l.category][p] || 0) + 1;
      for (const b of ['all', l.split]) {
        res[b][0] += ok;
        res[b][1]++;
      }
      F.acc[0] += ok;
      F.acc[1]++;
      if (p !== 'Not imported') {
        res.imported[0] += ok;
        res.imported[1]++;
      }
      if (!ok) {
        const e = (errs[l.split + ' | ' + l.merchant + ' | ' + l.category + ' -> ' + p] = errs[
          l.split + ' | ' + l.merchant + ' | ' + l.category + ' -> ' + p
        ] || { n: 0, ex: l.raw });
        e.n++;
      }
    }
  }
  F.unlabelledKept = imp.tx.filter((t) => !seenRaw.has(t.raw)).length;
  for (const [m, v] of Object.entries(truth[file].net_spending_by_month))
    F.spend[m] = [Math.round((spend[m] || 0) * 100) / 100, v];
}
const pct = ([a, b]) => (b ? Math.round((a / b) * 1000) / 10 : null);
const perCat = {};
for (const c of CAT) {
  const row = conf[c] || {},
    tp = row[c] || 0,
    sup = Object.values(row).reduce((a, b) => a + b, 0);
  const pp = Object.values(conf).reduce((s, r) => s + (r[c] || 0), 0);
  const P = pp ? tp / pp : 0,
    Rr = sup ? tp / sup : 0;
  perCat[c] = {
    support: sup,
    precision: Math.round(P * 1000) / 10,
    recall: Math.round(Rr * 1000) / 10,
    f1: P + Rr ? Math.round(((2 * P * Rr) / (P + Rr)) * 1000) / 10 : 0
  };
}
const spendTot = Object.values(perFile).reduce(
  (s, f) => {
    for (const [a, b] of Object.values(f.spend)) {
      s[0] += Math.min(a, b) > 0 && Math.abs(a - b) < 0.011 ? b : 0;
      s[1] += b;
    }
    return s;
  },
  [0, 0]
);
const out = {
  accuracy: {
    overall: pct(res.all),
    dev: pct(res.dev),
    holdout: pct(res.holdout),
    ofImportedRows: pct(res.imported),
    n: res.all[1],
    nHoldout: res.holdout[1]
  },
  income: [incomeOk, incomeN],
  transfersExcluded: [xferOk, xferN],
  monthsWithExactSpending: spendTot,
  perFile,
  perCat,
  confusion: conf,
  errors: Object.entries(errs).sort((a, b) => b[1].n - a[1].n)
};
if (json) console.log(JSON.stringify(out, null, 1));
else {
  console.log(
    'accuracy',
    out.accuracy,
    'income',
    out.income,
    'transfers excluded',
    out.transfersExcluded,
    'spend months exact $',
    spendTot.map(Math.round)
  );
  for (const [f, F] of Object.entries(perFile))
    console.log(
      f.padEnd(28),
      'truth',
      F.truth,
      'kept',
      F.kept,
      'dup',
      F.dupRemoved + '/' + F.dupTruth,
      'skipped',
      F.skipped,
      'acc',
      pct(F.acc),
      'unlabelled kept',
      F.unlabelledKept,
      JSON.stringify(F.spend)
    );
  for (const [c, v] of Object.entries(perCat)) console.log(c.padEnd(14), JSON.stringify(v));
  console.log('errors (DEV only shown in full):');
  for (const [k, v] of out.errors) if (k.startsWith('dev')) console.log(' ', v.n, k, '|', v.ex);
  console.log(
    ' holdout error rows:',
    out.errors.filter(([k]) => k.startsWith('holdout')).reduce((s, [, v]) => s + v.n, 0)
  );
}
