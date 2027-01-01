/*
 * Saving the budget to the browser's local storage, without losing changes quietly.
 * Pure apart from the storage object it is given, so tests/storage.test.js runs it against a fake.
 * Loaded before js/app.js, which calls saveState() after every change. Decision 3 in
 * docs/decisions.md explains the two problems it handles:
 *
 *   1. A write can fail. Local storage has a quota (about 5 MB per site in most browsers) and
 *      some browsers refuse it altogether in private windows. The app used to catch that error
 *      and carry on, so the page looked saved when it wasn't. Now the reason is returned and shown.
 *
 *   2. Two tabs can overwrite each other (a "lost update"). Each tab loads the budget once and
 *      saves its whole copy after every change, so edits made in tab A vanish the next time tab B
 *      saves. Each save now also writes a generation number under KEY + ':gen'. A tab remembers the
 *      generation it loaded or last wrote, and before writing it checks that nobody has written
 *      since; if someone has, it refuses and says so, instead of overwriting. This is optimistic
 *      concurrency control, the same check a database does with a row version.
 *
 * What it can't do: local storage has no compare-and-swap, so two tabs saving within the same
 * instant can still both pass the check. The window is the time between one getItem and one
 * setItem, microseconds, against the minutes-long window before.
 */
/* storage-logic:start (tested in tests/storage.test.js) */
function genKey(key) {
  return key + ':gen';
}

// The generation now in storage (0 when none was ever written), or null if storage can't be read.
function readGen(storage, key) {
  try {
    return +storage.getItem(genKey(key)) || 0;
  } catch (e) {
    return null;
  }
}

// Bytes the saved text takes. Browsers count local storage in UTF-16 code units, 2 bytes each.
function storedBytes(text) {
  return String(text).length * 2;
}

// Which kind of failure a storage error is. Browsers name the quota error differently.
function storageError(e) {
  var n = (e && (e.name || '')) + ' ' + (e && e.code);
  if (/QuotaExceeded|NS_ERROR_DOM_QUOTA_REACHED| 22$| 1014$/.test(n)) return 'full';
  if (/SecurityError/.test(n)) return 'blocked';
  return 'unknown';
}

// Save `data` under `key` if storage still holds generation `gen` (the one this tab last saw).
// `force` skips that check, for a restore or for "keep this tab's version".
// Returns { ok: true, gen, bytes } or { ok: false, reason, gen, bytes } where reason is
//   'conflict' - another tab saved since this one loaded; nothing was written
//   'full'     - the browser's storage quota is used up; nothing was written
//   'blocked'  - the browser doesn't allow this page to use storage
//   'unknown'  - any other error
function saveState(storage, key, data, gen, force) {
  var text = JSON.stringify(data),
    bytes = storedBytes(text),
    now = readGen(storage, key);
  if (now === null) return { ok: false, reason: 'blocked', gen: gen, bytes: bytes };
  if (!force && now !== gen) return { ok: false, reason: 'conflict', gen: now, bytes: bytes };
  try {
    // The data first, then the generation. If the generation write failed after the data write
    // had succeeded, the next save from this tab would see an old generation and refuse, which
    // errs on the side of not overwriting.
    storage.setItem(key, text);
    storage.setItem(genKey(key), String(now + 1));
  } catch (e) {
    return { ok: false, reason: storageError(e), gen: now, bytes: bytes };
  }
  return { ok: true, gen: now + 1, bytes: bytes };
}

// The sentence the page shows for a failed save.
function saveProblem(res) {
  var kb = Math.round(res.bytes / 1024);
  if (res.reason === 'conflict')
    return 'Budgeting 101 is open in another tab or window, and that copy saved changes after this one loaded. To avoid overwriting them, this tab has stopped saving. Reload to carry on with the latest version, or keep this tab’s version instead.';
  if (res.reason === 'full')
    return (
      'Your last change was not saved: this browser’s storage for the page is full (the budget needs about ' +
      kb +
      ' KB). Copy a backup first, then remove months or imported items you no longer need.'
    );
  if (res.reason === 'blocked')
    return 'This browser is not letting the page save, as in some private windows, so changes will be lost when you close it. Copy a backup to keep them.';
  return 'Your last change could not be saved. Copy a backup to keep it.';
}
/* storage-logic:end */
