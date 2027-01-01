# Budgeting 101 API reference

The API behind the iPhone app, in [`server/`](../server/README.md). Every endpoint is listed here; a test
(`server/spec/docs.spec.ts`) fails if one is added to the code without a section below, or if a section
names one that no longer exists.

## Conventions

| Topic | Rule |
|---|---|
| Money | Integer cents: `1250` is $12.50. Expenses and income are both positive; a negative amount is a refund within its kind. Settings and trips are the exception: they hold dollars, as the web app does. |
| Dates | `YYYY-MM-DD` for a day, `YYYY-MM` for a month. Dates never carry a time zone, so a purchase on March 5 stays on March 5. |
| Signing in | Send `Authorization: Bearer <token>` with the token from register or login. Only a hash of the token is stored. |
| Errors | Every error is JSON: `{ "error": "A sentence the app can show" }`. A 500 also has `requestId`. |
| Request ids | Every response has an `X-Request-Id` header. Send your own (8 to 64 letters, digits, `-` or `_`) to follow one request through the logs. |
| Saving twice | `PUT` requests are safe to repeat: the phone picks the id, so a retried save never makes a second copy. |

Status codes used:

| Code | Meaning |
|---|---|
| 400 | The request is not valid (the message says which part) |
| 401 | No session, or it has expired. The app signs out. |
| 403 | A password the request needed was wrong. Not a 401, so the app does not sign out over a typo. |
| 404 | The thing to change does not exist |
| 409 | It already exists (an email, a category name) |
| 422 | Readable, but unusable: a file with no transactions, a damaged backup |
| 429 | Too many attempts; the message says when to try again |
| 503 | `/ready` only: the database cannot be reached |

## Health

### GET /health

Answers `{ "ok": true }` while the process is running. For a process manager or uptime check. No session.

### GET /ready

Answers `{ "ok": true, "database": "up" }` when the database answers too, and 503 with `"database": "down"`
when it does not. A load balancer should only send traffic to a server that is ready. No session.

## Accounts and sessions

Register, login, password change and account deletion share a limit of 10 attempts per minute per address.

### POST /v1/auth/register

Body: `{ "email": "you@example.com", "password": "at least 10 characters" }`.
Answers 201 `{ "token": "..." }`, or 409 if the email already has an account.

### POST /v1/auth/login

Same body. Answers `{ "token": "..." }`, or 401 `Wrong email or password`. An unknown email takes as long to
refuse as a wrong password, so the answer does not reveal which emails have accounts.

### POST /v1/auth/logout

Ends this session. 204.

### POST /v1/auth/logout-others

Ends every session on this account except this one, for a lost or sold phone. Answers `{ "signedOut": 2 }`.

### GET /v1/sessions

The devices signed in, most recently used first:
`{ "sessions": [{ "current": true, "signedInAt": "...", "lastSeenAt": "..." }] }`. Tokens are never shown.

A session ends after 30 days without use. Using it pushes that back (checked at most once an hour), but never
past a year from sign-in.

### PUT /v1/me/password

Body: `{ "current": "...", "next": "at least 10 characters" }`. Needs the current password as well as a session,
so an unlocked phone cannot be used to take the account. Every other session is signed out in the same
transaction; this one stays signed in. 204, or 403 if `current` is wrong.

### DELETE /v1/me

Body: `{ "password": "..." }`. Deletes the account and everything in it. 204, or 403 if the password is wrong.

## Transactions

### GET /v1/transactions

One page, newest first. Query: `limit` (1 to 100, default 50), `cursor` (from the previous page), `category`,
`month` (`YYYY-MM`) and `q` (text search, 3 characters or more; `%` and `_` are ordinary characters).

```json
{ "items": [{ "id": "…", "date": "2026-03-05", "kind": "expense", "cents": 1250,
              "description": "Lunch", "category": "Food", "transfer": false }],
  "next": "MjAyNi0wMy0wNXw…" }
```

`next` is null on the last page. The cursor is the last row seen, so page 1,000 is as fast as page 1.

### PUT /v1/transactions/:id

Creates or replaces the transaction with this id (a UUID the phone makes).
Body: `{ "date", "kind": "income" | "expense", "cents", "description", "category", "transfer"? }`.
Leave `transfer` out to keep what was decided before; send it to mark the row as a transfer (listed, not
counted) or not. A choice made here is never undone by card matching. 204.

### DELETE /v1/transactions/:id

204, also when there was nothing to delete.

## Reports

These read `monthly_totals`, one row per month and category kept up to date by database triggers, so they
stay fast with years of data.

### GET /v1/summary?month=YYYY-MM

That month's totals by kind and category, with the month before as `previous`, and the budgets:
`{ "categories": [{ "kind", "category", "cents", "previous" }], "budgets": [{ "category", "cents" }] }`.

### GET /v1/months?last=12

Income and spending for up to the last 60 months that have data, oldest first:
`{ "months": [{ "ym": "2026-03", "income": 420000, "expense": 310000 }] }`.

### GET /v1/rollup?month=YYYY-MM

Every month's totals by category (`rows`), for the cash-flow statement and forecast, plus that month's income
by source (`sources`, from the transactions themselves).

### GET /v1/recurring?today=YYYY-MM-DD

Subscriptions and bills that repeat weekly, every two weeks, monthly or yearly, found in the last 13 months of
spending. `today` is the phone's date (default: the server's), so "next charge" follows the user's calendar.

