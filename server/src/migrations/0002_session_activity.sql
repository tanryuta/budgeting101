-- Sessions renew while they are used, so an active phone is not signed out every 30 days.
-- last_seen_at is updated at most once an hour per session, to keep sign-in checks read-only.
ALTER TABLE sessions ADD COLUMN created_at   timestamptz NOT NULL DEFAULT now();
ALTER TABLE sessions ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
