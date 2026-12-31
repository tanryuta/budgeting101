# Budgeting 101 API

TypeScript (Fastify) and PostgreSQL 14 or newer. Money is stored in integer cents.

## Run

    createdb budgeting
    cp .env.example .env        # edit DATABASE_URL if needed
    npm install
    npm run dev                 # creates the tables and listens on :8000

Tests use a separate database, which they wipe: `createdb budgeting_test && npm test`
(set `TEST_DATABASE_URL` if PostgreSQL needs a user or password).

## Staying fast with a lot of data

| Problem | Design |
|---|---|
| Screens that add up years of transactions | `monthly_totals` holds one row per month and category, updated by statement-level triggers in the same transaction as the change |
| Long lists | Keyset (cursor) pagination over `(user_id, posted_on, id)`, 100 rows at most |
| Text search | `pg_trgm` GIN index on `(user_id, description)`, 3 characters minimum |
| Bulk import | One `INSERT` for the whole file |
| Retries from a phone | The device picks the id, so `PUT` is safe to repeat |

A test compares `monthly_totals` with a fresh `GROUP BY` after inserts, edits and deletes.

### Measured

1,000,000 transactions, half of them in one account. Median of 15 runs on a development container, so expect
different absolute numbers elsewhere. Reproduce with `createdb budgeting_bench && npm run bench`.

| Query | Time |
|---|---|
| Month summary from `monthly_totals` / adding up transactions | 0.5 ms / 5.1 ms |
| 5-year trend from `monthly_totals` / adding up transactions | 1.1 ms / 148.6 ms |
| Page 400,000 rows deep, cursor / `OFFSET` | 0.6 ms / 176.1 ms |
| First page of 50 | 0.3 ms |
| Search, common word / rare text | 0.9 ms / 5.0 ms |

The trade-off: every write also updates a total, and that row is locked until the write commits.

## Endpoints

| Method and path | Purpose |
|---|---|
| `POST /v1/auth/register`, `/login`, `/logout` | Sessions (30 days) |
| `DELETE /v1/me` | Delete the account and its data |
| `GET /v1/summary?month=YYYY-MM` | Totals by category, previous month, budgets |
| `GET /v1/months?last=12` | Income and spending by month |
| `GET /v1/transactions?limit&cursor&category&month&q` | One page, newest first |
| `PUT` / `DELETE /v1/transactions/:id` | Save or remove |
| `PUT /v1/budgets/:category` | Set a limit (0 removes it) |
| `POST /v1/import` | Bank CSV, with `preview` and category overrides |

## Before putting it on the internet

- Serve it over HTTPS only, and set Fastify's `trustProxy` for your host so rate limits see real addresses.
- Add email verification and password reset. There is neither yet.
- Replace the start-up schema script with versioned migrations before changing a table that holds data.
- CSV parsing runs on the request thread (5 second limit). Move it to a worker if imports become common, and rate limit `/v1/import`.
- Set up database backups.
