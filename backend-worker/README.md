# Rehab Easy Backend Worker

Cloudflare Worker + D1 API for the Rehab Easy website and Flutter mobile
app (website alag, mobile app alag, backend ek shared).

- Route: `POST /api/<action>` JSON, session token in
  `Authorization: Bearer <token>`. `GET /api/health` is public.
- Roles: Admin / Doctor / Patient, server-side isolation on every query.
- Login: phone + PIN, then 6-digit email OTP (Brevo, 2 minutes,
  single-use, 3 wrong tries = 15-minute lock).
- Trusted device: after OTP/Google login the server issues a device
  token (hash stored only). Welcome shows the name, PIN only.
  New device repeats phone + PIN + OTP.
- Google: `googlelogin` verifies the ID token on the server
  (signature/expiry via Google, audience, issuer, email_verified) and
  links it to an existing account. No new role is auto-created.
  The Google client secret is never used.
- Brevo key: Worker secret `BREVO_API_KEY` only. Never in code, chat,
  or the mobile app. Test Only OTP was removed 24 Dec 2026; an OTP code
  is never returned in any API response.
- Media (free route, migration 0005): `uploadmedia` stores picture /
  short-video bytes in D1 `media_data` as 900,000-byte BLOB chunks;
  `GET /api/media/<id>` serves them only to the owning doctor, or to
  the patient for own section + current/upcoming week media. Limits:
  picture JPG/PNG/WebP <= 2 MB, video MP4/WebM/MOV <= 5 MB (very short
  clips only — D1 cannot hold normal exercise videos), 60 MB stored
  per patient. No paid store, no card, no media secret.

## Local test (no live data)

```sh
node test/backend.test.mjs
node test/google.test.mjs
```

65 + 13 checks: Admin signup/login, trusted PIN, doctor
Pending/approve, patient name+phone match, role isolation, Google
sign-in/link, Forgot PIN, Queries submit/inbox/mark-read/delete +
honeypot, media upload/read/delete with role isolation and limits.
The harness stubs the Brevo email API and captures the OTP from the
outgoing email (where a real user reads it); every OTP response is
checked to carry no `testCode` field.

## Going live (Boss approved; 0003/0004 already applied live)

Exact commands, migration idempotency guard (never re-run 0003), and
rollback: see `DEPLOY-CHECKLIST.md`. Short version: apply
`migrations/0005_media_data.sql` with `d1 execute --remote --file`,
confirm `BREVO_API_KEY` in `wrangler secret list`, `wrangler deploy`,
then verify `/api/health` (`emailOtpEnabled` + `mediaUploadEnabled`)
and `getbootstrap`. Boss's real-phone test is the final proof.
