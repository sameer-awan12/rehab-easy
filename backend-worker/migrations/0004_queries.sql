-- Rehab Easy — migration 0004: Queries inbox (Admin Panel).
-- Boss approved 24 Dec 2026: Brevo + Cloudflare D1 + Formspree Queries
-- form + backend Worker connected to the Flutter mobile app; live deploy
-- after the frontend is complete.
-- Apply ONLY at deploy time:
--   npx wrangler d1 execute rehab-easy --remote --file=migrations/0004_queries.sql
-- No secret values in this file. The Formspree email copy still goes to
-- rehabeasyapp@gmail.com; this table is the Admin Panel inbox copy.

CREATE TABLE IF NOT EXISTS queries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  phone       TEXT NOT NULL,
  reason      TEXT NOT NULL DEFAULT '',
  subject     TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT '',
  is_read     INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_queries_created ON queries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_queries_unread ON queries (is_read, created_at DESC);
