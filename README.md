# CSV Import and Cleaning Pipeline

Budgeting 101 can import a bank or credit card statement exported as CSV. Real exports are messy: different column layouts, date formats and sign conventions, noisy merchant names, and duplicate rows. This document describes how the app turns a raw file into clean, categorized, monthly budget data.

Everything runs in the browser. The file is read locally and nothing is uploaded.

## Pipeline overview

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

The code lives in `index.html`. The main functions are `parseCSV`, `parseDate`, `parseAmt`, `norm`, `impLoad`, `impProcess`, `impStats`, `impGo` and `sampleCSV`.

## Stages

### 1. Parse
A small hand-written parser (no dependencies) that handles quoted fields, escaped quotes (`""`), line breaks inside quotes, CRLF line endings and a byte-order mark. The delimiter (comma, semicolon or tab) is detected from the header line. Blank rows are dropped.

### 2. Detect columns and sign convention
- Columns are matched from the header names: date (`date`, `posted`, `time`), description (`desc`, `memo`, `payee`, `merchant`, `detail`, ...), amount or debit, and an optional credit column. If a column is not found the app falls back to the first three columns, and every choice can be changed with the dropdowns. Changing one re-runs the pipeline.
- Banks disagree on signs, so the app counts negative and positive values in the amount column. If negatives outnumber positives, spending is treated as negative; otherwise positive. This can be overridden.
- With separate debit and credit columns, the spend for a row is `|debit| - |credit|`.

### 3. Validate and type each row
- **Dates:** `YYYY-MM-DD` (also with `/` or `.`), `MM/DD/YYYY` and `DD/MM/YYYY`, two-digit years, and an optional time suffix. Day-first versus month-first is inferred from the whole column: if any date has a first number above 12, the column is treated as day-first.
- **Amounts:** `$` and thousands separators are stripped. A value is negative if it has a minus sign, is wrapped in parentheses, or is marked `DR`. A decimal point is assumed.
- **Rejected rows:** a row is skipped and counted if the date cannot be read, the description is empty, or no amount can be read.

### 4. Remove duplicates
Rows are keyed by `date | description (case-insensitive) | signed amount`; later copies are dropped and counted. This can be switched off, because two identical purchases on the same day are sometimes real.

### 5. Normalize merchants
Descriptions such as `POS PURCHASE SAFEWAY #1234 VANCOUVER BC` become `Safeway`, so repeat purchases group together. Steps: drop a domain suffix and anything after it, cut the text at `#` or `*` or at the first number of 3+ digits, remove noise words (`pos`, `purchase`, `debit`, ...), remove non-letters, drop one-letter words, keep the first two words and apply Title Case.

| Raw description | Normalized |
| --- | --- |
| `POS PURCHASE SAFEWAY #1234 VANCOUVER BC` | Safeway |
| `NETFLIX.COM 866-579-7172` | Netflix |
| `SPOTIFY P3A12B` | Spotify |
| `DOORDASH*TACO SHOP` | Doordash |
| `ROGERS MOBILE 12345` | Rogers Mobile |

### 6. Categorize
Each merchant gets one category, chosen in this order:

1. **Learned:** the category already used on an expense with the same name in any month of the budget.
2. **Custom categories:** a custom category name that appears in the description.
3. **Keyword rules:** built-in rules, checked in order: Credit card, Rent & fees, Utilities, Subscriptions, Health, Food, Entertainment, Transport. Only categories that are currently enabled can be assigned.
4. **Other**, if nothing matches.

A merchant whose total across the file is money coming in (payroll, refunds that exceed purchases) is treated as income and not categorized.

### 7. Review and quality metrics
The review table lists every merchant with its transaction count, total and a category dropdown. The stats strip reports:

- rows read, transactions kept, rows skipped, duplicates removed, merchants found, months covered
- **Auto-category accuracy:** the share of transactions whose final category equals the automatic suggestion, so it falls as you correct merchants. It is weighted by transaction count, not by dollars.
- **Spending left in Other:** the share of spending that no rule could place.

Note that accuracy starts at 100% before any review, so it is only meaningful once you have corrected the categories against what you know is right (see Evaluating accuracy below).

### 8. Aggregate and import
Transactions are grouped by month (from the transaction date) and merchant, summed, and rounded to the cent. Refunds net against purchases within the month, and totals of zero or less are skipped. The app finds the matching month tab or creates it, then sets each item by name (same name: updated, new name: added). Re-importing the same file therefore updates the budget instead of duplicating it.

## Sample results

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

## Evaluating accuracy on real data
The sample data is designed to work with the rules, so do not quote it as a measure of accuracy. To measure it honestly:

1. Export 100 to 300 real transactions and remove anything sensitive. Do not commit real statements to a public repo.
2. Label each merchant's correct category by hand, in a spreadsheet.
3. Import the file **without** correcting anything, then compare the app's suggestions with your labels.
4. Report overall accuracy, per-category precision and recall, and the share left in Other. Record the results here:

| Metric | Value |
| --- | --- |
| Transactions labeled | |
| Overall accuracy | |
| Share left in Other | |
| Weakest categories | |

## Design decisions
- **Client-side only:** statements are sensitive, so nothing leaves the browser.
- **Rules instead of a trained model:** the behavior is transparent and works offline, and the review step produces labeled data that could be used to train and evaluate a classifier later.
- **User-focused UI:** automatic categories are suggestions. The user can review and manually change them before anything is imported.

## Known limitations
- Decimal commas (for example `12,50`) are not supported; amounts must use a decimal point.
- Only the date formats above are recognized.
- Merchants are cut to two words, so different merchants can collide (for example, two stores starting with "Shell Gas").
- One category per merchant: a seller like Amazon cannot be split across categories.
- Keyword rules are English and North America oriented.
- Duplicate removal can drop genuinely repeated purchases; it can be switched off.
- No currency conversion or handling of multiple accounts.

## Tests
20 test cases are covered in `csv-import.test.js` (in the `tests/` folder) covers the `parser`, `parseAmt`, `parseDate`, `norm` and the end-to-end pipeline, including alternate sign conventions, debit/credit columns, day-first dates, learned categories and an empty file. Each test case ensures that the logic behind each step in the pipeline is accurate to ensure proper parsing and importing of CSV files.

```
node --test                                    # Node 18+, run from the project root
APP_FILE=path/to/index.html node --test        # test a different copy of the app
```
