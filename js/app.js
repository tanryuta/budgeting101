/*
 * Budgeting 101: everything the page does, except the pure logic in js/finance.js, js/backup.js and
 * js/sqlexport.js (loaded first) and the section tabs in js/tabs.js (loaded last).
 *
 * The page is plain HTML strings rendered from one saved object. Each numbered section below
 * owns one part of the page; render() at section 3 redraws them all after any change.
 * Text from the user or from an imported file goes through esc() before it is put into HTML.
 */
/* global readBackup, series, netHistory, backtest, forecastBand, whatIf, pctForAmount, clampPct, sqlExport, SQL_EXPORT_FILE, cashFlow, runway, budgetVsActual, flowNodes, tripCalc, tripOutflows, fitFareModel, fareRef, fareVerdict, priceLog, isFixed */
(function () {
  // ---------------------------------------------------------------------------
  // 1. Saved data
  // Everything lives in one object, `data`, saved to localStorage under 'budgetWheel'.
  // `data.months` holds one entry per month; `state` is the month picked in the month bar.
  // ---------------------------------------------------------------------------
  var INC_COLORS = ['#1f8a70', '#2fa5a0', '#5bbf9a', '#3b7f9e', '#8fd3b6', '#2c6e91'];
  var EXP_COLORS = ['#7a4fb5', '#b25fb0', '#d9779a', '#e59a62', '#9d7bd6', '#c9a227'];
  var state = { income: [], expenses: [] },
    data = null;
  var savedText = null; // the text as loaded, so a later save can check nobody else changed it
  try {
    savedText = localStorage.getItem('budgetWheel');
    var saved = JSON.parse(savedText || 'null');
    if (saved && saved.months && saved.months.length) data = saved;
    else if (saved && saved.income && saved.expenses)
      data = {
        active: 1,
        months: [{ id: 1, ym: ymNow(), name: ymLabel(ymNow()), income: saved.income, expenses: saved.expenses }]
      };
  } catch (e) {}
  function ymNow() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }
  function ymLabel(ym) {
    var p = ym.split('-');
    return new Date(+p[0], +p[1] - 1, 1).toLocaleString(undefined, { month: 'long', year: 'numeric' });
  }
  function ymNext(ym) {
    var p = ym.split('-'),
      y = +p[0],
      m = +p[1] + 1;
    if (m > 12) {
      m = 1;
      y++;
    }
    return y + '-' + ('0' + m).slice(-2);
  }
  var seq = 0;
  function uid() {
    return Date.now() * 1000 + (seq++ % 1000);
  }
  // A new budget starts with six example months, so every chart, the forecast's likely range and its
  // backtest have something to show. The amounts are made up; edit or remove them.
  function exampleMonths() {
    var yms = [ymNow()];
    while (yms.length < 6) {
      var p = yms[0].split('-'),
        y = +p[0],
        m = +p[1] - 1;
      if (m < 1) {
        m = 12;
        y--;
      }
      yms.unshift(y + '-' + ('0' + m).slice(-2));
    }
    // One column per month, oldest first; the last month is the starting example.
    var side = [380, 450, 250, 520, 300, 400],
      food = [560, 650, 590, 720, 630, 600],
      move = [230, 260, 240, 310, 220, 250],
      shop = [0, 0, 180, 0, 95, 0];
    return yms.map(function (ym, i) {
      var id = (i + 1) * 10,
        exp = [
          { id: id + 3, name: 'Rent', amt: 1500 },
          { id: id + 4, name: 'Groceries', amt: food[i] },
          { id: id + 5, name: 'Transport', amt: move[i] },
          { id: id + 6, name: 'Subscriptions', amt: 120 }
        ];
      if (shop[i]) exp.push({ id: id + 7, name: 'Shopping', amt: shop[i] });
      return {
        id: i + 1,
        ym: ym,
        name: ymLabel(ym),
        income: [
          { id: id + 1, name: 'Salary', amt: 3200 },
          { id: id + 2, name: 'Side gig', amt: side[i] }
        ],
        expenses: exp
      };
    });
  }
  // The example also has an emergency fund, so the runway figures on Cash flow and in the what-if show.
  if (!data) data = { active: 6, months: exampleMonths(), flow: { open: 0, fund: 6000, fixed: {}, budget: {} } };
  state =
    data.months.filter(function (m) {
      return m.id === data.active;
    })[0] || data.months[0];
  data.active = state.id;
  // Saving goes through saveState() in js/storage.js, which reports a failed write instead of
  // hiding it, and refuses to overwrite changes another tab saved after this one loaded.
  // `saveSeen` is the text this tab last loaded or wrote; `saveStop` is set once a conflict is
  // found, so this tab stops saving until the person chooses what to do.
  var saveSeen = savedText,
    saveStop = false,
    saveWarn = document.getElementById('saveWarn');
  function store() {
    try {
      return window.localStorage; // merely reading this property throws when storage is blocked
    } catch (e) {
      return null;
    }
  }
  function save(force) {
    if (saveStop && !force) return;
    var res = saveState(store(), 'budgetWheel', data, saveSeen, force);
    if (res.ok) {
      saveSeen = res.seen;
      saveStop = false;
      showSaveProblem(null);
    } else {
      if (res.reason === 'conflict') saveStop = true;
      showSaveProblem(res);
    }
    return res;
  }
  function showSaveProblem(res) {
    if (!saveWarn) return;
    saveWarn.hidden = !res;
    if (!res) return;
    saveWarn.innerHTML =
      '<span>' +
      esc(saveProblem(res)) +
      '</span>' +
      (res.reason === 'conflict'
        ? ' <button type="button" data-save="reload">Reload</button> <button type="button" data-save="keep">Keep this tab’s version</button>'
        : '');
  }
  if (saveWarn)
    saveWarn.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-save]');
      if (!b) return;
      if (b.getAttribute('data-save') === 'reload') location.reload();
      else save(true);
    });
  // Another tab saving fires a storage event here, so the warning shows before this tab even tries.
  window.addEventListener('storage', function (e) {
    if (e.key === 'budgetWheel' && e.newValue !== saveSeen && e.newValue !== JSON.stringify(data)) {
      saveStop = true;
      showSaveProblem({ reason: 'conflict', bytes: 0 });
    }
  });
  function money(n) {
    // Rounded to the cent first, and `|| 0` turns -0 into 0, so a total that is a hair below zero
    // (or exactly -0) never shows as "$-0".
    n = Math.round(n * 100) / 100 || 0;
    return '$' + n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Exact to the cent (sumAmts in js/finance.js), so equal totals compare as equal.
  function sum(a) {
    return sumAmts(a);
  }

  // ---------------------------------------------------------------------------
  // 2. Budget wheel
  // Outer ring: income sources. Inner ring: expenses. Both share one scale.
  // ---------------------------------------------------------------------------
  var CX = 160,
    CY = 160;
  function pt(r, deg) {
    var a = ((deg - 90) * Math.PI) / 180;
    return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
  }
  function arc(r, a0, a1, color, w, extra, title) {
    var span = Math.min(a1 - a0, 359.99);
    if (span <= 0) return '';
    var s = pt(r, a0),
      e = pt(r, a0 + span),
      large = span > 180 ? 1 : 0;
    return (
      '<path d="M' +
      s[0] +
      ' ' +
      s[1] +
      ' A' +
      r +
      ' ' +
      r +
      ' 0 ' +
      large +
      ' 1 ' +
      e[0] +
      ' ' +
      e[1] +
      '" fill="none" style="stroke:' +
      color +
      '" stroke-width="' +
      w +
      '" ' +
      (extra || '') +
      (title ? ' data-tip="' + title + '"' : '') +
      '></path>'
    );
  }
  function ring(items, colors, r, scale) {
    var out = '',
      a = 0;
    items.forEach(function (it, i) {
      var d = (it.amt / scale) * 360;
      out += arc(
        r,
        a + 0.6,
        d > 1.2 ? a + d - 0.6 : a + d,
        it.color || colors[i % colors.length],
        22,
        '',
        esc(it.name) + ': ' + money(it.amt)
      );
      a += d;
    });
    return { svg: out, end: a };
  }

  // ---------------------------------------------------------------------------
  // 3. Render
  // render() redraws every tab from `data`. Pass true to skip rebuilding the lists while typing.
  // ---------------------------------------------------------------------------
  function render(skipLists) {
    state.income.forEach(function (it, i) {
      if (!it.color) it.color = INC_COLORS[i % INC_COLORS.length];
    });
    state.expenses.forEach(function (it, i) {
      if (!it.color) it.color = EXP_COLORS[i % EXP_COLORS.length];
      if (!it.cat) it.cat = guess(it.name);
    });
    var inc = sum(state.income),
      exp = sum(state.expenses),
      scale = Math.max(inc, exp, 1);
    var svg =
      '<circle cx="160" cy="160" r="130" fill="none" style="stroke:var(--track)" stroke-width="22"/>' +
      '<circle cx="160" cy="160" r="100" fill="none" style="stroke:var(--track)" stroke-width="22"/>';
    var o = ring(state.income, INC_COLORS, 130, scale),
      n = ring(state.expenses, EXP_COLORS, 100, scale);
    svg += o.svg + n.svg;
    var over = exp > inc;
    if (over && exp > 0) {
      svg += arc(130, o.end + 1, 360, 'var(--warn)', 22, 'stroke-dasharray="5 4"', 'Shortfall: ' + money(exp - inc));
    }
    var diff = Math.abs(inc - exp);
    svg +=
      '<text class="center-label" x="160" y="148" font-size="13" fill="var(--muted)" style="fill:var(--muted)">' +
      (over ? 'Over by' : 'Left over') +
      '</text>' +
      '<text class="center-label" x="160" y="180" font-size="30" font-weight="800" style="fill:' +
      (over ? 'var(--warn)' : 'var(--ok)') +
      '">' +
      money(diff) +
      '</text>' +
      '<text class="center-label" x="160" y="200" font-size="12" style="fill:var(--muted)">this month</text>';
    document.getElementById('wheel').innerHTML = svg;

    var st = document.getElementById('status');
    if (!inc && !exp) {
      st.className = 'status ok';
      st.textContent = 'Add your income and expenses to see your month.';
    } else if (over) {
      st.className = 'status over';
      st.textContent = 'You’re spending ' + money(exp - inc) + ' more than you earn this month.';
    } else {
      st.className = 'status ok';
      st.textContent =
        exp === inc
          ? 'Spending matches income this month.'
          : 'You’re within budget, with ' + money(inc - exp) + ' to spare this month.';
    }
    document.getElementById('tInc').textContent = money(inc);
    document.getElementById('tExp').textContent = money(exp);
    if (!skipLists) renderMonthBar();
    if (!skipLists)
      list(
        'incList',
        state.income,
        INC_COLORS,
        'income',
        'Nothing added yet. Add a salary, side income, or any money coming in.'
      );
    if (!skipLists)
      list(
        'expList',
        state.expenses,
        EXP_COLORS,
        'expenses',
        'Nothing added yet. Add rent, groceries, or any regular spending.'
      );
    updateBadges();
    renderCompare();
    forecast();
    renderFlow();
    renderTrips();
  }
  function list(id, items, colors, key, emptyMsg) {
    var el = document.getElementById(id);
    if (!items.length) {
      el.innerHTML = '<li class="empty" style="border:0">' + emptyMsg + '</li>';
      return;
    }
    el.innerHTML = items
      .map(function (it, i) {
        return (
          '<li><input type="color" class="swatch" value="' +
          (it.color || colors[i % colors.length]) +
          '" data-k="' +
          key +
          '" data-id="' +
          it.id +
          '" aria-label="Change color for ' +
          esc(it.name) +
          '"><input type="text" class="name-in" maxlength="40" value="' +
          esc(it.name) +
          '" data-k="' +
          key +
          '" data-id="' +
          it.id +
          '" aria-label="Name">' +
          extra(it, key) +
          '<span class="money"><span aria-hidden="true">$</span><input type="number" class="amt-in" min="0.01" step="0.01" value="' +
          it.amt +
          '" data-k="' +
          key +
          '" data-id="' +
          it.id +
          '" aria-label="Monthly amount for ' +
          esc(it.name) +
          '"></span>' +
          catSel(it, key) +
          '<button type="button" data-k="' +
          key +
          '" data-id="' +
          it.id +
          '" aria-label="Remove ' +
          esc(it.name) +
          '">&times;</button></li>'
        );
      })
      .join('');
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-id]');
    if (!b) return;
    var k = b.getAttribute('data-k'),
      id = +b.getAttribute('data-id');
    state[k] = state[k].filter(function (x) {
      return x.id !== id;
    });
    save();
    render();
  });
  var wrap = document.getElementById('wheelWrap'),
    tip = document.getElementById('tip'),
    wheelEl = document.getElementById('wheel');
  wheelEl.addEventListener('mousemove', function (e) {
    var p = e.target.closest && e.target.closest('path[data-tip]');
    if (!p) {
      tip.hidden = true;
      return;
    }
    var r = wrap.getBoundingClientRect();
    tip.textContent = p.getAttribute('data-tip');
    tip.style.left = e.clientX - r.left + 'px';
    tip.style.top = e.clientY - r.top + 'px';
    tip.hidden = false;
  });
  wheelEl.addEventListener('mouseleave', function () {
    tip.hidden = true;
  });
  function findItem(el) {
    var arr = state[el.getAttribute('data-k')],
      id = +el.getAttribute('data-id');
    return (
      arr &&
      arr.filter(function (x) {
        return x.id === id;
      })[0]
    );
  }
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t.getAttribute || !t.getAttribute('data-id')) return;
    var it = findItem(t);
    if (!it) return;
    if (t.classList.contains('swatch')) {
      it.color = t.value;
    } else if (t.classList.contains('amt-in')) {
      var v = parseFloat(t.value);
      if (!(v > 0)) return;
      it.amt = v;
    } else if (t.classList.contains('name-in')) {
      var nm = t.value.trim();
      if (!nm) return;
      it.name = nm;
    } else return;
    save();
    render(true);
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t.classList) return;
    var it = findItem(t);
    if (!it) return;
    if (t.classList.contains('amt-in') && !(parseFloat(t.value) > 0)) t.value = it.amt;
    if (t.classList.contains('name-in') && !t.value.trim()) t.value = it.name;
  });
  // ---------------------------------------------------------------------------
  // 4. Month bar
  // Pick, rename, add (copies the latest month) or remove a month. Remove asks for a second press.
  // ---------------------------------------------------------------------------
  var pendingDel = null;
  function renderMonthBar() {
    var multi = data.months.length > 1,
      p = pendingDel === state.id;
    document.getElementById('monthBar').innerHTML =
      '<label for="monthSel" class="month-bar-label">Month</label>' +
      '<select id="monthSel" class="month-sel">' +
      data.months
        .map(function (m) {
          return (
            '<option value="' + m.id + '"' + (m.id === state.id ? ' selected' : '') + '>' + esc(m.name) + '</option>'
          );
        })
        .join('') +
      '</select>' +
      '<input type="text" class="tab-in" maxlength="24" size="' +
      Math.max(8, state.name.length) +
      '" value="' +
      esc(state.name) +
      '" aria-label="Rename this month">' +
      '<button type="button" class="tab-add" id="addMonth">+ Add month</button>' +
      (multi
        ? '<button type="button" class="tab-x' +
          (p ? ' confirm' : '') +
          '" data-del="' +
          state.id +
          '">' +
          (p ? 'Remove this month?' : 'Remove month') +
          '</button>'
        : '');
  }
  function copyItems(a) {
    return a.map(function (x) {
      return { id: uid(), name: x.name, amt: x.amt, color: x.color, cat: x.cat };
    });
  }
  function switchTo(id) {
    var m = data.months.filter(function (x) {
      return x.id === id;
    })[0];
    if (!m) return;
    state = m;
    data.active = id;
    save();
    render();
  }
  function addMonth() {
    var last = data.months.reduce(function (a, m) {
      var y = m.ym || ymNow();
      return y > a ? y : a;
    }, '0000-00');
    if (last === '0000-00') last = ymNow();
    var ym = ymNext(last);
    var src =
      data.months.filter(function (x) {
        return x.ym === last;
      })[0] || data.months[data.months.length - 1];
    var m = { id: uid(), ym: ym, name: ymLabel(ym), income: copyItems(src.income), expenses: copyItems(src.expenses) };
    data.months.push(m);
    data.months.sort(function (a, b) {
      var x = a.ym || '',
        y = b.ym || '';
      return x < y ? -1 : x > y ? 1 : 0;
    });
    state = m;
    data.active = m.id;
    save();
    render();
  }
  function removeMonth(id) {
    if (data.months.length < 2) return;
    var i = data.months
      .map(function (m) {
        return m.id;
      })
      .indexOf(id);
    if (i < 0) return;
    data.months.splice(i, 1);
    if (state.id === id) {
      state = data.months[Math.max(0, i - 1)];
      data.active = state.id;
    }
    pendingDel = null;
    save();
    render();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button');
    var del = b && b.getAttribute('data-del');
    if (pendingDel !== null && (!del || +del !== pendingDel)) {
      pendingDel = null;
      renderMonthBar();
    }
    if (!b) return;
    if (del) {
      var id = +del;
      if (pendingDel === id) removeMonth(id);
      else {
        pendingDel = id;
        renderMonthBar();
      }
    } else if (b.id === 'addMonth') addMonth();
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t.classList || !t.classList.contains('tab-in')) return;
    var nm = t.value.trim();
    if (!nm) return;
    state.name = nm;
    t.size = Math.max(8, nm.length);
    var so = document.getElementById('monthSel');
    if (so && so.selectedOptions[0]) so.selectedOptions[0].textContent = nm;
    save();
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'monthSel') {
      switchTo(+t.value);
      return;
    }
    if (t.classList && t.classList.contains('tab-in') && !t.value.trim()) t.value = state.name;
  });
  // ---------------------------------------------------------------------------
  // 5. Add income and expense forms
  // ---------------------------------------------------------------------------
  function wire(formId, key) {
    document.getElementById(formId).addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target,
        name = f.elements.name.value.trim(),
        amt = parseFloat(f.elements.amt.value);
      if (!name || !(amt > 0)) return;
      var it = { id: uid(), name: name, amt: amt };
      if (f.elements.cat) it.cat = f.elements.cat.value || guess(name);
      state[key].push(it);
      f.reset();
      f.elements.name.focus();
      save();
      render();
    });
  }
  // ---------------------------------------------------------------------------
  // 6. Categories and keyword rules
  // guessWhy() suggests a category for an expense name or bank description.
  // ---------------------------------------------------------------------------
  /* csv-rules:start (categories and keyword rules, tested in tests/csv-import.test.js) */
  var CATS = [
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
  if (data.cats && data.cats.length) CATS = data.cats.slice();
  if (CATS.indexOf('Other') < 0) CATS.push('Other');
  data.cats = CATS.slice();
  // Keyword rules, checked in this order; the first match wins. Each rule mixes generic words with well-known merchant names.
  var RULES = [
    [
      'Credit card',
      /credit ?card|kreditkart|\b(visa|master ?card|amex|american express|mc)\b.{0,24}\b(payment|pmt|epayment|pymt)\b|\b(payment|pmt)\b.{0,12}\b(visa|master ?card|amex)\b|\bvisa\b|master ?card|\bamex\b|\bloans?\b|financ(e|ial)|\bdebt\b|\bcredit\b/
    ],
    [
      'Rent & fees',
      /\brent\b|\brental\b|miete|mortgage|hypothek|\blease\b|strata|\bhoa\b|\bfees?\b|gebuehr|gebühr|service charge|overdraft|account fee|tuition|insurance|versicherung|assurance|autoplan|\bicbc\b|state farm|allstate|geico|allianz|aviva|\btax(es)?\b|revenue agency|\birs\b|\bhmrc\b|council|property/
    ],
    [
      'Utilities',
      /electric|hydro|\bwater\b|internet|wi-?fi|broadband|\bphone\b|mobile|mobility|wireless|\bvzw|verizon|t-mobile|\bat&t\b|rogers|telus|bell canada|\bshaw\b|comcast|xfinity|spectrum|vodafone|\bee limited|\bo2\b|utilit|\bpower\b|energy|heating|natural gas|\bgas bill|british gas|fortis|pg&e|pgande|stadtwerke|telecom|communications|cable/
    ],
    [
      'Subscriptions',
      /subscri|subscr|netflix|spotify|disney|hulu|youtube|\bprime\b|icloud|apple\.com\/bill|itunes|membership|patreon|crave|dropbox|adobe|microsoft|\bmsft\b|google one|google storage|chatgpt|openai|nytimes|\bnyt\b|digital sub|audible|kindle|paramount|\bhbo\b|substack/
    ],
    [
      'Health',
      /doctor|dental|dentist|orthodont|pharm|drug ?mart|\bcvs\b|walgreens|\bboots\b|rossmann|drogerie|apotheke|medic|clinic|health|therap|physio|chiro|massage|optom|optical|lenscrafters|vision|hospital|\bgym\b|fitness|\byoga\b|pilates|crossfit/
    ],
    [
      'Food',
      /grocer|supermarket|\bmarket\b|\bmarkt\b|\bmkt\b|food|wholefds|safeway|costco|loblaw|no ?frills|kroger|aldi|lidl|rewe|edeka|tesco|sainsbury|asda|waitrose|trader joe|sobeys|freshco|restaurant|dining|\bcafe|\bcoff|starbucks|tim hortons|dunkin|bakery|bread|lunch|dinner|meal|takeout|snack|mcdonald|burger|wendy|\bkfc\b|subway|chipotle|pizza|domino|sushi|taco|thai|ramen|noodle|grill|kitchen|\bdeli\b|eatery|steakhouse|\bkeg\b|bistro|diner|pret a manger|greggs|panera|doordash|uber ?eats|\beats\b|skip ?the ?dishes|grubhub|deliveroo|just eat/
    ],
    [
      'Transport',
      /transport|\bgas\b|fuel|petro|\besso\b|\bshell\b|chevron|\baral\b|exxon|\bmobil\b|\bbp\b|husky|circle k|\bbus\b|transit|compass|presto|\btfl\b|\bbahn\b|\bdb\b|amtrak|via rail|trainline|\brail|\btrain\b|ferr(y|ies)|\bbcf\b|\buber\b|lyft|taxi|\bcab\b|\bcar\b|parking|parkmobile|impark|toll|lube|oil change|auto repair|mechanic/
    ],
    [
      'Entertainment',
      /movie|cinema|cineplex|theat|\bamc\b|\bgames?\b|steam|playstation|\bpsn\b|xbox|nintendo|twitch|concert|ticket|event|\bjazz|festival|\bpub\b|\bbar\b|brew|tavern|lounge|drinks|nightclub|hobby|entertain|bowl|museum|\bzoo\b|travel|vacation|airline|\bair\b|airways|westjet|airbnb|hotel|\binn\b|marriott|hilton|hyatt|expedia|booking\.com|\bfun\b/
    ]
  ];
  // Returns [category, source]: source is 'name' (a category name appears in the text), 'rule' (keyword rule) or 'none'.
  function guessWhy(n) {
    n = String(n).toLowerCase();
    var i;
    for (i = 0; i < CATS.length; i++)
      if (CATS[i] !== 'Other' && n.indexOf(CATS[i].toLowerCase()) >= 0) return [CATS[i], 'name'];
    for (i = 0; i < RULES.length; i++)
      if (RULES[i][1].test(n) && CATS.indexOf(RULES[i][0]) >= 0) return [RULES[i][0], 'rule'];
    return ['Other', 'none'];
  }
  function guess(n) {
    return guessWhy(n)[0];
  }
  function catOf(it) {
    return it.cat && CATS.indexOf(it.cat) >= 0 ? it.cat : guess(it.name);
  }
  /* csv-rules:end */
  // ---------------------------------------------------------------------------
  // 7. Month-to-month comparison
  // Change badges on each expense, the category table, the change chart and saving tips.
  // ---------------------------------------------------------------------------
  function prevMonth() {
    var i = data.months.indexOf(state);
    return i > 0 ? data.months[i - 1] : null;
  }
  function chg(a, b) {
    if (!(a > 0)) return b > 0 ? ['new', 'New'] : null;
    var p = ((b - a) / a) * 100,
      m = Math.abs(p);
    if (m < 0.05) return null;
    return [p > 0 ? 'up' : 'dn', (p > 0 ? '▲ ' : '▼ ') + (m < 10 ? m.toFixed(1) : Math.round(m)) + '%'];
  }
  function byCat(a) {
    var o = {};
    a.forEach(function (x) {
      var c = catOf(x);
      o[c] = (o[c] || 0) + toCents(x.amt);
    });
    Object.keys(o).forEach(function (c) {
      o[c] /= 100;
    });
    return o;
  }
  function extra(it, key) {
    return key === 'expenses' ? '<span class="chg" data-badge="' + it.id + '" hidden></span>' : '';
  }
  function catSel(it, key) {
    if (key !== 'expenses') return '';
    var c = catOf(it);
    return (
      '<select class="cat-sel" data-cat="' +
      it.id +
      '" aria-label="Category for ' +
      esc(it.name) +
      '">' +
      CATS.map(function (x) {
        return '<option' + (x === c ? ' selected' : '') + '>' + esc(x) + '</option>';
      }).join('') +
      '</select>'
    );
  }
  function updateBadges() {
    var p = prevMonth();
    document.querySelectorAll('[data-badge]').forEach(function (el) {
      var id = +el.getAttribute('data-badge'),
        it = state.expenses.filter(function (x) {
          return x.id === id;
        })[0],
        c = null,
        pv;
      if (it && p) {
        pv = p.expenses.filter(function (x) {
          return x.name.toLowerCase() === it.name.toLowerCase();
        })[0];
        c = chg(pv ? pv.amt : 0, it.amt);
        el.title = pv ? 'Last month: ' + money(pv.amt) : 'Not in ' + p.name;
      }
      el.hidden = !c;
      if (c) {
        el.className = 'chg ' + c[0];
        el.textContent = c[1];
      }
    });
  }
  function row(l, x, y, tot) {
    var inc = sum(state.income),
      sh = (y / inc) * 100,
      d = y - x,
      c = chg(x, y),
      hot = c && (c[0] === 'new' || (c[0] === 'up' && d / x >= 0.1));
    return (
      '<tr data-cat="' +
      esc(l) +
      '" tabindex="0" role="button"' +
      (hot || selCat === l ? ' class="' + (hot ? 'hot ' : '') + (selCat === l ? 'sel' : '') + '"' : '') +
      '><td>' +
      (tot ? '<b>' + l + '</b>' : esc(l)) +
      (inc > 0 ? ' <span class="pi">' + (sh < 10 ? sh.toFixed(1) : Math.round(sh)) + '% of income</span>' : '') +
      '</td><td>' +
      money(x) +
      '</td><td>' +
      money(y) +
      '</td><td>' +
      (c ? '<span class="chg ' + c[0] + '">' + c[1] + '</span> ' + (d > 0 ? '+' : '−') + money(Math.abs(d)) : '—') +
      '</td></tr>'
    );
  }
  var selCat = null;
  function tx(x, y, t, an) {
    return (
      '<text x="' +
      x +
      '" y="' +
      y +
      '" font-size="11" text-anchor="' +
      (an || 'middle') +
      '" style="fill:var(--muted)">' +
      t +
      '</text>'
    );
  }
  function drawChart() {
    var box = document.getElementById('cmpChart');
    if (!selCat) {
      box.innerHTML = '<p class="sub" style="margin:14px 0 0">Click a row to chart how it changed month to month.</p>';
      return;
    }
    var A = data.months,
      W = 640,
      H = 250,
      L = 62,
      R = 24,
      T = 26,
      B = 34,
      ch = [],
      yrs = {};
    function cv(m) {
      return selCat === 'Total' ? sum(m.expenses) : byCat(m.expenses)[selCat] || 0;
    }
    A.forEach(function (m, i) {
      if (i) {
        var a = cv(A[i - 1]),
          b = cv(m);
        ch.push({ m: m, a: a, b: b, p: a > 0 ? ((b - a) / a) * 100 : null });
      }
      if (m.ym) yrs[m.ym.slice(0, 4)] = 1;
    });
    var n = ch.length,
      ps = ch.map(function (q) {
        return q.p || 0;
      }),
      mn = Math.min(0, Math.min.apply(null, ps)),
      mx = Math.max(0, Math.max.apply(null, ps)),
      multi = Object.keys(yrs).length > 1,
      slot = (W - L - R) / n,
      bw = Math.min(44, slot * 0.55),
      pad;
    if (mx - mn < 1) {
      mx = 10;
      mn = -10;
    }
    pad = (mx - mn) * 0.2;
    mx += pad;
    if (mn < 0) mn -= pad;
    function X(i) {
      return L + slot * (i + 0.5);
    }
    function Y(v) {
      return T + (H - T - B) * (1 - (v - mn) / (mx - mn));
    }
    function lb(m) {
      if (!m.ym) return m.name;
      var p = m.ym.split('-'),
        s = new Date(+p[0], +p[1] - 1, 1).toLocaleString(undefined, { month: 'short' });
      return multi ? s + ' ' + p[0] : s;
    }
    var s =
        tx(L - 6, Y(0) + 4, '0%', 'end') +
        tx(L - 6, Y(mx) + 4, '+' + Math.round(mx) + '%', 'end') +
        (mn < 0 ? tx(L - 6, Y(mn) + 4, Math.round(mn) + '%', 'end') : '') +
        '<line x1="' +
        L +
        '" x2="' +
        (W - R) +
        '" y1="' +
        Y(0) +
        '" y2="' +
        Y(0) +
        '" style="stroke:var(--muted)"/>',
      step = Math.ceil(n / 8);
    ch.forEach(function (q, i) {
      var x = X(i),
        v = q.p,
        cur = q.m === state,
        show = n <= 10 || i % step === 0 || i === n - 1 || cur,
        col = v == null || v === 0 ? 'var(--muted)' : v > 0 ? 'var(--warn)' : 'var(--ok)',
        lbl =
          v == null
            ? q.b > 0
              ? 'New'
              : '—'
            : (v > 0 ? '+' : '') + (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v)) + '%';
      if (v) {
        s +=
          '<rect x="' +
          (x - bw / 2) +
          '" y="' +
          Math.min(Y(0), Y(v)) +
          '" width="' +
          bw +
          '" height="' +
          Math.max(2, Math.abs(Y(v) - Y(0))) +
          '" rx="3" style="fill:' +
          col +
          (cur ? ';stroke:var(--ink);stroke-width:2.5' : '') +
          '"><title>' +
          esc(q.m.name) +
          ': ' +
          lbl +
          ' (' +
          money(q.a) +
          ' to ' +
          money(q.b) +
          ')</title></rect>';
      } else s += '<circle cx="' + x + '" cy="' + Y(0) + '" r="4" style="fill:' + col + '"/>';
      if (show) s += tx(x, v > 0 ? Y(v) - 6 : v < 0 ? Y(v) + 14 : Y(0) - 8, lbl) + tx(x, H - 10, esc(lb(q.m)));
    });
    var pm = prevMonth(),
      c = chg(cv(pm), cv(state));
    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:18px"><b>' +
      esc(selCat) +
      ': change from previous months</b><span>' +
      (c
        ? '<span class="chg ' + c[0] + '">' + c[1] + '</span> in ' + esc(state.name)
        : 'No change in ' + esc(state.name)) +
      '</span></div><svg viewBox="0 0 640 250" role="img" aria-label="' +
      esc(selCat) +
      ' percentage change by month">' +
      s +
      '</svg><p class="legend">Each bar is that month’s percentage change from the month before: red means spending rose, green means it fell. The outlined bar is the month selected above. Click the row again to hide this chart.</p>' +
      tipsHtml(selCat, pm);
  }
  var TIPS = {
    'Rent & fees': [
      'Ask your landlord or provider about a lower rate, or shop around for cheaper insurance quotes.',
      'Check for late or avoidable bank fees and switch to a no-fee account if you are paying them.',
      'If rent is high compared with your income, consider a roommate or a cheaper place when your lease renews.'
    ],
    'Credit card': [
      'Pay more than the minimum, starting with the card that has the highest interest rate.',
      'Set up autopay so you never pay late fees, and call your issuer to ask for a lower rate.',
      'Pause new card purchases until the balance comes down.'
    ],
    Food: [
      'Buy cheaper groceries: store brands, weekly sales and a shopping list you stick to.',
      'Eat out and order delivery less, and cook a few big batches for the week instead.',
      'Bring lunch and coffee from home a few days a week.'
    ],
    Entertainment: [
      'Set a monthly fun budget and stop when you hit it.',
      'Look for free or low-cost options like parks, library events and discounted tickets.',
      'Wait 24 hours before non-essential purchases to avoid impulse spending.'
    ],
    Transport: [
      'Combine errands, carpool, or use transit a few days a week.',
      'Compare gas prices and keep up with maintenance, such as tire pressure, to save fuel.',
      'Compare insurance and parking costs once a year.'
    ],
    Subscriptions: [
      'Cancel subscriptions you have not used in the last month.',
      'Switch to a cheaper plan, such as an ad-supported tier or annual billing, or share a family plan.',
      'Rotate services instead of keeping them all active at once.'
    ],
    Utilities: [
      'Compare internet and phone plans, or ask your provider for a loyalty discount.',
      'Lower heating and cooling use, switch to LED bulbs and unplug idle devices.',
      'Check bills for unexpected jumps or fees.'
    ],
    Health: [
      'Ask for generic medications and compare pharmacy prices.',
      'Check what your insurance or health savings account already covers before paying out of pocket.',
      'Do not skip needed care just to save money, since it can cost more later.'
    ],
    Other: [
      'Review each item in this category and see which are one-time and which are recurring.',
      'Move regular items into a proper category so you can track them.',
      'Set a monthly cap for miscellaneous spending.'
    ]
  };
  function tipsHtml(cat, p) {
    var tot = cat === 'Total',
      A = byCat(p.expenses),
      B = byCat(state.expenses),
      a = tot ? sum(p.expenses) : A[cat] || 0,
      b = tot ? sum(state.expenses) : B[cat] || 0,
      mv = null,
      list,
      h;
    if (!a && !b) return '';
    if (tot)
      CATS.forEach(function (k) {
        var e = (B[k] || 0) - (A[k] || 0);
        if (e > 0 && (!mv || e > mv.d)) mv = { k: k, d: e };
      });
    var d = b - a,
      c = chg(a, b),
      dir = c ? c[0] : 'same',
      n = a > 0 ? Math.round(Math.abs((d / a) * 100)) : 0,
      what = tot ? 'Total spending' : 'Spending on ' + cat.toLowerCase();
    if (dir === 'dn') {
      h = what + ' fell ' + n + '% (' + money(Math.abs(d)) + ') compared with ' + esc(p.name) + '. Nice work.';
      list = [
        'Consider moving the ' + money(Math.abs(d)) + ' you saved into savings or toward paying down debt.',
        'Keep doing what worked this month so the drop lasts.'
      ];
    } else {
      h =
        dir === 'same'
          ? what + ' is steady compared with ' + esc(p.name) + '. If you want to trim it, try these ideas.'
          : what +
            (dir === 'new'
              ? ' is new this month'
              : ' rose ' + n + '% (+' + money(d) + ') compared with ' + esc(p.name)) +
            '.';
      if (tot) {
        h += mv ? ' The biggest increase was in ' + mv.k + ' (+' + money(mv.d) + ').' : '';
        list = mv
          ? (TIPS[mv.k] || TIPS['Other']).slice(0, 2)
          : ['Review each category above and pick the one that is easiest to trim.'];
      } else {
        list = (TIPS[cat] || TIPS['Other']).slice();
        if (dir !== 'same') {
          var up = state.expenses
            .filter(function (x) {
              return catOf(x) === cat;
            })
            .map(function (x) {
              var q = p.expenses.filter(function (y) {
                return y.name.toLowerCase() === x.name.toLowerCase();
              })[0];
              return { n: x.name, d: x.amt - (q ? q.amt : 0) };
            })
            .filter(function (x) {
              return x.d > 0;
            })
            .sort(function (u, v) {
              return v.d - u.d;
            })
            .slice(0, 2)
            .map(function (x) {
              return esc(x.n) + ' (+' + money(x.d) + ')';
            })
            .join(', ');
          if (up) h += ' Biggest increase: ' + up + '.';
        }
      }
    }
    return (
      '<div class="tips ' +
      (dir === 'dn' ? 'dn' : dir === 'same' ? '' : 'up') +
      '"><b>' +
      h +
      '</b>' +
      list
        .map(function (t) {
          return '<div class="tip-i">' + t + '</div>';
        })
        .join('') +
      '</div>'
    );
  }
  function pick(tr) {
    var c = tr && tr.getAttribute('data-cat');
    if (c == null) return;
    selCat = selCat === c ? null : c;
    renderCompare();
    document.querySelectorAll('#cmpTbl tr[data-cat]').forEach(function (r) {
      if (r.getAttribute('data-cat') === c) r.focus();
    });
  }
  document.getElementById('cmpTbl').addEventListener('click', function (e) {
    pick(e.target.closest('tr[data-cat]'));
  });
  document.getElementById('cmpTbl').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') {
      var r = e.target.closest('tr[data-cat]');
      if (r) {
        e.preventDefault();
        pick(r);
      }
    }
  });
  function renderCompare() {
    var p = prevMonth(),
      sub = document.getElementById('cmpSub'),
      t = document.getElementById('cmpTbl');
    if (!p) {
      sub.hidden = false;
      sub.textContent = 'Add a second month to see how each expense category changes from month to month.';
      t.innerHTML = '';
      document.getElementById('cmpChart').innerHTML = '';
      return;
    }
    sub.textContent = '';
    sub.hidden = true;
    var a = byCat(p.expenses),
      b = byCat(state.expenses),
      h = '<tr><th>Category</th><th>' + esc(p.name) + '</th><th>' + esc(state.name) + '</th><th>Change</th></tr>';
    CATS.forEach(function (c) {
      var x = a[c] || 0,
        y = b[c] || 0;
      if (x || y) h += row(c, x, y);
    });
    t.innerHTML = h + row('Total', sum(p.expenses), sum(state.expenses), 1);
    drawChart();
  }
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('cat-sel') && t.hasAttribute('data-cat')) {
      var id = +t.getAttribute('data-cat'),
        it = state.expenses.filter(function (x) {
          return x.id === id;
        })[0];
      if (it) {
        it.cat = t.value;
        save();
        renderCompare();
      }
    }
  });
  // ---------------------------------------------------------------------------
  // 8. Category manager
  // Add, rename or remove categories. Removing one moves its expenses to Other.
  // ---------------------------------------------------------------------------
  function fillAddSel() {
    var s = document.querySelector('#expForm select[name=cat]'),
      v = s.value;
    s.innerHTML =
      '<option value="">Auto-detect category</option>' +
      CATS.map(function (c) {
        return '<option>' + esc(c) + '</option>';
      }).join('') +
      '<option value="__manage">✎ Edit categories…</option>';
    if (CATS.indexOf(v) >= 0) s.value = v;
  }
  fillAddSel();
  document
    .getElementById('expForm')
    .insertAdjacentHTML(
      'afterend',
      '<div id="catMgr" class="catmgr" hidden><b>Categories</b><div id="catChips" class="chips"></div><form id="catForm" autocomplete="off"><input name="cname" maxlength="24" placeholder="New category (e.g. Pets)" aria-label="New category name"><button class="btn inc" type="submit">Add category</button><button class="tab-x" type="button" id="catDone">Done</button></form><p id="catMsg" class="legend" style="margin:8px 0 0">Expenses in a removed category move to Other.</p></div>'
    );
  function renderMgr() {
    document.getElementById('catChips').innerHTML = CATS.map(function (c) {
      return (
        '<span class="chip">' +
        esc(c) +
        (c === 'Other'
          ? ''
          : '<button type="button" data-rmcat="' + esc(c) + '" aria-label="Remove ' + esc(c) + '">&times;</button>') +
        '</span>'
      );
    }).join('');
  }
  function openMgr() {
    var m = document.getElementById('catMgr');
    m.hidden = false;
    renderMgr();
    m.scrollIntoView({ block: 'nearest' });
    m.querySelector('input').focus();
  }
  function saveCats() {
    data.cats = CATS.slice();
    save();
    fillAddSel();
    renderMgr();
    render();
  }
  function rmCat(c) {
    if (c === 'Other' || CATS.indexOf(c) < 0) return;
    CATS.splice(CATS.indexOf(c), 1);
    data.months.forEach(function (m) {
      m.expenses.forEach(function (x) {
        if (x.cat === c) x.cat = 'Other';
      });
    });
    if (selCat === c) selCat = null;
    saveCats();
  }
  document.getElementById('catChips').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-rmcat]');
    if (b) rmCat(b.getAttribute('data-rmcat'));
  });
  document.getElementById('catDone').addEventListener('click', function () {
    document.getElementById('catMgr').hidden = true;
  });
  document.getElementById('catForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target,
      n = f.elements.cname.value.trim().replace(/\s+/g, ' '),
      msg = document.getElementById('catMsg');
    if (!n) {
      msg.textContent = 'Enter a category name.';
      return;
    }
    if (
      n.toLowerCase() === 'total' ||
      CATS.some(function (c) {
        return c.toLowerCase() === n.toLowerCase();
      })
    ) {
      msg.textContent = 'That category already exists.';
      return;
    }
    CATS.splice(CATS.indexOf('Other'), 0, n);
    msg.textContent = 'Added ' + n + '. Expenses in a removed category move to Other.';
    f.reset();
    saveCats();
    f.elements.cname.focus();
  });
  document.addEventListener(
    'change',
    function (e) {
      var t = e.target;
      if (t.classList && t.classList.contains('cat-sel') && t.value === '__manage') {
        e.stopPropagation();
        if (t.hasAttribute('data-cat')) {
          var id = +t.getAttribute('data-cat'),
            it = state.expenses.filter(function (x) {
              return x.id === id;
            })[0];
          t.value = it ? catOf(it) : 'Other';
        } else t.value = '';
        openMgr();
      }
    },
    true
  );
  wire('incForm', 'income');
  wire('expForm', 'expenses');

  // ---------------------------------------------------------------------------
  // 9. CSV import
  // Read a bank export, clean it, group it by month and merchant, suggest categories,
  // let the user review, then add it to the budget. Nothing leaves the browser.
  // ---------------------------------------------------------------------------
  var imp = { rows: [], hdr: [], tx: [], mer: {}, auto: {}, cat: {}, map: null, s: null, dmy: false, log: [] };
  document
    .getElementById('compare')
    .insertAdjacentHTML(
      'beforebegin',
      '<section class="panel" id="importer"><h2>Import a bank statement (CSV)</h2><p class="sub" style="margin:0 0 14px">Upload a CSV export from your bank or card. The app cleans it, groups it by month and merchant, suggests categories, and lets you review before importing. Nothing leaves your browser.</p><div class="toolbar"><label class="btn inc" style="cursor:pointer">Choose CSV file<input id="impFile" type="file" accept=".csv,text/csv" hidden></label><button class="tab-x" type="button" id="impDemo">Try a sample statement</button></div><div id="impBody"></div></section>'
    );
  /* csv-pipeline:start (CSV parsing and cleaning, tested in tests/csv-import.test.js) */
  function parseCSV(t) {
    t = t.replace(/^\uFEFF/, '');
    var d = delim(t),
      rows = [],
      r = [],
      f = '',
      q = false,
      i,
      c;
    for (i = 0; i < t.length; i++) {
      c = t.charAt(i);
      if (q) {
        if (c === '"') {
          if (t.charAt(i + 1) === '"') {
            f += '"';
            i++;
          } else q = false;
        } else f += c;
      } else if (c === '"') q = true;
      else if (c === d) {
        r.push(f);
        f = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && t.charAt(i + 1) === '\n') i++;
        r.push(f);
        rows.push(r);
        r = [];
        f = '';
      } else f += c;
    }
    if (f !== '' || r.length) {
      r.push(f);
      rows.push(r);
    }
    return rows;
  }
  function delim(t) {
    var L = t
        .split(/\r?\n/)
        .filter(function (x) {
          return x.trim();
        })
        .slice(0, 60),
      best = ',',
      bs = 0;
    [',', ';', '\t', '|'].forEach(function (d) {
      var n = {},
        s = 0;
      L.forEach(function (l) {
        var k = 1,
          q = false,
          i,
          c;
        for (i = 0; i < l.length; i++) {
          c = l.charAt(i);
          if (c === '"') q = !q;
          else if (c === d && !q) k++;
        }
        if (k > 1) n[k] = (n[k] || 0) + 1;
      });
      Object.keys(n).forEach(function (k) {
        if (n[k] * k > s) s = n[k] * k;
      });
      if (s > bs) {
        bs = s;
        best = d;
      }
    });
    return best;
  }
  var MO = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
    mär: 3,
    mai: 5,
    okt: 10,
    dez: 12
  };
  function mon(x) {
    x = String(x).toLowerCase();
    return MO[x.slice(0, 3)] || 0;
  }
  function yr(y) {
    y = +y;
    return y < 100 ? y + 2000 : y;
  }
  function okD(y, m, d) {
    return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? { y: y, m: m, d: d } : null;
  }
  // Dates: YYYY-MM-DD (also / or .), YYYYMMDD, "Sep 05, 2026", "5 Sep 2026", "05-SEP-26", and MM/DD or DD/MM with 2- or 4-digit years.
  function parseDate(s) {
    s = String(s || '').trim();
    var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (m) return okD(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (m) return okD(+m[1], +m[2], +m[3]);
    m = s.match(/^([A-Za-zä]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})\b/);
    if (m && mon(m[1])) return okD(yr(m[3]), mon(m[1]), +m[2]);
    m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-\/.]+([A-Za-zä]{3,9})\.?[\s\-\/.,]+(\d{2,4})\b/);
    if (m && mon(m[2])) return okD(yr(m[3]), mon(m[2]), +m[1]);
    m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
    if (!m) return null;
    var y = yr(m[3]);
    return imp.dmy ? okD(y, +m[2], +m[1]) : okD(y, +m[1], +m[2]);
  }
  // Which character is the decimal separator in this column? Votes from each value; a value with both separators settles itself.
  function detectDec(vals) {
    var c = 0,
      p = 0;
    vals.forEach(function (v) {
      v = String(v || '').replace(/[^\d.,]/g, '');
      if (!v) return;
      var i = v.lastIndexOf(','),
        j = v.lastIndexOf('.');
      if (i >= 0 && j >= 0) {
        if (i > j) c++;
        else p++;
      } else if (/,\d{1,2}$/.test(v)) c++;
      else if (/\.\d{1,2}$/.test(v)) p++;
    });
    return c > p ? ',' : '.';
  }
  function parseAmt(s) {
    if (s == null) return null;
    s = String(s)
      .replace(/\u2212/g, '-')
      .trim();
    if (!s) return null;
    var neg = /^\(.*\)$/.test(s) || s.indexOf('-') >= 0 || /\b(DR|DB)\b/i.test(s),
      n = s.replace(/[^0-9.,]/g, '');
    n = imp.dec === ',' ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
    n = parseFloat(n);
    return isNaN(n) ? null : neg ? -n : n;
  }
  // Text a bank adds around the merchant: card-entry prefixes, authorization codes, card numbers, card dates.
  var PRE =
    /^(?:(?:visa|interac|mastercard)\s+debit(?:\s+purchase)?|contactless(?:\s+interac)?(?:\s+purchase)?|interac\s+purchase|purchase\s+authori[sz]ed\s+on\s+\d{1,2}\/\d{1,2}|pos\s+purchase|point of sale|pos|debit\s+card\s+purchase|card\s+purchase|checkcard\s+\d{4}|recurring\s+(?:payment|debit)|pre-?auth(?:orized)?(?:\s+(?:debit|payment))?|kartenzahlung|sepa\s+lastschrift|lastschrift|dd|sto|bgc)\b[\s\-:]*/i;
  var SUF = [
    /\s+S\d{9,}\s+CARD\s+\d{4}$/i,
    /\s+CARD\s+\d{4}$/i,
    /\s+ON\s+\d{1,2}\s+[A-Za-z]{3}$/i,
    /\s+\d{1,2}\/\d{1,2}$/
  ];
  function stripBank(s) {
    s = String(s || '')
      .replace(/\s+/g, ' ')
      .trim();
    var k;
    for (k = 0; k < 3 && PRE.test(s); k++) s = s.replace(PRE, '');
    SUF.forEach(function (re) {
      s = s.replace(re, '');
    });
    return s.trim();
  }
  // Description used for categorizing: bank text removed, all merchant words kept.
  function clean(s) {
    return stripBank(s)
      .toLowerCase()
      .replace(/[^a-z0-9&'.\/äöüß ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  // Merchant name used for grouping: also drops processor prefixes (SQ *, TST*), store numbers, locations and legal suffixes.
  var PROC = /^(?:sq|tst|sp|pp|paypal|eb|tm|py|sumup|zettle|izettle)\s*\*\s*/i,
    ALIAS = [
      [/\buber\s*\*?\s*eats\b/i, 'Uber Eats'],
      [/^amzn\b/i, 'Amazon'],
      [/^wholefds\b/i, 'Whole Foods']
    ];
  function norm(s) {
    s = stripBank(s).replace(PROC, '');
    var i;
    for (i = 0; i < ALIAS.length; i++) if (ALIAS[i][0].test(s)) return ALIAS[i][1];
    s = s
      .replace(/\.(com|ca|net|org|co\.uk|de)\b.*$/i, '')
      .replace(/[#*].*$|\s\d{3,}.*$/, '')
      .replace(
        /\b(pos|purchase|debit|recurring|preauth|pre-auth|txn|ref|online|ach|withdrawal|store|stores|inc|ltd|llc|plc|gmbh|refund)\b/gi,
        ' '
      )
      .replace(/[^A-Za-z&' ]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return (
      s
        .split(' ')
        .filter(function (x) {
          return x.length > 1;
        })
        .slice(0, 2)
        .map(function (x) {
          return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
        })
        .join(' ') || 'Unknown'
    );
  }
  var XFER =
    /payment\b.{0,20}\b(received|thank)|thank you.{0,12}payment|transfer from|from (chequing|checking|savings)|autopay(ment)? received|internal transfer/;
  var SUMRE = /\b(page \d|total|saldo|balance|closing|opening|pending|summary|end of)\b/i;
  var HK = {
    d: /date|datum|buchung|fecha|posted|\btime\b/i,
    t: /desc|memo|payee|merchant|detail|narrat|empf|auftrag|beschreib|verwendung|libell|concepto|particular|\bname\b|transaction(?! date)|reference/i,
    a: /amount|\bamt\b|value|betrag|montant|importe|debit|withdraw|paid out|money out|ausgang/i,
    c: /credit|deposit|paid in|money in|eingang/i,
    b: /balance|saldo|solde|kontostand/i,
    ty: /^(type|transaction type|dr\/cr|cr\/dr|debit\/credit)$/i
  };
  function hscore(r) {
    return ['d', 't', 'a', 'c', 'b'].filter(function (k) {
      return r.some(function (x) {
        return HK[k].test(String(x).trim());
      });
    }).length;
  }
  function sampleCSV() {
    var L = ['Date,Description,Amount'],
      n = new Date();
    for (var k = 3; k >= 1; k--) {
      var y = n.getFullYear(),
        mo = n.getMonth() + 1 - k;
      while (mo < 1) {
        mo += 12;
        y--;
      }
      (function (g) {
        function P(d, s, a) {
          L.push(y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2) + ',' + s + ',' + a.toFixed(2));
        }
        P(1, 'PAYROLL DEPOSIT ACME CORP', 3200);
        P(2, 'ETRANSFER RENT PAYMENT', -1450);
        P(4, 'POS PURCHASE SAFEWAY #1234 VANCOUVER BC', -(78 + g * 8));
        P(14, 'POS PURCHASE SAFEWAY #1234 VANCOUVER BC', -(64 + g * 6));
        P(21, 'SAFEWAY #1234 VANCOUVER BC', -(55 + g * 5));
        P(6, 'STARBUCKS COFFEE #9876', -(18 + g * 3));
        P(9, 'DOORDASH*TACO SHOP', -(26 + g * 7));
        P(16, 'DOORDASH*PIZZA PLACE', -(31 + g * 7));
        P(5, 'NETFLIX.COM 866-579-7172', -16.99);
        P(5, 'SPOTIFY P3A12B', -11.99);
        P(7, 'GOODLIFE FITNESS', -49);
        P(10, 'ROGERS MOBILE 12345', -65);
        P(12, 'BC HYDRO', -(52 + g * 4));
        P(8, 'COMPASS TRANSIT RELOAD', -40);
        P(18, 'SHELL GAS STATION #55', -(46 + g * 4));
        P(25, 'VISA PAYMENT THANK YOU', -300);
        P(19, 'CINEPLEX MOVIE TICKETS', -(14 + g * 2));
        P(22, 'SHOPPERS PHARMACY #22', -(16 + g * 2));
        P(23, 'AMAZON.CA MKTPLACE', -(28 + g * 12));
        if (g === 1) {
          P(4, 'POS PURCHASE SAFEWAY #1234 VANCOUVER BC', -(78 + g * 8));
          L.push('not a date,Mystery charge,-9.99');
        }
      })(4 - k);
    }
    return L.join('\n');
  }
  function impLoad(t) {
    t = String(t || '').replace(/^\uFEFF/, '');
    var all = parseCSV(t),
      rows = all.filter(function (r) {
        return r.some(function (x) {
          return String(x).trim();
        });
      }),
      hi = 0,
      k;
    imp.s = null;
    imp.log = [];
    if (rows.length < 2) {
      if (!imp.quiet)
        document.getElementById('impBody').innerHTML =
          '<p class="sub">That file looks empty. Choose a CSV with a header row and at least one transaction.</p>';
      return;
    }
    for (k = 0; k < Math.min(rows.length, 30); k++)
      if (hscore(rows[k]) >= 2) {
        hi = k;
        break;
      }
    imp.delim = delim(t);
    imp.lines = all.length;
    imp.blank = all.length - rows.length;
    imp.pre = rows.slice(0, hi);
    imp.hdr = rows[hi].map(function (x) {
      return String(x).trim();
    });
    imp.rows = rows.slice(hi + 1);
    function f(re, ex) {
      for (var i = 0; i < imp.hdr.length; i++)
        if (ex.indexOf(i) < 0 && re.test(imp.hdr[i]) && !HK.b.test(imp.hdr[i])) return i;
      return -1;
    }
    var bl = -1;
    imp.hdr.forEach(function (h, i) {
      if (bl < 0 && HK.b.test(h)) bl = i;
    });
    var d = f(HK.d, []),
      t2 = f(HK.t, [d]),
      a = f(HK.a, [d, t2]),
      c = f(HK.c, [a, d, t2]),
      ty = f(HK.ty, [d, t2, a, c]);
    if (d < 0) d = 0;
    if (t2 < 0) t2 = d === 1 ? 0 : 1;
    if (a < 0) a = 2;
    var dated = imp.rows.filter(function (r) {
      return parseDate(r[d]);
    });
    if (
      ty >= 0 &&
      (c >= 0 ||
        dated.filter(function (r) {
          return /^(debit|credit|dr|cr|db|d|c|withdrawal|deposit)$/i.test(String(r[ty] || '').trim());
        }).length <
          dated.length * 0.8)
    )
      ty = -1;
    imp.map = { d: d, t: t2, a: a, c: c, ty: ty, bal: bl, neg: true, dup: true, ord: 'auto', dec: 'auto' };
    imp.dec = detectDec(
      imp.rows
        .map(function (r) {
          return r[a];
        })
        .concat(
          c >= 0
            ? imp.rows.map(function (r) {
                return r[c];
              })
            : []
        )
    );
    var neg = 0,
      pos = 0;
    imp.rows.forEach(function (r) {
      var v = parseAmt(r[a]);
      if (v < 0) neg++;
      else if (v > 0) pos++;
    });
    imp.map.neg = neg > pos;
    imp.sign = [neg, pos];
    impProcess();
  }
  function impProcess() {
    var m = imp.map,
      s = { read: imp.rows.length, bad: 0, dup: 0 },
      seen = {},
      mer = {},
      known = {},
      why = { hdr: 0, sum: 0, date: 0, desc: 0, amt: 0 },
      cur = {},
      curN = 0,
      hk = imp.hdr.join('|').toLowerCase(),
      firstDup = null,
      dateEv = '',
      // Memos for the three per-row text steps. Statements repeat the same descriptions (the same
      // shop, the same subscription) many times, and all three steps give the same answer for the
      // same text, so each distinct description is worked out once. See decision 5.
      memo = { clean: {}, norm: {}, guess: {} },
      once = function (table, fn, key) {
        return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : (table[key] = fn(key));
      };
    imp.tx = [];
    imp.xfer = [];
    if (m.dec !== 'auto') imp.dec = m.dec;
    else
      imp.dec = detectDec(
        imp.rows
          .map(function (r) {
            return r[m.a];
          })
          .concat(
            m.c >= 0
              ? imp.rows.map(function (r) {
                  return r[m.c];
                })
              : []
          )
      );
    imp.amb = imp.rows.filter(function (r) {
      return /^\d{1,2}[-\/.]\d{1,2}[-\/.]\d{2,4}/.test(String(r[m.d] || '').trim());
    }).length;
    if (m.ord === 'auto') {
      var dm = null;
      imp.rows.some(function (r) {
        var v = String(r[m.d] || '').trim(),
          x = v.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.]\d{2,4}/);
        if (!x) return false;
        if (+x[1] > 12) {
          dm = true;
          dateEv = '"' + v + '" can only be day-first';
          return true;
        }
        if (+x[2] > 12) {
          dm = false;
          dateEv = '"' + v + '" can only be month-first';
          return true;
        }
        return false;
      });
      if (dm === null) {
        dm = imp.rows.some(function (r) {
          return /^\d{1,2}\.\d{1,2}\.\d{2,4}/.test(String(r[m.d] || '').trim());
        });
        dateEv = dm ? 'dates use dots, the European day-first style' : 'no date settles it, so month-first is assumed';
      }
      imp.dmy = dm;
    } else {
      imp.dmy = m.ord === 'dmy';
      dateEv = 'set by you';
    }
    imp.rows.forEach(function (r) {
      if (
        r
          .map(function (x) {
            return String(x).trim();
          })
          .join('|')
          .toLowerCase() === hk
      ) {
        s.bad++;
        why.hdr++;
        return;
      }
      var d = parseDate(r[m.d]),
        a = parseAmt(r[m.a]),
        c = m.c >= 0 ? parseAmt(r[m.c]) : null,
        raw = String(r[m.t] || '')
          .replace(/\s+/g, ' ')
          .trim();
      if (!d) {
        s.bad++;
        if (SUMRE.test(r.join(' '))) why.sum++;
        else why.date++;
        return;
      }
      if (!raw) {
        s.bad++;
        why.desc++;
        return;
      }
      if (a === null && c === null) {
        s.bad++;
        why.amt++;
        return;
      }
      var sym = (String(r[m.a] || '') + ' ' + (m.c >= 0 ? String(r[m.c] || '') : '')).match(
        /[$€£¥₹]|\b(USD|CAD|EUR|GBP|AUD)\b/g
      );
      if (sym) {
        curN++;
        sym.forEach(function (x) {
          cur[x] = 1;
        });
      }
      var sp;
      if (m.c >= 0) sp = Math.abs(a || 0) - Math.abs(c || 0);
      else if (m.ty >= 0)
        sp = /^(c|cr|credit|deposit)$/i.test(String(r[m.ty] || '').trim()) ? -Math.abs(a) : Math.abs(a);
      else sp = m.neg ? -a : a;
      sp = Math.round(sp * 100) / 100;
      var key = d.y + '-' + d.m + '-' + d.d + '|' + raw.toLowerCase() + '|' + sp;
      if (m.dup && seen[key]) {
        s.dup++;
        if (!firstDup) firstDup = raw;
        return;
      }
      seen[key] = 1;
      var cl = once(memo.clean, clean, raw),
        nm = once(memo.norm, norm, raw);
      if (sp < 0 && XFER.test(cl)) {
        imp.xfer.push(raw);
        return;
      }
      var o = mer[nm] || (mer[nm] = { n: 0, net: 0, raw: raw, v: {}, ex: {} }),
        g = once(memo.guess, guessWhy, cl);
      if (/\b(refund|return|reversal|erstattung)\b/.test(cl)) o.rf = 1;
      o.n++;
      // Net kept in whole cents (o.nc) so a purchase and its exact refund net to 0, not -1e-13.
      o.nc = (o.nc || 0) + Math.round(sp * 100);
      o.net = o.nc / 100;
      o.v[g[0]] = (o.v[g[0]] || 0) + 1;
      o.src = o.src || {};
      o.src[g[0]] = g[1];
      o.ex[raw] = 1;
      imp.tx.push({ ym: d.y + '-' + ('0' + d.m).slice(-2), nm: nm, sp: sp, raw: raw });
    });
    if (!imp.noLearn)
      data.months.forEach(function (x) {
        x.expenses.forEach(function (e) {
          if (e.cat) known[e.name.toLowerCase()] = e.cat;
        });
      });
    imp.auto = {};
    imp.cat = {};
    imp.src = {};
    Object.keys(mer).forEach(function (k) {
      var o = mer[k];
      if (isInc(o)) return;
      var c = known[k.toLowerCase()],
        src = 'learned';
      if (!c || CATS.indexOf(c) < 0) {
        c = 'Other';
        Object.keys(o.v).forEach(function (x) {
          if (o.v[x] > (o.v[c] || 0) || (c === 'Other' && o.v[x] === (o.v[c] || 0))) c = x;
        });
        src = c === 'Other' ? 'none' : o.src[c] === 'name' ? 'name' : 'rule';
      }
      imp.auto[k] = c;
      imp.cat[k] = c;
      imp.src[k] = src;
    });
    imp.mer = mer;
    s.merchants = Object.keys(mer).length;
    imp.s = s;
    imp.why = why;
    imp.log = impLog(firstDup, dateEv, cur, curN);
    if (!imp.quiet) impRender();
  }
  // Money in counts as income unless the merchant's rows include a refund, which nets against its purchases instead.
  function isInc(o) {
    return o.net < 0 && !o.rf;
  }
  function plural(n, w, ws) {
    return n + ' ' + (n === 1 ? w : ws || w + 's');
  }
  // The cleaning steps, written out so each decision can be checked.
  function impLog(firstDup, dateEv, cur, curN) {
    var m = imp.map,
      H = imp.hdr,
      s = imp.s,
      w = imp.why,
      L = [],
      x,
      DN = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };
    function col(i) {
      return i >= 0 ? '"' + (H[i] || 'Column ' + (i + 1)) + '"' : '';
    }
    L.push([
      'Read the file',
      plural(imp.lines, 'line') +
        ', ' +
        DN[imp.delim] +
        '-separated' +
        (imp.blank ? ', ' + plural(imp.blank, 'blank line') + ' dropped' : '') +
        '.'
    ]);
    L.push([
      'Found the header',
      imp.pre.length
        ? 'On line ' +
          (imp.pre.length + 1) +
          ' of the non-blank lines. Skipped ' +
          plural(imp.pre.length, 'line') +
          ' of account details above it, starting "' +
          imp.pre[0]
            .filter(function (v) {
              return String(v).trim();
            })
            .join(' ')
            .slice(0, 60) +
          '".'
        : 'On the first line.'
    ]);
    x = ['Date: ' + col(m.d), 'Description: ' + col(m.t), (m.c >= 0 ? 'Debit: ' : 'Amount: ') + col(m.a)];
    if (m.c >= 0) x.push('Credit: ' + col(m.c));
    if (m.ty >= 0) x.push('Debit/credit type: ' + col(m.ty));
    L.push([
      'Matched columns',
      x.join(', ') + '.' + (m.bal >= 0 ? ' Ignored the running balance in ' + col(m.bal) + '.' : '')
    ]);
    var ex =
      imp.rows
        .map(function (r) {
          return String(r[m.d] || '').trim();
        })
        .filter(function (v) {
          return /\d/.test(v);
        })[0] || '';
    L.push([
      'Read dates',
      !imp.amb && m.ord === 'auto'
        ? 'Every date names its month clearly' +
          (ex ? ' (for example "' + ex + '")' : '') +
          ', so no day or month guess was needed.'
        : (imp.dmy ? 'Day-first' : 'Month-first') +
          ' for dates like 03/04: ' +
          dateEv +
          '.' +
          (ex ? ' Example: "' + ex + '".' : '')
    ]);
    var sg =
      m.c >= 0
        ? 'Spending comes from the debit column, money in from the credit column.'
        : m.ty >= 0
          ? 'Amounts are unsigned, so the type column (debit or credit) sets the sign.'
          : 'Spending appears as ' +
            (m.neg ? 'negative' : 'positive') +
            ' numbers (' +
            imp.sign[0] +
            ' negative, ' +
            imp.sign[1] +
            ' positive values).';
    L.push([
      'Read amounts',
      (imp.dec === ','
        ? 'Decimal comma, with "." as the thousands separator.'
        : 'Decimal point, with "," as the thousands separator.') +
        (curN
          ? ' Removed currency symbols (' + Object.keys(cur).join(' ') + ') from ' + plural(curN, 'row') + '.'
          : '') +
        ' ' +
        sg
    ]);
    x = [];
    if (w.hdr) x.push(plural(w.hdr, 'repeated header'));
    if (w.sum) x.push(plural(w.sum, 'page, total or balance line'));
    if (w.date) x.push(plural(w.date, 'row') + ' with an unreadable date');
    if (w.desc) x.push(plural(w.desc, 'row') + ' with no description');
    if (w.amt) x.push(plural(w.amt, 'row') + ' with no amount');
    L.push(['Skipped rows', x.length ? x.join(', ') + '.' : 'None.']);
    L.push([
      'Removed duplicates',
      !m.dup
        ? 'Switched off, so every row is kept.'
        : s.dup
          ? plural(s.dup, 'row') + ' repeated the same date, description and amount, for example "' + firstDup + '".'
          : 'None found.'
    ]);
    if (imp.xfer.length)
      L.push([
        'Set aside transfers',
        plural(imp.xfer.length, 'payment') +
          ' received, like "' +
          imp.xfer[0] +
          '", moved money from your own account. They are not income, so they are left out.'
      ]);
    var sm = Object.keys(imp.mer)
      .map(function (k) {
        var r = Object.keys(imp.mer[k].ex).sort(function (a, b) {
          return b.length - a.length;
        })[0];
        return [r, k];
      })
      .filter(function (p) {
        return p[0].toLowerCase() !== p[1].toLowerCase();
      })
      .sort(function (a, b) {
        return b[0].length - a[0].length;
      })
      .slice(0, 3);
    L.push([
      'Cleaned merchant names',
      plural(imp.tx.length, 'transaction') +
        ' grouped into ' +
        plural(s.merchants, 'merchant') +
        '.' +
        (sm.length
          ? ' For example ' +
            sm
              .map(function (p) {
                return '"' + p[0] + '" → ' + p[1];
              })
              .join('; ') +
            '.'
          : '')
    ]);
    var n = { learned: 0, name: 0, rule: 0, none: 0 };
    Object.keys(imp.src).forEach(function (k) {
      n[imp.src[k]]++;
    });
    L.push([
      'Suggested categories',
      [
        n.learned ? plural(n.learned, 'merchant') + ' reused a category from your budget' : '',
        n.name ? plural(n.name, 'merchant') + ' matched a category name' : '',
        n.rule ? plural(n.rule, 'merchant') + ' matched a keyword rule' : '',
        n.none ? plural(n.none, 'merchant') + ' left in Other' : ''
      ]
        .filter(String)
        .join(', ') + '.'
    ]);
    return L;
  }
  function impStats() {
    var s = imp.s,
      tot = 0,
      ok = 0,
      oth = 0,
      spend = 0,
      chg = 0,
      mo = {};
    Object.keys(imp.auto).forEach(function (k) {
      var o = imp.mer[k];
      tot += o.n;
      if (imp.cat[k] === imp.auto[k]) ok += o.n;
      else chg++;
      spend += o.net;
      if (imp.cat[k] === 'Other') oth += o.net;
    });
    imp.tx.forEach(function (t) {
      mo[t.ym] = 1;
    });
    return [
      ['Rows read', s.read],
      ['Transactions kept', imp.tx.length],
      ['Rows skipped', s.bad],
      ['Duplicates removed', s.dup],
      ['Merchants found', s.merchants],
      ['Months covered', Object.keys(mo).length],
      ['Suggestions you kept', tot ? Math.round((ok / tot) * 100) + '% (' + chg + ' changed)' : 'n/a'],
      ['Spending left in Other', spend > 0 ? Math.round((oth / spend) * 100) + '%' : 'n/a']
    ]
      .map(function (r) {
        return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
      })
      .join('');
  }
  // Accuracy on a labelled test set: runs the whole pipeline on each statement, with no review and no learned categories,
  // and compares every transaction's suggested category with its label.
  function impEval(set) {
    var keep = imp,
      R = {
        files: [],
        conf: {},
        err: {},
        all: [0, 0],
        dev: [0, 0],
        holdout: [0, 0],
        imported: [0, 0],
        income: [0, 0],
        xfer: [0, 0],
        months: [0, 0]
      };
    Object.keys(set.files).forEach(function (fn) {
      imp = {
        rows: [],
        hdr: [],
        tx: [],
        mer: {},
        auto: {},
        cat: {},
        map: null,
        s: null,
        dmy: false,
        quiet: true,
        noLearn: true
      };
      impLoad(set.files[fn]);
      var kept = {},
        sp = {},
        T = set.truth[fn],
        F = {
          name: fn,
          format: T.format,
          truth: T.transactions,
          kept: imp.tx.length,
          dup: imp.s ? imp.s.dup : 0,
          dupTruth: T.duplicates,
          skipped: imp.s ? imp.s.bad : 0,
          xfer: imp.xfer.length,
          acc: [0, 0],
          months: [0, 0]
        };
      imp.tx.forEach(function (t) {
        (kept[t.raw] = kept[t.raw] || []).push(t);
        if (!isInc(imp.mer[t.nm])) sp[t.ym] = (sp[t.ym] || 0) + t.sp;
      });
      set.labels.forEach(function (l) {
        if (l[0] !== fn) return;
        var k = kept[l[1]] || [],
          used = Math.min(k.length, l[5]),
          i,
          p;
        if (l[4] === 'income') {
          R.income[1] += l[5];
          for (i = 0; i < used; i++) if (isInc(imp.mer[k[i].nm])) R.income[0]++;
          return;
        }
        if (l[4] === 'card-payment') {
          R.xfer[1] += l[5];
          R.xfer[0] += l[5] - used;
          return;
        }
        for (i = 0; i < l[5]; i++) {
          p = i < used ? (isInc(imp.mer[k[i].nm]) ? 'Income' : imp.auto[k[i].nm] || 'Other') : 'Not imported';
          var ok = p === l[2] ? 1 : 0,
            row = R.conf[l[2]] || (R.conf[l[2]] = {});
          row[p] = (row[p] || 0) + 1;
          R.all[0] += ok;
          R.all[1]++;
          R[l[3]][0] += ok;
          R[l[3]][1]++;
          F.acc[0] += ok;
          F.acc[1]++;
          if (p !== 'Not imported') {
            R.imported[0] += ok;
            R.imported[1]++;
          }
          if (!ok) {
            var ek = l[6] + '|' + l[2] + '|' + p,
              e = R.err[ek] || (R.err[ek] = { merchant: l[6], truth: l[2], pred: p, n: 0, ex: l[1], split: l[3] });
            e.n++;
          }
        }
      });
      Object.keys(T.net_spending_by_month).forEach(function (mo) {
        var ok = Math.abs((sp[mo] || 0) - T.net_spending_by_month[mo]) < 0.011;
        F.months[0] += ok;
        F.months[1]++;
        R.months[0] += ok;
        R.months[1]++;
      });
      R.files.push(F);
    });
    imp = keep;
    var cats = Object.keys(R.conf);
    R.perCat = CATS.filter(function (c) {
      return R.conf[c];
    }).map(function (c) {
      var row = R.conf[c],
        tp = row[c] || 0,
        sup = 0,
        pp = 0;
      Object.keys(row).forEach(function (k) {
        sup += row[k];
      });
      cats.forEach(function (t) {
        pp += R.conf[t][c] || 0;
      });
      var P = pp ? tp / pp : 0,
        Rc = sup ? tp / sup : 0;
      return { cat: c, support: sup, precision: P, recall: Rc, f1: P + Rc ? (2 * P * Rc) / (P + Rc) : 0 };
    });
    R.errors = Object.keys(R.err)
      .map(function (k) {
        return R.err[k];
      })
      .sort(function (a, b) {
        return b.n - a.n;
      });
    return R;
  }
  /* csv-pipeline:end */
  function impRender() {
    var b = document.getElementById('impBody'),
      H = imp.hdr,
      m = imp.map;
    function opt(sel, none) {
      return (
        (none ? '<option value="-1"' + (sel < 0 ? ' selected' : '') + '>(none)</option>' : '') +
        H.map(function (h, i) {
          return (
            '<option value="' +
            i +
            '"' +
            (i === sel ? ' selected' : '') +
            '>' +
            esc(h || 'Column ' + (i + 1)) +
            '</option>'
          );
        }).join('')
      );
    }
    function yn(k, a, b2) {
      return (
        '<option value="1"' +
        (m[k] ? ' selected' : '') +
        '>' +
        a +
        '</option><option value="0"' +
        (m[k] ? '' : ' selected') +
        '>' +
        b2 +
        '</option>'
      );
    }
    function ch(k, o) {
      return Object.keys(o)
        .map(function (v) {
          return '<option value="' + v + '"' + (m[k] === v ? ' selected' : '') + '>' + o[v] + '</option>';
        })
        .join('');
    }
    var h =
      '<div class="fc-in"><label>Date column<select class="imp-sel" data-im="d">' +
      opt(m.d) +
      '</select></label><label>Description column<select class="imp-sel" data-im="t">' +
      opt(m.t) +
      '</select></label><label>Amount (or debit) column<select class="imp-sel" data-im="a">' +
      opt(m.a) +
      '</select></label><label>Credit column (optional)<select class="imp-sel" data-im="c">' +
      opt(m.c, 1) +
      '</select></label><label>Debit/credit type column (optional)<select class="imp-sel" data-im="ty">' +
      opt(m.ty, 1) +
      '</select></label><label>Spending appears as<select class="imp-sel" data-im="neg">' +
      yn('neg', 'Negative numbers', 'Positive numbers') +
      '</select></label><label>Date order<select class="imp-sel" data-im="ord">' +
      ch('ord', {
        auto: 'Detect (' + (imp.dmy ? 'day' : 'month') + ' first)',
        mdy: 'Month first (MM/DD)',
        dmy: 'Day first (DD/MM)'
      }) +
      '</select></label><label>Decimal separator<select class="imp-sel" data-im="dec">' +
      ch('dec', {
        auto: 'Detect (' + (imp.dec === ',' ? 'comma' : 'point') + ')',
        '.': 'Point (1,234.56)',
        ',': 'Comma (1.234,56)'
      }) +
      '</select></label><label>Duplicate rows<select class="imp-sel" data-im="dup">' +
      yn('dup', 'Remove exact duplicates', 'Keep all rows') +
      '</select></label></div>';
    var lg =
      '<details class="implog" open><summary>Cleaning steps applied</summary><ol>' +
      imp.log
        .map(function (x) {
          return '<li><b>' + esc(x[0]) + '.</b> ' + esc(x[1]) + '</li>';
        })
        .join('') +
      '</ol></details>';
    var rows = Object.keys(imp.mer)
      .sort(function (a, b2) {
        return Math.abs(imp.mer[b2].net) - Math.abs(imp.mer[a].net);
      })
      .map(function (k) {
        var o = imp.mer[k],
          src = { learned: 'from your budget', name: 'category name', rule: 'keyword rule', none: 'no match' }[
            imp.src[k]
          ];
        return (
          '<tr><td>' +
          esc(k) +
          '<span class="pi" title="' +
          esc(Object.keys(o.ex).slice(0, 4).join('\n')) +
          '">' +
          esc(Object.keys(o.ex)[0].slice(0, 38)) +
          '</span></td><td>' +
          o.n +
          '</td><td>' +
          money(Math.round(Math.abs(o.net) * 100) / 100) +
          '</td><td>' +
          (isInc(o)
            ? 'Income'
            : '<select class="imp-sel" data-m="' +
              esc(k) +
              '" aria-label="Category for ' +
              esc(k) +
              '">' +
              CATS.map(function (c) {
                return '<option' + (c === imp.cat[k] ? ' selected' : '') + '>' + esc(c) + '</option>';
              }).join('') +
              '</select><span class="pi">' +
              src +
              '</span>') +
          '</td></tr>'
        );
      })
      .join('');
    b.innerHTML =
      h +
      lg +
      '<div class="totals" id="impStats">' +
      impStats() +
      '</div><p class="sub" style="margin:14px 0 6px">Review the suggested categories below before importing. "Suggestions you kept" shows how many of the automatic guesses you left unchanged, so it falls as you correct merchants. For a measured accuracy, see the accuracy check below.</p><div class="scroll" style="max-height:320px;overflow-y:auto"><table class="cmp"><tr><th>Merchant</th><th>Txns</th><th>Total</th><th>Category</th></tr>' +
      rows +
      '</table></div><div class="toolbar" style="padding-top:14px"><button class="btn inc" type="button" id="impGo">Import into my budget</button></div><div id="impMsg" class="status"></div>';
  }
  function impGo() {
    var by = {},
      nI = 0,
      nU = 0;
    imp.tx.forEach(function (t) {
      var inc = isInc(imp.mer[t.nm]),
        b = by[t.ym] || (by[t.ym] = {}),
        k = (inc ? 'i|' : 'e|') + t.nm;
      b[k] = (b[k] || 0) + Math.round(t.sp * 100); // whole cents
    });
    var yms = Object.keys(by).sort();
    if (!yms.length) return;
    yms.forEach(function (ym) {
      var mo = data.months.filter(function (x) {
        return x.ym === ym;
      })[0];
      if (!mo) {
        mo = { id: uid(), ym: ym, name: ymLabel(ym), income: [], expenses: [] };
        data.months.push(mo);
      }
      Object.keys(by[ym]).forEach(function (k) {
        var inc = k.charAt(0) === 'i',
          nm = k.slice(2),
          v = (inc ? -by[ym][k] : by[ym][k]) / 100;
        if (v <= 0) return;
        var list = inc ? mo.income : mo.expenses,
          ex = list.filter(function (x) {
            return x.name.toLowerCase() === nm.toLowerCase();
          })[0];
        if (ex) {
          ex.amt = v;
          if (!inc) ex.cat = imp.cat[nm];
          nU++;
        } else {
          var it = { id: uid(), name: nm, amt: v };
          if (!inc) it.cat = imp.cat[nm];
          list.push(it);
          nI++;
        }
      });
    });
    data.months.sort(function (a, b) {
      return (a.ym || '') < (b.ym || '') ? -1 : 1;
    });
    switchTo(
      data.months.filter(function (x) {
        return x.ym === yms[yms.length - 1];
      })[0].id
    );
    var el = document.getElementById('impMsg');
    el.className = 'status ok';
    el.textContent =
      'Imported ' +
      imp.tx.length +
      ' transactions into ' +
      yms.length +
      ' month(s): ' +
      nI +
      ' items added, ' +
      nU +
      ' existing items updated.';
  }
  // ---------------------------------------------------------------------------
  // 10. Accuracy check on the labelled test set
  // Runs the import pipeline on five synthetic statements and compares every suggestion with its label.
  // ---------------------------------------------------------------------------
  var TESTSET = null;
  try {
    TESTSET = JSON.parse(document.getElementById('impTestSet').textContent);
  } catch (e) {}
  function tsSet() {
    var o = {
      files: TESTSET.files,
      truth: TESTSET.truth,
      labels: TESTSET.labels.map(function (l) {
        return [TESTSET.names[l[0]], l[1], l[2], l[3], l[4], l[5], l[6]];
      })
    };
    o.names = TESTSET.names;
    return o;
  }
  function pc(a, b) {
    return b ? Math.round((a / b) * 1000) / 10 + '%' : 'n/a';
  }
  function evalRender() {
    var R = impEval(tsSet()),
      el = document.getElementById('evalOut'),
      B = TESTSET.baseline,
      cols = CATS.filter(function (c) {
        return R.conf[c];
      }).concat(['Income', 'Not imported']);
    var h =
      '<div class="totals"><div><span>Category accuracy, all ' +
      R.all[1] +
      ' spending transactions</span><b>' +
      pc(R.all[0], R.all[1]) +
      '</b></div><div><span>Holdout merchants only (' +
      R.holdout[1] +
      ')</span><b>' +
      pc(R.holdout[0], R.holdout[1]) +
      '</b></div><div><span>Income rows recognised</span><b>' +
      R.income[0] +
      ' / ' +
      R.income[1] +
      '</b></div><div><span>Months where spending matches to the cent</span><b>' +
      R.months[0] +
      ' / ' +
      R.months[1] +
      '</b></div></div>';
    if (B)
      h +=
        '<p class="sub" style="margin:12px 0 0">On the same files the previous importer scored ' +
        B.v1 +
        '% (it could not read the German, tab-separated and preamble files), and the new cleaning with the old keyword rules scores ' +
        B.v2clean +
        '%. Holdout merchants were never used to tune the rules.</p>';
    h +=
      '<h3>By statement</h3><div class="scroll"><table class="cmp"><tr><th>Statement</th><th>Transactions</th><th>Imported</th><th>Duplicates removed</th><th>Rows skipped</th><th>Category accuracy</th><th>Months matched</th><th></th></tr>' +
      R.files
        .map(function (F, i) {
          return (
            '<tr><td>' +
            esc(F.name) +
            '<span class="pi" style="display:block;margin:0;white-space:normal">' +
            esc(F.format) +
            '</span></td><td>' +
            F.truth +
            '</td><td>' +
            F.kept +
            (F.xfer ? ' + ' + F.xfer + ' transfer' : '') +
            '</td><td>' +
            F.dup +
            ' of ' +
            F.dupTruth +
            '</td><td>' +
            F.skipped +
            '</td><td>' +
            pc(F.acc[0], F.acc[1]) +
            '</td><td>' +
            F.months[0] +
            ' / ' +
            F.months[1] +
            '</td><td style="white-space:nowrap"><button type="button" class="tab-x" data-open="' +
            i +
            '">Open in importer</button> <button type="button" class="tab-x" data-copy="' +
            i +
            '">Copy file</button></td></tr>'
          );
        })
        .join('') +
      '</table></div>';
    h +=
      '<h3>By category</h3><div class="scroll"><table class="cmp"><tr><th>Category</th><th>Transactions</th><th>Precision</th><th>Recall</th><th>F1</th></tr>' +
      R.perCat
        .map(function (c) {
          return (
            '<tr><td>' +
            esc(c.cat) +
            '</td><td>' +
            c.support +
            '</td><td>' +
            pc(c.precision, 1) +
            '</td><td>' +
            pc(c.recall, 1) +
            '</td><td>' +
            pc(c.f1, 1) +
            '</td></tr>'
          );
        })
        .join('') +
      '</table></div>';
    h +=
      '<h3>Confusion matrix</h3><p class="sub" style="margin:0 0 8px">Rows are the labelled category, columns the suggestion. Shading shows the share of each row.</p><div class="scroll"><table class="cmp cm"><tr><th>Label \\ Suggested</th>' +
      cols
        .map(function (c) {
          return '<th>' + esc(c) + '</th>';
        })
        .join('') +
      '</tr>' +
      CATS.filter(function (c) {
        return R.conf[c];
      })
        .map(function (t) {
          var row = R.conf[t],
            tot = 0;
          Object.keys(row).forEach(function (k) {
            tot += row[k];
          });
          return (
            '<tr><td>' +
            esc(t) +
            '</td>' +
            cols
              .map(function (p) {
                var v = row[p] || 0,
                  a = tot ? v / tot : 0;
                return (
                  '<td style="background:' +
                  (v
                    ? (p === t ? 'rgba(31,138,112,' : 'rgba(217,63,42,') + (0.12 + a * 0.6).toFixed(2) + ')'
                    : 'transparent') +
                  '">' +
                  (v || '') +
                  '</td>'
                );
              })
              .join('') +
            '</tr>'
          );
        })
        .join('') +
      '</table></div>';
    h +=
      '<h3>Biggest mistakes</h3><ul class="tips" style="margin:0">' +
      (R.errors.length
        ? R.errors
            .slice(0, 8)
            .map(function (e) {
              return (
                '<li class="tip-i" style="border:0;display:block">' +
                esc(e.merchant) +
                ' (' +
                e.split +
                '): labelled ' +
                esc(e.truth) +
                ', suggested ' +
                esc(e.pred) +
                ', ' +
                plural(e.n, 'transaction') +
                '. Example "' +
                esc(e.ex) +
                '"</li>'
              );
            })
            .join('')
        : '<li>None.</li>') +
      '</ul>';
    el.innerHTML = h;
  }
  document.getElementById('impFile').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      impLoad(String(r.result));
    };
    r.readAsText(f);
    e.target.value = '';
  });
  document.getElementById('impDemo').addEventListener('click', function () {
    impLoad(sampleCSV());
  });
  document.getElementById('impBody').addEventListener('change', function (e) {
    var t = e.target;
    if (t.hasAttribute('data-im')) {
      var k = t.getAttribute('data-im');
      imp.map[k] = k === 'neg' || k === 'dup' ? t.value === '1' : k === 'ord' || k === 'dec' ? t.value : +t.value;
      impProcess();
    } else if (t.hasAttribute('data-m')) {
      imp.cat[t.getAttribute('data-m')] = t.value;
      document.getElementById('impStats').innerHTML = impStats();
    }
  });
  document.getElementById('impBody').addEventListener('click', function (e) {
    if (e.target.id === 'impGo') impGo();
  });
  if (TESTSET) {
    document
      .getElementById('importer')
      .insertAdjacentHTML(
        'beforeend',
        '<details class="implog" id="evalBox" style="margin-top:18px"><summary>Accuracy check on a labelled test set</summary><p class="sub" style="margin:10px 0">Five synthetic statements in different bank export formats (' +
          TESTSET.n +
          ' transactions, no real data), each transaction labelled by hand with its correct category. The check runs the full pipeline on each file with no review and no learned categories, then compares every suggestion with its label.</p><div class="toolbar"><button class="btn inc" type="button" id="evalRun">Run the accuracy check</button><button class="tab-x" type="button" id="evalCopy">Copy labels.csv</button></div><div id="evalOut"></div></details>'
      );
    document.getElementById('evalRun').addEventListener('click', evalRender);
    function copy(t, b) {
      try {
        navigator.clipboard.writeText(t).then(
          function () {
            b.textContent = 'Copied';
          },
          function () {
            b.textContent = 'Copy not allowed here';
          }
        );
      } catch (e) {
        b.textContent = 'Copy not allowed here';
      }
    }
    document.getElementById('evalCopy').addEventListener('click', function (e) {
      copy(TESTSET.labelsCsv, e.target);
    });
    document.getElementById('evalOut').addEventListener('click', function (e) {
      var c = e.target.closest('[data-copy]');
      if (c) {
        copy(TESTSET.files[TESTSET.names[+c.getAttribute('data-copy')]], c);
        return;
      }
      var b = e.target.closest('[data-open]');
      if (!b) return;
      impLoad(TESTSET.files[TESTSET.names[+b.getAttribute('data-open')]]);
      document.getElementById('importer').scrollIntoView({ behavior: 'smooth' });
    });
  }

  // ---------------------------------------------------------------------------
  // 11. 12-month forecast
  // Balance projection from the picked month, with income and expense growth, a what-if cut and trips.
  // ---------------------------------------------------------------------------
  var fc = data.fc || (data.fc = { bal: 0, gi: 2, ge: 3 }),
    FK = ['bal', 'gi', 'ge'],
    WK = ['inc', 'rent', 'other'],
    RENT_CAT = 'Rent & fees',
    N_FC = 12;
  // Older saves had one "cut expenses by %" what-if; it carries over as the Other spending slider.
  if (!fc.wi) fc.wi = { inc: 0, rent: 0, other: fc.cut === undefined ? -10 : -(+fc.cut || 0) };
  delete fc.cut;
  FK.forEach(function (k) {
    document.getElementById('fc-' + k).value = fc[k];
  });
  function m2(n) {
    return (n < 0 ? '-' : '') + money(Math.abs(n));
  }
  function round2(v) {
    return Math.round(v * 100) / 100;
  }
  function pctSigned(v) {
    return (v > 0 ? '+' : '') + round2(v) + '%';
  }
  function shortLbl(ym) {
    var p = ym.split('-');
    return new Date(+p[0], +p[1] - 1, 1).toLocaleString(undefined, { month: 'short', year: '2-digit' });
  }
  function readInputs() {
    FK.forEach(function (k) {
      var v = parseFloat(document.getElementById('fc-' + k).value);
      fc[k] = isNaN(v) ? 0 : v;
    });
  }
  // A what-if can be set by its slider, its percent box or its dollar box. fc.wi keeps the percentage;
  // the sliders can't, because they stop at 50% either way and move in whole steps.
  function readWhatIf(el) {
    var m = /^wi-(inc|rent|other)(-pct|-amt)?$/.exec(el.id),
      v = parseFloat(el.value);
    if (!m || isNaN(v)) return; // empty or half-typed: keep the last value
    var p =
      m[2] === '-amt' ? pctForAmount(v, whatIf(state.income, state.expenses, catOf, RENT_CAT, {})[m[1]]) : clampPct(v);
    if (p !== null) fc.wi[m[1]] = p;
  }
  // Show the same value in all three controls, leaving alone the box being typed in.
  function showWhatIf(k, amount, hasBase) {
    var put = function (id, v) {
      var el = document.getElementById(id);
      if (el !== document.activeElement) el.value = v;
    };
    document.getElementById('wi-' + k).value = fc.wi[k];
    put('wi-' + k + '-pct', round2(fc.wi[k]));
    put('wi-' + k + '-amt', hasBase ? amount : '');
    document.getElementById('wi-' + k + '-amt').disabled = !hasBase;
  }
  function forecast() {
    var out = document.getElementById('fcSvg');
    if (!out) return;
    readInputs();
    save();
    var n = N_FC,
      inc = sum(state.income),
      exp = sum(state.expenses),
      wi = whatIf(state.income, state.expenses, catOf, RENT_CAT, fc.wi);
    var yms = [],
      ym = state.ym || ymNow();
    for (var i = 0; i < n; i++) {
      ym = ymNext(ym);
      yms.push(ym);
    }
    var trips = tripOutflows(data.trips, yms),
      tripSum = trips.reduce(function (a, b) {
        return a + b;
      }, 0);
    showClosingBalanceLink();
    var base = series(inc, exp, fc.gi, fc.ge, n, fc.bal, trips),
      alt = series(wi.inc, wi.exp, fc.gi, fc.ge, n, fc.bal, trips);
    // Backtest on the months up to the picked one; with 3 or more misses it sizes the likely range.
    var bt = backtest(netHistory(data.months, state.ym), fc.gi, fc.ge),
      band = bt.n >= 3 ? forecastBand(base, bt.rmse) : null;
    // A third path: spending follows each category's trend (js/trends.js), income as above.
    var tr = spendingTrends(data.months, catOf, { lastYm: state.ym, budget: FL.budget, now: byCatNow(), h: n }),
      trendBal = tr.enough ? trendBalance(fc.bal, inc, fc.gi, tr.projected, trips) : null;
    var W = 640,
      H = 260,
      L = 62,
      R = 16,
      T = 16,
      B = 32,
      all = base.concat(alt, trendBal || [], [0, fc.bal]);
    if (band)
      band.forEach(function (b) {
        all.push(b.lo, b.hi);
      });
    var mn = Math.min.apply(null, all),
      mx = Math.max.apply(null, all);
    if (mx === mn) mx = mn + 1;
    function X(i) {
      return L + (W - L - R) * (n > 1 ? i / (n - 1) : 0.5);
    }
    function Y(v) {
      return T + (H - T - B) * (1 - (v - mn) / (mx - mn));
    }
    function line(a, col, dash) {
      return (
        '<polyline fill="none" style="stroke:' +
        col +
        '" stroke-width="2.5" ' +
        (dash ? 'stroke-dasharray="' + (dash === true ? '6 4' : dash) + '" ' : '') +
        'points="' +
        a
          .map(function (v, i) {
            return X(i) + ',' + Y(v);
          })
          .join(' ') +
        '"/>'
      );
    }
    function txt(x, y, t, an) {
      return (
        '<text x="' +
        x +
        '" y="' +
        y +
        '" font-size="11" text-anchor="' +
        (an || 'middle') +
        '" style="fill:var(--muted)">' +
        t +
        '</text>'
      );
    }
    var s = '<rect width="640" height="260" fill="transparent"/>';
    // The likely range: top edge left to right, then bottom edge right to left, as one shape.
    if (band)
      s +=
        '<polygon class="fc-band" points="' +
        band
          .map(function (b, i) {
            return X(i) + ',' + Y(b.hi);
          })
          .concat(
            band
              .map(function (b, i) {
                return X(i) + ',' + Y(b.lo);
              })
              .reverse()
          )
          .join(' ') +
        '"/>';
    s +=
      '<line x1="' +
      L +
      '" x2="' +
      (W - R) +
      '" y1="' +
      Y(0) +
      '" y2="' +
      Y(0) +
      '" style="stroke:var(--line)" stroke-width="1.5"/>';
    s += txt(L - 6, Y(mx) + 4, m2(Math.round(mx)), 'end') + txt(L - 6, Y(mn) + 4, m2(Math.round(mn)), 'end');
    if (mn < 0 && mx > 0) s += txt(L - 6, Y(0) + 4, '$0', 'end');
    [0, Math.floor((n - 1) / 2), n - 1]
      .filter(function (v, j, a) {
        return a.indexOf(v) === j;
      })
      .forEach(function (i) {
        s += txt(X(i), H - 10, shortLbl(yms[i]));
      });
    s +=
      (trendBal ? line(trendBal, 'var(--focus)', '2 5') : '') + line(base, 'var(--ink)') + line(alt, 'var(--ok)', true);
    s +=
      base
        .map(function (v, i) {
          return '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="3" style="fill:var(--ink)"/>';
        })
        .join('') +
      alt
        .map(function (v, i) {
          return '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="2.5" style="fill:var(--ok)"/>';
        })
        .join('');
    var neg = firstNegative(base);
    if (neg >= 0) s += '<circle cx="' + X(neg) + '" cy="' + Y(base[neg]) + '" r="5" style="fill:var(--warn)"/>';
    trips.forEach(function (v, i) {
      if (v > 0)
        s +=
          '<rect class="trip" x="' +
          (X(i) - 7) +
          '" y="' +
          (H - B + 3) +
          '" width="14" height="5" rx="2"><title>' +
          ymLabel(yms[i]) +
          ': planned trips ' +
          money(Math.round(v)) +
          '</title></rect>';
    });
    fcView = {
      n: n,
      L: L,
      R: R,
      W: W,
      T: T,
      H: H,
      B: B,
      base: base,
      alt: alt,
      band: band,
      trend: trendBal,
      yms: yms,
      X: X,
      Y: Y
    };
    var tipH = 64 + (band ? 18 : 0) + (trendBal ? 18 : 0);
    s +=
      '<g id="fcHover" style="display:none;pointer-events:none"><line id="fhL" y1="' +
      T +
      '" y2="' +
      (H - B) +
      '" style="stroke:var(--muted)" stroke-dasharray="3 3"/><circle id="fhB" r="5.5" style="fill:var(--ink)"/><circle id="fhA" r="5.5" style="fill:var(--ok)"/><g id="fhT"><rect width="196" height="' +
      tipH +
      '" rx="8" style="fill:var(--panel);stroke:var(--line)"/><text id="fh1" x="10" y="19" font-size="12" font-weight="700" style="fill:var(--ink)"></text><text id="fh2" x="10" y="37" font-size="12" style="fill:var(--ink)"></text><text id="fh3" x="10" y="54" font-size="12" style="fill:var(--ok)"></text><text id="fh4" x="10" y="72" font-size="12" style="fill:var(--muted)"></text><text id="fh5" x="10" y="' +
      (band ? 90 : 72) +
      '" font-size="12" style="fill:var(--focus)"></text></g></g>';
    out.innerHTML = s;
    var net = inc - exp,
      end = base[n - 1],
      st = document.getElementById('fcStatus');
    if (neg >= 0) {
      st.className = 'status over';
      st.textContent = 'At this pace your balance first goes negative in ' + ymLabel(yms[neg]) + '.';
    } else {
      st.className = 'status ok';
      st.textContent =
        'Your balance stays positive for the next ' +
        n +
        ' months, ending at ' +
        m2(Math.round(end)) +
        (band
          ? ' (likely between ' + m2(Math.round(band[n - 1].lo)) + ' and ' + m2(Math.round(band[n - 1].hi)) + ')'
          : '') +
        '.';
    }
    var big = state.expenses.slice().sort(function (a, b) {
      return b.amt - a.amt;
    })[0];
    document.getElementById('fcBase').textContent =
      'Projected from the month selected above (' +
      state.name +
      '). Switch months to forecast from a different baseline.';
    document.getElementById('fcStats').innerHTML = [
      ['Monthly net now', m2(Math.round(net))],
      ['Savings rate', inc ? Math.round((net / inc) * 100) + '%' : 'n/a'],
      ['Balance in ' + n + ' mo.', m2(Math.round(end))],
      band
        ? ['Likely range in ' + n + ' mo.', m2(Math.round(band[n - 1].lo)) + ' to ' + m2(Math.round(band[n - 1].hi))]
        : ['Likely range', 'needs 4 months'],
      ['Planned trips, next ' + n + ' mo.', money(Math.round(tripSum))],
      [
        'Largest expense',
        big ? esc(big.name) + (inc ? ' (' + Math.round((big.amt / inc) * 100) + '% of income)' : '') : 'n/a'
      ]
    ]
      .map(function (r) {
        return '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>';
      })
      .join('');
    renderBacktest(bt);
    renderTrends(tr, inc, exp, base, trendBal, yms);
    renderWhatIf(inc, exp, wi, base, alt, neg);
    // The same projection month by month, for exact figures and for readers who can't use the chart.
    document.getElementById('fcTable').innerHTML =
      '<table class="cmp"><tr><th>Month</th><th>Money in</th><th>Money out</th><th>Trips</th><th>Balance</th>' +
      (band ? '<th>Likely range (80%)</th>' : '') +
      '<th>What-if</th>' +
      (trendBal ? '<th>Spending if trends continue</th><th>Balance if trends continue</th>' : '') +
      '</tr>' +
      yms
        .map(function (ym, i) {
          var k = i + 1;
          return (
            '<tr><td>' +
            ymLabel(ym) +
            '</td><td>' +
            money(Math.round(inc * Math.pow(1 + fc.gi / 100, k / 12))) +
            '</td><td>' +
            money(Math.round(exp * Math.pow(1 + fc.ge / 100, k / 12))) +
            '</td><td>' +
            (trips[i] ? money(Math.round(trips[i])) : '—') +
            '</td><td>' +
            m2(Math.round(base[i])) +
            '</td>' +
            (band ? '<td>' + m2(Math.round(band[i].lo)) + ' to ' + m2(Math.round(band[i].hi)) + '</td>' : '') +
            '<td>' +
            m2(Math.round(alt[i])) +
            '</td>' +
            (trendBal
              ? '<td>' + money(Math.round(tr.projected[i].value)) + '</td><td>' + m2(Math.round(trendBal[i])) + '</td>'
              : '') +
            '</tr>'
          );
        })
        .join('') +
      '</table>';
  }
  function firstNegative(a) {
    for (var j = 0; j < a.length; j++) if (a[j] < 0) return j;
    return -1;
  }
  // The picked month's spending by category, which the forecast repeats.
  function byCatNow() {
    var o = {};
    state.expenses.forEach(function (x) {
      var c = catOf(x);
      o[c] = (o[c] || 0) + toCents(x.amt);
    });
    Object.keys(o).forEach(function (c) {
      o[c] /= 100;
    });
    return o;
  }
  // "+$12 a month", "-$5 a month", "no change".
  function perMonth(v) {
    var r = Math.round(v);
    return r === 0 ? 'no change' : (r > 0 ? '+' : '-') + money(Math.abs(r)) + ' a month';
  }
  // Spending trends by category, how well trend lines have predicted your months, and suggestions
  // from js/advisor.js. The figures the suggestions are based on are shown too, exactly as the
  // iPhone app's AI adviser would send them, so nothing about the advice is hidden.
  function renderTrends(tr, inc, exp, base, trendBal, yms) {
    var st = document.getElementById('trStatus'),
      box = document.getElementById('trTable'),
      adv = document.getElementById('trAdvice'),
      bt = document.getElementById('trBacktest'),
      facts = document.getElementById('trFacts');
    if (!tr.enough) {
      st.textContent =
        'With 3 or more months up to the one you picked, this shows where each category is heading and suggests what to change.';
      box.innerHTML = adv.innerHTML = bt.innerHTML = facts.textContent = '';
      return;
    }
    var n = tr.h,
      sp = tr.spend,
      last = tr.projected[n - 1],
      neg = firstNegative(trendBal),
      b1 = sp.backtest;
    st.innerHTML =
      'Over your last <b>' +
      tr.n +
      ' months</b>, total spending changed by <b>' +
      perMonth(sp.slope) +
      '</b>' +
      (sp.clear
        ? ', a clear trend.'
        : ', which is within its normal month-to-month swing, so it may not be a real trend.') +
      ' Projected with <b>' +
      esc(tr.model.name) +
      '</b>' +
      (tr.model.perCategory
        ? ' (for each category, the most cautious choice that has predicted its own months about as well as the best)'
        : tr.model.scored
          ? ' (the most cautious choice that has predicted your own months about as well as the best)'
          : ' (there are no past months to test on yet, so no trend is assumed)') +
      ', spending reaches about <b>' +
      money(Math.round(last.value)) +
      '</b> a month by ' +
      esc(ymLabel(yms[n - 1])) +
      ' (80% range ' +
      money(Math.round(last.lo)) +
      ' to ' +
      money(Math.round(last.hi)) +
      '), and your balance after ' +
      n +
      ' months is <b>' +
      m2(Math.round(trendBal[n - 1])) +
      '</b> instead of ' +
      m2(Math.round(base[n - 1])) +
      (neg >= 0 ? ', going below $0 in ' + esc(ymLabel(yms[neg])) : '') +
      '. ' +
      (b1.n
        ? 'Tested on your own months, this projection missed the next month’s spending by <b>' +
          money(Math.round(b1.mae.tuned)) +
          '</b> on average, against ' +
          money(Math.round(b1.mae.trend)) +
          ' for a plain trend line, ' +
          money(Math.round(b1.mae.same)) +
          ' for “same as last month” and ' +
          money(Math.round(b1.mae.mean)) +
          ' for “average so far”' +
          (b1.best === 'tuned' ? '.' : ', so treat the projection as a rough guide rather than a prediction.') +
          (b1.n < 6 ? ' That test covers only ' + b1.n + ' months, so it is a rough check.' : '')
        : '');
    box.innerHTML =
      '<table class="cmp"><tr><th>Category</th><th>Average</th><th>This month</th><th>Trend</th><th>In ' +
      n +
      ' months, projected</th><th>Over ' +
      n +
      ' months vs this month</th><th>Budget</th></tr>' +
      tr.cats
        .map(function (c) {
          return (
            '<tr><td>' +
            esc(c.cat) +
            '</td><td>' +
            money(Math.round(c.avg)) +
            '</td><td>' +
            money(Math.round(c.now)) +
            '</td><td>' +
            perMonth(c.slope) +
            (c.direction === 'steady' ? (Math.round(c.slope) ? ' (not clear)' : '') : ', <b>' + c.direction + '</b>') +
            (Math.round(c.slopeUsed) !== Math.round(c.slope)
              ? ' <span class="sub">(projection uses ' + perMonth(c.slopeUsed) + ': ' + esc(c.model) + ')</span>'
              : '') +
            '</td><td>' +
            money(Math.round(c.last.value)) +
            ' <span class="sub">(' +
            money(Math.round(c.last.lo)) +
            ' to ' +
            money(Math.round(c.last.hi)) +
            ')</span></td><td>' +
            (Math.round(c.extra) > 0 ? '+' : '') +
            m2(Math.round(c.extra)) +
            '</td><td>' +
            (c.budget === null
              ? '—'
              : money(Math.round(c.budget)) +
                (c.crossesIn === 0
                  ? ', over now'
                  : c.crossesIn
                    ? ', passed in ' + esc(ymLabel(yms[c.crossesIn - 1]))
                    : '') +
                (c.overMonths
                  ? ' <span class="sub">(over in ' + c.overMonths + ' of ' + tr.n + ' months)</span>'
                  : '')) +
            '</td></tr>'
          );
        })
        .join('') +
      '</table>';
    var b3 = sp.backtest3,
      rowsOf = function (b, label) {
        return b.rows
          .map(function (r) {
            return (
              '<tr><td>' +
              esc(ymLabel(r.ym)) +
              '</td><td>' +
              label +
              '</td><td>' +
              money(Math.round(r.actual)) +
              '</td><td>' +
              money(Math.round(r.tuned)) +
              ' <span class="sub">(' +
              esc(r.tunedWith) +
              ')</span></td><td>' +
              money(Math.round(r.trend)) +
              '</td><td>' +
              money(Math.round(r.same)) +
              '</td><td>' +
              money(Math.round(r.mean)) +
              '</td></tr>'
            );
          })
          .join('');
      };
    bt.innerHTML = b1.n
      ? '<table class="cmp"><tr><th>Month predicted</th><th>How far ahead</th><th>Actual spending</th><th>This page’s projection</th><th>Plain trend line</th><th>Same as last month</th><th>Average so far</th></tr>' +
        rowsOf(b1, '1 month ahead') +
        rowsOf(b3, '3 months ahead') +
        '<tr><th scope="row">Typical miss</th><td>1 month ahead</td><td></td><td>' +
        money(Math.round(b1.mae.tuned)) +
        '</td><td>' +
        money(Math.round(b1.mae.trend)) +
        '</td><td>' +
        money(Math.round(b1.mae.same)) +
        '</td><td>' +
        money(Math.round(b1.mae.mean)) +
        '</td></tr>' +
        (b3.n
          ? '<tr><th scope="row">Typical miss</th><td>3 months ahead</td><td></td><td>' +
            money(Math.round(b3.mae.tuned)) +
            '</td><td>' +
            money(Math.round(b3.mae.trend)) +
            '</td><td>' +
            money(Math.round(b3.mae.same)) +
            '</td><td>' +
            money(Math.round(b3.mae.mean)) +
            '</td></tr>'
          : '') +
        '</table>'
      : '<p class="sub">Needs 4 or more months.</p>';
    var f = adviceFacts(tr, {
      ym: state.ym,
      income: inc,
      spending: exp,
      fund: +FL.fund || 0,
      balanceRepeat: base[n - 1],
      balanceTrend: trendBal[n - 1],
      belowZeroTrend: neg >= 0 ? yms[neg] : null
    });
    adv.innerHTML = ruleAdvice(f)
      .map(function (a) {
        return '<li><b>' + esc(a.title) + '.</b> ' + esc(a.detail) + '</li>';
      })
      .join('');
    facts.textContent = JSON.stringify(f, null, 2);
  }
  // How accurate this kind of forecast has been on your own months, in plain words and as a table.
  function renderBacktest(bt) {
    var p = document.getElementById('fcAcc'),
      tbl = document.getElementById('fcBacktest');
    if (bt.n < 3) {
      p.textContent =
        'Backtest: ' +
        (bt.n ? bt.n + ' past ' + (bt.n === 1 ? 'month' : 'months') + ' so far. ' : '') +
        'With 4 or more months up to the one you picked, this shows how far the forecast has been off and shades a likely range around it.';
      tbl.innerHTML = '';
      tbl.parentNode.hidden = !bt.n;
    } else {
      var worst = bt.rows.reduce(function (a, r) {
        return Math.abs(r.error) > Math.abs(a.error) ? r : a;
      });
      p.innerHTML =
        'Backtest on your last <b>' +
        bt.n +
        ' months</b>: predicting each month from the one before missed your net cash flow by <b>' +
        money(Math.round(bt.mae)) +
        '</b> on average (largest miss ' +
        money(Math.round(Math.abs(worst.error))) +
        ' in ' +
        esc(ymLabel(worst.ym)) +
        '). The shaded band is where your balance would land 8 times in 10 if future months vary as much as past ones. ' +
        'Checked by leaving each month out in turn: <b>' +
        bt.loo.inside +
        ' of ' +
        bt.loo.n +
        '</b> past months fell inside the range built from the other months.';
      tbl.parentNode.hidden = false;
    }
    if (!bt.n) return;
    tbl.innerHTML =
      '<table class="cmp"><tr><th>Month</th><th>Forecast net</th><th>Actual net</th><th>Miss</th></tr>' +
      bt.rows
        .map(function (r) {
          return (
            '<tr><td>' +
            esc(ymLabel(r.ym)) +
            '</td><td>' +
            m2(Math.round(r.predicted)) +
            '</td><td>' +
            m2(Math.round(r.actual)) +
            '</td><td>' +
            (r.error > 0 ? '+' : '') +
            m2(Math.round(r.error)) +
            '</td></tr>'
          );
        })
        .join('') +
      '</table>';
  }
  // The what-if panel: each slider's effect in dollars, and the month, runway and forecast it leads to.
  function renderWhatIf(inc, exp, wi, base, alt, neg) {
    var now = whatIf(state.income, state.expenses, catOf, RENT_CAT, {}),
      rentNow = now.rent;
    var labels = {
      inc: money(Math.round(wi.inc)) + ' a month',
      rent: rentNow ? money(Math.round(wi.rent)) + ' a month' : 'no ' + RENT_CAT + ' items this month',
      other: money(Math.round(wi.other)) + ' a month'
    };
    WK.forEach(function (k) {
      showWhatIf(k, wi[k], now[k] > 0);
      var t = pctSigned(fc.wi[k]) + ', ' + labels[k];
      document.getElementById('wi-' + k + '-o').textContent = t;
      document.getElementById('wi-' + k).setAttribute('aria-valuetext', t);
    });
    var fund = +FL.fund || 0,
      rNow = runway(fund, { outflow: exp }).all,
      rWi = runway(fund, { outflow: wi.exp }).all,
      months = function (r) {
        return r === null ? 'n/a' : r.toFixed(1) + ' mo.';
      },
      rate = function (r) {
        return r === null ? 'n/a' : Math.round(r * 100) + '%';
      },
      negAlt = firstNegative(alt),
      rows = [
        ['Monthly net', m2(Math.round(inc - exp)), m2(Math.round(wi.net))],
        ['Savings rate', rate(inc > 0 ? (inc - exp) / inc : null), rate(wi.rate)],
        [
          'Emergency fund lasts',
          fund ? months(rNow) : 'set fund on Cash flow',
          fund ? months(rWi) : 'set fund on Cash flow'
        ],
        ['Balance in ' + N_FC + ' mo.', m2(Math.round(base[N_FC - 1])), m2(Math.round(alt[N_FC - 1]))],
        [
          'First month below $0',
          neg >= 0 ? ymLabel(fcView.yms[neg]) : 'none',
          negAlt >= 0 ? ymLabel(fcView.yms[negAlt]) : 'none'
        ]
      ];
    document.getElementById('wiStats').innerHTML =
      '<table class="cmp"><tr><th></th><th>Now</th><th>What-if</th></tr>' +
      rows
        .map(function (r) {
          return '<tr><th scope="row">' + r[0] + '</th><td>' + r[1] + '</td><td><b>' + r[2] + '</b></td></tr>';
        })
        .join('') +
      '</table>';
  }
  document.getElementById('wiReset').addEventListener('click', function () {
    WK.forEach(function (k) {
      fc.wi[k] = 0;
    });
    forecast();
  });
  // The forecast starts at the end of the picked month. Once an opening balance is set on the
  // Cash flow tab, offer that month's closing balance as the start, so the two tabs agree.
  function showClosingBalanceLink() {
    var link = document.getElementById('fcLink'),
      row = FL.open
        ? cashFlow(data.months, FL.open, catOf, FL.fixed).filter(function (r) {
            return r.id === state.id;
          })[0]
        : null;
    link.hidden = !row || Math.round(row.close) === Math.round(fc.bal);
    if (link.hidden) return;
    link.innerHTML =
      'The Cash flow tab shows ' +
      esc(state.name) +
      ' closing at <b>' +
      m2(Math.round(row.close)) +
      '</b>. <button type="button" class="tab-x" id="fcUseClose" data-v="' +
      Math.round(row.close) +
      '">Start from that balance</button>';
  }
  document.getElementById('fcLink').addEventListener('click', function (e) {
    if (e.target.id !== 'fcUseClose') return;
    document.getElementById('fc-bal').value = e.target.getAttribute('data-v');
    forecast();
  });
  var fcView = null;
  function fcAt(id, k, v) {
    document.getElementById(id).setAttribute(k, v);
  }
  function fcShow(e) {
    var v = fcView,
      g = document.getElementById('fcHover');
    if (!v || !g) return;
    var r = document.getElementById('fcSvg').getBoundingClientRect(),
      x = (e.clientX - r.left) * (v.W / r.width),
      i = Math.round(((x - v.L) / (v.W - v.L - v.R)) * (v.n - 1));
    if (i < 0) i = 0;
    if (i > v.n - 1) i = v.n - 1;
    var px = v.X(i),
      tx = px + 14;
    if (tx + 196 > v.W - 4) tx = px - 14 - 196;
    g.style.display = '';
    fcAt('fhL', 'x1', px);
    fcAt('fhL', 'x2', px);
    fcAt('fhB', 'cx', px);
    fcAt('fhB', 'cy', v.Y(v.base[i]));
    fcAt('fhA', 'cx', px);
    fcAt('fhA', 'cy', v.Y(v.alt[i]));
    fcAt('fhT', 'transform', 'translate(' + tx + ',' + (v.T + 2) + ')');
    document.getElementById('fh1').textContent = ymLabel(v.yms[i]);
    document.getElementById('fh2').textContent = 'Projected: ' + m2(Math.round(v.base[i]));
    document.getElementById('fh3').textContent = 'What-if: ' + m2(Math.round(v.alt[i]));
    document.getElementById('fh4').textContent = v.band
      ? 'Likely: ' + m2(Math.round(v.band[i].lo)) + ' to ' + m2(Math.round(v.band[i].hi))
      : '';
    document.getElementById('fh5').textContent = v.trend ? 'If trends continue: ' + m2(Math.round(v.trend[i])) : '';
  }
  var fcS = document.getElementById('fcSvg');
  fcS.addEventListener('pointermove', fcShow);
  fcS.addEventListener('pointerdown', fcShow);
  fcS.addEventListener('pointerleave', function () {
    var g = document.getElementById('fcHover');
    if (g) g.style.display = 'none';
  });
  document.addEventListener('input', function (e) {
    if (!e.target.id || (e.target.id.indexOf('fc-') !== 0 && e.target.id.indexOf('wi-') !== 0)) return;
    readWhatIf(e.target);
    forecast();
  });
  // On leaving a box, replace anything out of range or left empty with the value actually in use.
  document.getElementById('whatIf').addEventListener('focusout', function () {
    setTimeout(forecast, 0);
  });
  // ---------------------------------------------------------------------------
  // 12. Cash flow
  // Statement, running balance, budget vs actual, flow diagram and runway. Maths in js/finance.js.
  // ---------------------------------------------------------------------------
  var FL = data.flow || (data.flow = { open: 0, fund: 0, fixed: {}, budget: {} });
  FL.fixed = FL.fixed || {};
  FL.budget = FL.budget || {};
  function sgn(n) {
    return (n < 0 ? '−' : '') + money(Math.abs(Math.round(n * 100) / 100));
  }
  function pctTxt(x) {
    return x === null || !isFinite(x)
      ? 'n/a'
      : (Math.abs(x) < 0.1 && x !== 0 ? (x * 100).toFixed(1) : Math.round(x * 100)) + '%';
  }
  function drawFlow(fn) {
    var W = 640,
      gap = 6,
      top = 14,
      n = Math.max(fn.left.length, fn.right.length),
      H = Math.max(200, n * 34 + 40),
      T = fn.total || 1,
      usable = H - top * 2,
      avail = usable - gap * Math.max(n - 1, 0),
      sc = function (v) {
        return (v / T) * avail;
      },
      s = '',
      xL = 150,
      xM = 300,
      xMw = 18,
      xR = 470,
      y = top,
      midY = top + (usable - sc(T)) / 2,
      my = midY,
      ry = top,
      colL = 'var(--ok)',
      colR = '#7a4fb5';
    function band(x0, y0, h0, x1, y1, col, title) {
      var c = (x0 + x1) / 2;
      return (
        '<path d="M' +
        x0 +
        ' ' +
        y0 +
        ' C' +
        c +
        ' ' +
        y0 +
        ' ' +
        c +
        ' ' +
        y1 +
        ' ' +
        x1 +
        ' ' +
        y1 +
        ' L' +
        x1 +
        ' ' +
        (y1 + h0) +
        ' C' +
        c +
        ' ' +
        (y1 + h0) +
        ' ' +
        c +
        ' ' +
        (y0 + h0) +
        ' ' +
        x0 +
        ' ' +
        (y0 + h0) +
        ' Z" style="fill:' +
        col +
        ';opacity:.28"><title>' +
        title +
        '</title></path>'
      );
    }
    function lab(x, yy, t, an) {
      return (
        '<text x="' +
        x +
        '" y="' +
        yy +
        '" font-size="12" text-anchor="' +
        an +
        '" dominant-baseline="middle" style="fill:var(--ink)">' +
        t +
        '</text>'
      );
    }
    var lh =
      fn.left.reduce(function (a, x) {
        return a + sc(x.v);
      }, 0) +
      gap * (fn.left.length - 1);
    y = top + (usable - lh) / 2;
    fn.left.forEach(function (x) {
      var h = sc(x.v);
      s +=
        '<rect x="' +
        (xL - 10) +
        '" y="' +
        y +
        '" width="10" height="' +
        Math.max(h, 1) +
        '" style="fill:' +
        (x.bal ? 'var(--warn)' : colL) +
        '"/>' +
        band(xL, y, h, xM, my, x.bal ? 'var(--warn)' : colL, esc(x.name) + ': ' + money(x.v)) +
        lab(xL - 16, y + h / 2, esc(x.name) + ' ' + money(x.v), 'end');
      y += h + gap;
      my += h;
    });
    s +=
      '<rect x="' +
      xM +
      '" y="' +
      midY +
      '" width="' +
      xMw +
      '" height="' +
      Math.max(sc(T), 1) +
      '" style="fill:var(--ink)"/>' +
      lab(xM + xMw / 2, midY - 8, 'Money in ' + money(T), 'middle');
    var rh =
      fn.right.reduce(function (a, x) {
        return a + sc(x.v);
      }, 0) +
      gap * (fn.right.length - 1);
    ry = top + (usable - rh) / 2;
    my = midY;
    fn.right.forEach(function (x) {
      var h = sc(x.v),
        col = x.bal ? 'var(--ok)' : colR;
      s +=
        band(xM + xMw, my, h, xR, ry, col, esc(x.name) + ': ' + money(x.v)) +
        '<rect x="' +
        xR +
        '" y="' +
        ry +
        '" width="10" height="' +
        Math.max(h, 1) +
        '" style="fill:' +
        col +
        '"/>' +
        lab(xR + 16, ry + h / 2, esc(x.name) + ' ' + money(x.v), 'start');
      ry += h + gap;
      my += h;
    });
    return (
      '<svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" role="img" aria-labelledby="flowT"><title id="flowT">Where this month\'s money goes. ' +
      fn.left
        .map(function (x) {
          return esc(x.name) + ' ' + money(x.v);
        })
        .join(', ') +
      ' flows into ' +
      fn.right
        .map(function (x) {
          return esc(x.name) + ' ' + money(x.v);
        })
        .join(', ') +
      '.</title>' +
      s +
      '</svg>'
    );
  }
  function renderFlow() {
    var el = document.getElementById('flowBody');
    if (!el) return;
    var rows = cashFlow(data.months, FL.open, catOf, FL.fixed),
      cur =
        rows.filter(function (r) {
          return r.id === state.id;
        })[0] || rows[rows.length - 1],
      rw = runway(FL.fund, cur),
      first = rows[0];
    var cats = CATS.slice(),
      bva = budgetVsActual(cur.byCat, FL.budget, cats),
      fn = flowNodes(state.income, cur.byCat);
    var h =
      '<p class="sub" style="margin:0 0 14px">Cash flow for ' +
      esc(cur.name) +
      '. Balances run month to month from your opening balance at the start of ' +
      esc(first.name) +
      '.</p>';
    h +=
      '<div class="fc-in"><label>Opening balance, start of ' +
      esc(first.name) +
      ' ($)<input id="flow-open" type="number" step="1" value="' +
      (+FL.open || 0) +
      '"></label><label>Emergency fund saved ($)<input id="flow-fund" type="number" step="1" min="0" value="' +
      (+FL.fund || 0) +
      '"></label></div>';
    h +=
      '<div class="totals"><div><span>Net cash flow</span><b>' +
      sgn(cur.net) +
      '</b></div><div><span>Savings rate</span><b>' +
      pctTxt(cur.rate) +
      '</b></div><div><span>Fixed costs, share of income</span><b>' +
      pctTxt(cur.fixedShare) +
      '</b></div><div><span>Emergency fund lasts</span><b>' +
      (rw.all === null ? 'n/a' : rw.all.toFixed(1) + ' months') +
      '</b></div><div><span>On fixed costs only</span><b>' +
      (rw.fixed === null ? 'n/a' : rw.fixed.toFixed(1) + ' months') +
      '</b></div></div>';
    var st =
      '<tr><td>Opening balance</td><td>' +
      sgn(cur.open) +
      '</td></tr><tr><th colspan="2">Money in</th></tr>' +
      state.income
        .map(function (x) {
          return '<tr><td class="ind">' + esc(x.name) + '</td><td>' + money(x.amt) + '</td></tr>';
        })
        .join('') +
      '<tr><td><b>Total money in</b></td><td><b>' +
      money(cur.inflow) +
      '</b></td></tr>';
    function grp(fx, label, tot) {
      var ks = Object.keys(cur.byCat)
        .filter(function (c) {
          return isFixed(c, FL.fixed) === fx;
        })
        .sort(function (a, b) {
          return cur.byCat[b] - cur.byCat[a];
        });
      return (
        '<tr><th colspan="2">' +
        label +
        '</th></tr>' +
        (ks.length
          ? ks
              .map(function (c) {
                return (
                  '<tr><td class="ind">' +
                  esc(c) +
                  '</td><td>−' +
                  money(Math.round(cur.byCat[c] * 100) / 100) +
                  '</td></tr>'
                );
              })
              .join('')
          : '<tr><td class="ind" colspan="2">None</td></tr>') +
        '<tr><td><b>Total ' +
        label.toLowerCase() +
        '</b></td><td><b>−' +
        money(tot) +
        '</b></td></tr>'
      );
    }
    st +=
      grp(true, 'Fixed costs', cur.fixed) +
      grp(false, 'Variable spending', cur.variable) +
      '<tr class="sel"><td>Net cash flow' +
      (cur.net < 0 ? ' (shortfall)' : '') +
      '</td><td>' +
      sgn(cur.net) +
      '</td></tr><tr><td><b>Closing balance</b></td><td><b>' +
      sgn(cur.close) +
      '</b></td></tr>';
    h +=
      '<div class="flowgrid"><div><h3>Cash-flow statement</h3><table class="cmp">' +
      st +
      '</table></div><div><h3>Where the money goes</h3>' +
      drawFlow(fn) +
      '<details class="implog"><summary>Flow as a table</summary><table class="cmp"><tr><th>From</th><th>To</th><th>Amount</th></tr>' +
      fn.left
        .map(function (x) {
          return '<tr><td>' + esc(x.name) + '</td><td>Money in</td><td>' + money(x.v) + '</td></tr>';
        })
        .join('') +
      fn.right
        .map(function (x) {
          return '<tr><td>Money in</td><td>' + esc(x.name) + '</td><td>' + money(x.v) + '</td></tr>';
        })
        .join('') +
      '</table></details></div></div>';
    h +=
      '<h3>Running balance by month</h3><div class="scroll"><table class="cmp"><tr><th>Month</th><th>Money in</th><th>Money out</th><th>Net</th><th>Savings rate</th><th>Closing balance</th></tr>' +
      rows
        .map(function (r) {
          return (
            '<tr' +
            (r.id === state.id ? ' class="sel"' : '') +
            '><td>' +
            esc(r.name) +
            '</td><td>' +
            money(r.inflow) +
            '</td><td>' +
            money(r.outflow) +
            '</td><td>' +
            sgn(r.net) +
            (r.net < 0 ? ' (shortfall)' : '') +
            '</td><td>' +
            pctTxt(r.rate) +
            '</td><td>' +
            sgn(r.close) +
            '</td></tr>'
          );
        })
        .join('') +
      '</table></div>';
    h +=
      '<h3>Budget vs actual</h3><p class="sub" style="margin:0 0 8px">Set a monthly budget per category. Variance is actual minus budget, so a positive number means over budget.</p><div class="scroll"><table class="cmp"><tr><th>Category</th><th>Type</th><th>Budget</th><th>Actual</th><th>Variance</th><th>Status</th></tr>' +
      (bva.length
        ? bva
            .map(function (r) {
              var fx = isFixed(r.cat, FL.fixed);
              return (
                '<tr><td>' +
                esc(r.cat) +
                '</td><td><select class="imp-sel" data-fx="' +
                esc(r.cat) +
                '" aria-label="Fixed or variable: ' +
                esc(r.cat) +
                '"><option value="1"' +
                (fx ? ' selected' : '') +
                '>Fixed</option><option value="0"' +
                (fx ? '' : ' selected') +
                '>Variable</option></select></td><td><input class="amt-in bud" type="number" min="0" step="1" data-bud="' +
                esc(r.cat) +
                '" value="' +
                (r.budget === null ? '' : r.budget) +
                '" aria-label="Budget for ' +
                esc(r.cat) +
                '" placeholder="Set"></td><td>' +
                money(r.actual) +
                '</td><td>' +
                (r.variance === null ? '—' : sgn(r.variance)) +
                '</td><td>' +
                {
                  over: 'Over by ' + money(Math.abs(r.variance)) + ' (' + pctTxt(Math.abs(r.pct)) + ')',
                  under:
                    'Under by ' +
                    money(Math.abs(r.variance || 0)) +
                    (r.pct !== null ? ' (' + pctTxt(Math.abs(r.pct)) + ')' : ''),
                  on: 'On budget',
                  none: 'No budget set'
                }[r.status] +
                '</td></tr>'
              );
            })
            .join('')
        : '<tr><td colspan="6">Add expenses to compare them with a budget.</td></tr>') +
      '</table></div><div class="toolbar" style="padding-top:10px"><button class="tab-x" type="button" id="flow-fill">Use this month\'s actuals as budgets</button></div>';
    el.innerHTML = h;
  }
  document.getElementById('flowBody').addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'flow-open' || t.id === 'flow-fund') {
      var v = parseFloat(t.value);
      FL[t.id === 'flow-open' ? 'open' : 'fund'] = isNaN(v) ? 0 : v;
    } else if (t.hasAttribute('data-fx')) FL.fixed[t.getAttribute('data-fx')] = t.value === '1';
    else if (t.hasAttribute('data-bud')) {
      var b = parseFloat(t.value);
      if (isNaN(b) || b <= 0) delete FL.budget[t.getAttribute('data-bud')];
      else FL.budget[t.getAttribute('data-bud')] = b;
    } else return;
    save();
    renderFlow();
    forecast(); // the forecast offers this tab's closing balance as its start
  });
  document.getElementById('flowBody').addEventListener('click', function (e) {
    if (e.target.id !== 'flow-fill') return;
    var rows = cashFlow(data.months, FL.open, catOf, FL.fixed),
      cur = rows.filter(function (r) {
        return r.id === state.id;
      })[0];
    Object.keys(cur.byCat).forEach(function (c) {
      FL.budget[c] = Math.round(cur.byCat[c]);
    });
    save();
    renderFlow();
  });

  // ---------------------------------------------------------------------------
  // 13. Trips and flight price check
  // Trip budgets, planned vs actual, monthly set-aside, and fares from the embedded DOT data.
  // ---------------------------------------------------------------------------
  function jsonTag(id) {
    try {
      return JSON.parse(document.getElementById(id).textContent);
    } catch (e) {
      return null;
    }
  }
  var FARES = jsonTag('fareData'),
    AIRPORTS = jsonTag('airportData'),
    FMODEL = FARES ? fitFareModel(FARES) : null;
  data.trips = data.trips || [];
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function apName(c) {
    var a = AIRPORTS && AIRPORTS.airports[String(c || '').toUpperCase()];
    return a ? a[1] + ' (' + String(c).toUpperCase() + ')' : String(c || '').toUpperCase();
  }
  function curNet() {
    var rows = cashFlow(data.months, FL.open, catOf, FL.fixed),
      cur = rows.filter(function (r) {
        return r.id === state.id;
      })[0];
    return cur ? cur.net : 0;
  }
  function fareBox(t) {
    var ref = fareRef(FARES, AIRPORTS, t.from, t.to, t.depart, FMODEL),
      c = tripCalc(t, todayStr(), 0),
      q = +t.quote || 0,
      h = '<h3>Flight price check</h3>';
    if (FARES && FARES.sample)
      h +=
        '<p class="note">Sample fares: the route averages here are made up so you can try the check. Real U.S. route averages come from the U.S. DOT fare table; the README explains how to load them.</p>';
    h +=
      '<div class="fc-in"><label>Quoted price per person ($)<input data-tf="quote" type="number" min="0" step="1" value="' +
      (q || '') +
      '"></label><label>Ticket type<select class="imp-sel" data-tf="rt"><option value="1"' +
      (t.rt !== false ? ' selected' : '') +
      '>Round trip</option><option value="0"' +
      (t.rt === false ? ' selected' : '') +
      '>One way</option></select></label></div>';
    if (ref.kind === 'none') {
      h +=
        '<p class="sub">' +
        (String(t.from || '').length === 3 && String(t.to || '').length === 3
          ? ref.missing
            ? "I don't have airport " + esc(ref.missing) + " in the airport list, so I can't estimate this route."
            : 'No fare data for this route.'
          : 'Enter three-letter airport codes for From and To, like YVR and LAX, to compare fares.') +
        '</p>';
      return h;
    }
    var k = t.rt === false ? 1 : 2,
      typ = ref.avg * k;
    if (ref.kind === 'route')
      h +=
        '<p class="sub" style="margin:0 0 6px">Typical fare ' +
        esc(apName(t.from)) +
        ' to ' +
        esc(apName(t.to)) +
        ': <b>' +
        money(Math.round(typ)) +
        '</b> per person ' +
        (k === 2 ? 'round trip' : 'one way') +
        (ref.season ? ', the average for quarter ' + ref.season + ' trips' : '') +
        '. Over ' +
        ref.n +
        ' quarters the each-way average ranged from ' +
        money(Math.round(ref.min)) +
        ' to ' +
        money(Math.round(ref.max)) +
        (ref.low ? ', and low-fare airlines averaged ' + money(Math.round(ref.low)) + ' each way' : '') +
        '.</p><div class="bars" aria-label="Average each-way fare by quarter">' +
        ref.series
          .map(function (s) {
            return (
              '<div><span>' +
              esc(s[0]) +
              '</span><i style="width:' +
              Math.round((s[1] / ref.max) * 100) +
              '%"></i><b>' +
              money(Math.round(s[1])) +
              '</b></div>'
            );
          })
          .join('') +
        '</div>';
    else if (ref.intl) {
      var pl0 = priceLog(t.log),
        w0 =
          c.daysOut === null
            ? ''
            : c.daysOut >= 50
              ? ' You are ' +
                c.daysOut +
                ' days out, inside the 50-plus-day range when average prices for international trips have tended to be lowest (Google Flights data, 2024), so this is a good time to watch and compare.'
              : ' You are ' +
                c.daysOut +
                ' days out. Prices for international trips have tended to rise inside about 50 days of departure (Google Flights data, 2024), so waiting is a gamble.';
      h +=
        '<p class="sub" style="margin:0 0 6px">There is no open fare data for international routes, so I can\'t say what a typical fare is for this ' +
        ref.miles.toLocaleString() +
        '-mile trip. Your own price log is the best guide: save a price each time you check.' +
        esc(w0) +
        (pl0 && q > 0
          ? ' Your quote is ' +
            (q <= pl0.lowest.p ? "the lowest you've seen." : money(q - pl0.lowest.p) + " above the lowest you've seen.")
          : '') +
        '</p>';
    } else
      h +=
        '<p class="sub" style="margin:0 0 6px">This route isn\'t in the fare data. U.S. domestic routes of a similar length (' +
        ref.miles.toLocaleString() +
        ' miles) average about <b>' +
        money(Math.round(typ)) +
        '</b> per person ' +
        (k === 2 ? 'round trip' : 'one way') +
        ', usually between ' +
        money(Math.round(ref.lo * k)) +
        ' and ' +
        money(Math.round(ref.hi * k)) +
        '. Treat it as a rough guide.</p>';
    var v = ref.intl ? null : fareVerdict(q, t.rt !== false, ref, c.daysOut, false);
    if (v)
      h +=
        '<div class="verdict ' +
        v.level +
        '"><b>' +
        { good: 'Below typical', fair: 'About typical', high: 'Above typical' }[v.level] +
        ': ' +
        money(q) +
        ' is ' +
        Math.round(v.ratio * 100) +
        '% of the typical fare.</b> ' +
        esc(v.text) +
        (v.level !== 'good' ? ' A price around ' + money(Math.round(v.target)) + ' would be a good one.' : '') +
        '<span class="pi" style="display:block;margin:4px 0 0;white-space:normal">' +
        (c.daysOut !== null ? c.daysOut + ' days before departure. ' : '') +
        'Average prices have tended to be lowest ' +
        (v.window[0] === 50
          ? '50 or more days before international trips'
          : 'about 3 to 7 weeks before domestic trips') +
        ' (Google Flights data, 2024). Confidence: ' +
        v.confidence +
        ". This compares prices; it can't predict them.</span></div>";
    else if (!ref.intl) h += '<p class="sub">Enter a quoted price to compare it.</p>';
    var pl = priceLog(t.log);
    h +=
      '<div class="toolbar" style="padding-top:8px"><button class="tab-x" type="button" data-ta="log"' +
      (q ? '' : ' disabled') +
      ">Save today's price to the log</button></div>";
    if (pl)
      h +=
        '<table class="cmp"><tr><th>Checked</th><th>Price per person</th><th></th></tr>' +
        t.log
          .slice()
          .sort(function (a, b) {
            return a.d < b.d ? -1 : 1;
          })
          .map(function (x, i) {
            return (
              '<tr><td>' +
              esc(x.d) +
              '</td><td>' +
              money(x.p) +
              (x === pl.lowest ? ' (lowest)' : '') +
              '</td><td><button class="tab-x" type="button" data-ta="unlog" data-i="' +
              t.log.indexOf(x) +
              '" aria-label="Remove price from ' +
              esc(x.d) +
              '">Remove</button></td></tr>'
            );
          })
          .join('') +
        '</table><p class="sub" style="margin:6px 0 0">' +
        (pl.n > 1
          ? 'Since your first check the price has ' +
            (pl.change === 0 ? 'not changed' : (pl.change < 0 ? 'dropped ' : 'risen ') + money(Math.abs(pl.change))) +
            '. '
          : '') +
        "Lowest you've seen: " +
        money(pl.lowest.p) +
        ' on ' +
        esc(pl.lowest.d) +
        '.</p>';
    return h;
  }
  function renderTrips() {
    var el = document.getElementById('tripBody');
    if (!el) return;
    var net = curNet(),
      T = data.trips,
      sel =
        T.filter(function (x) {
          return x.id === data.tripSel;
        })[0] || T[0],
      h = '';
    h +=
      '<form id="tripForm" class="tripform" autocomplete="off"><input name="name" placeholder="Trip name (e.g. Tokyo in spring)" required aria-label="Trip name"><input name="from" placeholder="From (YVR)" maxlength="3" aria-label="From airport code"><input name="to" placeholder="To (HND)" maxlength="3" aria-label="To airport code"><label>Leave<input name="depart" type="date" required></label><label>Return<input name="ret" type="date"></label><input name="people" type="number" min="1" step="1" value="1" aria-label="Travellers"><button class="btn inc" type="submit">Add trip</button></form>';
    if (!T.length) {
      el.innerHTML =
        h +
        '<p class="sub">No trips yet. Add one to budget its flights, housing, food, entertainment and shopping.</p>';
      return;
    }
    h +=
      '<div class="scroll"><table class="cmp"><tr><th>Trip</th><th>Dates</th><th>Planned</th><th>Spent</th><th>Save each month</th><th>Fits your budget?</th></tr>' +
      T.map(function (t) {
        var c = tripCalc(t, todayStr(), net);
        return (
          '<tr data-trip="' +
          t.id +
          '" tabindex="0" role="button"' +
          (t === sel ? ' class="sel"' : '') +
          '><td>' +
          esc(t.name) +
          '</td><td>' +
          esc(t.depart || '') +
          (t.ret ? ' to ' + esc(t.ret) : '') +
          '</td><td>' +
          money(c.plan) +
          '</td><td>' +
          money(c.actual) +
          '</td><td>' +
          (c.perMonth === null ? '—' : money(Math.ceil(c.perMonth))) +
          '</td><td>' +
          (c.fits === null
            ? '—'
            : c.monthsLeft !== null && c.monthsLeft < 0
              ? 'Trip is over'
              : c.fits
                ? 'Yes (' + pctTxt(c.share) + ' of net)'
                : 'No, ' + (net > 0 ? 'needs ' + pctTxt(c.share) + ' of net' : 'no money left over')) +
          '</td></tr>'
        );
      }).join('') +
      '</table></div>';
    var t = sel,
      c = tripCalc(t, todayStr(), net);
    h +=
      '<div class="tripedit"><h3>' +
      esc(t.name) +
      '</h3><div class="fc-in"><label>Name<input data-tf="name" value="' +
      esc(t.name) +
      '"></label><label>Destination<input data-tf="dest" value="' +
      esc(t.dest || '') +
      '" placeholder="City"></label><label>From airport<input data-tf="from" maxlength="3" value="' +
      esc(t.from || '') +
      '"></label><label>To airport<input data-tf="to" maxlength="3" value="' +
      esc(t.to || '') +
      '"></label><label>Leave<input data-tf="depart" type="date" value="' +
      esc(t.depart || '') +
      '"></label><label>Return<input data-tf="ret" type="date" value="' +
      esc(t.ret || '') +
      '"></label><label>Travellers<input data-tf="people" type="number" min="1" step="1" value="' +
      (t.people || 1) +
      '"></label><label>Saved for it so far ($)<input data-tf="saved" type="number" min="0" step="1" value="' +
      (+t.saved || 0) +
      '"></label></div>';
    h +=
      '<div class="scroll"><table class="cmp"><tr><th>Cost</th><th>Planned</th><th>Actual</th><th>Variance</th></tr>' +
      c.rows
        .map(function (r) {
          return (
            '<tr><td>' +
            r.label +
            '</td><td><input class="amt-in" type="number" min="0" step="1" data-tl="' +
            r.key +
            '.p" value="' +
            (r.plan || '') +
            '" aria-label="Planned ' +
            r.label +
            '"></td><td><input class="amt-in" type="number" min="0" step="1" data-tl="' +
            r.key +
            '.a" value="' +
            (r.actual || '') +
            '" aria-label="Actual ' +
            r.label +
            '"></td><td>' +
            (r.actual
              ? sgn(r.variance) + (r.variance > 0 ? ' over' : r.variance < 0 ? ' under' : ' on plan')
              : r.plan
                ? 'Not spent yet'
                : '—') +
            '</td></tr>'
          );
        })
        .join('') +
      '<tr class="sel"><td>Total</td><td>' +
      money(c.plan) +
      '</td><td>' +
      money(c.actual) +
      '</td><td>' +
      (c.actual ? sgn(c.variance) : '—') +
      '</td></tr></table></div>';
    h +=
      '<div class="totals"><div><span>Planned total</span><b>' +
      money(c.plan) +
      '</b></div>' +
      (c.days
        ? '<div><span>Per day (' + c.days + ' days)</span><b>' + money(Math.round(c.perDay)) + '</b></div>'
        : '') +
      (c.perPerson ? '<div><span>Per person</span><b>' + money(Math.round(c.perPerson)) + '</b></div>' : '') +
      '<div><span>Still to save</span><b>' +
      money(c.toSave) +
      '</b></div><div><span>Save each month</span><b>' +
      (c.perMonth === null ? 'n/a' : money(Math.ceil(c.perMonth))) +
      '</b></div></div>';
    var fitTxt =
      c.perMonth === null
        ? 'Add a departure date to see how much to set aside each month.'
        : c.monthsLeft < 0
          ? 'This trip has already started or finished.'
          : c.toSave <= 0
            ? 'You have already saved the full planned cost.'
            : net <= 0
              ? 'There is no money left over in ' +
                state.name +
                ' to save from, so this trip would come from savings or debt. Trimming variable spending is the first place to look.'
              : c.fits
                ? 'Setting aside ' +
                  money(Math.ceil(c.perMonth)) +
                  ' a month for ' +
                  c.monthsLeft +
                  ' month' +
                  (c.monthsLeft === 1 ? '' : 's') +
                  ' uses ' +
                  pctTxt(c.share) +
                  ' of your ' +
                  money(Math.round(net)) +
                  ' net cash flow in ' +
                  state.name +
                  '.'
                : 'You would need ' +
                  money(Math.ceil(c.perMonth)) +
                  ' a month, more than your ' +
                  money(Math.round(net)) +
                  ' net cash flow in ' +
                  state.name +
                  '. A later date, a smaller budget or savings would close the gap of ' +
                  money(Math.ceil(c.perMonth - net)) +
                  ' a month.';
    h +=
      '<div class="status ' +
      (c.fits === false ? 'over' : 'ok') +
      '" style="margin-top:12px">' +
      esc(fitTxt) +
      '</div>';
    h +=
      '<div class="farebox">' +
      fareBox(t) +
      '</div><div class="toolbar" style="padding-top:12px"><button class="tab-x" type="button" data-ta="del">Delete this trip</button></div></div>';
    el.innerHTML = h;
  }
  function selTrip() {
    return (
      data.trips.filter(function (x) {
        return x.id === data.tripSel;
      })[0] || data.trips[0]
    );
  }
  var tb = document.getElementById('tripBody');
  tb.addEventListener('submit', function (e) {
    if (e.target.id !== 'tripForm') return;
    e.preventDefault();
    var f = e.target.elements,
      t = {
        id: uid(),
        name: f.name.value.trim() || 'Trip',
        from: f.from.value.trim().toUpperCase(),
        to: f.to.value.trim().toUpperCase(),
        depart: f.depart.value,
        ret: f.ret.value,
        people: Math.max(1, parseInt(f.people.value, 10) || 1),
        saved: 0,
        rt: true,
        lines: {},
        log: []
      };
    data.trips.push(t);
    data.tripSel = t.id;
    save();
    renderTrips();
    forecast();
  });
  tb.addEventListener('change', function (e) {
    var x = e.target,
      t = selTrip();
    if (!t) return;
    if (x.hasAttribute('data-tf')) {
      var k = x.getAttribute('data-tf'),
        v = x.value;
      if (k === 'from' || k === 'to') v = v.trim().toUpperCase();
      else if (k === 'people') v = Math.max(1, parseInt(v, 10) || 1);
      else if (k === 'saved' || k === 'quote') {
        v = parseFloat(v);
        v = isNaN(v) || v < 0 ? 0 : v;
      } else if (k === 'rt') v = v === '1';
      t[k] = v;
    } else if (x.hasAttribute('data-tl')) {
      var p = x.getAttribute('data-tl').split('.'),
        n = parseFloat(x.value);
      t.lines[p[0]] = t.lines[p[0]] || {};
      t.lines[p[0]][p[1]] = isNaN(n) || n < 0 ? 0 : n;
    } else return;
    save();
    renderTrips();
    forecast();
  });
  tb.addEventListener('click', function (e) {
    var r = e.target.closest('tr[data-trip]');
    if (r) {
      data.tripSel = +r.getAttribute('data-trip');
      save();
      renderTrips();
      return;
    }
    var b = e.target.closest('[data-ta]');
    if (!b) return;
    var t = selTrip(),
      a = b.getAttribute('data-ta');
    if (!t) return;
    if (a === 'log' && t.quote > 0) {
      t.log = t.log || [];
      t.log.push({ d: todayStr(), p: +t.quote });
    } else if (a === 'unlog') t.log.splice(+b.getAttribute('data-i'), 1);
    else if (a === 'del') {
      if (!b.classList.contains('confirm')) {
        b.classList.add('confirm');
        b.textContent = 'Click again to delete ' + t.name;
        return;
      }
      data.trips.splice(data.trips.indexOf(t), 1);
      data.tripSel = null;
    }
    save();
    renderTrips();
    forecast();
  });
  tb.addEventListener('keydown', function (e) {
    var r = e.target.closest && e.target.closest('tr[data-trip]');
    if (r && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      data.tripSel = +r.getAttribute('data-trip');
      save();
      renderTrips();
    }
  });

  // ---------------------------------------------------------------------------
  // 14. Backup and restore
  // The backup is the saved object as JSON. Restoring checks it with readBackup() (js/backup.js),
  // asks for a second press, saves it and reloads, so every section starts from the restored data.
  // ---------------------------------------------------------------------------
  var backupText = document.getElementById('backupText'),
    backupMsg = document.getElementById('backupMsg'),
    restoreBtn = document.getElementById('backupRestore'),
    pendingRestore = null;
  function backupSay(text) {
    backupMsg.textContent = text;
    backupMsg.hidden = !text;
  }
  function resetRestore() {
    pendingRestore = null;
    restoreBtn.classList.remove('confirm');
    restoreBtn.textContent = 'Restore pasted backup';
  }
  function showBackup() {
    backupText.value = makeBackup(data);
    resetRestore();
  }
  document.getElementById('backup').addEventListener('toggle', function (e) {
    if (e.target.open) showBackup();
  });
  document.getElementById('backupCopy').addEventListener('click', function () {
    showBackup();
    backupText.select();
    var fallback = 'Copying is not allowed here. The backup is selected, so you can copy it yourself.';
    try {
      navigator.clipboard.writeText(backupText.value).then(
        function () {
          backupSay('Backup copied. Paste it into a note or file you keep.');
        },
        function () {
          backupSay(fallback);
        }
      );
    } catch (e) {
      backupSay(fallback);
    }
  });
  backupText.addEventListener('input', function () {
    resetRestore();
    backupSay('');
  });
  restoreBtn.addEventListener('click', function () {
    if (pendingRestore) {
      // A restore replaces everything on purpose, so it overwrites whatever another tab saved.
      var res = saveState(store(), 'budgetWheel', pendingRestore, saveSeen, true);
      if (!res.ok) {
        backupSay('Nothing was changed. ' + saveProblem(res));
        return;
      }
      location.reload();
      return;
    }
    var r = readBackup(backupText.value);
    if (!r.ok) {
      backupSay(r.error);
      return;
    }
    pendingRestore = r.data;
    restoreBtn.classList.add('confirm');
    restoreBtn.textContent = 'Replace everything with this backup?';
    backupSay(
      'The backup holds ' +
        r.summary +
        '. ' +
        (r.check === 'match'
          ? 'Its check code matches, so it is exactly as Budgeting 101 made it. '
          : r.check === 'changed'
            ? 'Its check code does not match, so it has been changed since Budgeting 101 made it, by an edit or while being copied. If you edited it on purpose, that is fine; otherwise compare its amounts with what you expect first. '
            : '') +
        'Press again to replace what is saved in this browser.'
    );
  });

  // ---------------------------------------------------------------------------
  // 15. Export to SQL
  // A CSV for the budgeting101-sql project, built by sqlExport() in js/sqlexport.js. The running balance
  // starts from the Cash flow opening balance, so it matches the Cash flow tab month by month.
  // ---------------------------------------------------------------------------
  var sqlText = document.getElementById('sqlText'),
    sqlMsg = document.getElementById('sqlMsg');
  function sqlSay(text) {
    sqlMsg.textContent = text;
    sqlMsg.hidden = !text;
  }
  function buildSqlExport() {
    var x = sqlExport(data.months, catOf, FL.open);
    sqlText.value = x.csv;
    var notes = [];
    if (x.renamed.length)
      notes.push(
        x.renamed.length +
          (x.renamed.length === 1 ? ' name is' : ' names are') +
          ' used in more than one category, so each copy has its category added in brackets.'
      );
    if (x.skipped) notes.push(x.skipped + ' month(s) without a date were left out.');
    return { x: x, notes: notes.join(' ') };
  }
  document.getElementById('sqlExport').addEventListener('toggle', function (e) {
    if (e.target.open) buildSqlExport();
  });
  document.getElementById('sqlDownload').addEventListener('click', function () {
    var b = buildSqlExport(),
      summary = b.x.rows.length + ' rows from ' + data.months.length + ' months. ';
    try {
      var url = URL.createObjectURL(new Blob([b.x.csv], { type: 'text/csv' })),
        a = document.createElement('a');
      a.href = url;
      a.download = SQL_EXPORT_FILE;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 1000);
      // Some embedded previews block downloads without an error, so say what to do if no file appears.
      sqlSay('Downloading ' + SQL_EXPORT_FILE + ': ' + summary + 'If no file appears, use Copy CSV. ' + b.notes);
    } catch (err) {
      sqlSay('This page can’t save files, so use Copy CSV and save it as ' + SQL_EXPORT_FILE + '. ' + b.notes);
    }
  });
  document.getElementById('sqlCopy').addEventListener('click', function () {
    var b = buildSqlExport();
    sqlText.select();
    var fallback = 'Copying is not allowed here. The CSV is selected, so you can copy it yourself.';
    try {
      navigator.clipboard.writeText(b.x.csv).then(
        function () {
          sqlSay('CSV copied (' + b.x.rows.length + ' rows). Save it as ' + SQL_EXPORT_FILE + '. ' + b.notes);
        },
        function () {
          sqlSay(fallback);
        }
      );
    } catch (e) {
      sqlSay(fallback);
    }
  });

  render();
})();
