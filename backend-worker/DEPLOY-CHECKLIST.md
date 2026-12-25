# Rehab Easy — Live Deploy Checklist (preparation only, 25 Dec 2026)

Boss approved live deploy earlier; D1 migrations 0003/0004 are already
applied live. This file is the exact sequence for the agent/Boss with
Cloudflare access. Nothing here was run against live by the prep agent
except the read-only health check noted at the end.

## 0. Pre-checks (local, no live change)

```sh
cd ~/workspace/projects/rehab-easy/backend-worker
node test/backend.test.mjs    # expect: TOTAL pass=65 fail=0
node test/google.test.mjs     # expect: Google test: 13 PASS, 0 FAIL
npx wrangler@4 deploy --dry-run --outdir /tmp/rehab-easy-dryrun
# expect: assets read from public/, bindings env.DB + env.ASSETS, exit 0
```

Verified 25 Dec 2026: both suites pass; dry-run passes
(10 asset files, Worker 88.69 KiB / gzip 18.66 KiB).

## 1. Confirm live migration state (read-only)

```sh
npx wrangler@4 d1 migrations list rehab-easy --remote
npx wrangler@4 d1 execute rehab-easy --remote --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

Expected tables include `trusted_devices` (0003) and `queries` (0004).
`media_data` (0005) will NOT be there yet.

### Migration idempotency guard — read before running anything

- `0003_trusted_google.sql` is **NOT idempotent**: it runs
  `ALTER TABLE users ADD COLUMN google_sub ...`, which fails with
  "duplicate column" on a second run. It is already applied live.
  **Never re-run 0003, and do not run `wrangler d1 migrations apply`
  blindly** — if 0001–0004 were applied with `d1 execute --file`
  (not recorded in wrangler's `d1_migrations` table), `migrations
  apply` would try 0003 again and fail midway.
- `0001`, `0002`, `0004`, `0005` use `IF NOT EXISTS` and are safe to
  re-run, but there is no need to re-run 0001/0002/0004 live.
- Only `0005_media_data.sql` is new. Apply exactly that one file:

## 2. Apply migration 0005 (media storage) — before deploy

```sh
npx wrangler@4 d1 execute rehab-easy --remote --file=migrations/0005_media_data.sql
npx wrangler@4 d1 execute rehab-easy --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name='media_data';"
# expect one row: media_data
```

Order matters only for the media feature: the new Worker probes for
`media_data` in `/api/health` (`mediaUploadEnabled`) and `uploadmedia`
fails honestly with 503 if the table is missing, so deploying first
would not break login/records — but apply 0005 first anyway.

## 3. Confirm the Brevo secret exists (name only, never print value)

```sh
npx wrangler@4 secret list
# expect BREVO_API_KEY in the list. If missing (do not paste in chat):
#   npx wrangler@4 secret put BREVO_API_KEY
```

Live health already returns `emailOtpEnabled: true`, so the secret is
present on the currently deployed Worker; `wrangler deploy` does not
remove secrets.

## 4. Deploy the Worker + website assets

```sh
npx wrangler@4 deploy
```

`wrangler.toml` is verified: name `rehab-easy`, main `src/index.js`,
assets `./public` (binding `ASSETS`, `run_worker_first = ["/api/*"]`,
SPA fallback), D1 binding `DB` → database `rehab-easy`, cron
`19 22 * * *` (daily auto-backup 03:19 PKT), vars `APP_NAME` +
`PUBLIC_ORIGIN`. No S3 vars, no test-code flag, no secret in the file.

## 5. Verify live (read-only first)

```sh
curl -s https://rehab-easy.rehabeasyapp.workers.dev/api/health
# expect {"ok":true,"emailOtpEnabled":true,"mediaUploadEnabled":true,...}
curl -s -X POST https://rehab-easy.rehabeasyapp.workers.dev/api/getbootstrap -H 'Content-Type: application/json' -d '{}'
# expect ok:true, adminExists, googleClientId, media limits
curl -s -o /dev/null -w '%{http_code}\n' https://rehab-easy.rehabeasyapp.workers.dev/
# expect 200 (website still served from assets)
```

Then Boss's real-phone test (final proof): Admin signup/login OTP by
email, trusted PIN, doctor approval, patient record, one picture
upload (under 2 MB) and one very short video (under 5 MB) from the
doctor side, patient sees current-week media only.

## Rollback

```sh
npx wrangler@4 deployments list
npx wrangler@4 rollback
```

Rolling back the Worker does not remove `media_data`; the table is
additive and harmless to the old code. Do not drop it as part of a
rollback.

## Media limits (honest, D1-forced)

- Picture: JPG/PNG/WebP, max 2 MB (app compresses first).
- Video: MP4/WebM/MOV, max 5 MB — very short clips only. D1 (500 MB
  free database, 2 MB max row) cannot hold normal exercise videos;
  longer videos are rejected with a specific message, never truncated.
- Stored media cap: 60 MB per patient.
- Read: doctor own patients only; patient own section media +
  current/upcoming week media only; anonymous/Admin byte access: none.
- Backup snapshots carry media metadata only, not file bytes; after a
  restore, old media files must be uploaded again (read returns an
  honest 404 until then).

## Read-only live check done during preparation

25 Dec 2026: `GET https://rehab-easy.rehabeasyapp.workers.dev/api/health`
returned `{"ok":true,"emailOtpEnabled":true,...}` (old Worker, so no
`mediaUploadEnabled` field yet — expected before this deploy).
`getbootstrap` is POST-only and was not called live during preparation.
