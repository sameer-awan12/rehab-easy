-- Rehab Easy — migration 0005: free media storage in D1 (no paid store).
-- File bytes for `uploadmedia` live here as BLOB chunks of 900,000 bytes
-- (D1 max row is 2 MB). Limits enforced in the Worker: image <= 2 MB,
-- video <= 5 MB (very short clips only; D1 cannot hold normal exercise
-- videos), 60 MB stored per patient, 500 MB free database overall.
-- The `media` row keeps metadata; storage_key = 'd1' marks these rows
-- and storage_url = '/api/media/<id>' is the authenticated read path.
--
-- Idempotent: safe to re-run (IF NOT EXISTS everywhere).
-- Apply at deploy time, BEFORE deploying the Worker that uses it:
--   npx wrangler d1 execute rehab-easy --remote --file=migrations/0005_media_data.sql
-- (0003/0004 are already applied live; do NOT re-run 0003 — its
-- ALTER TABLE ... ADD COLUMN fails on a second run.)

CREATE TABLE IF NOT EXISTS media_data (
  media_id    INTEGER NOT NULL REFERENCES media (id),
  chunk_index INTEGER NOT NULL,
  chunk       BLOB NOT NULL,
  PRIMARY KEY (media_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_media_data_media ON media_data (media_id, chunk_index);
