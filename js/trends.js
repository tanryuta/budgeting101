/*
 * Spending trends for Budgeting 101: what each category's spending does month to month, where it
 * goes in the next 12 months if that trend carries on, and how well this kind of projection has
 * done on your own past months. Pure functions, like js/finance.js: numbers in, numbers out.
 *
 * Used by the web page (js/app.js), the iPhone app (copied by mobile/scripts/sync-logic.mjs) and
 * the API (server/src/adviser-logic.ts), so all three give the same answer. tests/trends.test.js
 * runs this file on its own in a sandbox. The method and its limits: docs/trends-and-advice.md.
 *
 * Amounts are dollars as plain numbers. Months are 'YYYY-MM' strings.
 */
/* trend-logic:start (pure functions, tested in tests/trends.test.js) */
var TREND_MIN = 3; // a line needs at least 3 months; with 2 it fits any pair exactly
var TREND_WINDOW = 12; // only the most recent months count, so an old habit doesn't steer the line

// Student's t quantiles by degrees of freedom (index = df, 1 to 10), for small samples.
// T95: 95th percentile, the two-sided 90% cut-off for calling a slope "clear".
// T90: 90th percentile, for an 80% prediction range (10% below, 10% above).
// Beyond 10 degrees of freedom the normal value is close enough.
var T95 = [null, 6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812];
var T90 = [null, 3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383, 1.372];
function tQuant(table, df, normal) {
  return df < table.length ? table[df] : normal;
}
function tr2(n) {
  return Math.round(n * 100) / 100;
}
// Whole cents, so monthly totals are added without binary round-off (see toCents in js/finance.js;
// this file keeps its own copy because the iPhone app loads it on its own).
function trCents(n) {
  return Math.round((+n || 0) * 100);
}

// Each category's spending, total spending and income per month, oldest first. Months after
// `lastYm` are left out, so nothing is ever fitted on the future, and only the last `win` months
// are kept. A category missing from a month counted as $0 that month.
function monthlyByCategory(months, catFn, lastYm, win) {
  var list = months
    .filter(function (m) {
      return m.ym && (!lastYm || m.ym <= lastYm);
    })
    .slice()
    .sort(function (a, b) {
      return a.ym < b.ym ? -1 : 1;
    })
    .slice(-(win || TREND_WINDOW));
  var cats = {},
    totals = {},
    out = { yms: [], income: [], spend: [], cats: cats, order: [] };
  // Totals are kept in whole cents while adding up, and turned into dollars at the end.
  list.forEach(function (m, i) {
    var inc = 0,
      exp = 0;
    out.yms.push(m.ym);
    m.income.forEach(function (x) {
      inc += trCents(x.amt);
    });
    m.expenses.forEach(function (x) {
      var c = catFn(x),
        v = trCents(x.amt);
      if (!cats[c]) {
        cats[c] = [];
        totals[c] = 0;
      }
      while (cats[c].length < i) cats[c].push(0);
      cats[c][i] = (cats[c][i] || 0) + v;
      totals[c] += v;
      exp += v;
    });
    out.income.push(inc / 100);
    out.spend.push(exp / 100);
  });
  Object.keys(cats).forEach(function (c) {
    while (cats[c].length < list.length) cats[c].push(0);
    cats[c] = cats[c].map(function (v) {
      return v / 100;
    });
  });
  out.order = Object.keys(cats).sort(function (a, b) {
    return totals[b] - totals[a] || (a < b ? -1 : 1);
  });
  return out;
}

