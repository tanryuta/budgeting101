/*
 * Pure finance maths for Budgeting 101: no page, no storage, just numbers in and numbers out.
 * Loaded before js/app.js, which calls these functions by name. tests/finance.test.js runs this
 * file on its own in a sandbox, so every function here must only use its arguments.
 *
 * Amounts are dollars as plain numbers, rounded to cents with r2() at each output. Sums of amounts
 * are added up in whole cents (toCents, sumAmts), because adding dollar amounts as binary floating
 * point leaves round-off that can flip a comparison such as "spending > income". See
 * docs/decisions.md, decision 1.
 * Months are 'YYYY-MM' strings and days are 'YYYY-MM-DD' strings.
 */
/* finance-logic:start (pure functions, tested in tests/finance.test.js) */
var FIXED_DEFAULT = ['Rent & fees', 'Utilities', 'Subscriptions', 'Credit card'];
function isFixed(cat, over) {
  return over && Object.prototype.hasOwnProperty.call(over, cat) ? !!over[cat] : FIXED_DEFAULT.indexOf(cat) >= 0;
}
function r2(n) {
  return Math.round(n * 100) / 100;
}
// Whole cents for a dollar amount. An amount typed or imported with two decimals is stored as the
// nearest binary double (1700.2 is really 1700.2000000000000455), so multiplying by 100 lands
// within a tiny distance of a whole number and rounding recovers the exact cent count. Integers
// add exactly up to 2^53 cents (about $90 trillion), so sums in cents carry no round-off at all.
function toCents(n) {
  return Math.round((+n || 0) * 100);
}
// Exact total of a list of items' `amt`, as dollars. Each item is turned into cents before it is
// added, so the total is the double nearest the true decimal sum, the same double you get by
// typing that total. Two totals that are equal to the cent therefore compare as equal.
function sumAmts(list) {
  var c = 0;
  for (var i = 0; i < list.length; i++) c += toCents(list[i].amt);
  return c / 100;
}
// Cash-flow statement for every month in order: inflows, outflows split fixed/variable, net, and a running balance from the opening balance.
function cashFlow(months, open, catFn, over) {
  // Everything is kept in whole cents and turned back into dollars only for output.
  var bal = toCents(open);
  return months
    .slice()
    .sort(function (a, b) {
      return (a.ym || '') < (b.ym || '') ? -1 : 1;
    })
    .map(function (m) {
      var inc = 0,
        out = 0,
        fix = 0,
        byC = {},
        byCat = {};
      m.income.forEach(function (x) {
        inc += toCents(x.amt);
      });
      m.expenses.forEach(function (x) {
        var c = catFn(x),
          v = toCents(x.amt);
        out += v;
        byC[c] = (byC[c] || 0) + v;
        if (isFixed(c, over)) fix += v;
      });
      Object.keys(byC).forEach(function (c) {
        byCat[c] = byC[c] / 100;
      });
      var net = inc - out,
        o = {
          ym: m.ym,
          name: m.name,
          id: m.id,
          open: bal / 100,
          inflow: inc / 100,
          outflow: out / 100,
          fixed: fix / 100,
          variable: (out - fix) / 100,
          net: net / 100,
          byCat: byCat,
          rate: inc > 0 ? net / inc : null,
          fixedShare: inc > 0 ? fix / inc : null
        };
      bal += net;
      o.close = bal / 100;
      return o;
    });
}
// Months an emergency fund lasts if income stopped: on all current spending, and on fixed costs only.
function runway(fund, row) {
  fund = +fund || 0;
  return {
    all: row && row.outflow > 0 ? fund / row.outflow : null,
    fixed: row && row.fixed > 0 ? fund / row.fixed : null
  };
}
// Budget vs actual by category. Variance = actual - budget (positive means over budget).
function budgetVsActual(byCat, budget, cats) {
  var keys = cats.filter(function (c) {
    return byCat[c] || (budget && budget[c] > 0);
  });
  return keys.map(function (c) {
    var a = r2(byCat[c] || 0),
      b = budget && budget[c] > 0 ? +budget[c] : null,
      v = b === null ? null : r2(a - b);
    return {
      cat: c,
      actual: a,
      budget: b,
      variance: v,
      pct: b ? v / b : null,
      status: b === null ? 'none' : Math.abs(v) < 0.005 ? 'on' : v > 0 ? 'over' : 'under'
    };
  });
}
// Flow diagram data: income sources on the left, spending categories on the right, plus one balancing node so both sides total the same.
function flowNodes(incomeItems, byCat) {
  var L = incomeItems
      .filter(function (x) {
        return x.amt > 0;
      })
      .map(function (x) {
        return { name: x.name, v: r2(x.amt) };
      }),
    R = Object.keys(byCat)
      .filter(function (c) {
        return byCat[c] > 0;
      })
      .sort(function (a, b) {
        return byCat[b] - byCat[a];
      })
      .map(function (c) {
        return { name: c, v: r2(byCat[c]) };
      }),
    li = L.reduce(function (s, x) {
      return s + x.v;
    }, 0),
    ro = R.reduce(function (s, x) {
      return s + x.v;
    }, 0),
    d = r2(li - ro);
  if (d > 0) R.push({ name: 'Saved', v: d, bal: 1 });
  else if (d < 0) L.push({ name: 'From savings', v: -d, bal: 1 });
  return { left: L, right: R, total: r2(Math.max(li, ro)) };
}
function dayNum(s) {
  var m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : null;
}
function monthsUntil(fromDay, toDay) {
  if (fromDay === null || toDay === null) return null;
  var a = new Date(fromDay * 864e5),
    b = new Date(toDay * 864e5);
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
}
var TRIP_LINES = [
  ['flights', 'Flights'],
  ['housing', 'Housing'],
  ['food', 'Food'],
  ['fun', 'Entertainment'],
  ['shop', 'Shopping']
];
// Planned vs actual for a trip, and how much to set aside each month until departure compared with the month's net cash flow.
function tripCalc(t, today, monthlyNet) {
  var P = 0,
    A = 0,
    rows = TRIP_LINES.map(function (k) {
      var l = (t.lines && t.lines[k[0]]) || {},
        p = +l.p || 0,
        a = +l.a || 0;
      P += p;
      A += a;
      return { key: k[0], label: k[1], plan: p, actual: a, variance: r2(a - p) };
    });
  var d0 = dayNum(t.depart),
    d1 = dayNum(t.ret),
    days = d0 !== null && d1 !== null && d1 >= d0 ? d1 - d0 + 1 : null,
    td = dayNum(today),
    left = Math.max(0, r2(P - (+t.saved || 0))),
    mo = monthsUntil(td, d0),
    per = mo === null ? null : mo <= 0 ? left : r2(left / mo);
  return {
    rows: rows,
    plan: r2(P),
    actual: r2(A),
    variance: r2(A - P),
    days: days,
    perDay: days ? r2(P / days) : null,
    perPerson: t.people > 1 ? r2(P / t.people) : null,
    toSave: left,
    monthsLeft: mo,
    perMonth: per,
    daysOut: td !== null && d0 !== null ? d0 - td : null,
    share: per !== null && monthlyNet > 0 ? per / monthlyNet : null,
    fits: per === null ? null : monthlyNet > 0 && per <= monthlyNet
  };
}
// One-off trip outflows for the forecast: the larger of planned and actual cost, in the departure month.
function tripOutflows(trips, yms) {
  var o = yms.map(function () {
    return 0;
  });
  (trips || []).forEach(function (t) {
    var ym = String(t.depart || '').slice(0, 7),
      i = yms.indexOf(ym);
    if (i < 0) return;
    var c = tripCalc(t, null, 0);
    o[i] += Math.max(c.plan, c.actual);
  });
  return o;
}
function haversineMi(a, b) {
  var R = 3958.8,
    f = Math.PI / 180,
    dl = (b[1] - a[1]) * f,
    dp = (b[0] - a[0]) * f,
    x =
      Math.sin(dp / 2) * Math.sin(dp / 2) +
      Math.cos(a[0] * f) * Math.cos(b[0] * f) * Math.sin(dl / 2) * Math.sin(dl / 2);
  return 2 * R * Math.asin(Math.sqrt(x));
}
// Fare vs distance model fitted on the route data: ln(fare) = a + b*ln(miles), weighted by passengers, using each route's average over all quarters.
function fitFareModel(F) {
  var sw = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    sxy = 0,
    pts = [];
  Object.keys(F.routes).forEach(function (k) {
    var r = F.routes[k],
      f = 0,
      p = 0;
    Object.keys(r.q).forEach(function (q) {
      f += r.q[q][0] * r.q[q][1];
      p += r.q[q][1];
    });
    if (!p || !(r.d > 0)) return;
    var x = Math.log(r.d),
      y = Math.log(f / p);
    pts.push([x, y, p]);
    sw += p;
    sx += p * x;
    sy += p * y;
    sxx += p * x * x;
    sxy += p * x * y;
  });
  if (pts.length < 3) return null;
  var b = (sw * sxy - sx * sy) / (sw * sxx - sx * sx),
    a = (sy - b * sx) / sw,
    se = 0;
  pts.forEach(function (t) {
    var e = t[1] - (a + b * t[0]);
    se += t[2] * e * e;
  });
  return { a: a, b: b, sd: Math.sqrt(se / sw), n: pts.length };
}
function qOf(day) {
  var d = new Date(day * 864e5);
  return Math.floor(d.getUTCMonth() / 3) + 1;
}
// Typical one-way fare for an airport pair: the route's own quarterly averages when the data has the route, otherwise a distance estimate.
function fareRef(F, AP, a, b, depart, model) {
  a = String(a || '')
    .toUpperCase()
    .trim();
  b = String(b || '')
    .toUpperCase()
    .trim();
  if (!F || a.length !== 3 || b.length !== 3 || a === b) return { kind: 'none' };
  var r = F.routes[[a, b].sort().join('-')],
    dq = dayNum(depart) !== null ? qOf(dayNum(depart)) : null;
  if (r) {
    var qs = Object.keys(r.q).sort(),
      f = 0,
      p = 0,
      sf = 0,
      sp = 0,
      mn = Infinity,
      mx = 0;
    qs.forEach(function (q) {
      var v = r.q[q];
      f += v[0] * v[1];
      p += v[1];
      if (v[0] < mn) mn = v[0];
      if (v[0] > mx) mx = v[0];
      if (dq && +q.slice(-1) === dq) {
        sf += v[0] * v[1];
        sp += v[1];
      }
    });
    var last = r.q[qs[qs.length - 1]];
    return {
      kind: 'route',
      miles: r.d,
      avg: r2(sp ? sf / sp : f / p),
      overall: r2(f / p),
      season: sp ? dq : null,
      low: last[2] || null,
      min: mn,
      max: mx,
      series: qs.map(function (q) {
        return [q, r.q[q][0]];
      }),
      n: qs.length
    };
  }
  var A = AP && AP.airports[a],
    B = AP && AP.airports[b];
  if (!A || !B || !model) return { kind: 'none', missing: !A ? a : !B ? b : null };
  var mi = haversineMi([A[3], A[4]], [B[3], B[4]]),
    est = Math.exp(model.a + model.b * Math.log(Math.max(mi, 100)));
  return {
    kind: 'estimate',
    miles: Math.round(mi),
    avg: r2(est),
    lo: r2(est * Math.exp(-model.sd)),
    hi: r2(est * Math.exp(model.sd)),
    intl: A[2] !== B[2],
    country: A[2]
  };
}
// Buy-now-or-wait guidance. Compares the quote with the typical fare, then with the booking window in which average prices have
// tended to be lowest (Google Flights, 2024: about 21-52 days out for domestic trips, 50+ days for international). Guidance, not a forecast.
function fareVerdict(quote, roundTrip, ref, daysOut, intl) {
  if (!(quote > 0) || !ref || ref.kind === 'none') return null;
  var k = roundTrip ? 2 : 1,
    typ = ref.avg * k,
    ratio = quote / typ,
    w = intl ? [50, 365] : [21, 52],
    when = daysOut === null ? 'unknown' : daysOut < w[0] ? 'late' : daysOut > w[1] ? 'early' : 'window',
    lvl = ratio <= 0.85 || (ref.low && quote <= ref.low * k) ? 'good' : ratio <= 1.1 ? 'fair' : 'high',
    txt;
  var T = {
    good: {
      early:
        'This is below the usual fare for this route. Buying now is reasonable; waiting rarely beats a below-typical price by much.',
      window:
        'This is below the usual fare and you are in the window when prices are often lowest. Buying now looks sensible.',
      late: 'This is below the usual fare even though departure is close. Buying now looks sensible.'
    },
    fair: {
      early:
        'This is about the usual fare, and you are earlier than the window when prices are often lowest. You can watch it for a while.',
      window:
        'This is about the usual fare and you are in the window when prices are often lowest. Buying soon is reasonable.',
      late: 'This is about the usual fare, and prices usually rise as departure gets close. Waiting is a gamble.'
    },
    high: {
      early: 'This is above the usual fare and you still have time. Watching it makes sense.',
      window:
        'This is above the usual fare. Prices often bottom out around now, so compare other dates or airlines before buying.',
      late: 'This is above the usual fare, but departure is close and prices usually climb from here. Waiting may not help.'
    }
  };
  txt = T[lvl][when === 'unknown' ? 'window' : when];
  if (ref.kind === 'estimate')
    txt = txt.replace(/the usual fare( for this route)?/, 'the typical fare for U.S. routes of this length');
  return {
    level: lvl,
    timing: when,
    ratio: ratio,
    typical: r2(typ),
    target: r2(typ * 0.9),
    text: txt,
    window: w,
    confidence: ref.kind === 'route' ? (ref.n >= 4 ? 'medium' : 'low') : 'low'
  };
}
// A user's own price checks for one trip: newest, lowest and change since the first check.
function priceLog(q) {
  if (!q || !q.length) return null;
  var s = q.slice().sort(function (a, b) {
      return a.d < b.d ? -1 : 1;
    }),
    lo = s.reduce(function (m, x) {
      return x.p < m.p ? x : m;
    }, s[0]),
    f = s[0],
    l = s[s.length - 1];
  return { first: f, last: l, lowest: lo, change: l.p - f.p, n: s.length };
}
// Forecast: end-of-month balances for n months, starting from balance b. Income and expenses grow at
// yearly rates gi and ge (percent), applied a twelfth at a time; x[k-1] is a one-off outflow in month k (trips).
function series(inc, exp, gi, ge, n, b, x) {
  var o = [];
  for (var k = 1; k <= n; k++) {
    b += inc * Math.pow(1 + gi / 100, k / 12) - exp * Math.pow(1 + ge / 100, k / 12) - (x ? x[k - 1] : 0);
    o.push(b);
  }
  return o;
}

