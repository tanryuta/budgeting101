'use strict';
/*
 * Does the tuned, shrunk trend (js/trends.js: TREND_CANDIDATES, pickCandidate) predict spending
 * better than the plain least-squares line it replaced, and than the two simple baselines?
 *
 * One example budget can't answer that: six months is three or four test points. So this study
 * simulates households whose true behaviour is known, in five situations a budget really meets,
 * and scores every method on months that none of them saw. Everything is seeded, so the numbers
 * in docs/decisions.md (decision 2) come back exactly:
 *   node eval/trend-study.js            # 500 households per situation (about 20 seconds)
 *   node eval/trend-study.js --n 100    # quicker
 *
 * Methods, each predicting total monthly spending 1, 3 and 12 months past the last known month:
 *   same   - the last month repeats (the 12-month forecast's assumption)
 *   mean   - the average of the known months
 *   ols    - the sum of each category's least-squares line (what the app used before)
 *   tuned  - spendingTrends() as shipped: the candidate chosen on the household's own months
 */
const path = require('node:path');
const vm = require('node:vm');
const { readApp, between, MARKERS } = require('../tests/app-source');

const appFile = process.env.APP_FILE || path.join(__dirname, '..', 'index.html');
const html = readApp(appFile);
const ctx = vm.createContext({});
vm.runInContext(between(html, ...MARKERS.finance, appFile), ctx);
vm.runInContext(between(html, ...MARKERS.trends, appFile), ctx);
const { spendingTrends, fitLine } = ctx;

const argN = process.argv.indexOf('--n');
let N = argN > 0 ? +process.argv[argN + 1] : 500;

function rng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  let u = 0;
  while (!u) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
const cents = (v) => Math.round(Math.max(0, v) * 100) / 100;

// Five categories with typical levels; rent is fixed, the rest vary month to month.
const CATS = [
  ['Rent & fees', 1500, 0],
  ['Food', 600, 0.12],
  ['Transport', 250, 0.15],
  ['Shopping', 200, 0.35],
  ['Entertainment', 150, 0.25]
];
const SITUATIONS = {
  steady: 'Steady habits, normal month-to-month swing',
  creep: 'One spending category creeping up 3% of its level a month',
  drift: 'Levels wandering (each month starts from the last, a random walk)',
  'rent rise': 'Rent up 12% partway through the known months',
  'one-offs': 'Steady, plus a 15% chance each month of a $300 to $1,500 one-off purchase'
};

// One household: `total` months of spending by category.
function household(r, sit, known, total) {
  const creeper = 1 + Math.floor(r() * 4),
    rise = Math.floor(known / 2);
  return CATS.map(([cat, base, swing], c) => {
    let level = base * (0.7 + 0.6 * r());
    const y = [];
    for (let t = 0; t < total; t++) {
      if (sit === 'drift' && c > 0) level = Math.max(0, level + gauss(r) * base * 0.08);
      if (sit === 'rent rise' && c === 0 && t === rise) level *= 1.12;
      let v = level * (1 + swing * gauss(r));
      if (sit === 'creep' && c === creeper) v += base * 0.03 * t;
      if (sit === 'one-offs' && c === 3 && r() < 0.15) v += 300 + 1200 * r();
      y.push(cents(v));
    }
    return { cat, y };
  });
}
function asMonths(h, upTo) {
  return Array.from({ length: upTo }, (_, t) => ({
    ym: `${2020 + Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`,
    income: [{ amt: 5000 }],
    expenses: h.map((s) => ({ amt: s.y[t], cat: s.cat })).filter((x) => x.amt > 0)
  }));
}