// Ordinary least squares line through y[0..n-1] against month number 0..n-1.
//   slope    - dollars a month the line rises (negative: falls)
//   sd       - spread of the months around the line (residual standard deviation, n - 2 df)
//   se       - standard error of the slope; t = slope / se
//   clear    - the slope is clear of zero at the 90% level (|t| above the t cut-off), so the
//              rise or fall is unlikely to be month-to-month noise alone
//   at(x)    - the line's value at month x (x = n is the month after the last one)
//   half(x)  - half-width of an 80% prediction range for a single month at x: it allows for the
//              months' spread and for how unsure the line itself is, and widens further out
function fitLine(y) {
  var n = y.length;
  if (n < TREND_MIN) return null;
  var xbar = (n - 1) / 2,
    ybar = 0,
    sxx = 0,
    sxy = 0,
    i;
  for (i = 0; i < n; i++) ybar += y[i];
  ybar /= n;
  for (i = 0; i < n; i++) {
    sxx += (i - xbar) * (i - xbar);
    sxy += (i - xbar) * (y[i] - ybar);
  }
  var slope = sxy / sxx,
    icpt = ybar - slope * xbar,
    sse = 0;
  for (i = 0; i < n; i++) {
    var e = y[i] - (icpt + slope * i);
    sse += e * e;
  }
  var df = n - 2,
    sd = Math.sqrt(sse / df),
    se = sd / Math.sqrt(sxx),
    t = se > 1e-9 ? slope / se : Math.abs(slope) > 1e-9 ? Infinity : 0,
    t90 = tQuant(T90, df, 1.2816);
  return {
    n: n,
    slope: slope,
    intercept: icpt,
    mean: ybar,
    sd: sd,
    se: se,
    t: t,
    clear: Math.abs(t) >= tQuant(T95, df, 1.645),
    at: function (x) {
      return icpt + slope * x;
    },
    half: function (x) {
      return t90 * sd * Math.sqrt(1 + 1 / n + ((x - xbar) * (x - xbar)) / sxx);
    }
  };
}

// The next h months if the line carries on, never below $0, with an 80% range per month.
// Returns null with fewer than TREND_MIN months.
function trendForecast(y, h) {
  var f = fitLine(y);
  if (!f) return null;
  var pts = [];
  for (var k = 1; k <= h; k++) {
    var x = y.length - 1 + k,
      v = Math.max(0, f.at(x)),
      w = f.half(x);
    pts.push({ k: k, value: tr2(v), lo: tr2(Math.max(0, v - w)), hi: tr2(v + w) });
  }
  return { fit: f, points: pts };
}

// How well three ways of predicting a month have done on your own history, h months ahead.
// At each past month t with at least TREND_MIN months before it, each method sees only those
// months and predicts month t - 1 + h:
//   same   - the last month repeats (what the 12-month forecast assumes)
//   mean   - the average of the months so far
//   trend  - the line through the months so far, carried on (never below $0)
// mae is the average size of a miss in dollars. best is the method with the smallest mae, or
// null when no month could be tested.
function trendBacktest(y, h, yms) {
  h = h || 1;
  var rows = [],
    abs = { same: 0, mean: 0, trend: 0 };
  for (var t = TREND_MIN; t + h - 1 < y.length; t++) {
    var past = y.slice(Math.max(0, t - TREND_WINDOW), t),
      f = fitLine(past),
      mean = 0;
    past.forEach(function (v) {
      mean += v;
    });
    mean /= past.length;
    var actual = y[t + h - 1],
      p = { same: past[past.length - 1], mean: mean, trend: Math.max(0, f.at(past.length - 1 + h)) };
    rows.push({
      ym: yms ? yms[t + h - 1] : null,
      actual: actual,
      same: tr2(p.same),
      mean: tr2(p.mean),
      trend: tr2(p.trend)
    });
    abs.same += Math.abs(actual - p.same);
    abs.mean += Math.abs(actual - p.mean);
    abs.trend += Math.abs(actual - p.trend);
  }
  var n = rows.length;
  if (!n) return { h: h, n: 0, rows: rows, mae: null, best: null };
  var mae = { same: tr2(abs.same / n), mean: tr2(abs.mean / n), trend: tr2(abs.trend / n) },
    best = ['trend', 'same', 'mean'].reduce(function (a, b) {
      return mae[b] < mae[a] ? b : a;
    });
  return { h: h, n: n, rows: rows, mae: mae, best: best };
}

