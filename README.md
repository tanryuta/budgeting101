# Budgeting 101

[![Tests](https://github.com/tanryuta/budgeting101/actions/workflows/test.yml/badge.svg)](https://github.com/tanryuta/budgeting101/actions/workflows/test.yml)

A personal budgeting app that turns messy bank exports into a monthly budget, a cash-flow statement, trip savings plans and a 12-month forecast. It runs entirely in the browser: no server, no account, no build step and no libraries. Your numbers stay in your browser's local storage.

**At a glance**

- **Four tabs:** Budget, Cash flow, Trips and 12-month forecast, all working from the month you pick.
- **CSV import** that reads five different bank export layouts (North American, UK and German conventions), cleans them step by step and shows its work.
- **Measured categorization:** 99.0% of 572 labelled transactions get the right category, and 97.0% on merchants held out from tuning. The test statements are synthetic, so expect lower on real data; see [how it was measured](docs/csv-import.md#measured-accuracy-version-2).
- **Finance laid out like a statement:** opening and closing balances that carry across months, fixed vs variable costs, budget vs actual with signed variance, savings rate and emergency-fund runway.
- **Your data stays yours:** saved only in your browser, with a backup you can copy out and restore, checked before it replaces anything.
- **58 automated tests** (56 in Node, 2 in Python) that run against the code as shipped.

## Contents

- [The four tabs](#the-four-tabs)
- [What's real data and what's sample data](#whats-real-data-and-whats-sample-data)
- [How the CSV import works](#how-the-csv-import-works)
- [Run it](#run-it)
- [How the code is organised](#how-the-code-is-organised)
- [Tests](#tests)
- [Design decisions](#design-decisions)
- [Known limitations](#known-limitations)
- [Version history](#version-history)

Detailed docs: [The finance behind each tab](docs/finance.md) · [CSV import and cleaning](docs/csv-import.md) · [Flight price check](docs/flight-prices.md)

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
- A what-if line with expenses cut by a percentage you choose.
- Planned trips are taken out in their departure month, and a red dot marks the first month the balance would go negative.
- The same projection is listed month by month in a table under the chart.
- Once an opening balance is set on the Cash flow tab, the forecast offers to start from that tab's closing balance, so both tabs tell the same story.

Every formula is written out in [The finance behind each tab](docs/finance.md).

## What's real data and what's sample data

| Data | What it is |
| --- | --- |
| Your budget, trips and settings | Stored only in your browser's local storage under the key `budgetWheel`. Nothing is sent anywhere. Clearing site data deletes it, so use **Back up or restore your data** at the bottom of any tab to keep a copy. |
| A new, empty budget | Starts with example items (Salary $3,200, Rent $1,500 and so on) so the charts have something to show. Edit or remove them. |
| Imported statements | Read in the browser; the file never leaves your device. |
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

## How the code is organised

```
index.html          Page markup and the embedded data (test set, fares, airports)
css/app.css         Styles, in numbered sections that follow the page
js/finance.js       Pure finance maths: cash flow, runway, budget vs actual, flow diagram, trips, forecast, fares
js/app.js           Everything on the page, in numbered sections (saved data, wheel, month bar,
                    categories, comparison, CSV import, accuracy check, forecast, cash flow, trips, backup)
js/backup.js        Checks a pasted backup before it replaces the saved budget
js/tabs.js          The four section tabs
tests/              Node tests: CSV import, finance maths, tabs, backups
eval/eval.js        Accuracy report on the labelled test set, for any version of the app
testdata/           Five synthetic bank statements, labels and expected totals
generator/          Seeded generator for the test statements and its merchant list
tools/              Fare download, sample fares and the script that embeds data in index.html
docs/               Detailed explanations of the finance, the CSV import and the fare check
```

A few conventions make it easy to follow:

- **One saved object.** `data` holds every month, trip and setting and is saved to local storage after each change. `state` is the month picked in the month bar.
- **Render everything from data.** Any change calls `render()`, which redraws every tab from `data`, so the screen can't drift from what's saved.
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

- `tests/csv-import.test.js` (30 tests): parsing, the cleaning decisions, categorization, and a regression guard that fails if accuracy on the labelled test set drops below 95% overall or 90% on holdout merchants.
- `tests/finance.test.js` (16): the cash-flow statement and running balance, fixed vs variable, runway, budget vs actual, the flow diagram's balancing, trip totals and monthly set-aside, the forecast projection and trips in it, distance, fare lookup by route and season, the distance-based estimate, the buy-now-or-wait verdict, the price log and the embedded data.
- `tests/tabs.test.js` (5): the tab markup, keyboard behaviour, and which tab opens first.
- `tests/backup.test.js` (5): which backups are accepted, which are refused and why.
- `tools/test_fetch_fares.py` (2): the fare download's transforms, offline.

GitHub Actions runs the Node tests, the fare tool tests and the accuracy report on every push and pull request (`.github/workflows/test.yml`).

The tests load the real code from `index.html` and the `js/` files (through `tests/app-source.js`) and run it in a sandbox, so they always test the app as shipped rather than a copy.

## Design decisions

- **Browser only.** Bank statements are sensitive, so nothing is uploaded and there is no backend to secure.
- **Rules, not a trained model, for categories.** Every suggestion can be explained ("keyword rule", "from your budget"), it works offline, and the review step produces labelled data that could train and evaluate a model later.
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
- Trip costs appear in the forecast, not in the month's cash-flow statement. Record actual trip spending as expenses in that month to include it.
- The fare check has real route data only for U.S. domestic routes, and only after `tools/fetch_fares.py` has been run. International routes get no typical fare.
- Data lives in one browser. There is no sync; the backup is copied and pasted by hand.

## Version history

- **v4:** Budget, Cash flow, Trips and 12-month forecast tabs; code split into `css/` and `js/` files and formatted; the forecast can start from the Cash flow closing balance; backup and restore; dropdowns no longer hide long category names; new docs.
- **v3:** Cash-flow statement, budget vs actual, flow diagram, runway, trips and the flight price check.
- **v2:** Messier bank exports, a written cleaning log, and accuracy measured on a labelled test set (11.7% → 99.0%).
- **v1:** The budget wheel, month-to-month comparison and a first CSV import whose accuracy hadn't been measured.
