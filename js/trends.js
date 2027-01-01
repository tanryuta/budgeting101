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

// ---- Shrunk trend lines, tuned on your own months ------------------------------------------
// A least-squares line through a few noisy months chases the noise: on the example budget it
// missed next month's spending by more than "same as last month" did. So the projection doesn't
// use the raw line. It chooses, from the candidates below, the one that has predicted YOUR past
// months best, the way a model's settings are chosen by validation rather than by fit. The
// candidates run from "no trend" to "the full least-squares trend":
//   'last'    - the last month repeats (what the 12-month forecast assumes)
//   Infinity  - a flat line at the average of the months
//   256 .. 4  - ridge regression: the slope is shrunk towards 0 by lam, slope = Sxy / (Sxx + lam)
//   0         - the ordinary least-squares line (no shrinking)
// Decision 2 in docs/decisions.md has the reasoning and eval/trend-study.js the evidence.
var TREND_CANDIDATES = ['last', Infinity, 256, 64, 16, 4, 0];
var TREND_TUNE_H = [1, 3]; // months ahead that the tuning scores, the same two the tab reports
var TREND_PER_CATEGORY = 12; // months of history from which each category chooses for itself

// A line through y with its slope shrunk by ridge penalty lam (lam = 0 is least squares, Infinity
// is flat at the mean). x is centred, so the intercept is the mean and is never shrunk: only the
// slope is penalised. shrink = Sxx / (Sxx + lam) is the share of the least-squares slope kept, and
// it grows as months are added (Sxx grows as n^3), so more history lets more of a trend through.
//   half(x) - half-width of an 80% range for one month at x. The slope's variance under ridge is
//             sd^2 * Sxx / (Sxx + lam)^2, so a shrunk line widens more slowly. The shrinking also
//             biases the line, which this range doesn't include; eval/trend-study.js measures how
//             often the range really holds.
function ridgeLine(y, lam) {
  var n = y.length,
    xbar = (n - 1) / 2,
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
  var shrink = lam === Infinity || sxx === 0 ? 0 : sxx / (sxx + lam),
    slope = shrink ? sxy / (sxx + lam) : 0,
    sse = 0;
  for (i = 0; i < n; i++) {
    var e = y[i] - (ybar + slope * (i - xbar));
    sse += e * e;
  }
  // Degrees of freedom left after fitting: the mean uses 1, the slope uses `shrink` of 1.
  var df = Math.max(1, n - 1 - shrink),
    sd = Math.sqrt(sse / df),
    t90 = tQuant(T90, Math.round(df), 1.2816);
  return {
    n: n,
    slope: slope,
    shrink: shrink,
    sd: sd,
    at: function (x) {
      return ybar + slope * (x - xbar);
    },
    half: function (x) {
      var d = x - xbar,
        v = 1 + 1 / n + (sxx ? (d * d * sxx) / ((sxx + lam) * (sxx + lam)) : 0);
      return t90 * sd * Math.sqrt(lam === Infinity ? 1 + 1 / n : v);
    }
  };
}

// "The last month repeats", as a line. Its range is a random walk's: each month ahead adds one more
// month-to-month change, so the half-width grows with the square root of the months ahead, sized
// from the typical change between consecutive months.
function lastLine(y) {
  var n = y.length,
    last = y[n - 1],
    ss = 0;
  for (var i = 1; i < n; i++) ss += (y[i] - y[i - 1]) * (y[i] - y[i - 1]);
  var df = Math.max(1, n - 1),
    sd = n > 1 ? Math.sqrt(ss / df) : 0,
    t90 = tQuant(T90, df, 1.2816);
  return {
    n: n,
    slope: 0,
    shrink: 0,
    sd: sd,
    at: function () {
      return last;
    },
    half: function (x) {
      return t90 * sd * Math.sqrt(Math.max(1, x - (n - 1)));
    }
  };
}
function candidateLine(y, cand) {
  return cand === 'last' ? lastLine(y) : ridgeLine(y, cand);
}