// ---- Forecast range and backtest -------------------------------------------------------------
// The forecast assumes the picked month repeats. To see how far off that assumption has been,
// replay it on your own past months: predict each month's net cash flow from the month before
// (with the same growth rates), and compare with what actually happened.

// Income, spending and net cash flow per month, oldest first. Months after `lastYm` are left out,
// so a backtest from the picked month never peeks at later months.
function netHistory(months, lastYm) {
  return months
    .filter(function (m) {
      return m.ym && (!lastYm || m.ym <= lastYm);
    })
    .slice()
    .sort(function (a, b) {
      return a.ym < b.ym ? -1 : 1;
    })
    .map(function (m) {
      var inc = toCents(sumAmts(m.income)),
        exp = toCents(sumAmts(m.expenses));
      return { ym: m.ym, inc: inc / 100, exp: exp / 100, net: (inc - exp) / 100 };
    });
}

// z-score for a central 80% range of a normal distribution (10% chance below, 10% above).
var Z80 = 1.2816;

// One-month-ahead backtest. For every month after the first: predicted = last month's income and
// spending grown by one month; error = actual - predicted (positive means you did better than forecast).
// Returns the rows plus three summaries:
//   mae  - average size of a miss, in dollars
//   rmse - root mean squared miss; it weights big misses more and sets the width of the range
//   loo  - leave-one-out check of the 80% range: each month is tested against a range built from
//          the OTHER months' misses only, so a month never helps size the range that judges it
function backtest(hist, gi, ge) {
  var gI = Math.pow(1 + (+gi || 0) / 100, 1 / 12),
    gE = Math.pow(1 + (+ge || 0) / 100, 1 / 12),
    rows = [];
  for (var t = 1; t < hist.length; t++) {
    var p = hist[t - 1].inc * gI - hist[t - 1].exp * gE;
    rows.push({ ym: hist[t].ym, predicted: r2(p), actual: hist[t].net, error: r2(hist[t].net - p) });
  }
  var n = rows.length;
  if (!n) return { rows: rows, n: 0, mae: null, rmse: null, loo: null };
  var abs = 0,
    sq = 0;
  rows.forEach(function (r) {
    abs += Math.abs(r.error);
    sq += r.error * r.error;
  });
  var loo = null;
  if (n >= 3) {
    var inside = 0;
    rows.forEach(function (r) {
      var others = Math.sqrt((sq - r.error * r.error) / (n - 1));
      if (Math.abs(r.error) <= Z80 * others) inside++;
    });
    loo = { inside: inside, n: n };
  }
  return { rows: rows, n: n, mae: r2(abs / n), rmse: r2(Math.sqrt(sq / n)), loo: loo };
}

