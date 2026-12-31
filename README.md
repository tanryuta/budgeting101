# Budgeting 101

A one-file budgeting web app: a monthly income and expense wheel, a month-to-month comparison, CSV bank-statement import with cleaning and measured categorization accuracy, a cash-flow statement with budget vs actual, trip budgets with a flight price check, and a 12-month forecast. Everything runs in the browser and is saved in the browser's local storage.

- [CSV import and cleaning pipeline](#csv-import-and-cleaning-pipeline)
- [Version 2: messier exports and measured accuracy](#version-2-messier-exports-and-measured-accuracy)
- [Version 3: cash flow, trips and flight prices](#version-3-cash-flow-trips-and-flight-prices)

## CSV import and cleaning pipeline

Budgeting 101 can import a bank or credit card statement exported as CSV. Real exports are messy: different column layouts, date formats and sign conventions, noisy merchant names, and duplicate rows. This document describes how the app turns a raw file into clean, categorized, monthly budget data.

Everything runs in the browser. The file is read locally and nothing is uploaded.

### Pipeline overview

```mermaid
flowchart LR
  A[CSV file] --> B[Parse]
  B --> C[Detect columns and sign]
  C --> D[Validate rows]
  D --> E[Remove duplicates]
  E --> F[Normalize merchants]
  F --> G[Categorize]
  G --> H[User review]
  H --> I[Aggregate by month and merchant]
  I --> J[Import into budget]
```

The code lives in `index.html`. The main functions are `parseCSV`, `delim`, `parseDate`, `detectDec`, `parseAmt`, `stripBank`, `clean`, `norm`, `guessWhy`, `impLoad`, `impProcess`, `impLog`, `impStats`, `impEval`, `impGo` and `sampleCSV`.

Version 2 (see [Version 2](#version-2-messier-exports-and-measured-accuracy) below) added support for messier exports, a written log of every cleaning step, and an accuracy check on a labelled test set.

### Stages

#### 1. Parse
A small hand-written parser (no dependencies) that handles quoted fields, escaped quotes (`""`), line breaks inside quotes, CRLF line endings and a byte-order mark. The delimiter (comma, semicolon, tab or pipe) is the one that splits the most lines into the same number of fields, weighted by that number (v2; v1 looked only at the first line, which fails when a bank puts account details above the header). Blank rows are dropped.

#### 2. Detect columns and sign convention
- Columns are matched from the header names: date (`date`, `posted`, `time`), description (`desc`, `memo`, `payee`, `merchant`, `detail`, ...), amount or debit, and an optional credit column. If a column is not found the app falls back to the first three columns, and every choice can be changed with the dropdowns. Changing one re-runs the pipeline.
- Banks disagree on signs, so the app counts negative and positive values in the amount column. If negatives outnumber positives, spending is treated as negative; otherwise positive. This can be overridden.
- With separate debit and credit columns, the spend for a row is `|debit| - |credit|`.

#### 3. Validate and type each row
- **Dates:** `YYYY-MM-DD` (also with `/` or `.`), `MM/DD/YYYY` and `DD/MM/YYYY`, two-digit years, and an optional time suffix. Day-first versus month-first is inferred from the whole column: if any date has a first number above 12, the column is treated as day-first.
- **Amounts:** `$` and thousands separators are stripped. A value is negative if it has a minus sign, is wrapped in parentheses, or is marked `DR`. A decimal point is assumed.
- **Rejected rows:** a row is skipped and counted if the date cannot be read, the description is empty, or no amount can be read.

#### 4. Remove duplicates
Rows are keyed by `date | description (case-insensitive) | signed amount`; later copies are dropped and counted. This can be switched off, because two identical purchases on the same day are sometimes real.

#### 5. Normalize merchants
Descriptions such as `POS PURCHASE SAFEWAY #1234 VANCOUVER BC` become `Safeway`, so repeat purchases group together. Steps: drop a domain suffix and anything after it, cut the text at `#` or `*` or at the first number of 3+ digits, remove noise words (`pos`, `purchase`, `debit`, ...), remove non-letters, drop one-letter words, keep the first two words and apply Title Case.

| Raw description | Normalized |
| --- | --- |
| `POS PURCHASE SAFEWAY #1234 VANCOUVER BC` | Safeway |
| `NETFLIX.COM 866-579-7172` | Netflix |
| `SPOTIFY P3A12B` | Spotify |
| `DOORDASH*TACO SHOP` | Doordash |
| `ROGERS MOBILE 12345` | Rogers Mobile |

#### 6. Categorize
Each merchant gets one category, chosen in this order:

1. **Learned:** the category already used on an expense with the same name in any month of the budget.
2. **Custom categories:** a custom category name that appears in the description.
3. **Keyword rules:** built-in rules, checked in order: Credit card, Rent & fees, Utilities, Subscriptions, Health, Food, Entertainment, Transport. Only categories that are currently enabled can be assigned.
4. **Other**, if nothing matches.

A merchant whose total across the file is money coming in (payroll, refunds that exceed purchases) is treated as income and not categorized.

#### 7. Review and quality metrics
The review table lists every merchant with its transaction count, total and a category dropdown. The stats strip reports:

- rows read, transactions kept, rows skipped, duplicates removed, merchants found, months covered
- **Suggestions you kept** (called Auto-category accuracy in v1): the share of transactions whose final category equals the automatic suggestion, so it falls as you correct merchants. It is weighted by transaction count, not by dollars. It was renamed because it measures agreement with your review, not accuracy; the measured accuracy is in the accuracy check.
- **Spending left in Other:** the share of spending that no rule could place.

It starts at 100% before any review.

#### 8. Aggregate and import
Transactions are grouped by month (from the transaction date) and merchant, summed, and rounded to the cent. Refunds net against purchases within the month, and totals of zero or less are skipped. The app finds the matching month tab or creates it, then sets each item by name (same name: updated, new name: added). Re-importing the same file therefore updates the budget instead of duplicating it.

### Sample results

"Try a sample statement" loads a synthetic three-month statement with messy descriptions, one exact duplicate and one unreadable row.

| Step | Result |
| --- | --- |
| Rows read | 59 |
| Skipped (bad date) | 1 |
| Duplicates removed | 1 |
| Transactions kept | 57 |
| Merchants found | 16 |
| Months covered | 3 |
| Spending left in Other | 2% (the one merchant with no keyword match) |

## Version 2: messier exports and measured accuracy

v1 handled clean exports well, but its accuracy had never been measured. v2 adds a labelled test set, measures the whole pipeline on it, and fixes what the measurement showed.

### Labelled test set
`testdata/` holds five synthetic statements, 599 transactions over three months, with no real personal data. Each one copies the shape of a common kind of bank export:

| File | Shape |
| --- | --- |
| `A_northshore_chequing.csv` | Account details above the header, MM/DD/YYYY, signed amounts with `$` and thousands separators, a running balance, four rows repeated by an overlapping export, a "Pending" line |
| `B_maple_credit_card.csv` | Credit card: transaction and posted dates, separate Debit and Credit columns, the card payment shown as a credit, a refund |
| `C_rheinland_giro.csv` | German current account: semicolons, DD.MM.YYYY, decimal commas (`-1.234,56 €`), German headers, separate payee and purpose columns, a balance line at the end |
| `D_thames_current.csv` | UK current account: DD/MM/YYYY, Paid out and Paid in columns, `£`, card dates added to descriptions ("ON 06 Sep") |
| `E_pacific_savings.tsv` | Tab-separated, "Sep 05, 2026" dates, unsigned amounts with a DEBIT/CREDIT column, long card-processor descriptions, a page break with a repeated header, a total line, three exact duplicates |

`labels.csv` gives the correct category for every description, and `truth.json` gives the expected transaction count, duplicates and net spending per month for each file. The files come from `generator/generate.js` (seeded, so the same files come out every time) and `generator/catalogue.js`, which lists 119 merchants with the category each belongs to.

**Labelling conventions** (the app's nine default categories): Food covers groceries, restaurants, coffee and delivery. Transport covers fuel, transit, rideshare, parking and car servicing. Utilities covers power, gas bills, water, internet and phone. Subscriptions covers streaming, software and paid memberships. Health covers pharmacies and drugstores, dentists, physio, optical and gyms. Entertainment covers movies, games, concerts, bars and travel. Credit card covers card and loan payments. Rent & fees covers rent, mortgage, bank fees, insurance, tuition and tax. Other covers general shopping, cash, transfers to people, donations and pets. Some are judgment calls (Walmart is Other, Costco is Food, a bar is Entertainment).

**Dev and holdout.** Merchants are split by a fixed hash: 60% dev, 40% holdout. Rules were tuned only by looking at mistakes on dev merchants; holdout mistakes were looked at once, after tuning, and left alone. The labels were written before any rule was changed. Two labels were corrected before the first measurement because they broke the conventions above (the drugstore dm was in Other, and one "bar" was a restaurant).

### How it is measured
`impEval` (in the app) and `eval/eval.js` (offline, works on any version of the app) run the full pipeline on each file with no review and no learned categories, then compare every spending transaction's suggested category with its label. A transaction the importer dropped counts as wrong ("Not imported"), so this is end-to-end accuracy. Income rows are scored on whether they were recognised as income, card payments on whether they were left out, and spending on whether each month's total matches `truth.json` to the cent.

### Results (572 labelled spending transactions)

| Version | Overall | Holdout merchants | Rows imported of 599 | Months matched to the cent |
| --- | --- | --- | --- | --- |
| v1 (cleaning and rules as published) | 11.7% | 12.9% | 409 | 5 of 15 |
| v2 cleaning, v1 rules | 40.0% | 39.1% | 596 (+3 transfers left out) | 15 of 15 |
| **v2** | **99.0%** | **97.0%** | 596 (+3 transfers left out) | 15 of 15 |

v1 read only two of the five files correctly: the account details above the header in A shifted every column, C's decimal commas turned -3,34 into 334, and E's dates were unreadable. With v2's cleaning, v1's rules still left 331 of their 343 mistakes in Other, because they named few merchants. The step from 40% to 99% is the rule changes below.

Per category in v2:

| Category | Transactions | Precision | Recall | F1 |
| --- | --- | --- | --- | --- |
| Food | 198 | 100% | 100% | 100% |
| Subscriptions | 114 | 100% | 100% | 100% |
| Transport | 96 | 100% | 96.9% | 98.4% |
| Other | 43 | 97.7% | 100% | 98.9% |
| Entertainment | 37 | 100% | 100% | 100% |
| Rent & fees | 24 | 92.3% | 100% | 96.0% |
| Health | 24 | 100% | 91.7% | 95.7% |
| Utilities | 21 | 87.0% | 95.2% | 90.9% |
| Credit card | 15 | 100% | 100% | 100% |

All six remaining mistakes are holdout merchants, and they show the two weak spots of keyword rules: a generic word matching first ("PARKMOBILE" hits "mobile", so Utilities instead of Transport, 3 transactions; "PF CLUB FEES" hits "fees", so Rent & fees instead of Health, 2), and an abbreviation no rule knows ("SWM VERSORGUNGS GMBH", a German utility, left in Other, 1).

**Read these numbers with care.** The same person wrote the merchant list, the labels and the rules, and the merchants are mostly well-known chains, so the rules know many of them by name. The holdout split stops direct tuning on those merchants but not general knowledge of them. Expect lower accuracy on a real statement, especially one full of small local businesses. The honest next step is to label 100 to 300 of your own transactions (see below) and report that number beside this one.

### Cleaning decisions
Each step is written out in the app under "Cleaning steps applied", with counts and examples for the file you loaded.

1. **Find the header instead of assuming line 1.** Many banks put the account name, number and statement period above the header. The first of the first 30 non-blank rows whose cells match at least two kinds of column name (date, description, amount, credit, balance) is the header; rows above it are skipped and shown. Header words include German, French and Spanish terms (Buchungstag, Empfänger, Betrag, montant, importe).
2. **Choose the delimiter from the data.** The delimiter that splits the most lines into the same number of fields, weighted by that number. This beats looking at line 1, which in C would be a two-cell preamble.
3. **Ignore the balance column.** A running balance looks like an amount, so columns named balance, saldo or solde are never picked as the amount.
4. **Use a DEBIT/CREDIT type column only when it is clearly one.** At least 80% of dated rows must say debit, credit, DR or CR, and only when there is no separate credit column. UK type codes like DEB and DD do not qualify.
5. **Decimal comma by vote.** Each value votes: one with both separators settles it (the last one is the decimal), otherwise a comma or point followed by one or two digits votes for that separator. Three digits after a separator ("1,234") are ambiguous and do not vote. Can be overridden.
6. **Dates.** Adds month names ("Sep 05, 2026", "5 Sep 2026", "05-SEP-26"), compact YYYYMMDD and the dotted European style. Day-first versus month-first is still settled by the data: the first date that can only be read one way decides. If none can, dotted dates are taken as day-first and slashed dates as month-first, and the log says it was an assumption. Can be overridden.
7. **Explain every skipped row.** Repeated headers (from page breaks), page, total, balance and pending lines, unreadable dates, missing descriptions and missing amounts are counted separately.
8. **Duplicates** are unchanged from v1: the same date, description and amount.
9. **Card payments received are transfers, not income.** On a card statement the payment from your bank account shows as money in. Money in that reads like "PAYMENT RECEIVED - THANK YOU" or "transfer from savings" is left out and listed in the log.
10. **Refunds are not income.** If any of a merchant's rows says refund, return or reversal, its money in nets against its purchases even when the refunds are larger. In v1 a big Amazon refund turned Amazon into income.
11. **Strip bank text before reading the merchant.** Card-entry prefixes ("VISA DEBIT PURCHASE", "CONTACTLESS INTERAC PURCHASE -", "PURCHASE AUTHORIZED ON 09/13", "POS"), authorization and card numbers ("S196402336610 CARD 4417") and card dates ("ON 06 Sep") are removed first.
12. **Payment processors.** For "SQ *", "TST*", "PAYPAL *" and similar, the merchant is the text after the star. For any other star ("DOORDASH*TACO SHOP") it is the text before, as in v1. Three aliases fix splits found on dev data: Uber Eats versus Uber trips, AMZN as Amazon, WHOLEFDS as Whole Foods.

### Categorization decisions
1. **Categorize the cleaned description, not the raw one.** Rules now see "mcdonalds 4412" instead of "visa debit purchase mcdonald's f1234", so bank wording cannot trigger a rule. (This is part of the "v2 cleaning, v1 rules" row above.)
2. **Keep the same order: learned category, category names, keyword rules, Other.** A category you already used for a merchant in your budget still wins.
3. **Rules mix generic words with well-known merchant names,** in English plus some German and UK terms, and are checked in a fixed order. Transport now comes before Entertainment, so "TFL TRAVEL" is Transport and "travel" still means Entertainment for anything else.
4. **"Credit card" no longer matches a bare "card".** v1's rule matched any description with the word card, which caught "CARD 4417" suffixes and debit purchases.
5. **A merchant's category is a vote across its rows.** Each row's cleaned description gets a category and the merchant takes the most common one, so one odd description cannot decide a merchant with twenty rows.
6. **Show where each suggestion came from** (from your budget, category name, keyword rule, no match) next to the dropdown in the review table, so you know which ones to check.

### Evaluating accuracy on real data
The synthetic set measures the pipeline on shapes and merchants it was built around. To measure it on your own data:

1. Export 100 to 300 real transactions and remove anything sensitive. Do not commit real statements to a public repo.
2. Label each description's correct category by hand, in the same format as `testdata/labels.csv`.
3. Run `node eval/eval.js index.html` after pointing it at your files, or import the file without correcting anything and compare the suggestions with your labels.
4. Report overall accuracy, per-category precision and recall, and the share left in Other:

| Metric | Value |
| --- | --- |
| Transactions labeled | |
| Overall accuracy | |
| Share left in Other | |
| Weakest categories | |

## Version 3: cash flow, trips and flight prices

### Cash flow
The Cash flow panel treats each month as a small cash-flow statement:

- **Statement:** opening balance, money in by source, money out split into fixed costs and variable spending, net cash flow, closing balance. The opening balance is entered once for the first month, and every later month opens at the previous month's closing balance, so the running balance is consistent across months.
- **Fixed vs variable:** Rent & fees, Utilities, Subscriptions and Credit card start as fixed; everything else starts as variable. Each category can be switched in the budget table. Fixed costs are what you owe whatever you do; variable spending is where a budget can actually move.
- **Ratios:** savings rate (net ÷ money in), fixed costs as a share of income, and emergency-fund runway (fund ÷ monthly spending), shown both for all current spending and for fixed costs only.
- **Budget vs actual:** a budget per category, with variance defined as actual minus budget (positive means over budget) and a written status, so the meaning never depends on colour. One button copies the month's actuals in as a starting budget.
- **Where the money goes:** a flow diagram from income sources, through total money in, to spending categories. A balancing node keeps both sides equal: "Saved" when there is money left over, "From savings" when spending exceeds income. The same flows are listed in a table under the diagram.

### Trips
A trip has dates, travellers, the amount already saved, and planned and actual amounts for flights, housing, food, entertainment and shopping. For each trip the app shows:

- planned vs actual per line, with variance only once something has been spent ("Not spent yet" before then)
- cost per day and per person
- how much to set aside each month until departure: (planned − saved) ÷ months left, compared with the selected month's net cash flow. If it doesn't fit, it says by how much.
- In the 12-month forecast, the larger of planned and actual cost is subtracted in the departure month (money already set aside is still in the balance, so the full cost leaves when you travel). Blue marks on the chart show those months.

### Flight price check
For each trip you can enter a quoted price per person and save it to a price log. The check compares the quote with a typical fare for the airport pair and gives buy-now-or-wait guidance.

**Where typical fares come from.** I looked at what is open, what needs an account, and what is closed:

| Source | Covers | Access |
| --- | --- | --- |
| U.S. DOT Domestic Airfare Consumer Report, Table 1a (data.transportation.gov dataset `tfrh-tu9e`) | Average each-way fare paid per passenger, by U.S. airport pair and quarter, with the low-fare carrier's average. About 2,000 pairs a quarter. Includes taxes, fees and first class; excludes award tickets and bag or seat fees. Data comes out about 5 to 6 months after the quarter (2026 Q2 was published in December 2026). | Open, no key. Public domain. Used here. |
| Statistics Canada air fare tables | National or major-city averages by fare type, not routes. | Open (Open Government Licence – Canada), but not route-level, so not used. |
| Amadeus for Developers (Self-Service), including Flight Price Analysis | Historical price quartiles per route and date. | Shut down on July 17, 2026; access now needs an Enterprise agreement. |
| Skyscanner Travel API | Live prices. | Partners only: established businesses with over 100k monthly visitors; not available to students or individuals. |

So the app uses the DOT table. `tools/fetch_fares.py` downloads the latest eight quarters (no key, standard library only) and `tools/build_data.py` puts them into `index.html`:

```
python3 tools/fetch_fares.py
python3 tools/build_data.py
```

**The demo ships with sample fares.** The machine this version was built on could not reach data.transportation.gov, so `data/fares.sample.json` holds made-up fares in the same shape (generated by `tools/make_sample_fares.py`), and the app says so wherever they are used. Running the two commands above replaces them with real DOT averages.

**How the check works.**

1. **Route in the data:** the typical fare is the passenger-weighted average for the same quarter as the trip (fares are seasonal), doubled for a round trip. The app also shows the range across quarters and the low-fare carrier average.
2. **Domestic route not in the data** (for example, a Canadian domestic route): a curve fitted on the DOT routes, ln(fare) = a + b·ln(miles), weighted by passengers, gives what U.S. routes of the same length cost, with a band of one standard deviation of the fit. It is labelled as a rough guide.
3. **International route:** no open data covers it, so the app makes no fare claim. It shows the booking-window guidance and your own price log (newest, lowest and change since your first check), which is the most reliable signal you have for that route.

The verdict is "below typical" (85% of typical or less, or at or under the low-fare carrier average), "about typical" (up to 110%) or "above typical", combined with how far away departure is. The window is when average prices have tended to be lowest in Google Flights data (2024): about 21 to 52 days before domestic trips, and 50 or more days before international trips.

**How far to trust it.** The comparison with typical fares is solid: it is what people actually paid on that route in that season. The buy-now-or-wait part is weaker. DOT averages mix every booking time and fare class, including first class, so "typical" sits above what a careful economy shopper pays. The table has no lead-time information, so the app cannot model how this route's price moves as departure approaches; the booking window is an average across all routes, not a forecast for yours. Treat "below typical" as a good reason to buy, and everything else as a reason to compare dates and keep logging prices.

## Design decisions
- **Client-side only:** statements are sensitive, so nothing leaves the browser.
- **Rules instead of a trained model:** the behavior is transparent and works offline, and the review step produces labeled data that could be used to train and evaluate a classifier later.
- **User-focused UI:** automatic categories are suggestions. The user can review and manually change them before anything is imported.

## Known limitations
- Merchants are cut to two words, so different merchants can collide or the same chain can split ("Starbucks" and "Starbucks Coffee").
- One category per merchant: a seller like Amazon cannot be split across categories.
- Keyword rules are English-first, with some German and UK terms. A small local business with no category word in its name lands in Other.
- Generic words can still win over a better match: "PARKMOBILE" hits the Utilities word "mobile" before the Transport word "parking", and "PF CLUB FEES" hits "fees".
- When negative and positive amounts are equally common in a single amount column, spending is assumed to be positive; the dropdown can change it.
- Duplicate removal can drop genuinely repeated purchases; it can be switched off.
- No currency conversion or handling of multiple accounts.
- Trip costs appear in the forecast, not in the month's cash-flow statement; record actual trip spending as expenses in that month if you want it in the statement too.
- The fare check has real route data only for U.S. domestic routes, and only once `tools/fetch_fares.py` has been run; the shipped demo uses sample fares. International routes get no typical fare at all.
- Trip amounts and fares are in one currency; the DOT fares are U.S. dollars. Importing a chequing account and the card it pays still counts the card spending once on the card and once as the card payment.

## Tests
`node --test` runs 45 tests in two files:

- `tests/csv-import.test.js` (30): the CSV pipeline from v1 and v2, including a regression guard that fails if accuracy on the labelled test set drops below 95% overall or 90% on holdout merchants.
- `tests/finance.test.js` (15): the cash-flow statement and running balance, fixed vs variable, runway, budget vs actual, the flow diagram's balancing, trip totals and monthly set-aside, trip costs in the forecast, distance, fare lookup by route and season, the distance estimate, the buy-now-or-wait verdict, the price log, and the embedded data.

Both files pull the real functions out of `index.html` and run them in a sandbox, so they always test the app as shipped. `python3 -m unittest discover -s tools -p 'test_*.py'` tests the fare download script's transforms offline.

```
node --test                                    # Node 18+, run from the project root
APP_FILE=path/to/index.html node --test        # test a different copy of the app
node eval/eval.js index.html                   # accuracy report on the labelled test set
node eval/eval.js index.html old.html          # same pipeline with another version's rules
```