const H = [1, 3, 12];
function study(known, n) {
  if (n) N = n;
  const out = {};
  Object.keys(SITUATIONS).forEach((sit, si) => {
    const r = rng(330 + 17 * si + known),
      err = {},
      inside = { ols: 0, tuned: 0 },
      held = {},
      picks = {};
    let width = 0,
      score = 0,
      olsScore = 0;
    for (let k = 0; k < N; k++) {
      const h = household(r, sit, known, known + 12),
        months = asMonths(h, known),
        actual = (m) => h.reduce((s, c) => s + c.y[m], 0),
        t = spendingTrends(months, (x) => x.cat, { h: 12 }),
        totals = months.map((_, m) => actual(m)),
        mean = totals.reduce((a, b) => a + b, 0) / known;
      // Which candidate was used: one pooled choice, or with a full window one per category.
      (t.model.perCategory ? t.cats.map((c) => c.model) : [t.model.name]).forEach((name) => {
        const key = name.replace(/, \d+% of its slope kept/, ', shrunk');
        picks[key] = (picks[key] || 0) + 1;
      });
      // The old projection: every category's least-squares line, never below $0, added up; and its
      // range from the total's own least-squares line, as the app had it.
      const lines = h.map((c) => fitLine(c.y.slice(0, known))),
        totFit = fitLine(totals);
      H.forEach((a) => {
        const x = known - 1 + a,
          truth = actual(known - 1 + a),
          ols = lines.reduce((s, f) => s + Math.max(0, f.at(x)), 0),
          p = t.projected[a - 1],
          guess = { same: totals[known - 1], mean, ols, tuned: p.value };
        Object.keys(guess).forEach((m) => {
          const key = m + '@' + a;
          err[key] = (err[key] || 0) + Math.abs(truth - guess[m]);
        });
        if (truth >= p.lo && truth <= p.hi) held[a] = (held[a] || 0) + 1;
        if (a === 12) {
          width += p.hi - p.lo;
          // Interval score (Gneiting and Raftery, 2007) for a central 80% range: its width, plus 10 times
          // (2 / 0.2) how far the truth fell outside it. Lower is better, and unlike coverage alone it
          // can't be gamed by widening the range.
          score += p.hi - p.lo + 10 * Math.max(0, p.lo - truth) + 10 * Math.max(0, truth - p.hi);
        }
        if (a === 12) {
          const w = totFit.half(x);
          const lo = Math.max(0, ols - w),
            hi = ols + w;
          if (truth >= lo && truth <= hi) inside.ols++;
          olsScore += hi - lo + 10 * Math.max(0, lo - truth) + 10 * Math.max(0, truth - hi);
          if (truth >= p.lo && truth <= p.hi) inside.tuned++;
        }
      });
    }
    const mae = {};
    Object.keys(err).forEach((key) => (mae[key] = Math.round(err[key] / N)));
    out[sit] = {
      mae,
      coverage12: { ols: Math.round((inside.ols / N) * 100), tuned: Math.round((inside.tuned / N) * 100) },
      // How often the tuned projection's 80% range held, 1, 3 and 12 months out, and its average
      // width 12 months out: a range can always be made to hold by making it wider.
      held: H.map((a) => Math.round(((held[a] || 0) / N) * 100)),
      width12: Math.round(width / N),
      score12: Math.round(score / N),
      olsScore12: Math.round(olsScore / N),
      picks
    };
  });
  return out;
}

function show(known, res) {
  console.log(`\n${known} known months, ${N} households per situation. Typical miss of total spending ($/month):`);
  console.log('                ' + H.map((a) => `${a} month${a > 1 ? 's' : ''} ahead`.padEnd(26)).join(''));
  console.log('  situation     ' + H.map(() => ' same  mean   ols tuned    ').join(''));
  Object.entries(res).forEach(([sit, o]) => {
    const cell = (a) => ['same', 'mean', 'ols', 'tuned'].map((m) => String(o.mae[m + '@' + a]).padStart(5)).join(' ');
    console.log('  ' + sit.padEnd(12) + H.map((a) => cell(a) + '    ').join(''));
  });
  console.log('  The 80% range: how often it held, and its interval score 12 months out (lower is better):');
  console.log(
    '  situation     held 12 mo: ols tuned   tuned held 1 / 3 / 12 mo   score 12 mo: ols tuned   tuned width'
  );
  Object.entries(res).forEach(([sit, o]) => {
    console.log(
      '  ' +
        sit.padEnd(12) +
        `${o.coverage12.ols}%`.padStart(16) +
        `${o.coverage12.tuned}%`.padStart(6) +
        o.held
          .map((x) => x + '%')
          .join(' / ')
          .padStart(27) +
        String(o.olsScore12).padStart(19) +
        String(o.score12).padStart(6) +
        ('$' + o.width12).padStart(14)
    );
  });
  console.log('  Chosen candidate (share of households; with 12 months, share of categories):');
  Object.entries(res).forEach(([sit, o]) => {
    const tot = Object.values(o.picks).reduce((a, b) => a + b, 0);
    console.log(
      '    ' +
        sit.padEnd(12) +
        Object.entries(o.picks)
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `${k} ${Math.round((v / tot) * 100)}%`)
          .join(', ')
    );
  });
}

if (require.main === module) {
  Object.entries(SITUATIONS).forEach(([k, v]) => console.log(`${k.padEnd(10)} ${v}`));
  [6, 12].forEach((known) => show(known, study(known)));
}
module.exports = { study, SITUATIONS };
