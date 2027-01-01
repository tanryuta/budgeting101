/*
 * Makes the backup text and checks a pasted backup before it replaces the saved budget.
 * Pure: text in, verdict out. Loaded before js/app.js, which shows the backup and wires the
 * Restore button. Tested in tests/backup.test.js.
 *
 * Each backup carries a check code, "check": a CRC-32 of the rest of the backup. A backup is
 * copied and pasted by hand, through notes apps and emails, so it can come back changed and still
 * be valid JSON: a digit typed over, a line deleted, an amount edited by hand. JSON.parse and the
 * shape checks below can't see those; the check code can. Decision 4 in docs/decisions.md.
 */

// CRC-32 (the IEEE 802.3 polynomial, as used by zip, PNG and Ethernet), over the UTF-8 bytes of
// `text`. A CRC treats the bytes as a polynomial over GF(2), the field with two elements, and
// the check code is the remainder after dividing by a fixed degree-32 polynomial. Any change
// confined to 32 consecutive bits leaves a different remainder, so one changed character (up to 4
// bytes in UTF-8) or two swapped neighbours is always caught; a larger change slips through with
// chance about 1 in 2^32. It is not a security seal: anyone can recompute it after an edit.
// The 256-entry table holds the remainder for every possible byte, so each byte costs one table
// lookup, a shift and an XOR: O(length) with a small constant.
var CRC_TABLE = (function () {
  var t = [];
  for (var n = 0; n < 256; n++) {
    var c = n;
    for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();
function crc32(text) {
  var crc = 0xffffffff,
    s = String(text);
  function add(b) {
    crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  }
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    // UTF-8 encoding by hand, so this works wherever the page runs (no TextEncoder needed).
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length) {
      var lo = s.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo < 0xe000) {
        c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) add(c);
    else if (c < 0x800) {
      add(0xc0 | (c >> 6));
      add(0x80 | (c & 63));
    } else if (c < 0x10000) {
      add(0xe0 | (c >> 12));
      add(0x80 | ((c >> 6) & 63));
      add(0x80 | (c & 63));
    } else {
      add(0xf0 | (c >> 18));
      add(0x80 | ((c >> 12) & 63));
      add(0x80 | ((c >> 6) & 63));
      add(0x80 | (c & 63));
    }
  }
  return ('0000000' + ((crc ^ 0xffffffff) >>> 0).toString(16)).slice(-8);
}

// The text of everything except the check code, as JSON.stringify writes it. Parsing and
// re-writing JSON gives back the same text (key order, number and string formatting are all fixed
// by the language standard), so spacing or line breaks added by a notes app don't matter; only
// changes to the values do.
function backupBody(data) {
  var rest = {};
  Object.keys(data).forEach(function (k) {
    if (k !== 'check') rest[k] = data[k];
  });
  return JSON.stringify(rest);
}

// The backup text for `data`: the same JSON the app saves, with "check" first.
function makeBackup(data) {
  var out = { check: crc32(backupBody(data)) };
  Object.keys(data).forEach(function (k) {
    if (k !== 'check') out[k] = data[k];
  });
  return JSON.stringify(out);
}

// Returns { ok: true, data, summary, check } for a usable backup, or { ok: false, error } saying what
// is wrong. `check` is 'match' (exactly as Budgeting 101 made it), 'changed' (it has been edited
// since: still usable, but the page asks before restoring it) or 'none' (made before check codes).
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
  var check = 'none';
  if (data.check !== undefined) {
    check = String(data.check).toLowerCase() === crc32(backupBody(data)) ? 'match' : 'changed';
    delete data.check;
  }
  if (!ids[data.active]) data.active = data.months[0].id;
  var trips = (data.trips || []).length;
  return {
    ok: true,
    data: data,
    check: check,
    summary:
      data.months.length +
      (data.months.length === 1 ? ' month, ' : ' months, ') +
      items +
      (items === 1 ? ' item' : ' items') +
      (trips ? ', ' + trips + (trips === 1 ? ' trip' : ' trips') : '')
  };
}