```json
{ "items": [{ "name": "Netflix", "category": "Subscriptions", "cadence": "monthly",
              "typicalCents": 1699, "monthlyCents": 1699, "varies": false, "count": 4,
              "lastDate": "2026-04-15", "nextDate": "2026-05-15" }],
  "monthlyCents": 1699 }
```

How the schedule is recognised: [regular-payments.md](regular-payments.md).

## Trends and advice

### POST /v1/advice

Spending trends and suggestions for the months up to `month`, worked out by the same code as the web
app's forecast tab (`js/trends.js`, `js/advisor.js`). Body:

```json
{ "month": "2026-11", "growth": { "income": 2, "expense": 3 }, "ai": true }
```

`month` is the month the forecast repeats (the phone sends its last full month). `growth` is optional and
defaults to the Forecast screen's 2% and 3% a year. With `"ai": false`, or when the server has no
`ANTHROPIC_API_KEY`, the answer is the rule-based advice. Otherwise the figures in `facts` are sent to
Claude and its reply is checked: a suggestion that quotes a number or names a category not in `facts` is
dropped, and if none is left the rule-based advice is returned instead.

```json
{
  "source": "claude",
  "model": "claude-opus-5-6",
  "summary": "Food is the one to watch.",
  "advice": [{ "title": "Hold food steady", "detail": "…", "category": "Food", "monthly": 42, "yearly": null }],
  "dropped": 0,
  "facts": { "months_of_history": 6, "categories": [ … ] }
}
```

With `"source": "rules"`, `reason` says why (`not-asked`, `not-configured`, `unavailable`, `stopped`,
`unreadable` or `failed-checks`), `summary` is null, and each suggestion's `yearly` is the dollars over 12
months it is about, where there is one. `facts` holds monthly totals by category and figures worked out from
them, never a transaction, description or merchant; it is exactly what the AI adviser is sent
([details](trends-and-advice.md#what-the-ai-adviser-is-sent)). 422 with fewer than 3 months of data or no
transactions in `month`. 429 after 20 requests in an hour from one session.

## Settings, categories and budgets

### GET /v1/settings

`{ "categories": [...], "fixed": { "Food": false }, "open": 1000, "fund": 6000, "aliases": { "Food": "Groceries" } }`.
`open` is the cash-flow opening balance and `fund` the emergency-fund target, in dollars. `fixed` overrides
whether a category counts as a fixed cost. `aliases` records built-in categories that were renamed.

### PATCH /v1/settings

Any of `open`, `fund` and `fixed`. Keys left out keep their saved values. 204.

### POST /v1/categories

Body: `{ "name": "Pets" }` (1 to 24 characters). Added before Other, which stays last. 409 if the name is taken
(ignoring case) or is Income, Total or All; 400 past 40 categories. 204.

### PATCH /v1/categories/:name

Body: `{ "name": "Groceries" }`. Renames the category in the list, on its expenses, its budget and its fixed
choice, all in one transaction. A renamed built-in category keeps its import rules. Other and Income cannot be
renamed (400). 404 if there is no such category, 409 if the new name is taken. 204.

### DELETE /v1/categories/:name

Moves the category's expenses to Other and deletes its budget, in one transaction. 204; 400 for Other and Income.

### PUT /v1/budgets/:category

Body: `{ "cents": 40000 }`, a monthly limit. `0` removes the budget. 204.

## Importing statements

### POST /v1/import

Body: `{ "csv": "...", "preview": false, "categories": { "SAFEWAY": "Food" } }`. The CSV is read by the web
app's own cleaning code (see [csv-import.md](csv-import.md)), up to 1.5 MB.

- With `"preview": true` nothing is saved. The answer lists each merchant with its suggested category, so the
  user can change them: `{ "found", "skipped", "duplicates", "transfers", "merchants": [...] }`.
- Otherwise the rows are saved, and `categories` replaces the suggestion for the merchants it names.
  The answer adds `added`, `matched` (card payments matched to a card statement, so not counted twice),
  `unmatched` and `latestMonth`.

Importing the same file again adds nothing. The rows, the card receipts and the matching are saved in one
transaction. 422 if the file has no transactions, or if reading it takes more than 5 seconds. Files are read on
worker threads so other requests are not held up, and each session can import 20 files a minute.

## Trips

### GET /v1/trips

`{ "trips": [{ "id": "…", "data": { "name": "Tokyo", "depart": "2026-09-01", … } }] }`, by departure date.

### PUT /v1/trips/:id

Saves one trip: `name` (required), `from`, `to` (airport codes), `depart`, `ret`, `people`, `saved`, `quote`,
`rt` (round trip), `lines` (budget lines, each `{ "p": planned, "a": actual }` in dollars) and `log` (prices
seen, `{ "d": day, "p": price }`). 204.

### DELETE /v1/trips/:id

204.

## Your data

### GET /v1/backup

The whole account as one JSON document: transactions, budgets, trips, card receipts and settings, with
`"app": "budgeting101-mobile"` and `"version": 1`.

### POST /v1/restore

Body: a backup from `GET /v1/backup` (up to 30 MB). Replaces everything in the account in one transaction.
A backup with a repeated id or a broken link changes nothing and answers 422. Answers `{ "transactions": 120 }`.

### GET /v1/export.csv

`Date,Description,Amount,Balance,Category`, one row per transaction (transfers left out), with a running
balance from the opening balance. The same format as the web app's Export to SQL, for the
[budgeting101-sql](https://github.com/tanryuta/budgeting101-sql-analysis) project.
