/*
 * Checks a pasted backup before it replaces the saved budget. Pure: text in, verdict out.
 * Loaded before js/app.js, which shows the backup and wires the Restore button.
 * Tested in tests/backup.test.js.
 */

// Returns { ok: true, data, summary } for a usable backup, or { ok: false, error } saying what is wrong.
function readBackup(text) {
  var data;
  try {
    data = JSON.parse(String(text || '').trim());
  } catch (e) {
    return { ok: false, error: 'This is not a Budgeting 101 backup: it could not be read as JSON.' };
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.months) || !data.months.length) {
    return { ok: false, error: 'This backup has no months in it.' };
  }
  var isItem = function (x) {
    return (
      x &&
      typeof x.name === 'string' &&
      x.name.trim() !== '' &&
      typeof x.amt === 'number' &&
      isFinite(x.amt) &&
      x.amt > 0
    );
  };
  var ids = {},
    items = 0;
  for (var i = 0; i < data.months.length; i++) {
    var m = data.months[i],
      label = 'Month ' + (i + 1);
    if (!m || typeof m.id !== 'number' || !Array.isArray(m.income) || !Array.isArray(m.expenses)) {
      return { ok: false, error: label + ' is missing its id, income or expenses.' };
    }
    if (ids[m.id]) return { ok: false, error: label + ' has the same id as another month.' };
    ids[m.id] = true;
    if (m.ym !== undefined && !/^\d{4}-\d{2}$/.test(m.ym)) {
      return { ok: false, error: label + ' has a month that is not written as YYYY-MM.' };
    }
    var bad = m.income.concat(m.expenses).filter(function (x) {
      return !isItem(x);
    })[0];
    if (bad)
      return { ok: false, error: label + ' has an item without a name or with an amount that is not above zero.' };
    items += m.income.length + m.expenses.length;
  }
  if (data.trips !== undefined && !Array.isArray(data.trips))
    return { ok: false, error: 'The trips in this backup are not a list.' };
  if (!ids[data.active]) data.active = data.months[0].id;
  var trips = (data.trips || []).length;
  return {
    ok: true,
    data: data,
    summary:
      data.months.length +
      (data.months.length === 1 ? ' month, ' : ' months, ') +
      items +
      (items === 1 ? ' item' : ' items') +
      (trips ? ', ' + trips + (trips === 1 ? ' trip' : ' trips') : '')
  };
}