// Every candidate's miss on every month it could have predicted, for a set of series (one per
// category), without ever looking ahead: from each past month t with at least TREND_MIN months
// before it, each candidate sees only the (up to TREND_WINDOW) months before t and predicts the
// month h ahead. Misses are summed over the series, in dollars, so each entry is
// { target, h, err: [miss for each candidate] }. Cost: (series x months x horizons) entries, each
// needing one O(TREND_WINDOW) fit per candidate, so O(C * n * 7 * 12); with 12 months and 15
// categories that is about 15,000 small fits, well under a millisecond. Building the table once
// means choosing at any cut-off (pickCandidate) is a single pass over it, with no refitting.
function trendErrors(seriesList, n, hs) {
  hs = hs || TREND_TUNE_H;
  var rows = [];
  hs.forEach(function (h) {
    for (var t = TREND_MIN; t + h - 1 < n; t++) {
      var err = TREND_CANDIDATES.map(function () {
        return 0;
      });
      seriesList.forEach(function (y) {
        var past = y.slice(Math.max(0, t - TREND_WINDOW), t),
          actual = y[t + h - 1];
        TREND_CANDIDATES.forEach(function (c, g) {
          err[g] += Math.abs(actual - Math.max(0, candidateLine(past, c).at(past.length - 1 + h)));
        });
      });
      rows.push({ target: t + h - 1, h: h, err: err });
    }
  });
  return rows;
}

// Which candidate to use, judged only on the months before `before`, that is, on what was known
// when month `before` began. With nothing to score yet it returns 'last', which is what the
// forecast already assumes, so no trend is claimed without evidence.
//
// It doesn't simply take the smallest average miss. With a handful of scored months the smallest
// is partly luck, and luck favours the candidates that bend most to the data. So it uses the
// "one standard error" rule: find the smallest average miss, allow one standard error of that
// average on top, and take the most cautious candidate within that allowance, in the order
// TREND_CAUTIOUS_FIRST. eval/trend-study.js compares this with taking the plain smallest.
var TREND_CAUTIOUS_FIRST = [Infinity, 256, 64, 'last', 16, 4, 0];
function pickCandidate(rows, before) {
  var G = TREND_CANDIDATES.length,
    used = rows.filter(function (r) {
      return r.target < before;
    }),
    k = used.length;
  if (!k) return { cand: 'last', index: 0, scored: 0, mae: null };
  var mean = [],
    g;
  for (g = 0; g < G; g++) {
    mean.push(
      used.reduce(function (a, r) {
        return a + r.err[g];
      }, 0) / k
    );
  }
  var best = 0;
  for (g = 1; g < G; g++) if (mean[g] < mean[best]) best = g;
  var ss = used.reduce(function (a, r) {
      return a + (r.err[best] - mean[best]) * (r.err[best] - mean[best]);
    }, 0),
    allow = mean[best] + Math.sqrt(ss / Math.max(1, k - 1)) / Math.sqrt(k) + 1e-9,
    pick = best;
  for (var i = 0; i < TREND_CAUTIOUS_FIRST.length; i++) {
    var gi = TREND_CANDIDATES.indexOf(TREND_CAUTIOUS_FIRST[i]);
    if (mean[gi] <= allow) {
      pick = gi;
      break;
    }
  }
  return { cand: TREND_CANDIDATES[pick], index: pick, best: best, scored: k, mae: mean.map(tr2) };
}