// The whole analysis for the months up to `o.lastYm` (the picked month):
//   o.budget  - monthly budget by category (optional)
//   o.now     - the picked month's spending by category, which the 12-month forecast repeats;
//               defaults to the last month of the history
//   o.h       - months ahead (12)
// For each category: average, this month, the trend (dollars a month and as a share of the
// average), whether it is clear, the month-h value if it carries on with its 80% range, how much
// more (or less) that is over the h months than the forecast's "this month repeats", and, with a
// budget, how many months went over and the first projected month over budget.
function spendingTrends(months, catFn, o) {
  o = o || {};
  var h = o.h || 12,
    d = monthlyByCategory(months, catFn, o.lastYm, o.win),
    n = d.yms.length,
    now = o.now || {},
    budget = o.budget || {},
    hasNow = !!o.now;
  var res = {
    yms: d.yms,
    n: n,
    enough: n >= TREND_MIN,
    h: h,
    cats: [],
    spend: null,
    income: null,
    projected: null
  };
  if (!res.enough) return res;
  var proj = [];
  for (var k = 0; k < h; k++) proj.push(0);
  d.order.forEach(function (c) {
    var y = d.cats[c],
      tf = trendForecast(y, h),
      f = tf.fit,
      cur = hasNow ? +now[c] || 0 : y[n - 1],
      extra = 0,
      b = budget[c] > 0 ? +budget[c] : null,
      over = 0,
      cross = null;
    tf.points.forEach(function (p, i) {
      proj[i] += p.value;
      extra += p.value - cur;
      if (b !== null && cross === null && p.value > b) cross = p.k;
    });
    if (b !== null)
      y.forEach(function (v) {
        if (v > b) over++;
      });
    var avg = f.mean;
    res.cats.push({
      cat: c,
      avg: tr2(avg),
      now: tr2(cur),
      slope: tr2(f.slope),
      slopePct: avg > 0 ? f.slope / avg : null,
      t: isFinite(f.t) ? Math.round(f.t * 100) / 100 : f.t > 0 ? 99 : -99,
      clear: f.clear,
      direction: !f.clear ? 'steady' : f.slope > 0 ? 'rising' : 'falling',
      last: tf.points[h - 1],
      extra: tr2(extra),
      budget: b,
      overMonths: b === null ? null : over,
      crossesIn: b === null ? null : cur > b ? 0 : cross
    });
  });
  // Total spending: the sum of the category lines (the same as one line through the total, since
  // least squares is linear in y, except where a category stops at $0). Its range comes from the
  // total's own spread, because categories that move together don't cancel out.
  var tot = fitLine(d.spend);
  res.projected = proj.map(function (v, i) {
    var w = tot.half(n + i);
    return { k: i + 1, value: tr2(v), lo: tr2(Math.max(0, v - w)), hi: tr2(v + w) };
  });
  res.spend = {
    avg: tr2(tot.mean),
    now: hasNow ? tr2(sumValues(now)) : d.spend[n - 1],
    slope: tr2(tot.slope),
    clear: tot.clear,
    backtest: trendBacktest(d.spend, 1, d.yms),
    backtest3: trendBacktest(d.spend, 3, d.yms)
  };
  var inc = fitLine(d.income);
  res.income = { avg: tr2(inc.mean), slope: tr2(inc.slope), clear: inc.clear };
  return res;
}
function sumValues(o) {
  var s = 0;
  Object.keys(o).forEach(function (k) {
    s += +o[k] || 0;
  });
  return s;
}

// Balance for each of the next months if spending follows its trend, with income as the 12-month
// forecast has it (the picked month's income grown by `gi`% a year) and trips taken out in their
// month. Only spending is projected from its trend: income lines are rarely a habit you can change,
// and keeping them as the forecast has them shows the effect of spending alone.
function trendBalance(start, income, gi, projected, trips) {
  var b = +start || 0;
  return projected.map(function (p, i) {
    b += income * Math.pow(1 + (+gi || 0) / 100, (i + 1) / 12) - p.value - (trips ? trips[i] || 0 : 0);
    return tr2(b);
  });
}
/* trend-logic:end */
