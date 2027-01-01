-- The first schema. It was run at every start-up before migrations existed, so it only creates what is
-- missing: on a database made by that older server it changes nothing and is simply recorded as done.
-- Money is stored in integer cents. Every table is keyed by user_id first, so one user's queries
-- never scan another's rows.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;

CREATE TABLE IF NOT EXISTS users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash bytea PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS transactions (
  user_id      bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  id           uuid   NOT NULL,            -- chosen by the device, so a retried save cannot duplicate
  posted_on    date   NOT NULL,
  kind         text   NOT NULL CHECK (kind IN ('income', 'expense')),
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0), -- negative = refund within its kind
  description  text   NOT NULL,
  category     text   NOT NULL,
  import_key   text,                       -- set for CSV rows, so re-importing a file adds nothing
  PRIMARY KEY (user_id, id),
  UNIQUE (user_id, import_key)
);
-- A transfer (such as paying your own credit card) is listed but not counted as spending.
-- These are ALTERs so a database made by the first version is upgraded in place.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS transfer boolean NOT NULL DEFAULT false;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS transfer_by_user boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS tx_recent   ON transactions (user_id, posted_on DESC, id DESC);
CREATE INDEX IF NOT EXISTS tx_category ON transactions (user_id, category, posted_on DESC, id DESC);
CREATE INDEX IF NOT EXISTS tx_search   ON transactions USING gin (user_id, description gin_trgm_ops);

-- One row per user, month, kind and category. Screens read this instead of adding up transactions.
CREATE TABLE IF NOT EXISTS monthly_totals (
  user_id     bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  month       date   NOT NULL,
  kind        text   NOT NULL,
  category    text   NOT NULL,
  total_cents bigint NOT NULL,
  tx_count    bigint NOT NULL,
  PRIMARY KEY (user_id, month, kind, category)
);
CREATE TABLE IF NOT EXISTS budgets (
  user_id     bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  category    text   NOT NULL,
  limit_cents bigint NOT NULL CHECK (limit_cents > 0),
  PRIMARY KEY (user_id, category)
);

-- "Payment received" rows seen on card statements. Each can cancel out one payment from a bank account.
CREATE TABLE IF NOT EXISTS card_receipts (
  user_id    bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  key        text   NOT NULL,
  posted_on  date   NOT NULL,
  cents      bigint NOT NULL CHECK (cents > 0),
  matched_id uuid,
  PRIMARY KEY (user_id, key),
  UNIQUE (user_id, matched_id),
  FOREIGN KEY (user_id, matched_id) REFERENCES transactions (user_id, id) ON DELETE SET NULL (matched_id)
);
-- Categories, fixed/variable choices and cash-flow starting figures: small, read whole.
CREATE TABLE IF NOT EXISTS settings (
  user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  data    jsonb  NOT NULL
);
CREATE TABLE IF NOT EXISTS trips (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  id      uuid   NOT NULL,
  data    jsonb  NOT NULL,
  PRIMARY KEY (user_id, id)
);

-- The triggers run once per statement over all changed rows, so a 5,000-row import updates each
-- total once. Rows are taken in key order so two imports cannot deadlock each other.
CREATE OR REPLACE FUNCTION add_totals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO monthly_totals AS t
  SELECT user_id, date_trunc('month', posted_on)::date, kind, category, sum(amount_cents), count(*)
  FROM added WHERE NOT transfer GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4
  ON CONFLICT (user_id, month, kind, category)
  DO UPDATE SET total_cents = t.total_cents + excluded.total_cents, tx_count = t.tx_count + excluded.tx_count;
  RETURN NULL;
END $$;

-- Subtracting only updates rows: when a whole account is deleted there is nothing left to insert into.
CREATE OR REPLACE FUNCTION remove_totals() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE monthly_totals t SET total_cents = t.total_cents - r.total, tx_count = t.tx_count - r.n
  FROM (SELECT user_id, date_trunc('month', posted_on)::date AS month, kind, category,
               sum(amount_cents) AS total, count(*) AS n FROM removed WHERE NOT transfer GROUP BY 1, 2, 3, 4) r
  WHERE (t.user_id, t.month, t.kind, t.category) = (r.user_id, r.month, r.kind, r.category);
  DELETE FROM monthly_totals WHERE tx_count = 0 AND user_id IN (SELECT DISTINCT user_id FROM removed);
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER tx_ins AFTER INSERT ON transactions
  REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION add_totals();
CREATE OR REPLACE TRIGGER tx_del AFTER DELETE ON transactions
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION remove_totals();
CREATE OR REPLACE TRIGGER tx_upd_add AFTER UPDATE ON transactions
  REFERENCING NEW TABLE AS added FOR EACH STATEMENT EXECUTE FUNCTION add_totals();
CREATE OR REPLACE TRIGGER tx_upd_remove AFTER UPDATE ON transactions
  REFERENCING OLD TABLE AS removed FOR EACH STATEMENT EXECUTE FUNCTION remove_totals();
