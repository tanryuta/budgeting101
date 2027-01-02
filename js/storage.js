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
 *      saves. A tab now remembers the exact text it last loaded or wrote, and before writing it
 *      checks that storage still holds that text; if another tab has written something else since,
 *      it refuses and says so, instead of overwriting. This is optimistic concurrency control: no
 *      lock, and the rare conflict is detected rather than prevented. Comparing the text itself,
 *      not a version number, means a tab that rewrites the same data (the page saves once as it
 *      opens) doesn't count as a change.
 *
 * What it can't do: local storage has no atomic compare-and-swap, so two tabs saving within the
 * same instant can still both pass the check. The window is the time between one getItem and one
 * setItem, microseconds, against the minutes-long window before.
 */
/* storage-logic:start (tested in tests/storage.test.js) */
// The text stored under `key` now (null when nothing is), or undefined if storage can't be read.
function readSaved(storage, key) {
  try {
    return storage.getItem(key);
  } catch (e) {
    return undefined;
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

// Save `data` under `key` if storage still holds `seen`, the text this tab last loaded or wrote
// (null if there was nothing). `force` skips that check, for a restore or "keep this tab's version".
// Returns { ok: true, seen, bytes, wrote } or { ok: false, reason, bytes } where reason is
//   'conflict' - another tab saved something else since this one loaded; nothing was written
//   'full'     - the browser's storage quota is used up; nothing was written
//   'blocked'  - the browser doesn't allow this page to use storage
//   'unknown'  - any other error
// `seen` in the answer is the text to pass next time. `wrote` is false when storage already held
// exactly this text, so nothing needed writing.
function saveState(storage, key, data, seen, force) {
  var text = JSON.stringify(data),
    bytes = storedBytes(text),
    now = readSaved(storage, key);
  if (now === undefined) return { ok: false, reason: 'blocked', bytes: bytes };
  if (now === text) return { ok: true, seen: text, bytes: bytes, wrote: false };
  if (!force && now !== seen) return { ok: false, reason: 'conflict', bytes: bytes };
  try {
    storage.setItem(key, text); // setItem either stores the whole text or throws and stores nothing
  } catch (e) {
    return { ok: false, reason: storageError(e), bytes: bytes };
  }
  return { ok: true, seen: text, bytes: bytes, wrote: true };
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
