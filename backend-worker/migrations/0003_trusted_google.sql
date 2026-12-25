-- Rehab Easy — migration 0003: trusted devices + Google sign-in linking.
-- Apply ONLY with Boss's explicit live permission:
--   npx wrangler d1 execute rehab-easy --remote --file=migrations/0003_trusted_google.sql
-- No secret values in this file. Google client secret is never used.

ALTER TABLE users ADD COLUMN google_sub TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users (google_sub);
CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

-- One row per registered device. Only the SHA-256 of the device token is
-- stored; the raw token lives in the phone secure storage
-- (iOS Keychain / Android Keystore). Welcome name + PIN only on a
-- trusted device; a new device repeats phone + PIN + OTP.
CREATE TABLE IF NOT EXISTS trusted_devices (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users (id),
  token_hash   TEXT NOT NULL UNIQUE,
  label        TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trusted_token ON trusted_devices (token_hash);
CREATE INDEX IF NOT EXISTS idx_trusted_user ON trusted_devices (user_id);