// Likely range around a projected balance. Each month adds one more month's worth of possible miss;
// if misses are independent from month to month, the spread of the balance grows with the square root
// of the number of months ahead: month k is base[k-1] +/- Z80 * rmse * sqrt(k).
function forecastBand(base, rmse) {
  return base.map(function (b, i) {
    var w = Z80 * (+rmse || 0) * Math.sqrt(i + 1);
    return { lo: r2(b - w), hi: r2(b + w) };
  });
}

// ---- What-if ---------------------------------------------------------------------------------
// Income, rent and other spending scaled by percentages (e.g. -10 means 10% less). `rentCat` is the
// category whose items count as rent. Returns the month as it would look, with savings rate.
function whatIf(income, expenses, catFn, rentCat, w) {
  var f = function (p) {
      return 1 + (+p || 0) / 100;
    },
    inc = 0,
    rent = 0,
    other = 0;
  income.forEach(function (x) {
    inc += toCents(x.amt);
  });
  expenses.forEach(function (x) {
    if (catFn(x) === rentCat) rent += toCents(x.amt);
    else other += toCents(x.amt);
  });
  // Scaling by a percentage makes fractions of a cent, so each scaled total is rounded to the
  // cent once, and the totals built from them are added in cents.
  var ci = Math.round(inc * f(w.inc)),
    cr = Math.round(rent * f(w.rent)),
    co = Math.round(other * f(w.other));
  var o = { inc: ci / 100, rent: cr / 100, other: co / 100 };
  o.exp = (cr + co) / 100;
  o.net = (ci - cr - co) / 100;
  o.rate = o.inc > 0 ? o.net / o.inc : null;
  return o;
}
// The percentage change that turns `base` into `amount`, unrounded so whatIf() gives the amount back to
// the cent. A typed amount is taken as it is, however far from `base`; only a negative one becomes
// nothing (-100%). Returns null when there is no base to scale.
function pctForAmount(amount, base) {
  if (!(base > 0) || !isFinite(amount)) return null;
  return Math.max(-100, (amount / base - 1) * 100);
}
function clampPct(p) {
  return Math.max(-100, Math.min(1000, p));
}
/* finance-logic:end */
