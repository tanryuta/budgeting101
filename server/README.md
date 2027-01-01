# Budgeting 101 API

TypeScript (Fastify) and PostgreSQL 14 or newer. Money is stored in integer cents.

## Run

    createdb budgeting
    cp .env.example .env        # edit DATABASE_URL if needed
    npm install
    npm run dev                 # brings the database up to date and listens on :8000

Tests use a separate database, which they wipe: `createdb budgeting_test && npm test`
(set `TEST_DATABASE_URL` if PostgreSQL needs a user or password). `npm run typecheck` checks the types.

### Settings

Read from environment variables (or `.env`) and checked at start-up by `src/config.ts`. A bad value stops the
server with a message that names it.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgresql://localhost/budgeting` | PostgreSQL address |
| `PORT`, `HOST` | `8000`, `0.0.0.0` | Where to listen |
| `WEB_ORIGINS` | none | Browser origins allowed to call the API, comma separated. The phone app needs none. |
| `TRUST_PROXY` | `false` | `true`, or the proxy addresses, when behind a load balancer, so rate limits see real addresses |
| `LOG_LEVEL` | `info` | `debug` for more, `silent` for none |
| `ANTHROPIC_API_KEY` | none | Claude API key for the AI adviser (`POST /v1/advice`). Without one, advice comes from the built-in rules. Keep it in `.env` or your host's secret settings; it never reaches the app. |
| `ADVISER_MODEL` | `claude-opus-5-6` | The Claude model the adviser uses. The default needs an API account with 30-day data retention. |

To get a key, create one in the Claude Console (https://platform.claude.com). What the adviser is sent, and how its
reply is checked before the app shows it: [Spending trends and money advice](../docs/trends-and-advice.md#the-ai-adviser-iphone-app-and-api).

## Code

| File | Contents |
|---|---|
| `src/main.ts` | Start-up: settings, migrations, listening, and a clean stop on SIGTERM |
| `src/app.ts` | Wires the routes together, with the shared error format, sign-in check and request ids |
| `src/routes/` | One file per group of endpoints: auth, transactions, reports, settings, imports, trips, backup, advice, health |
| `src/migrations/` | Numbered schema changes, each run once (see below) |
| `src/db.ts` | Connection pool and `withTransaction` |
| `src/cards.ts` | Matching card payments to card statements |
| `src/recurring.ts` | Finding regular payments ([how](../docs/regular-payments.md)) |
| `src/logic.ts` | Runs the web app's CSV cleaning code unchanged, so both apps read statements the same way |
| `src/adviser-logic.ts` | Runs the web app's forecast, trend and adviser code unchanged, so advice uses the numbers the app shows |
| `src/adviser.ts` | Asks Claude for suggestions and checks the reply, falling back to the rules |
| `src/statements.ts` | Reads statements on worker threads, so a big import does not hold up other requests |
| `src/auth.ts`, `settings.ts`, `shapes.ts`, `errors.ts`, `config.ts` | Passwords and sessions, per-user settings, input shapes, error type, start-up settings |

Every endpoint, with its body, answer and errors: [docs/api.md](../docs/api.md). A test checks that the
reference lists exactly the endpoints in the code.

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

## Keeping data correct

- **One transaction per change that touches several tables.** Saving a transaction and re-checking card
  matches, importing a statement, renaming or removing a category, changing a password and restoring a backup
  each run inside `withTransaction`: all of it is saved, or none of it.
- **No lost updates to the category list.** Adding, renaming and removing a category lock the user's settings
  row until the change is saved (`lockSettings`). A test sends five additions at once; without the lock it
  loses some.
- **Versioned migrations.** Each file in `src/migrations` runs once, in order, and is recorded in
  `schema_migrations`. An advisory lock means two servers starting together do not both run one. `0001` is
  the original schema, written to create only what is missing, so a database from before migrations upgrades
  in place. To change the schema, add a new numbered file; never edit a released one.
- **Totals that always match.** A test compares `monthly_totals` with a fresh `GROUP BY` after every kind of
  change, renames and imports included.

## Sessions and passwords

- Passwords are hashed with scrypt and a random salt. Only a SHA-256 hash of each session token is stored.
- A session ends after 30 days without use, and never lasts past a year. Using it renews it, at most once an
  hour, so most requests only read.
- Changing the password needs the current one and signs out every other device. Deleting the account needs
  the password too. A wrong password answers 403, not 401, so the app does not sign out over a typo.
- `POST /v1/auth/logout-others` signs out every other device, and `GET /v1/sessions` lists them.
- Registration, login, password change and deletion are limited to 10 attempts a minute per address, and
  statement imports to 20 a minute per session.

## Running it for real

- Statements are read on two worker threads (`src/statements.ts`). Reading a 1.3 MB file takes about half a
  second of CPU; on the request thread every other request would wait that long. A test checks the server
  keeps answering during such a read. Each read is still limited to 5 seconds.
- `/health` answers while the process is up and `/ready` while the database is reachable too, for a load
  balancer or uptime monitor.
- On SIGTERM the server stops taking requests, finishes the ones in progress (up to 10 seconds), then closes
  its database connections.
- Every response has an `X-Request-Id`, which is also in each log line for that request and in the body of a
  500, so a report of an error can be matched to the log.

## Card payments

Card statements' "payment received" rows are stored in `card_receipts`. Each can cancel one bank payment of
the same amount within five days (`src/cards.ts`), in whichever order the files arrive. Cancelled rows have
`transfer = true`, which the triggers leave out of `monthly_totals`. A choice made by hand is never changed.

## Before putting it on the internet

- Serve it over HTTPS only, and set `TRUST_PROXY` for your host so rate limits see real addresses.
- Add email verification and password reset. There is neither yet.
- Rate limits are kept in each server's memory. With more than one server, move them to a shared store such as Redis.
- Set up database backups.
