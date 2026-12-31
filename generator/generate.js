'use strict';
// Builds five synthetic bank statements in different export shapes plus a
// labels file. Deterministic (seeded), so the same files come out every run.
// Usage: node generate.js <outDir>
const fs = require('fs'),
  path = require('path');
const { C, INCOME } = require('./catalogue.js');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });

function rng(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
// Dev/holdout split by merchant: 60% dev (rules may be tuned on these), 40% holdout.
const split = (m) => (hash(m) % 10 < 6 ? 'dev' : 'holdout');

const EU = new Set(['Lidl', 'Aldi', 'Deutsche Bahn', 'Vodafone', 'Stadtwerke', 'Rossmann', 'Allianz', 'dm']);
const UK = new Set([
  'Tesco',
  'Pret A Manger',
  'Greggs',
  'TfL',
  'Thames Water',
  'British Gas',
  'Boots',
  'Council Tax',
  'Primark'
]);
const GLOBAL = new Set([
  'Netflix',
  'Spotify',
  'Apple',
  'Google',
  'Amazon',
  'Airbnb',
  'Steam',
  'ATM',
  'Shell',
  'McDonalds',
  'Starbucks',
  'PlayStation',
  'Adobe',
  'OpenAI',
  'Microsoft 365',
  'Expedia',
  'Uber',
  'Bank Fee',
  'Patreon',
  'Dropbox'
]);
const NA = C.filter((c) => !EU.has(c[1]) && !UK.has(c[1]));
const MONTHS = [
  [2026, 9],
  [2026, 10],
  [2026, 11]
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
const labels = []; // {file, raw, merchant, category, split, kind}
const truth = {}; // per file: expected cleaning results

function pickMerchants(R, pool, n, must) {
  const a = pool
    .slice()
    .sort(() => R() - 0.5)
    .slice(0, n);
  for (const m of must) if (!a.includes(m)) a.push(m);
  return a;
}
// Produce logical transactions: {y,m,d,raw,spend,cat,merchant,kind}
function txns(R, merchants, opts) {
  const list = [];
  for (const [y, m] of MONTHS) {
    for (const c of merchants) {
      const [cat, name, f, [lo, hi], vars] = c;
      let n = Math.floor(f) + (R() < f - Math.floor(f) ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const amt = Math.round((lo + (hi - lo) * R()) * 100) / 100;
        list.push({
          y,
          m,
          d: 1 + Math.floor(R() * 28),
          raw: opts.decorate(vars[Math.floor(R() * vars.length)], R),
          spend: amt,
          cat,
          merchant: name,
          kind: 'expense'
        });
      }
    }
    for (const [name, f, [lo, hi], vars] of opts.income) {
      let n = Math.floor(f) + (R() < f - Math.floor(f) ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const amt = Math.round((lo + (hi - lo) * R()) * 100) / 100;
        const kind = name === 'Refund' ? 'refund' : name === 'Card payment' ? 'card-payment' : 'income';
        list.push({
          y,
          m,
          d: 1 + Math.floor(R() * 28),
          raw: vars[Math.floor(R() * vars.length)],
          spend: -amt,
          cat: kind === 'refund' ? 'Other' : null,
          merchant: kind === 'refund' ? 'Amazon' : name,
          kind
        });
      }
    }
  }
  return list.sort((a, b) => a.y * 10000 + a.m * 100 + a.d - (b.y * 10000 + b.m * 100 + b.d));
}
function record(file, list, extra) {
  const months = {};
  for (const t of list) {
    labels.push({
      file,
      raw: t.raw,
      merchant: t.merchant,
      category: t.cat || '',
      split: t.cat ? split(t.merchant) : '',
      kind: t.kind
    });
    if (t.kind !== 'card-payment') {
      const k = t.y + '-' + p2(t.m);
      months[k] = Math.round(((months[k] || 0) + (t.kind === 'income' ? 0 : t.spend)) * 100) / 100;
    }
  }
  truth[file] = Object.assign({ transactions: list.length, net_spending_by_month: months }, extra);
}
function money(n, sym, dec, thou) {
  // format a positive number
  let [i, f] = Math.abs(n).toFixed(2).split('.');
  i = i.replace(/\B(?=(\d{3})+(?!\d))/g, thou);
  return sym + i + dec + f;
}
const q = (s) => (/[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s);

// A. Northshore Credit Union (chequing, Canada). Preamble lines, MM/DD/YYYY,
// signed amounts with $ and thousands separators, "POS"/"VISA DEBIT" prefixes,
// one overlapping-export duplicate block, one unreadable row.
(function () {
  const R = rng(11),
    file = 'A_northshore_chequing.csv';
  const pool = NA.filter(
    (c) =>
      ![
        'Mortgage',
        'Car Loan',
        'Kroger',
        'Chevron',
        'PG&E',
        'Comcast',
        'Verizon',
        'State Farm',
        'CVS',
        'Walgreens',
        'Amtrak',
        'AMC',
        'Target',
        'Panera',
        'Lyft'
      ].includes(c[1])
  );
  const ms = pickMerchants(R, pool, 34, []).map((n) => (typeof n === 'string' ? n : n));
  const list = txns(R, ms, {
    income: [INCOME[0], INCOME[1]],
    decorate: (v, R) => {
      const r = R();
      return r < 0.2
        ? 'POS ' + v
        : r < 0.35
          ? 'VISA DEBIT PURCHASE ' + v
          : r < 0.45
            ? 'CONTACTLESS INTERAC PURCHASE - ' + v
            : v;
    }
  });
  const L = [
    'Northshore Credit Union',
    'Account,Chequing ****4417',
    'Statement period,09/01/2026 - 11/30/2026',
    '',
    'Date,Description,Amount,Balance'
  ];
  let bal = 2400;
  const rows = list.map((t) => {
    bal -= t.spend;
    return [
      p2(t.m) + '/' + p2(t.d) + '/' + t.y,
      q(t.raw),
      (t.spend > 0 ? '-' : '') + money(t.spend, '$', '.', ','),
      money(bal, '$', '.', ',')
    ]
      .map((x) => (/,/.test(x) && !x.startsWith('"') ? '"' + x + '"' : x))
      .join(',');
  });
  const dup = rows.slice(40, 44); // overlapping export repeats 4 rows
  L.push(...rows.slice(0, 44), ...dup, ...rows.slice(44), 'PENDING,Pending transactions are not included,,');
  fs.writeFileSync(path.join(out, file), L.join('\r\n') + '\r\n');
  record(file, list, {
    preamble_lines: 4,
    duplicates: 4,
    junk_rows: 1,
    format: 'comma, MM/DD/YYYY, signed amount with $ and thousands separators, balance column, CRLF'
  });
})();

// B. Maple Rewards Visa (credit card). Separate Debit/Credit columns, ISO
// dates, transaction and posted dates, card payment appears as a credit.
(function () {
  const R = rng(22),
    file = 'B_maple_credit_card.csv';
  const pool = NA.filter(
    (c) => !['Rent & fees', 'Credit card'].includes(c[0]) && !['ATM', 'Transfer', 'Bank Fee'].includes(c[1])
  );
  const ms = pickMerchants(R, pool, 34, []);
  const list = txns(R, ms, {
    income: [['Card payment', 1, [400, 900], ['PAYMENT RECEIVED - THANK YOU']], INCOME[2]],
    decorate: (v) => v
  });
  const L = ['Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit'];
  for (const t of list) {
    const pd = Math.min(28, t.d + 1 + Math.floor(R() * 2));
    L.push(
      [
        t.y + '-' + p2(t.m) + '-' + p2(t.d),
        t.y + '-' + p2(t.m) + '-' + p2(pd),
        '5521',
        q(t.raw),
        t.spend > 0 ? 'Merchandise' : 'Payment/Credit',
        t.spend > 0 ? t.spend.toFixed(2) : '',
        t.spend < 0 ? (-t.spend).toFixed(2) : ''
      ].join(',')
    );
  }
  fs.writeFileSync(path.join(out, file), L.join('\n') + '\n');
  record(file, list, {
    preamble_lines: 0,
    duplicates: 0,
    junk_rows: 0,
    format: 'comma, YYYY-MM-DD, separate Debit and Credit columns, bank category column, card payment as credit'
  });
})();

// C. Rheinland Bank (Germany). Semicolon delimiter, DD.MM.YYYY, decimal comma
// with dot thousands separator, euro sign, preamble, payee and purpose columns.
(function () {
  const R = rng(33),
    file = 'C_rheinland_giro.csv';
  const pool = C.filter((c) => EU.has(c[1]) || GLOBAL.has(c[1]));
  const ms = pool
    .filter((c) => c[1] !== 'Bank Fee')
    .concat([
      ['Rent & fees', 'Miete', 1, [890, 890], ['MIETE WOHNUNG KOELN']],
      ['Food', 'Rewe', 3, [12, 70], ['REWE MARKT GMBH', 'REWE SAGT DANKE 4412']],
      ['Transport', 'Aral', 1, [40, 75], ['ARAL STATION 2233']],
      ['Credit card', 'Kreditkarte', 1, [200, 500], ['KREDITKARTENABRECHNUNG VISA']],
      ['Rent & fees', 'Kontofuehrung', 1, [5.9, 5.9], ['KONTOFUEHRUNGSGEBUEHR']]
    ]);
  const list = txns(R, ms, { income: [['Payroll', 1, [2800, 3100], ['GEHALT MUSTER GMBH']]], decorate: (v) => v });
  const L = [
    'Kontoauszug;Girokonto',
    'IBAN;DE00 0000 0000 0000 0000 00',
    'Zeitraum;01.09.2026 - 30.11.2026',
    '',
    'Buchungstag;Valuta;Auftraggeber/Empfänger;Verwendungszweck;Betrag (EUR)'
  ];
  for (const t of list) {
    const parts = t.raw.split(' '),
      payee = t.raw,
      purpose = 'KARTENZAHLUNG ' + p2(t.d) + '.' + p2(t.m) + ' ' + Math.floor(1e5 + R() * 9e5);
    L.push(
      [
        p2(t.d) + '.' + p2(t.m) + '.' + t.y,
        p2(t.d) + '.' + p2(t.m) + '.' + t.y,
        q(payee),
        q(purpose),
        (t.spend > 0 ? '-' : '') + money(t.spend, '', ',', '.') + ' €'
      ].join(';')
    );
  }
  L.push('', ';;;Saldo;' + money(2310.45, '', ',', '.') + ' €');
  fs.writeFileSync(path.join(out, file), L.join('\n') + '\n');
  for (const t of list) if (!t.cat && t.kind === 'expense') throw new Error('unlabelled');
  record(file, list, {
    preamble_lines: 4,
    duplicates: 0,
    junk_rows: 2,
    format:
      'semicolon, DD.MM.YYYY, decimal comma, dot thousands separator, euro sign, German headers, payee and purpose columns, balance trailer'
  });
})();

// D. Thames Bank (UK current account). DD/MM/YYYY with no day above 12 in the
// first rows, Paid out / Paid in columns, pound sign, type codes.
(function () {
  const R = rng(44),
    file = 'D_thames_current.csv';
  const pool = C.filter((c) => UK.has(c[1]) || GLOBAL.has(c[1]));
  const ms = pool.concat([
    ['Rent & fees', 'Rent', 1, [1250, 1250], ['FOXTONS LTD RENT', 'STO FOXTONS RENT']],
    ['Food', 'Sainsburys', 2, [15, 80], ["SAINSBURY'S S/MKTS", 'SAINSBURYS SACAT 0123']],
    ['Transport', 'Trainline', 0.6, [15, 70], ['TRAINLINE.COM', 'TRAINLINE']],
    ['Utilities', 'EE', 1, [25, 25], ['EE LIMITED']]
  ]);
  const list = txns(R, ms, {
    income: [['Payroll', 1, [2600, 2600], ['BGC ACME UK LTD SALARY']]],
    decorate: (v, R) => (R() < 0.5 ? v + ' ON ' + p2(1 + Math.floor(R() * 12)) + ' ' + MON[8] : v)
  });
  const L = ['Date,Type,Description,Paid out,Paid in,Balance'];
  let bal = 1800;
  const TYPES = { income: 'BGC', expense: 'DEB' };
  for (const t of list) {
    bal -= t.spend;
    L.push(
      [
        p2(t.d) + '/' + p2(t.m) + '/' + t.y,
        /DD$/.test(t.raw) ? 'DD' : /^STO/.test(t.raw) ? 'SO' : TYPES[t.kind] || 'CR',
        q(t.raw),
        t.spend > 0 ? '£' + t.spend.toFixed(2) : '',
        t.spend < 0 ? '£' + (-t.spend).toFixed(2) : '',
        '£' + bal.toFixed(2)
      ]
        .map((x) => (/,/.test(x) && !x.startsWith('"') ? '"' + x + '"' : x))
        .join(',')
    );
  }
  fs.writeFileSync(path.join(out, file), L.join('\n') + '\n');
  record(file, list, {
    preamble_lines: 0,
    duplicates: 0,
    junk_rows: 0,
    format: 'comma, DD/MM/YYYY, Paid out and Paid in columns, pound sign, type codes, card dates in description'
  });
})();

// E. Pacific Savings (US). Tab-separated, "Sep 05, 2026" dates, amounts always
// positive with a DEBIT/CREDIT type column, long processor descriptions, page
// breaks repeated header, a trailer total, exact duplicate rows.
(function () {
  const R = rng(55),
    file = 'E_pacific_savings.tsv';
  const pool = NA.filter(
    (c) =>
      ![
        'Rent',
        'ICBC',
        'Compass Card',
        'Presto',
        'BC Hydro',
        'FortisBC',
        'Rogers',
        'Telus',
        'Shaw',
        'Tim Hortons',
        'Loblaws',
        'No Frills',
        'Save On Foods',
        'Canadian Tire',
        'Winners',
        'Shoppers Drug Mart',
        'SkipTheDishes',
        'Crave',
        'Cineplex',
        'BC Ferries',
        'UBC Tuition',
        'CRA',
        'Indigo',
        'Air Canada',
        'GoodLife Fitness'
      ].includes(c[1])
  );
  const ms = pickMerchants(R, pool, 36, []);
  const list = txns(R, ms, {
    income: [INCOME[0], INCOME[1]],
    decorate: (v, R) =>
      R() < 0.55
        ? 'PURCHASE AUTHORIZED ON ' +
          p2(9) +
          '/' +
          p2(1 + Math.floor(R() * 28)) +
          ' ' +
          v +
          ' S' +
          Math.floor(1e11 + R() * 9e11) +
          ' CARD 4417'
        : v
  });
  const H = 'Date\tDescription\tAmount\tType';
  const rows = list.map((t) =>
    [
      MON[t.m - 1] + ' ' + p2(t.d) + ', ' + t.y,
      t.raw,
      Math.abs(t.spend).toFixed(2),
      t.spend > 0 ? 'DEBIT' : 'CREDIT'
    ].join('\t')
  );
  const L = [
    H,
    ...rows.slice(0, 50),
    'Page 1 of 2',
    '',
    H,
    ...rows.slice(50, 53),
    ...rows.slice(50, 53),
    ...rows.slice(53),
    'Total\t\t' + list.reduce((s, t) => s + Math.abs(t.spend), 0).toFixed(2) + '\t'
  ];
  fs.writeFileSync(path.join(out, file), L.join('\n') + '\n');
  record(file, list, {
    preamble_lines: 0,
    duplicates: 3,
    junk_rows: 4,
    format:
      'tab, "Sep 05, 2026" dates, positive amounts with DEBIT/CREDIT type column, processor descriptions, page break with repeated header, total trailer'
  });
})();

// labels.csv and truth.json
const cnt = {},
  first = [],
  rowsOut = ['file,raw_description,merchant,category,split,kind,count'];
for (const l of labels) {
  const k = l.file + '|' + l.raw;
  if (!cnt[k]) {
    cnt[k] = 0;
    first.push(l);
  }
  cnt[k]++;
}
for (const l of first)
  rowsOut.push([l.file, q(l.raw), q(l.merchant), q(l.category), l.split, l.kind, cnt[l.file + '|' + l.raw]].join(','));
// sanity: a raw description must map to one category
const m = {};
for (const l of labels) {
  if (m[l.raw] !== undefined && m[l.raw] !== l.category) throw new Error('conflict ' + l.raw);
  m[l.raw] = l.category;
}
fs.writeFileSync(path.join(out, 'labels.csv'), rowsOut.join('\n') + '\n');
fs.writeFileSync(path.join(out, 'truth.json'), JSON.stringify(truth, null, 1));
const n = Object.values(truth).reduce((s, t) => s + t.transactions, 0);
console.log('files', Object.keys(truth).length, 'transactions', n, 'labelled descriptions', rowsOut.length - 1);
for (const [f, t] of Object.entries(truth)) console.log(f, t.transactions);
