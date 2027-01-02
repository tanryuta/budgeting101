# Budgeting 101

[![Tests](https://github.com/tanryuta/budgeting101/actions/workflows/test.yml/badge.svg)](https://github.com/tanryuta/budgeting101/actions/workflows/test.yml)

A personal budgeting app that turns messy bank exports into a monthly budget, a cash-flow statement, trip savings plans and a 12-month forecast. It runs entirely in the browser: no server, no account, no build step and no libraries. Your numbers stay in your browser's local storage.

**At a glance**

- **Four tabs:** Budget, Cash flow, Trips and 12-month forecast, all working from the month you pick.
- **CSV import** that reads five different bank export layouts (North American, UK and German conventions), cleans them step by step and shows its work.
- **Measured categorization:** 99.0% of 572 labelled transactions get the right category, and 97.0% on merchants held out from tuning. The test statements are synthetic, so expect lower on real data; see [how it was measured](docs/csv-import.md#measured-accuracy-version-2).
- **A forecast that says how sure it is:** a shaded 80% range around the 12-month projection, sized from how far the same forecast was off on your own past months, with that backtest shown month by month.
- **What-if sliders** for income, rent and other spending that update savings rate, emergency-fund runway and the forecast as you drag.
- **Spending trends, tested before they're trusted:** each category's recent months as a least-squares line with a significance test, and a projection that keeps only as much of each trend as has predicted your own months (ridge-shrunk lines chosen by time-series validation), with an 80% range and a backtest that reruns the choice on earlier months only. In a simulation of 5,000 households it missed less than the plain trend line in every case, by up to 81%.
- **Suggestions you can check:** rule-based advice that quotes the figures it rests on, and in the iPhone app an optional AI adviser (Claude) that is sent only monthly totals by category and whose reply is checked number by number before it is shown.
- **Export to SQL:** one button saves your months as a CSV that the companion [budgeting101-sql](https://github.com/tanryuta/budgeting101-sql-analysis) project loads, checks and analyses with your categories.
- **Finance laid out like a statement:** opening and closing balances that carry across months, fixed vs variable costs, budget vs actual with signed variance, savings rate and emergency-fund runway.
- **Your data stays yours:** saved only in your browser, with a backup you can copy out and restore, checked before it replaces anything.
- **Money added in whole cents**, so a budget where spending equals income never shows "Over by $0" (floating-point sums did in 18% of random cases).
- **Saving that can't fail quietly:** a full or blocked browser storage is reported, and two open tabs can't erase each other's edits.
- **126 automated tests** (117 in Node, 9 in Python) that run against the code as shipped, plus the API's and the iPhone app's own.
- **A decision log** ([docs/decisions.md](docs/decisions.md)) that explains six recent changes, each drawing on one course from my degree: the problem, the options, the trade-offs and the measurements.

## Contents

- [The four tabs](#the-four-tabs)
- [What's real data and what's sample data](#whats-real-data-and-whats-sample-data)
- [How the CSV import works](#how-the-csv-import-works)
- [Run it](#run-it)
- [Export to SQL](#export-to-sql)
- [How the code is organised](#how-the-code-is-organised)
- [Tests](#tests)
- [Design decisions](#design-decisions)
- [Known limitations](#known-limitations)
- [Version history](#version-history)

Detailed docs: [Decision log](docs/decisions.md) · [The finance behind each tab](docs/finance.md) · [Spending trends and money advice](docs/trends-and-advice.md) · [CSV import and cleaning](docs/csv-import.md) · [Flight price check](docs/flight-prices.md) · [API reference](docs/api.md) · [Regular payments](docs/regular-payments.md) · [The iPhone app's glass look](docs/glass-design.md)

## The four tabs

The month bar above the tabs picks the month every tab works from. **Add month** starts the next month with a copy of the latest month's items, so you only change what's different.

### Budget

What you earn and spend in the month, and how it changed.

- **Budget wheel:** income on the outer ring, expenses on the inner ring, on one shared scale. If you spend more than you earn, the gap shows as a dashed red arc.
- **Income and expenses:** add, rename, recolour or remove items; each expense has a category.
- **Import a bank statement:** see [How the CSV import works](#how-the-csv-import-works).
- **Month-to-month expenses:** each category this month vs last month, in dollars, percent and share of income. Categories that are new or up 10% or more are highlighted. Click one to chart its change across all months and see saving tips for it.

### Cash flow

Where the money went, laid out like a cash-flow statement.

- **Statement:** opening balance, money in, fixed costs, variable spending, net cash flow and closing balance. Each month opens at the previous month's closing balance.
- **Ratios:** savings rate (net ÷ income), fixed costs as a share of income, and how many months your emergency fund would last on all spending and on fixed costs only.
- **Budget vs actual:** set a budget per category. Variance is actual minus budget, so a positive number always means over budget, and the status is written in words as well as colour.
- **Where the money goes:** a flow diagram from income sources to spending categories, with a "Saved" or "From savings" item so both sides balance, plus the same flows as a table.

### Trips

Plan a trip and see whether you can afford to save for it.

- Planned and actual amounts for flights, housing, food, entertainment and shopping, with cost per day and per person.
- **Save each month:** what's left to save ÷ months until departure, compared with this month's net cash flow, with the shortfall if it doesn't fit.
- **Flight price check:** compares a quoted fare with what passengers typically paid on that route and season, and gives buy-now-or-wait guidance with a stated confidence. It ships with sample fares; see [the data section](#whats-real-data-and-whats-sample-data).

### 12-month forecast

Your projected balance at the end of each of the next 12 months, if the picked month's income and spending carry on.

- Yearly income and expense growth rates, applied a twelfth at a time.
- **Likely range:** a shaded band where the balance would land 8 times in 10, if future months vary as much as your past ones did. It appears once there are 4 months up to the one you picked.
- **Backtest:** the same "next month looks like this month" forecast replayed on your past months. The tab says how far off it was on average (for the example budget, $186 a month), shows each month's forecast, actual and miss, and checks the range by leaving each month out in turn and seeing whether it still lands inside.
- **What-if panel:** sliders for income, rent and other spending (−50% to +50%), each with boxes for an exact percentage or monthly amount, update the dashed what-if line, monthly net, savings rate, emergency-fund runway and the first month below $0 as you drag, side by side with today's numbers.
- Planned trips are taken out in their departure month, and a red dot marks the first month the balance would go negative.
- **If your spending trends continue:** each category's trend over your last 12 months (or fewer), called rising or falling only when it is larger than the category's normal swing, where it leads in 12 months with an 80% range, how much it adds to what the forecast assumes, and when it passes its budget. The projection keeps as much of each trend as has helped predict your own past months, from the full line down to none, and names its choice. A dotted line on the chart shows the balance on that path. A backtest compares the projection with the plain trend line, "same as last month" and "average so far" on your own months; on the example budget it missed by $39 a month, against $168 for the plain line and $67 for "same as last month".
- **Suggestions:** up to five, from fixed rules (a rising category, a budget that is always missed or always beaten, a low savings rate, a small emergency fund, a balance heading below $0), each quoting the figures it uses. The exact figures are shown underneath. See [how the trends and suggestions work](docs/trends-and-advice.md).
- The same projection is listed month by month in a table under the chart.
- Once an opening balance is set on the Cash flow tab, the forecast offers to start from that tab's closing balance, so both tabs tell the same story.

Every formula, and the assumptions behind the range, is written out in [The finance behind each tab](docs/finance.md#backtest-nethistory-backtest).

## What's real data and what's sample data

| Data | What it is |
| --- | --- |
| Your budget, trips and settings | Stored only in your browser's local storage under the key `budgetWheel`. Nothing is sent anywhere. Clearing site data deletes it, so use **Back up or restore your data** at the bottom of any tab to keep a copy. |
| A new, empty budget | Starts with six example months (Salary $3,200, Rent $1,500 and so on, with groceries and side income that vary) and a $6,000 emergency fund, so the charts, the forecast range and its backtest have something to show. All made up; edit or remove them. |
| Imported statements | Read in the browser; the file never leaves your device. |
| AI adviser (iPhone app only) | When you tap **Ask the AI adviser**, your server sends your monthly totals by category and the figures worked out from them (no transactions, descriptions or merchants) to the Claude API. [What is sent](docs/trends-and-advice.md#what-the-ai-adviser-is-sent). The web page never sends anything. |
| "Try a sample statement" and the test set in `testdata/` | Synthetic statements generated by `generator/generate.js` from a list of 119 well-known merchants. No real personal data. |
| Flight fares in the shipped app | **Sample fares, not real prices**, generated by `tools/make_sample_fares.py` in the same shape as the U.S. DOT data. The app labels them as sample wherever they're used. Run `tools/fetch_fares.py` to replace them with real DOT averages. |
| Airports | A hand-entered list of major airports with approximate coordinates, used only to measure distance. |

## How the CSV import works

```mermaid
flowchart LR
  A[CSV file] --> B[Find header and delimiter]
  B --> C[Detect columns, signs and decimal separator]
  C --> D[Read dates and amounts, count bad rows]
  D --> E[Remove duplicates and transfers]
  E --> F[Clean merchant names]
  F --> G[Suggest categories]
  G --> H[You review]
  H --> I[Add to each month]
```

1. **Read the file the way the bank wrote it:** the header row is found even under account details, the delimiter (comma, semicolon, tab or pipe) is chosen from the data, and day-first vs month-first dates and decimal commas are decided by votes over the whole column.
2. **Keep only real spending and income:** duplicates from overlapping exports, page and total lines, card payments received and transfers between your own accounts are left out, and refunds net against the purchase instead of counting as income.
3. **Clean merchant names:** `VISA DEBIT PURCHASE SQ *BLUE BOTTLE #1234` becomes `Blue Bottle`, so repeat purchases group together.
4. **Suggest a category:** a category you already used for that merchant wins, then category names in the text, then keyword rules. Each merchant's category is a vote across its rows.
5. **Show the work:** every cleaning step is listed with counts and examples, every suggestion says where it came from, and you can change any column choice or category before importing.

Re-importing the same file updates the budget instead of adding the same spending twice.

### Accuracy

Measured end to end on five synthetic statements (599 rows, 572 labelled spending transactions), with no review and no learned categories. A row the importer dropped counts as wrong.

| Version | Overall | Holdout merchants | Months whose spending matches to the cent |
| --- | --- | --- | --- |
| v1 | 11.7% | 12.9% | 5 of 15 |
| v2 cleaning, v1 rules | 40.0% | 39.1% | 15 of 15 |
| **v2 (current)** | **99.0%** | **97.0%** | **15 of 15** |

The same person wrote the merchant list, the labels and the rules, and most merchants are well-known chains, so these numbers are an upper bound. Real statements with small local businesses will score lower. See [per-category precision and recall, the six remaining mistakes and how to measure on your own data](docs/csv-import.md#measured-accuracy-version-2).

## Run it

Open `index.html` in any modern browser. That's it.

To work on it, you need [Node.js](https://nodejs.org/) 18 or later for the tests, and Python 3 for the fare tools. Neither needs any packages installed.

To swap the sample fares for real U.S. DOT averages (needs internet access to data.transportation.gov, no key):

```
python3 tools/fetch_fares.py    # downloads the latest eight quarters into data/
python3 tools/build_data.py     # puts the data into index.html
```

## Export to SQL

**Export to SQL** (under every tab) saves `budgeting101_sql.csv`, which the companion [budgeting101-sql](https://github.com/tanryuta/budgeting101-sql-analysis) project loads into SQLite so its data-quality checks and analysis queries (month-over-month change, anomalies, recurring charges, savings rate and more) run on your own budget:

```
python -m scripts.load_app_export budgeting101_sql.csv
python -m scripts.run_checks --db outputs/app.db
python -m scripts.run_queries --db outputs/app.db
```

- **Same format as a bank file, plus your category:** `Date, Description, Amount, Balance, Category`. The SQL project validates it with the same strict rules it uses for bank exports and keeps the categories you chose here.
- **One row per item per month,** dated the 1st, because this app stores monthly amounts rather than single purchases.
- **Signed amounts with exactly two decimals,** money in positive and money out negative, written from whole cents so there is no rounding drift.
- **Running balance** from the Cash flow tab's opening balance, so the SQL project's balance check can reconcile it.
- **Exact matches:** `%` and `_` in names become spaces (SQL treats them as wildcards), and a name you used in two categories gets its category added in brackets, because a merchant has one category in the SQL schema.

If the page can't save files (some embedded previews can't), **Copy CSV** copies the same text. Both projects test the format from their side: `tests/sqlexport.test.js` here and `tests/test_app_export.py` there.

## How the code is organised

```
index.html          Page markup and the embedded data (test set, fares, airports)
css/app.css         Styles, in numbered sections that follow the page
js/finance.js       Pure finance maths: cash flow, runway, budget vs actual, flow diagram, trips, forecast,
                    backtest, likely range, what-if, fares
js/trends.js        Spending trends: least-squares lines, prediction ranges, the trend backtest
js/advisor.js       Rule-based suggestions, and the AI adviser's figures, prompt, schema and reply checks
js/app.js           Everything on the page, in numbered sections (saved data, wheel, month bar,
                    categories, comparison, CSV import, accuracy check, forecast and what-if, cash flow,
                    trips, backup, export to SQL)
js/backup.js        Makes the backup text with its CRC-32 check code, and checks a pasted backup
js/storage.js       Saves to local storage: reports failed writes, stops one tab overwriting another
js/sqlexport.js     Builds the Export to SQL CSV
js/tabs.js          The four section tabs
tests/              Node tests: CSV import, finance maths, money in cents, trends, adviser, tabs, backups,
                    saving, SQL export
eval/eval.js        Accuracy report on the labelled test set, for any version of the app
eval/*.js           Measurements behind docs/decisions.md: money rounding, the trend study, import speed,
                    and a run of the whole page in a simulated browser (page-smoke.js, needs jsdom)
testdata/           Five synthetic bank statements, labels and expected totals
generator/          Seeded generator for the test statements and its merchant list
tools/              Fare download, sample fares and the script that embeds data in index.html
docs/               Detailed explanations of the finance, the CSV import and the fare check
```

A few conventions make it easy to follow:

- **One saved object.** `data` holds every month, trip and setting and is saved to local storage after each change. `state` is the month picked in the month bar.
- **Render everything from data.** Any change calls `render()`, which redraws every tab from `data`, so the screen can't drift from what's saved.
- **Money in cents.** Sums of amounts go through `sumAmts()`/`toCents()`, so equal totals compare as equal.
- **Pure logic in its own files.** `js/finance.js` and `js/backup.js` take values in and give values out, with no page or storage access, so the tests run them on their own.
- **Escape on output.** Text from the user or from an imported file goes through `esc()` before it is put into HTML.
- **Formatted with Prettier** (settings in `.prettierrc.json`).

## Tests

```
node --test                                    # Node 18+, from the project root
python3 -m unittest discover -s tools -p 'test_*.py'
node eval/eval.js index.html                   # accuracy report on the labelled test set
node eval/eval.js index.html old.html          # same pipeline with another version's rules
APP_FILE=path/to/index.html node --test        # test a different copy of the app
```

See [the decision log](docs/decisions.md) for the measurement scripts in `eval/`.

- `tests/csv-import.test.js` (30 tests): parsing, the cleaning decisions, categorization, and a regression guard that fails if accuracy on the labelled test set drops below 95% overall or 90% on holdout merchants.
- `tests/finance.test.js` (22): the backtest (no look-ahead, MAE and RMSE, the leave-one-out check of the range), the likely range's square-root widening, the what-if sliders, the cash-flow statement and running balance, fixed vs variable, runway, budget vs actual, the flow diagram's balancing, trip totals and monthly set-aside, the forecast projection and trips in it, distance, fare lookup by route and season, the distance-based estimate, the buy-now-or-wait verdict, the price log and the embedded data.
- `tests/trends.test.js` (19): the least-squares line and its t-test against a worked example, the prediction range, no look-ahead in the trend backtest, the trend line winning on a steady rise and losing on noise, budgets, the trend balance matching the forecast when nothing trends; ridge lines against a worked example, the one-standard-error rule, no look-ahead in the choice or in its backtest, a creep being kept (and, with 12 months, kept in its own category only), and a simulation guard that the projection never does worse than the plain line 12 months out.
- `tests/money.test.js` (7): the zero-based budget that floating point got wrong, 20,000 random budgets against exact integer arithmetic, cash flow, what-if and trend totals to the cent.
- `tests/storage.test.js` (8): two tabs saving (the second is stopped, the first one's change survives), a tab rewriting identical data not counting as a conflict, forced overwrites, a full quota, blocked storage, each browser's quota error, and no direct writes left in the page.
- `tests/advisor.test.js` (9): the figures hold no item names, each suggestion rule, the AI adviser's prompt and schema, and the checks that drop a reply's invented numbers or categories.
- `tests/tabs.test.js` (5): the tab markup, keyboard behaviour, and which tab opens first.
- `tests/backup.test.js` (11): which backups are accepted, which are refused and why; CRC-32 against the standard values, backups that match after re-spacing, edited backups flagged, old backups still accepted, and every one-digit change or swap of neighbouring digits caught.
- `tests/sqlexport.test.js` (6): the Export to SQL format the budgeting101-sql project relies on: column order, signed two-decimal amounts from whole cents, running balance, CSV quoting, wildcard removal and names used in two categories.
- `tools/test_fetch_fares.py` (9): the fare download's transforms, and against a local HTTP server: which errors are retried, Retry-After, backoff, and atomic file writes.

GitHub Actions runs the Node tests, the fare tool tests and the accuracy report on every push and pull request (`.github/workflows/test.yml`).

The tests load the real code from `index.html` and the `js/` files (through `tests/app-source.js`) and run it in a sandbox, so they always test the app as shipped rather than a copy.

## Design decisions

- **Browser only.** Bank statements are sensitive, so nothing is uploaded and there is no backend to secure.
- **Rules first, AI second, for advice.** The rule-based suggestions always work and can be traced to one rule and one number. The AI adviser only ever sees the same figures, runs on the server so its key stays there, and is checked against those figures; when in doubt, the app shows the rules.
- **Rules, not a trained model, for categories.** Every suggestion can be explained ("keyword rule", "from your budget"), it works offline, and the review step produces labelled data that could train and evaluate a model later.
- **Reasons written down.** Recent changes each have an entry in [the decision log](docs/decisions.md): the options weighed, the trade-offs, and a measurement, including where the measurement didn't favour the change.
- **Measure before tuning.** The labelled test set and its dev/holdout split came first; the accuracy numbers above are from that set, with the caveats stated.
- **Suggestions, not decisions.** Categories, column choices and sign conventions are all shown and can be changed before anything is imported.
- **Accessible by default.** Keyboard-operable tabs and tables, visible focus, labelled form controls, status in words as well as colour, and a layout that works on a phone.

## Known limitations

- Merchants are cut to two words, so different merchants can collide or one chain can split ("Starbucks" and "Starbucks Coffee").
- One category per merchant: a seller like Amazon can't be split across categories.
- Keyword rules are English-first, with some German and UK terms. A small local business with no category word in its name lands in Other.
- A generic word can win over a better one: "PARKMOBILE" matches the Utilities word "mobile" before the Transport word "parking".
- Duplicate removal can drop genuinely repeated purchases; it can be switched off.
- One currency, no conversion and no multiple accounts. Importing a chequing account and the card it pays counts the card spending once on the card and again as the card payment.
- The forecast repeats one month; it doesn't know about one-off bills, irregular income, interest or tax.
- Spending trends are straight lines through at most 12 months, so seasonal spending can look like a trend, and with a few months the ranges are wide. The trend's 80% range is too narrow when spending really is creeping or drifting (it held 53% to 63% of the time in the simulation). See [the limits](docs/trends-and-advice.md#limits).
- Two tabs saving in the very same instant can still both pass the save check: browser storage has no atomic compare-and-swap.
- The AI adviser's checks catch numbers and categories that aren't in your figures; they can't judge whether advice built from real numbers is wise. It is general budgeting guidance, not financial advice.
- The likely range assumes month-to-month misses are independent and centred on zero. A steady trend breaks that, and with only a few months of history one unusual month can widen the band a lot. The leave-one-out count shows how well it has held up, but on 4 to 6 months it is a rough check.
- Trip costs appear in the forecast, not in the month's cash-flow statement. Record actual trip spending as expenses in that month to include it.
- The fare check has real route data only for U.S. domestic routes, and only after `tools/fetch_fares.py` has been run. International routes get no typical fare.
- Data lives in one browser. There is no sync; the backup is copied and pasted by hand.

## Version history

- **v8:** Six changes drawing on my coursework, each explained in [the decision log](docs/decisions.md): money added in whole cents; spending trends shrunk by as much as your own months justify, chosen by time-series validation and measured on 5,000 simulated households; failed saves shown and tabs kept from erasing each other's edits; a CRC-32 check code on backups; a faster CSV import; and a fare download that retries only temporary failures and writes its files atomically.
- **v7:** Spending trends by category with a significance test, prediction ranges and a backtest; the balance if trends continue on the forecast chart; rule-based suggestions; and an AI adviser in the iPhone app (Claude, through the API) that is sent only monthly totals and whose reply is checked against them.
- **v6:** The iPhone app gets a frosted-glass look with tested text contrast, regular payments, budget pace, category renaming, password change and signing out other devices. The API is split into route modules, with versioned migrations, one database transaction per multi-step change, settings checked at start-up, health checks, renewing sessions and request ids.
- **v5:** Likely range and backtest on the 12-month forecast, what-if sliders for income, rent and other spending, Export to SQL for the budgeting101-sql project, and six example months for a new budget.
- **v4:** Budget, Cash flow, Trips and 12-month forecast tabs; code split into `css/` and `js/` files and formatted; the forecast can start from the Cash flow closing balance; backup and restore; dropdowns no longer hide long category names; new docs.
- **v3:** Cash-flow statement, budget vs actual, flow diagram, runway, trips and the flight price check.
- **v2:** Messier bank exports, a written cleaning log, and accuracy measured on a labelled test set (11.7% → 99.0%).
- **v1:** The budget wheel, month-to-month comparison and a first CSV import whose accuracy hadn't been measured.

## Mobile app and API

An iPhone-style app ([`mobile/`](mobile/README.md)) with accounts and a PostgreSQL-backed API ([`server/`](server/README.md)). The web app above still works on its own, with no server.

- **App (React Native, Expo):** the same budget, cash flow, forecast and trips, spending trends and suggestions, an **Ask the AI adviser** button, plus regular payments found from repeating charges and where this month's spending is heading against each budget. Frosted-glass panels over a soft backdrop, with every text colour tested for WCAG AA contrast on the glass, and solid panels when Reduce Transparency is on ([design notes](docs/glass-design.md)).
- **API (TypeScript, Fastify, PostgreSQL):** one file per group of endpoints, inputs checked with zod, money in integer cents, numbered migrations, and one database transaction for every change that touches several tables. Monthly totals are kept by triggers so screens stay fast with a million rows ([measured](server/README.md#measured)). Every endpoint is described in the [API reference](docs/api.md), and a test keeps the reference and the code in step.
- **Tests:** the API's tests run against a real PostgreSQL database in CI, including a check that the monthly totals always equal a fresh `GROUP BY`.
