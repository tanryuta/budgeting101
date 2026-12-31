/*
 * Export for SQL: turns the saved months into one CSV that the budgeting101-sql project loads with
 *   python -m scripts.load_app_export budgeting101_sql.csv
 * Pure: values in, text out. Loaded before js/app.js; tested in tests/sqlexport.test.js.
 *
 * The CSV has the same first four columns as the bank exports that project already reads
 * (Date, Description, Amount, Balance), plus the category you chose here, so its validation,
 * duplicate checks and analysis queries run unchanged and your categories are kept.
 *
 * This app stores monthly amounts, not single purchases, so each income or expense item becomes
 * one row dated the 1st of its month. Amounts are signed (money in positive, money out negative)
 * and written with exactly two decimals and no thousands separator, which is the strict format
 * the SQL project accepts. Balance is a running balance from `open` (the Cash flow opening balance).
 */
/* sql-export:start (pure functions, tested in tests/sqlexport.test.js) */
var SQL_EXPORT_HEADER = ['Date', 'Description', 'Amount', 'Balance', 'Category'];
var SQL_EXPORT_FILE = 'budgeting101_sql.csv';

// Whole cents -> '-1234.50'. Integer maths, so no floating-point rounding in the output.
function centsText(c) {
  var a = Math.abs(c);
  return (c < 0 ? '-' : '') + Math.floor(a / 100) + '.' + ('0' + (a % 100)).slice(-2);
}

// Quote a CSV field only when it needs it (comma, quote or line break), doubling inner quotes.
function csvField(s) {
  s = String(s);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

// The SQL project matches each description to a category with SQL LIKE, where % and _ are
// wildcards. Replacing them keeps every match exact; spaces are tidied so names group cleanly.
function cleanName(s) {
  return String(s).replace(/[%_]/g, ' ').replace(/\s+/g, ' ').trim();
}

// months: the app's saved months. catFn(item) gives an expense's category. open: starting balance.
// Returns { csv, rows, renamed, skipped } where renamed lists names that appeared in more than one
// category (each copy gets " (Category)" added so it keeps its own category in SQL) and skipped
// counts months with no YYYY-MM.
function sqlExport(months, catFn, open) {
  var list = months
      .filter(function (m) {
        return /^\d{4}-\d{2}$/.test(m.ym || '');
      })
      .sort(function (a, b) {
        return a.ym < b.ym ? -1 : 1;
      }),
    items = [];
  list.forEach(function (m) {
    m.income.forEach(function (x) {
      items.push({ ym: m.ym, name: cleanName(x.name), cents: Math.round(x.amt * 100), cat: 'Income' });
    });
    m.expenses.forEach(function (x) {
      var c = cleanName(catFn(x) || 'Other');
      // 'Income' is reserved for money in, so an expense category with that name is kept apart.
      if (c.toLowerCase() === 'income') c = 'Income (expense)';
      items.push({ ym: m.ym, name: cleanName(x.name), cents: -Math.round(x.amt * 100), cat: c });
    });
  });
  // SQL compares descriptions without regard to case, so group names the same way.
  var cats = {};
  items.forEach(function (it) {
    var k = it.name.toLowerCase();
    (cats[k] = cats[k] || {})[it.cat] = 1;
  });
  var renamed = Object.keys(cats).filter(function (k) {
    return Object.keys(cats[k]).length > 1;
  });
  var bal = Math.round((+open || 0) * 100),
    rows = [];
  items.forEach(function (it) {
    if (!it.name || !it.cents) return;
    bal += it.cents;
    var name = renamed.indexOf(it.name.toLowerCase()) >= 0 ? it.name + ' (' + it.cat + ')' : it.name;
    rows.push([it.ym + '-01', name, centsText(it.cents), centsText(bal), it.cat]);
  });
  var csv = [SQL_EXPORT_HEADER]
    .concat(rows)
    .map(function (r) {
      return r.map(csvField).join(',');
    })
    .join('\n');
  return { csv: csv + '\n', rows: rows, renamed: renamed, skipped: months.length - list.length };
}
/* sql-export:end */