// A short name for a candidate, for the page and the adviser's figures.
function candidateName(cand, n) {
  if (cand === 'last') return 'same as last month';
  if (cand === Infinity) return 'flat at the average';
  if (cand === 0) return 'full trend line';
  var sxx = (n * (n * n - 1)) / 12; // sum of (x - xbar)^2 for x = 0..n-1
  return 'trend line, ' + Math.round((sxx / (sxx + cand)) * 100) + '% of its slope kept';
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

// How well these ways of predicting a month have done on your own history, h months ahead.
// At each past month t with at least TREND_MIN months before it, each method sees only those
// months and predicts month t - 1 + h:
//   same   - the last month repeats (what the 12-month forecast assumes)
//   mean   - the average of the months so far
//   trend  - the least-squares line through the months so far, carried on (never below $0)
//   tuned  - (when `tune` is given) the candidate that pickCandidate would have chosen at month t,
//            from misses on months before t only, applied to each category and added up. Because
//            the choice itself is made without the month it is scored on, this is an honest
//            out-of-sample score for the whole "choose, then predict" procedure; scoring the
//            chosen candidate on the same months it was chosen on would flatter it.
// mae is the average size of a miss in dollars. best is the method with the smallest mae, or
// null when no month could be tested.
function trendBacktest(y, h, yms, tune) {
  h = h || 1;
  var methods = tune ? ['tuned', 'trend', 'same', 'mean'] : ['trend', 'same', 'mean'],
    rows = [],
    abs = { same: 0, mean: 0, trend: 0, tuned: 0 };
  for (var t = TREND_MIN; t + h - 1 < y.length; t++) {
    var past = y.slice(Math.max(0, t - TREND_WINDOW), t),
      f = fitLine(past),
      mean = 0;
    past.forEach(function (v) {
      mean += v;
    });
    mean /= past.length;
    var actual = y[t + h - 1],
      p = { same: past[past.length - 1], mean: mean, trend: Math.max(0, f.at(past.length - 1 + h)) },
      row = {
        ym: yms ? yms[t + h - 1] : null,
        actual: actual,
        same: tr2(p.same),
        mean: tr2(p.mean),
        trend: tr2(p.trend)
      };
    if (tune) {
      var pick = pickCandidate(tune.rows, t);
      p.tuned = 0;
      tune.series.forEach(function (cy) {
        var cp = cy.slice(Math.max(0, t - TREND_WINDOW), t);
        p.tuned += Math.max(0, candidateLine(cp, pick.cand).at(cp.length - 1 + h));
      });
      row.tuned = tr2(p.tuned);
      row.tunedWith = candidateName(pick.cand, past.length);
      abs.tuned += Math.abs(actual - p.tuned);
    }
    rows.push(row);
    abs.same += Math.abs(actual - p.same);
    abs.mean += Math.abs(actual - p.mean);
    abs.trend += Math.abs(actual - p.trend);
  }
  var n = rows.length;
  if (!n) return { h: h, n: 0, rows: rows, mae: null, best: null };
  var mae = {};
  methods.forEach(function (k) {
    mae[k] = tr2(abs[k] / n);
  });
  var best = methods.reduce(function (a, b) {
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
  // Choose how much of each trend to believe from how well each candidate predicted these months,
  // pooled over every category. Below 12 months this one choice is used for all of them, because a
  // single category has too few months to choose reliably on its own.
  var tune = {
      series: d.order.map(function (c) {
        return d.cats[c];
      })
    },
    choice;
  tune.rows = trendErrors(tune.series, n);
  choice = pickCandidate(tune.rows, n);
  // With a full window of months, each category has enough history to choose for itself, which
  // lets one category that really is creeping keep its trend while the rest stay flat. With fewer,
  // its own choice is mostly luck, and the pooled one does better (eval/trend-study.js).
  var perCat = n >= TREND_PER_CATEGORY;
  res.model = {
    cand: choice.cand === Infinity ? 'flat' : choice.cand,
    name: perCat ? 'a separate choice for each category' : candidateName(choice.cand, n),
    perCategory: perCat,
    shrink: choice.cand === 'last' ? 0 : ridgeLine(d.spend, choice.cand).shrink,
    scored: choice.scored,
    candidates: TREND_CANDIDATES.map(function (c, g) {
      return { name: candidateName(c, n), mae: choice.mae ? choice.mae[g] : null };
    })
  };
  var proj = [];
  for (var k = 0; k < h; k++) proj.push(0);
  d.order.forEach(function (c) {
    var y = d.cats[c],
      own = perCat ? pickCandidate(trendErrors([y], n), n).cand : choice.cand,
      line = candidateLine(y, own),
      tf = { points: [] },
      f = fitLine(y),
      cur = hasNow ? +now[c] || 0 : y[n - 1],
      extra = 0,
      b = budget[c] > 0 ? +budget[c] : null,
      over = 0,
      cross = null;
    // The projection follows the chosen candidate; the slope, t and "rising" label below still come
    // from the least-squares line, because they answer a different question (is there a trend at
    // all?) that a significance test is built for.
    for (var j = 1; j <= h; j++) {
      var x = n - 1 + j,
        v = Math.max(0, line.at(x)),
        w = line.half(x);
      tf.points.push({ k: j, value: tr2(v), lo: tr2(Math.max(0, v - w)), hi: tr2(v + w) });
    }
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
      slopeUsed: tr2(line.slope),
      model: candidateName(own, n),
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
  // ridge regression, like least squares, is linear in y, except where a category stops at $0). Its
  // range comes from the total's own spread, because categories that move together don't cancel out.
  var tot = fitLine(d.spend),
    totLine = candidateLine(d.spend, choice.cand);
  res.projected = proj.map(function (v, i) {
    var w = totLine.half(n + i);
    return { k: i + 1, value: tr2(v), lo: tr2(Math.max(0, v - w)), hi: tr2(v + w) };
  });
  res.spend = {
    avg: tr2(tot.mean),
    now: hasNow ? tr2(sumValues(now)) : d.spend[n - 1],
    slope: tr2(tot.slope),
    clear: tot.clear,
    backtest: trendBacktest(d.spend, 1, d.yms, tune),
    backtest3: trendBacktest(d.spend, 3, d.yms, tune)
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
