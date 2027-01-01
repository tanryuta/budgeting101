# Decision log: applying coursework to Budgeting 101

This page records six changes made on 1 January 2027, each drawing on one course from my degree. For every change it gives the problem, the options I weighed, what I chose and why, what it costs, and the measurement behind it. Where a measurement didn't favour the change, it says so.

**How the courses were matched.** The course titles are the relevant coursework listed on my resume. The course codes are UBC's codes for those titles. The concepts named under each decision are standard topics of courses with those titles; this log doesn't claim they came from a particular lecture or assignment.

| # | Change | Course | Result, measured |
| --- | --- | --- | --- |
| 1 | [Money is added in whole cents](#1-money-is-added-in-whole-cents) | Numerical Computation for Algebraic Problems (CPSC 302) | A zero-based budget showed "Over by $0" in 18.4% of random cases; now never |
| 2 | [Spending trends are shrunk by as much as your own months justify](#2-spending-trends-are-shrunk-by-as-much-as-your-own-months-justify) | Applied Machine Learning (CPSC 330) | 12 months out, misses 13% to 81% less than the old trend line in all 10 simulated cases |
| 3 | [Failed saves are shown, and tabs can't erase each other's edits](#3-failed-saves-are-shown-and-tabs-cant-erase-each-others-edits) | Computer Hardware and Operating Systems (CPSC 313) | Two defects fixed that could each lose data without a word |
| 4 | [Backups carry a CRC-32 check code](#4-backups-carry-a-crc-32-check-code) | Algebra and Coding Theory (MATH 342) | Every one-digit edit and every swap of neighbouring digits in a test backup is caught |
| 5 | [The import works out each distinct description once](#5-the-import-works-out-each-distinct-description-once) | Algorithm Design and Analysis (CPSC 320) | About 18% faster on typical statements, up to 8% slower in the worst case, linear either way |
| 6 | [The fare download retries only what can succeed, and writes safely](#6-the-fare-download-retries-only-what-can-succeed-and-writes-safely) | Internet Computing (CPSC 317) | A bad request now fails in 1 try instead of 4; a cut-off run can't leave half a file |

**Reproduce every number here:**

```
node --test                                          # 117 Node tests
python3 -m unittest discover -s tools -p 'test_*.py' # 9 Python tests
node eval/money-rounding.js                          # decision 1
node eval/trend-study.js                             # decision 2 (a few seconds)
node eval/import-speed.js index.html old/index.html  # decision 5, against a checkout of an older version
node eval/eval.js index.html                         # categorization accuracy, unchanged at 99.0% / 97.0%
node eval/page-smoke.js                              # the whole page in a simulated browser (needs jsdom)
```

The outputs used in this log are saved in [`eval/results/`](../eval/results/). Timings depend on the machine; the simulations and counts are seeded and come back exactly.

## How I chose what to work on

- **A defect or a measured weakness first.** Each change starts from something that was wrong or measurably weak in the app, not from a course topic looking for a place to go. Three of the six (1, 3 and the retry part of 6) fix behaviour that was simply incorrect.
- **Measure before and after, the same way.** Every claim in the table has a script or a test behind it, and the "before" number comes from the same script run on the old code.
- **Keep the app's constraints.** The web app runs from one HTML file with no build step, no libraries and no server. Everything below keeps that; nothing new is installed.
- **Say what the change doesn't do.** Each decision ends with its limits.

I also looked at ideas that didn't make the cut; they're at the end, with the reasons.

---

## 1. Money is added in whole cents

**Course:** Numerical Computation for Algebraic Problems (CPSC 302): floating-point representation, round-off error, and why the order and form of a computation matter.

**Problem.** Amounts were stored as dollars in JavaScript numbers (binary floating point) and added directly. Most two-decimal amounts can't be represented exactly in binary: 10.10 is stored as 10.0999999999999996447. Each addition rounds again, so a sum can end a tiny distance above or below the true total. That distance is invisible until the code compares two totals. The budget wheel decides "over budget" with `expenses > income`, so a **zero-based budget**, a common method where every dollar of income is assigned and spending equals income exactly, could show:

> Over by $0

with a red shortfall arc. A concrete case, now a test: income $2,450.60; expenses $1,500.00 + $10.10 + $540.20 + $400.30 add up in floating point to 2450.6000000000004.

**How often.** `eval/money-rounding.js` builds 100,000 random zero-based budgets (3 to 12 expenses of $0.01 to $2,000, seeded). The floating-point sum came out above the income in **18.4%**, below it in 18.3%, and equal in only 63.3%. The same round-off could show a savings rate of −0% and, in the running balance, carry a tiny error from month to month.

**Options considered.**

| Option | Verdict |
| --- | --- |
| Compare with a tolerance (`exp - inc > 0.005`) at each comparison | Rejected. It fixes one comparison at a time, and every future comparison has to remember it. `budgetVsActual` already did this; the wheel didn't. |
| Round each sum with `r2()` before comparing | Rejected. Rounding the result of an inexact sum usually works but isn't guaranteed: it depends on how far the error has grown, which depends on the number and order of items. |
| Kahan (compensated) summation | Rejected. It shrinks the error a lot but still gives a float that may differ from the decimal total. |
| A decimal library | Rejected. The app has no dependencies, and money here only needs addition and subtraction of cents. |
| **Add in integer cents, convert to dollars once at the end** | **Chosen.** |

**Choice.** `toCents(n) = Math.round(n * 100)` and `sumAmts(list)` in `js/finance.js`. Why it is exact: an amount typed with two decimals is stored as the double nearest to it, so `n * 100` lands within a tiny fraction of a whole number and rounding recovers the exact cent count. Integers are exact in a double up to 2^53, which is about $90 trillion in cents, so every sum of cents is exact. The final `cents / 100` gives the double nearest the true decimal total, which is the same double you get by typing that total. So two totals that are equal to the cent compare as equal.

It is used by the cash-flow statement and running balance, the net history behind the forecast's backtest, the what-if panel, the monthly totals behind spending trends (which keeps its own copy, because the iPhone app loads that file alone), the budget wheel and the month-to-month table, and the import's per-merchant and per-month totals. `money()` also turns −0 into 0, so nothing can show "$-0".

**Trade-offs.** Amounts with more than two decimals are treated as whole cents, which is right for money. Percentage changes in the what-if panel make fractions of a cent, so each scaled total is rounded to the cent once; this matches what the old code showed.

**Evidence after.** `tests/money.test.js` (7 tests): the example above nets to exactly +0; 20,000 random budgets match exact integer arithmetic and net to exactly zero when spending equals income; `toCents` recovers every cent count from 0 to $10,000 in steps of 7 cents. The import's accuracy report is unchanged (99.0% overall, 97.0% holdout, all 15 months exact to the cent). Run as a whole page in a simulated browser (`eval/page-smoke.js`), the zero-based month above shows "Over by $0" on the previous version and "Left over $0" on this one.

---

## 2. Spending trends are shrunk by as much as your own months justify

**Course:** Applied Machine Learning (CPSC 330): regularisation (ridge regression), the bias-variance trade-off, choosing hyperparameters by cross-validation, cross-validation for time series, and keeping the data you score on out of every choice.

**Problem.** The forecast tab carried each category's least-squares trend line forward 12 months. A straight line through a few noisy months chases the noise: on the example budget it missed next month's spending by **$168** on average, against $67 for plainly repeating last month. The tab admitted this ("read the trend path as what could happen if habits carry on, not as a prediction"), but the projected balance and the "balance below $0" suggestion were still built on that line. A false alarm that your balance will go negative is bad advice.

One example budget can't settle how to fix it: six months give three or four test points. So I first built **`eval/trend-study.js`**, a simulation of households whose true behaviour is known, in five situations a budget really meets (steady habits; one category creeping up 3% a month; levels that wander like a random walk; rent up 12% partway through; occasional one-off purchases of $300 to $1,500), with 6 or 12 known months, 500 households each. Every method is scored on the 12 months after the known ones, which none of them saw. The old trend line missed by $153 to $741 a month at 12 months out, the worst of all the methods in 9 of the 10 cases.

**Options considered.**

| Option | Verdict |
| --- | --- |
| Drop the trend projection and always show "same as last month" | Rejected. That's what the main forecast already does; on steady histories it misses 27% to 41% more than the average does 12 months out, and a real creep would never show. |
| Always use the average of the months | Close, but rejected as a fixed rule: it ignores a real trend and lags a real level change (it loses to a trend in the 12-month creep case). It stays in as a candidate. |
| Exponential smoothing or Holt's method | Rejected for now. Each has smoothing parameters that would need the same tuning, and with 6 to 12 months of data there isn't enough to tune more than one. |
| **Ridge-shrunk lines, with the shrinkage chosen on your own months** | **Chosen.** |

**Choice.** `js/trends.js` now has seven candidates, from no trend to the full least-squares trend:

| Candidate | What it predicts |
| --- | --- |
| same as last month | the last month repeats |
| flat at the average | ridge with λ = ∞: the slope is shrunk to 0 |
| λ = 256, 64, 16, 4 | ridge: slope = Sxy / (Sxx + λ), the intercept (the mean, since x is centred) is not penalised |
| full trend line | λ = 0, ordinary least squares |

Because Sxx grows with the cube of the number of months, a fixed λ shrinks less as history builds up: with 6 months λ = 64 keeps 21% of the slope, with 12 months 69%. More data lets more of a trend through, which is what regularisation should do.

**How the choice is made** (`trendErrors`, `pickCandidate`):

1. **Rolling-origin validation.** From each past month with at least 3 months before it, each candidate sees only the months before and predicts 1 and 3 months ahead. An ordinary random k-fold split would let a model "predict" January from March, which a forecast can never do.
2. **Pooled over categories until there is a full year.** With fewer than 12 months, the misses are added up across every category and one choice is made for all, because a single category's handful of months makes its own choice mostly luck. With 12 months (the full window), each category chooses for itself, so one category that really is creeping can keep its trend while the rest stay flat. I measured both ways before deciding: choosing per category with 6 months made 12-month misses up to 21% larger (steady: $132 against $109), while with 12 months it cut them by 10% for creep and 27% for rent rise, for a 4% loss on drift. I didn't tune the switch-over point; 12 is simply the length of the window.
3. **The one-standard-error rule.** With a handful of scored months, the candidate with the smallest average miss is partly luck, and luck favours the candidates that bend most to the data. So the rule takes the smallest average miss, allows one standard error on top, and picks the most cautious candidate inside that allowance. When I compared the two in the simulation, taking the plain smallest gave 12-month misses up to 2.4 times larger (rent rise, 6 months: $314 against $132).
4. **No evidence, no trend.** With no month to score yet, it uses "same as last month", which is what the forecast already assumes.

**Scoring it honestly.** The tab's backtest now has a fourth column, "This page's projection", and at each past month the whole procedure is rerun using only the months before it: the choice of candidate included. Scoring the chosen candidate on the same months it was chosen on would flatter it. A test changes the last month of a history and checks that every earlier backtest row stays identical.

**What the "rising" label means now.** The least-squares slope and its t-test still decide "rising", "falling" or "steady". They answer a different question, whether there is a trend at all, that a significance test is built for. The projection answers what to expect next. When they differ the table shows both, for example "+$25 a month, rising (projection uses +$17 a month)".

**Evidence after** (`eval/results/trend-study.txt`, 500 households per row, typical miss of total monthly spending 12 months out):

| Situation | Known months | Same as last | Average | Old trend line | **Tuned** |
| --- | --- | --- | --- | --- | --- |
| Steady | 6 | $126 | $99 | $314 | **$109** |
| Creep | 6 | $164 | $157 | $315 | **$158** |
| Drift | 6 | $196 | $190 | $399 | **$196** |
| Rent rise | 6 | $136 | $119 | $686 | **$127** |
| One-offs | 6 | $342 | $266 | $741 | **$266** |
| Steady | 12 | $131 | $93 | $153 | **$97** |
| Creep | 12 | $167 | $180 | $174 | **$152** |
| Drift | 12 | $187 | $198 | $274 | **$213** |
| Rent rise | 12 | $129 | $117 | $323 | **$98** |
| One-offs | 12 | $325 | $258 | $438 | **$264** |

- **Against the old trend line:** smaller misses in all 10 cases, by 13% (creep, 12 months) to 81% (rent rise, 6 months).
- **Against the simple baselines:** with 12 months the tuned projection is the best of all four methods for creep and rent rise, and elsewhere never far behind: at worst 14% above whichever simple method suited the situation (drift, 12 months; a test checks it stays within 25% on a smaller run). Each fixed baseline is far worse somewhere: "same as last month" misses 41% more than the average on steady 12-month histories, and the average misses 18% more than the tuned projection on 12-month creep. That robustness is the point, because the app can't know which situation a real household is in.
- **The 80% range is better overall, though too narrow in two situations.** How often a range holds can be gamed by widening it, so the study also scores each range with the *interval score* (its width, plus 10 times how far the truth fell outside it, the standard scoring rule for an 80% range; lower is better). The new range beats the old line's range in all 10 cases, for example $545 against $1,609 on steady 6-month histories; the closest is creep with 12 months ($772 against $779). It held 77% to 90% of the time in most cases, but only 53% to 63% 12 months out when spending was creeping or drifting (see limits and the follow-up below).
- **On the example budget:** the tuned projection missed next month's spending by **$39** on average, against $67 for "same as last month", $75 for the average and $168 for the old line. That covers only 3 test months, so it's a rough check; the simulation is the real evidence.
- **Cost:** about 4 ms each time the forecast tab is drawn, with 15 categories and 12 months, on this machine.

**Limits, stated on the page and here.**

- **The 80% range is too narrow when there is a real trend or drift.** In the simulation it held 53% to 63% of the time 12 months out for creep and drift, against 77% to 90% elsewhere (the old line's range held 47% to 85%). The range formula allows for noise and for uncertainty in the slope, but not for the bias that shrinking introduces. An attempt to fix this made the ranges worse overall; see the follow-up below.
- **With under 12 months, pooling can outvote one trending category.** With one creeping category among five, 6-month histories chose "flat" 93% of the time. Per-category choice was worse at that length (above), so this is the price of not being fooled by noise.
- **The page's own backtest can't test the per-category choice.** It replays the rule at each past month, and every past month has under 12 months before it, so the backtest always shows the pooled choice. The per-category step rests on the simulation alone.
- **A category can be called rising while its projection stays flat.** The label comes from the t-test, the projection from the pooled choice. The "rising category" suggestion only appears when the projection adds spending, so in that case it doesn't appear; the table still shows the rise.
- **I tried three selection rules on this same simulation** (smallest miss, and the one-standard-error rule with two orderings of caution) and kept the best. Choosing among rules on the same data that scores them can flatter the winner a little, the same problem this decision avoids inside the app. The margins between the two one-standard-error orderings were small; the gap to the smallest-miss rule was large.
- **The simulation is mine.** Its situations and noise levels are my assumptions about household spending, not measured from real statements.

### Follow-up: widening the range from its own misses (tried, measured, not shipped)

The obvious fix for the narrow range is to size it from the backtest's own misses, as the 12-month forecast's range is. I tried two versions in `js/trends.js`, each making the range at least as wide as 1.28 times the typical miss k months ahead:

1. **Misses compounding like a random walk** (typical one-month miss × √k). Coverage 12 months out rose to 91% to 100%, and the ranges became about three times as wide. Far too wide for steady spending, whose misses don't grow.
2. **Misses growing as measured** (the typical 1-month and 3-month misses fit a growth rate, between "no growth" and "growing in step with the months"). Coverage in the creep and drift cases rose from 54%–63% to 65%–70%. (These two tries were measured before the per-category step was added, against the pooled version's numbers.)

But the second version's interval score was **worse in 8 of the 10 cases** (for example $988 against $703 for rent rise with 6 months) and better only for creep and drift with 12 months. The wider ranges cost more everywhere else than the extra hits gained. So it isn't shipped: a range that holds more often by being wider everywhere isn't a better range. The scoring rule caught what coverage alone would have hidden. The study keeps both measures, so the next attempt (for example widening only when the backtest shows misses growing clearly faster than the formula expects) can be judged the same way.

---

## 3. Failed saves are shown, and tabs can't erase each other's edits

**Course:** Computer Hardware and Operating Systems (CPSC 313): storage and its failure modes, error handling at system boundaries, concurrency and race conditions, and atomic updates.

**Problem 1: a failed write was invisible.** `save()` wrapped `localStorage.setItem` in `try { } catch (e) {}`. Local storage has a quota (about 5 MB per site in most browsers, counted as 2 bytes per character), and some browsers refuse it in private windows. When a write failed, the page carried on as if saved, and the change was gone on the next visit. A large import over several years is the likely trigger.

**Problem 2: two tabs silently overwrote each other (a lost update).** Each tab reads the budget once when it opens and then saves its whole copy after every change. Open the app in two tabs, add a month in tab A, then change anything in tab B, and tab B's save erases tab A's month. This is the classic read-modify-write race.

**Options considered.**

| Option | Verdict |
| --- | --- |
| Show an error, do nothing about tabs | Rejected: the race loses data more often than a full quota does. |
| Merge the two tabs' changes | Rejected: merging a budget item by item needs rules for every kind of edit, and a wrong merge is worse than a clear question. |
| A lock (one tab writes at a time), for example with the Web Locks API | Rejected: a lock only puts the two writes in order. Tab B still holds the copy it loaded before tab A's change, so when its turn comes it writes that stale copy over A's work. The lost update remains. |
| Reload the other tab automatically when storage changes | Rejected: it would throw away whatever that tab was in the middle of typing. |
| **Optimistic concurrency control on the saved text, plus visible errors** | **Chosen.** |

**Choice.** A new file, `js/storage.js`, holds `saveState(storage, key, data, gen, force)`:

- A tab remembers the exact text it loaded or last wrote. Before writing, it reads what storage holds now: if that is still its own text, it writes; if it is already exactly the new text, there is nothing to write; if it is anything else, another tab has saved different data, so it refuses with reason `conflict` and writes nothing. This is compare-and-swap done by the application, the same idea as a database's check on a row version: no lock, and the rare conflict is detected rather than prevented.
- **Why the text and not a version number.** My first version kept a generation number beside the data and bumped it on every save. Running the whole page in a simulated browser (below) showed that the page saves once as it opens, so merely opening a second tab bumped the number and the first tab then reported a conflict that wasn't there. Comparing the text itself ignores a tab that rewrites identical data, and it also removed the second write.
- The page then stops saving in that tab and offers **Reload** (carry on with the latest) or **Keep this tab's version** (overwrite on purpose). A `storage` event, which browsers fire in every other tab when one tab writes, shows the warning as soon as the other tab saves, before this tab tries.
- A failed write returns `full`, `blocked` or `unknown`, and the page shows what happened and what to do ("Copy a backup first…"). Browsers name the quota error differently (`QuotaExceededError` with code 22, or Firefox's `NS_ERROR_DOM_QUOTA_REACHED` with 1014); `storageError` recognises both.
- Restoring a backup goes through the same function with `force`, because a restore is meant to replace everything.

**Trade-offs and limits.**

- Local storage has no compare-and-swap, so two tabs saving in the same instant could both pass the check. The window shrinks from minutes (the whole time a tab is open) to the microseconds between one read and one write.
- Each save reads the whole saved text back to compare it. For a budget of a few hundred kilobytes that is well under a millisecond; it would matter only for data near the browser's quota.
- The quota message can't say how much room is left, because browsers don't report the local storage quota; it says how big the budget is.

**Evidence.** `tests/storage.test.js` (8 tests) against a fake storage with a quota: two tabs where the second save is refused and the first tab's month survives; a tab that rewrites identical data isn't a conflict; a forced overwrite; a full quota that leaves the previous save intact; storage that can't even be read; each browser's quota error; and a check that no direct `localStorage.setItem` is left in the app.

`eval/page-smoke.js` then runs the whole page, every script as the browser loads it, in jsdom (a simulated browser) with storage shared between simulated tabs. It opens two tabs, adds an expense in each, and checks that the first tab's expense survives, the second tab shows the warning with its two buttons, and "Keep this tab's version" saves and clears it; that a storage event from another tab shows the warning; and that a full quota shows "not saved". All 18 of its checks pass. jsdom isn't a real browser, so real quota sizes and real cross-tab events are still untested.

---

## 4. Backups carry a CRC-32 check code

**Course:** Algebra and Coding Theory (MATH 342): error-detecting codes, polynomials over the finite field GF(2), and cyclic codes.

**Problem.** A backup is JSON that the person copies into a notes app or an email and pastes back months later. On the way it can change and still be valid JSON: a digit typed over, a line deleted, an amount "fixed" by hand, a find-and-replace. `readBackup` checks that the text parses and has the right shape, so it can't see any of that, and would restore the changed amounts as if they were the originals.

**Options considered.**

| Option | Verdict |
| --- | --- |
| No check (as before) | Rejected, for the reason above. |
| A simple checksum, such as the sum of the character codes | Rejected: it can't see a reordering. `{"amt":15.2}` and `{"amt":12.5}` have the same sum. A test shows this. |
| A cryptographic hash (SHA-256) | Rejected: its extra strength buys nothing here. Without a secret key, anyone who edits a backup can recompute any hash, so no code can prove a backup wasn't tampered with; against accidents, CRC-32's guarantees are the ones that matter. It would also make the backup code asynchronous (the browser's crypto API is), for no gain. |
| **CRC-32** | **Chosen**: built for accidental damage, with guarantees that match the errors that happen. |

**Choice.** `crc32()` in `js/backup.js` is the standard CRC-32 (the IEEE 802.3 polynomial used by zip, PNG and Ethernet), over the UTF-8 bytes of the backup. A CRC treats the bytes as a polynomial over GF(2) and keeps the remainder after dividing by a fixed degree-32 polynomial. Two properties from the algebra:

- **Any change confined to 32 consecutive bits is always caught.** One character is at most 4 bytes in UTF-8, so every single changed character, and every swap of two neighbouring ASCII characters, is detected.
- **Any larger change slips through with probability about 1 in 2^32** (one in 4.3 billion).

A 256-entry table holds the remainder for every possible byte, so each byte costs one lookup, a shift and an XOR. The UTF-8 encoding is written out by hand so the function works wherever the page runs. It matches the published check value (`123456789` → `cbf43926`) and Node's own `zlib.crc32` on non-ASCII text.

**How it is used.** `makeBackup()` writes `"check"` first, then the same JSON as before. The code is computed over the rest of the backup as `JSON.stringify` writes it, and on restore over the parsed backup written out the same way. Because the key order and the way numbers and strings are written are fixed by the JavaScript standard, re-spacing or reflowing by a notes app doesn't change the code; only changed values do. On restore the page says either that the code matches ("exactly as Budgeting 101 made it") or that it doesn't, and asks before restoring. A changed backup can still be restored, because a person may have edited it on purpose. Backups made before this change have no code and restore as before.

**Limits.** It detects accidents, not tampering; the page doesn't claim otherwise. It says that something changed, not what.

**Evidence.** `tests/backup.test.js`, 6 new tests: the standard check values; a round trip, including after pretty-printing; an edited amount flagged as changed; an old backup still accepted; **every** one-digit substitution and every swap of neighbouring digits in a sample backup (569 edits that still pass the shape checks) flagged as changed; and the character-sum counterexample.

---

## 5. The import works out each distinct description once

**Course:** Algorithm Design and Analysis (CPSC 320): asymptotic analysis, measuring growth empirically, and memoisation (trading memory for repeated work).

**Question first: does the import scale?** Before optimising anything I checked for super-linear behaviour, the thing that actually breaks on a large file. Duplicate removal and merchant grouping already used hash tables, one lookup per row. `eval/import-speed.js` doubles the rows each step (504 to 8,064, several years of a chequing account): time roughly doubles each step, in the old code and the new. So the import is linear, and no step needed a different algorithm.

**Where the time goes.** A CPU profile of the import on about 19,000 rows showed the category guess (scanning the category names and then up to dozens of keyword rules, each a regular expression) and the two text clean-ups (`clean`, `norm`) among the largest costs, all per row. All three are pure functions of the description, and statements repeat descriptions: the same subscription every month, the same pay deposit, the same shop. In the test statements, 155 of 358 rows (43%) have a description not seen earlier in the file.

**Options considered.**

| Option | Verdict |
| --- | --- |
| Combine all keyword rules into one regular expression | Rejected: the rules are tried in priority order and the first match wins; one combined pattern finds the leftmost match instead, which would change categories. |
| Move the import to a Web Worker so the page doesn't freeze | Rejected for now: browsers restrict loading a worker script on a page opened straight from a file, which is how this app is meant to run, and I couldn't test the alternatives in a real browser here. |
| Skip the per-row header-row check for rows that can't be a header | Tried and measured: within the noise (under 5%), so removed again to keep the code simple. |
| **Memoise the three per-row steps by description** | **Chosen.** |

**Choice.** Inside `impProcess`, each description's cleaned text, merchant name and category guess are remembered in a table for the length of one import. The work goes from O(N × R) for N rows and R rules to O(U × R + N) for U distinct descriptions. The results are identical because the functions are pure and the category list doesn't change during one import.

**Evidence** (`eval/results/import-speed.txt`, median of 7 runs, this machine, 8,064 rows):

| Descriptions | Before | After | Change |
| --- | --- | --- | --- |
| Every year repeats (best case) | 157 ms | 91 ms | 42% faster |
| 43% new, as in the test statements | 175 ms | 144 ms | 18% faster |
| None repeats (worst case) | 186 ms | 201 ms | about 5% to 8% slower |

The worst case is slower because remembering answers that are never reused costs a table insert per row. I kept the change because real statements repeat descriptions. The 30 import tests and the accuracy report (99.0% / 97.0%, 15 of 15 months exact) are unchanged.

**Limits.** This is a constant-factor gain, not a new complexity class; for the file sizes a person imports, the page's own drawing of the review table may matter more, and I haven't measured that without a browser.

---

## 6. The fare download retries only what can succeed, and writes safely

**Course:** Internet Computing (CPSC 317): HTTP status codes and their meaning, timeouts, retransmission with exponential backoff, and cooperating with a busy server.

**Problem.** `tools/fetch_fares.py` downloads the U.S. DOT fare data page by page. Its `get()` retried **every** error up to 4 times with fixed waits of 5, 10 and 15 seconds. That is wrong in both directions: a `400 Bad Request` (say, the dataset renamed a column) fails the same way every time, so it waited 30 seconds before reporting a problem it knew about at once; and a `429 Too Many Requests` usually says how long to wait, which it ignored. It also wrote `fares.json` with `json.dump(..., open(...))`: a run cut off halfway (network drop, Ctrl-C, full disk) left a half-written file that `build_data.py` would then embed in the app, and the file handle was never closed.

**Options considered.**

| Option | Verdict |
| --- | --- |
| Keep retrying everything, just longer | Rejected: it only makes permanent errors slower to report. |
| A third-party HTTP library with built-in retries | Rejected: the tools use only Python's standard library so anyone can run them without installing anything. |
| Keyset pagination (`:id > last`) instead of `$offset` | Considered: it avoids the database rescanning skipped rows on every page and can't skip or repeat a row if the data changes mid-download. Not done, because I can't check the live API's behaviour offline, and a wrong query would break the tool. |
| **Classify errors, back off with jitter, honour Retry-After, write atomically** | **Chosen.** |

**Choice.**

- **Retry only temporary failures:** 429, 500, 502, 503, 504, timeouts and dropped or refused connections. Any other 4xx stops at once with the real error.
- **Exponential backoff with full jitter:** wait a random time between 0 and min(60 s, 2 s × 2^attempt). Doubling gives a struggling server room to recover; the randomness stops many clients that failed together from all retrying at the same instant.
- **Retry-After wins:** when the server sends one, as seconds or as an HTTP date, that wait is used (up to 2 minutes).
- **Atomic writes:** each file is written to a temporary file in the same folder, flushed to disk, and renamed over the old one with `os.replace`, which is atomic on one file system. Both files are written only after both downloads succeed, and not at all if the download came back empty, so working data is never replaced by nothing.

**Evidence.** 7 new tests in `tools/test_fetch_fares.py`, run against a small HTTP server on the test machine, so nothing goes out: 503 with `Retry-After: 7` then 429 then success (waits of 7 s and 2 s, 3 requests); 400 stops after 1 request with no wait; 502 three times gives up with the real error; a refused connection is retried; the backoff doubles and caps at 60 s; Retry-After dates are read; a write that fails halfway leaves the old file and no temporary file. I haven't run the real download against data.transportation.gov today.

---

## Considered and not done

- **HTTP caching (ETag and `If-None-Match`) for the API's report endpoints**, so the iPhone app doesn't download unchanged totals again. A good fit for Internet Computing, but the API's tests need its packages installed and a database, which I didn't set up for this work. It is the strongest next candidate.
- **A better-targeted fix for the trend range** in the creep and drift cases; the simple calibration was measured and rejected (decision 2, follow-up).
- **Moving the CSV import off the main thread**, once it can be tested in real browsers from a local file.

## What hasn't been checked

- None of this has been run in a real browser or on an iPhone. The web page's logic is tested in Node, and the whole page has been run in jsdom, a simulated browser (`eval/page-smoke.js`), which checks the new warning, its buttons, the backup messages and the trend text, but not layout, real storage quotas or real cross-tab events.
- The iPhone app copies the shared logic (`mobile/src/logic/`, regenerated with `node mobile/scripts/sync-logic.mjs`) and shows the new projection in one sentence on its forecast screen. Its TypeScript and its tests, and the API's, run in GitHub Actions; I didn't run them locally.
- Timings are from one machine; the simulations and counts are seeded and exact.
