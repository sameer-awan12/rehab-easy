/**
 * Rehab Easy — Cloudflare Worker + D1 backend (free tier, no card).
 *
 * One Worker, one D1 database ("rehab-easy"), one API surface that mirrors
 * the live Muse artifact's published actions 1:1 (same action names, same
 * request fields, same specific error messages), so the future Cloudflare
 * frontend can reuse the same calls.
 *
 * Routes: POST /api/<action>   (JSON body, token in body.token or
 *         Authorization: Bearer <token>)
 *         GET  /api/health     (no auth: { ok, emailOtpEnabled })
 *         GET  /               (no auth: small status page)
 *
 * Rules kept from the live app — do not weaken them:
 *  - 3 roles: admin / doctor / patient. Doctor signup starts Pending;
 *    only the Admin approves. Admin account is created only when none
 *    exists yet (getbootstrap).
 *  - Login: phone + PIN, then a 6-digit OTP by email (Brevo). 3 wrong
 *    tries (PIN or OTP) = 15-minute lock. OTP valid 2 minutes, single-use.
 *  - Patient signup: name AND phone must BOTH match a patient row a doctor
 *    already added, or: "Please ask your doctor to add you first."
 *  - Patient record order: Documentation, History, Assessment Plan,
 *    then Treatment Weeks 1..3+. Media stored in D1 has honest size/type
 *    limits (see MEDIA_* below) because D1 rows cap at 2 MB and the free
 *    database caps at 500 MB; sizeBytes/sha256/file_name are recorded.
 *  - Appointments and payments are REMOVED entirely (2026-12-07):
 *    no tables, no actions, no snapshot data. Treatment sessions stay.
 *  - Sessions are 1-hour sliding tokens (hash stored only). After a
 *    session expires, re-entry is PIN-only via unlockwithpin, allowed
 *    while the old token expired less than 24 hours ago (no OTP).
 *  - Per-doctor isolation is enforced in code on EVERY query (D1 does not
 *    enforce foreign keys by default). A doctor only ever sees own patients.
 *  - Patient view: own record only, current/upcoming weeks only, doctor's
 *    name only (no photo, qualification or contact).
 *  - Backups: last 10 per doctor, restore needs confirm "RESTORE" and a
 *    SHA-256 hash check. Auto-backup daily 03:19 PKT via Cron Trigger.
 *  - PINs are stored ONLY as PBKDF2-SHA256 hashes (100k iterations, per-user
 *    salt); legacy SHA-256 PIN hashes still verify and are re-hashed to
 *    PBKDF2 on the next successful PIN login. OTP codes are stored ONLY as
 *    SHA-256 hashes and are never returned. Sessions are 1-hour sliding
 *    tokens (hash stored only) with a 30-day absolute cap from login.
 *  - SECURITY: an OTP code is NEVER returned in an API response. Test
 *    Only OTP was removed 24 Dec 2026 before live deploy. If email
 *    delivery fails the user is told honestly and to contact the Admin —
 *    there is NO fallback that reveals the code.
 *
 * D1 free-tier facts this code is built around (verified Dec 2026):
 *  - 500 MB per database, 5 GB per account, 10 databases; max row 2 MB;
 *    5M rows read / 100k rows written per day, account-wide, reset 00:00
 *    UTC, queries FAIL past the cap. Max 50 queries per Worker invocation.
 *  - No interactive transactions: multi-row writes use db.batch().
 *  - Workers Free: 100,000 requests/day, 10 ms CPU per request.
 * Media storage (free route, 25 Dec 2026): no paid store, no card, no new
 * vendor. `uploadmedia` stores the file bytes in D1 `media_data` as BLOB
 * chunks of 1,800,000 bytes (under the 2 MB row cap); `GET /api/media/<id>`
 * serves them back only to the owning doctor, or to the patient for own
 * section media and current/upcoming week media. Honest limits forced by
 * D1: image <= 5 MB, video <= 50 MB (Boss 25 Dec 2026: 50-100 MB, us se
 * zyada nahi; 50 is liye ke base64 body Cloudflare free request limit
 * ke andar rahe); a larger file is rejected with a specific message,
 * never silently truncated. Per-patient stored-media cap: 200 MB, so one record cannot fill the
 * 500 MB free database. Legacy `addmedia` (https: URL metadata) still
 * works for externally hosted files.
 */

// ------------------------------------------------------------------ config
const OTP_TTL_MS = 2 * 60 * 1000;          // 6-digit OTP valid 2 minutes
const LOCK_MS = 15 * 60 * 1000;            // 3 wrong tries = 15-minute lock
const MAX_TRIES = 3;
const SESSION_TTL_MS = 60 * 60 * 1000;           // 1 hour sliding from last activity
const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000; // absolute cap: 30 days from login
const PBKDF2_ITERATIONS = 100000;               // slow KDF for PINs (audit H1)
const OTP_RATE_PER_PHONE = 5;                   // max 5 OTP sends / hour / phone (H2)
const OTP_RATE_PER_IP = 20;                     // max 20 OTP sends / hour / IP (H2)
const RATE_WINDOW_MS = 60 * 60 * 1000;
const LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // login_logs pruned after ~90 days (L4)
const LIVE_ORIGIN = "https://rehab-easy.rehabeasyapp.workers.dev"; // locked CORS origin (H4)
const GENERIC_PREAUTH = "We could not log you in with those details. Please check the phone number and PIN, or contact the Admin."; // M6: one message for all pre-auth failures
const UNLOCK_WINDOW_MS = 24 * 60 * 60 * 1000;    // unlockwithpin: old token must have expired < 24h ago
const MAX_BACKUPS = 10;
const CHUNK_CHARS = 1_000_000;             // backup chunk size (< 2 MB row cap)
const ADMIN_PHONE = "+923394126983";       // owner contact (display only)
const BREVO_FROM = { name: "Rehab Easy", email: "rehabeasyapp@gmail.com" };
const BREVO_FOOTER = "Rehab Easy — Block H 1, Johar Town, Lahore, Pakistan 54782";
// Media in D1 (free route): chunked BLOB rows under the 2 MB row cap.
const MEDIA_CHUNK_BYTES = 1_800_000; // under 2 MB row cap; 50 MB video = ~29 chunks (<50 queries)
const MEDIA_MAX_IMAGE_BYTES = 5 * 1024 * 1024;   // 5 MB (Boss, 25 Dec 2026)
const MEDIA_MAX_VIDEO_BYTES = 50 * 1024 * 1024;  // 50 MB max (Boss: 50-100 MB, us se zyada nahi; 50 chuna kyunke base64 body ~67 MB Cloudflare free request limit ke andar hai, 100 MB video ka body ~133 MB limit se bahar hoga)
const MEDIA_MAX_PATIENT_BYTES = 200 * 1024 * 1024; // per-patient stored cap (500 MB free DB ki hifazat)
const PHOTO_MAX_BYTES = 1200 * 1024;       // profile/patient photo data URL cap (decoded); D1 row cap 2 MB hai is liye 5 MB data URL ek row mein nahi aa sakta, client 640px compress karta hai
const MEDIA_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"];
const MEDIA_VIDEO_MIMES = ["video/mp4", "video/webm", "video/quicktime"];

// ------------------------------------------------------------- small utils
const enc = new TextEncoder();
const now = () => Date.now();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sha256(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}
function randomHex(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return hex(a);
}
function randomCode() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(100000 + (a[0] % 900000)); // 6 digits, never leading zero
}
const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};
function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...SECURITY_HEADERS, ...extraHeaders },
  });
}
const ok = (data = {}) => json({ ok: true, ...data });
const fail = (error, status = 400, extra = {}) => json({ ok: false, error, ...extra }, status);

/** Phone normalisation — same rule as the live app: spaces/dashes ignored,
 *  0300… and +92 300… are the same account, no duplicates. */
function normalizePhone(raw) {
  if (!raw) return "";
  let p = String(raw).trim().replace(/[\s\-()]/g, "");
  if (p.startsWith("+")) return p;
  if (p.startsWith("00")) p = "+" + p.slice(2);
  else if (p.startsWith("0")) p = "+92" + p.slice(1); // Pakistan default
  else if (/^3\d{9}$/.test(p)) p = "+92" + p;          // bare 3xx-xxxxxxx
  else if (!p.startsWith("+")) p = "+" + p;
  return p;
}
const sameName = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** M5: only https: / blob: URLs may be stored or rendered as media. Photos
 *  may additionally be data:image/* URLs (the client compresses a picked
 *  picture to a JPEG data URL before upload). Anything else — javascript:,
 *  data:text/html, http:, … — is refused. */
function isSafeUrl(url, { allowDataImage = false } = {}) {
  if (typeof url !== "string" || !url) return false;
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "blob:") return true;
    if (allowDataImage && u.protocol === "data:" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) return true;
    return false;
  } catch { return false; }
}

/** E7: a patient phone is required and must look like a real number
 *  after normalisation (+ followed by 7-15 digits, E.164 shape). Empty
 *  or letter-filled phones can never match a signup, so refuse them. */
const isValidPhone = (phone) => /^\+[1-9]\d{6,14}$/.test(String(phone || ""));

/** E6: validate a profile/patient photo value. Data URLs are capped at
 *  PHOTO_MAX_BYTES decoded and the real image type is sniffed from the
 *  bytes (declared type must match). Plain https:/blob: links are capped
 *  in length so a multi-MB string can never be stored as a "link".
 *  Returns an English error string, or null when the photo is fine. */
function validatePhotoUrl(url) {
  if (!isSafeUrl(url, { allowDataImage: true }))
    return "That picture link is not allowed. Please choose a picture from your device.";
  const m = String(url).match(/^data:([^;,]+);base64,(.*)$/s);
  if (!m) {
    if (String(url).length > 2048) return "This picture is too large. Please choose a smaller picture.";
    return null;
  }
  const declared = m[1].toLowerCase();
  // Reject oversize before decoding: base64 is ~4/3 the raw size.
  if (m[2].length > Math.ceil(PHOTO_MAX_BYTES * 4 / 3) + 1024)
    return "This picture is too large. Please choose a smaller picture.";
  const bytes = decodeBase64(url);
  if (!bytes || !bytes.length) return "That picture could not be read. Please choose the picture again.";
  if (bytes.length > PHOTO_MAX_BYTES)
    return "This picture is too large. Please choose a smaller picture.";
  const sniffed = sniffMediaMime(bytes);
  if (!sniffed || !MEDIA_IMAGE_MIMES.includes(sniffed) || sniffed !== declared)
    return "Only JPG, PNG or WebP pictures can be saved.";
  return null;
}

/** Sniff the real file type from magic bytes; the client-sent mime type
 *  is never trusted on its own. Returns a mime string or null. */
function sniffMediaMime(bytes) {
  if (!bytes || bytes.length < 12) return null;
  const b = bytes;
  const ascii = (from, len) => String.fromCharCode(...b.slice(from, from + len));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 3) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return "image/webp";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (brand.startsWith("qt")) return "video/quicktime";
    return "video/mp4"; // isom/iso2/avc1/mp41/mp42/M4V /dash brands
  }
  return null;
}
/** Decode a base64 payload (raw or data: URL). Returns Uint8Array or null.
 *  The caller caps the encoded length before calling, so a huge body is
 *  rejected before any decoding work happens. */
function decodeBase64(input) {
  let s = String(input || "").trim();
  const dataUrl = s.match(/^data:([^;,]+);base64,(.*)$/s);
  if (dataUrl) s = dataUrl[2];
  s = s.replace(/\s/g, "");
  if (!s || s.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}
const mediaLimits = () => ({
  maxImageBytes: MEDIA_MAX_IMAGE_BYTES,
  maxVideoBytes: MEDIA_MAX_VIDEO_BYTES,
  maxPatientBytes: MEDIA_MAX_PATIENT_BYTES,
  imageMimeTypes: MEDIA_IMAGE_MIMES,
  videoMimeTypes: MEDIA_VIDEO_MIMES,
});

/** H2: D1-backed fixed-window counter. Returns true when the action may
 *  proceed (and counts it), false when the cap is hit. Fails OPEN on any
 *  DB error (e.g. rate_limits table not migrated yet) so a missing table
 *  can never lock every user out. */
async function checkRateLimit(db, key, limit) {
  try {
    const row = await q(db, "SELECT count, window_start FROM rate_limits WHERE key = ?", key).first();
    const t = now();
    if (!row || t - row.window_start >= RATE_WINDOW_MS) {
      await q(db, "INSERT OR REPLACE INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)", key, t).run();
      return true;
    }
    if (row.count >= limit) return false;
    await q(db, "UPDATE rate_limits SET count = count + 1 WHERE key = ?", key).run();
    return true;
  } catch { return true; }
}
function rateLimitError() {
  const e = new Error("Too many codes sent. Please wait a while and try again.");
  e.status = 429;
  return e;
}

// ------------------------------------------------------------ D1 helpers
const q = (db, sql, ...params) => db.prepare(sql).bind(...params);
async function getUserByPhone(db, phone) {
  return q(db, "SELECT * FROM users WHERE phone = ?", phone).first();
}
async function getUserById(db, id) {
  return q(db, "SELECT * FROM users WHERE id = ?", id).first();
}
/** E7: patient signup match — name AND phone must BOTH match a patient
 *  row a doctor added. Two doctors may hold the same phone under
 *  different names, so every row with that phone is checked, not just
 *  the first. Returns { match } / { duplicate: true } / {}. */
async function findPatientSignupMatch(db, name, phone) {
  const rows = await q(db, "SELECT * FROM patients WHERE phone = ?", phone).all();
  const matches = (rows.results || []).filter((p) => sameName(p.name, name));
  if (matches.length > 1) return { duplicate: true };
  return { match: matches[0] || null };
}
const PATIENT_DUPLICATE_ERROR = "This name and phone number match more than one doctor's patient record. Please contact the Admin.";
function publicUser(u) {
  if (!u) return null;
  const { pin_hash, pin_salt, google_sub, ...rest } = u; // PIN hash / Google subject NEVER leave the server
  return rest;
}
async function logEvent(db, userId, actorName, event, detail = "") {
  try {
    await q(db, "INSERT INTO login_logs (user_id, actor_name, event, detail, created_at) VALUES (?, ?, ?, ?, ?)",
      userId, actorName || "", event, detail || "", now()).run();
  } catch { /* logging must never break the request */ }
}
function durationEndsAt(key) {
  if (key === "lifetime") return null;
  const days = { "7days": 7, "1month": 30, "6months": 180 }[key] ?? 30;
  return now() + days * 24 * 60 * 60 * 1000;
}
function accountUsable(user) {
  if (!user) return { ok: false, error: "Phone number doesn't match — no account is registered with this number." };
  if (user.status === "pending") return { ok: false, error: "Your account is waiting for Admin approval. Please contact the Admin." };
  if (user.status === "rejected") return { ok: false, error: "Your account was not approved. Please contact the Admin." };
  if (user.status === "blocked") return { ok: false, error: "Your account is blocked. Please contact the Admin." };
  if (user.locked_until && user.locked_until > now())
    return { ok: false, error: "Your account is locked for 15 minutes after too many wrong tries. Please contact the Admin." };
  if (user.duration_ends_at && user.duration_ends_at <= now())
    return { ok: false, error: "Your account duration has ended. Please contact the Admin." };
  return { ok: true };
}
async function lockAccount(db, user, reason, force = false) {
  // force=true: lock NOW regardless of the PIN-tries counter. Used by the
  // OTP path (verifyOtp): wrong OTPs never touch failed_attempts, so the
  // counter alone would never reach MAX_TRIES and the "lock" would be a
  // lie in the API response only (QA 5A T22, 2026-12-07).
  const tries = (user.failed_attempts || 0) + 1;
  if (force || tries >= MAX_TRIES) {
    await q(db, "UPDATE users SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE id = ?",
      now() + LOCK_MS, now(), user.id).run();
    await logEvent(db, user.id, user.name, "account_locked", reason);
    return true; // now locked
  }
  await q(db, "UPDATE users SET failed_attempts = ?, updated_at = ? WHERE id = ?",
    tries, now(), user.id).run();
  return false;
}
async function clearTries(db, userId) {
  await q(db, "UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
    now(), userId).run();
}

// ------------------------------------------------------------------- auth
async function authUser(db, req, body) {
  const header = req.headers.get("Authorization") || "";
  const token = body?.token || (header.startsWith("Bearer ") ? header.slice(7) : "");
  if (!token || token.length < 10) return null;
  const tokenHash = await sha256(token);
  const session = await q(db, "SELECT * FROM sessions WHERE token_hash = ?", tokenHash).first();
  if (!session || session.expires_at <= now()) return null;
  // M2 absolute cap: a session never lives past 30 days from login, even
  // though the 1-hour window slides on every use.
  if (session.created_at && session.created_at + SESSION_ABSOLUTE_MS <= now()) {
    await q(db, "DELETE FROM sessions WHERE id = ?", session.id).run();
    return null;
  }
  const user = await getUserById(db, session.user_id);
  if (!user) return null;
  const usable = accountUsable(user);
  if (!usable.ok) return null;
  // Sliding session: extend on use (one cheap write per authed request).
  await q(db, "UPDATE sessions SET expires_at = ?, last_used_at = ? WHERE id = ?",
    now() + SESSION_TTL_MS, now(), session.id).run();
  return user;
}
async function requireAuth(db, req, body) {
  const user = await authUser(db, req, body);
  if (!user) return { error: fail("Your session has ended. Please log in again.", 401) };
  return { user };
}
function requireRole(user, roles) {
  if (!roles.includes(user.role))
    return fail("You do not have permission to do this.", 403);
  return null;
}
async function endAllSessions(db, userId, keepTokenHash = null) {
  if (keepTokenHash) {
    await q(db, "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", userId, keepTokenHash).run();
  } else {
    await q(db, "DELETE FROM sessions WHERE user_id = ?", userId).run();
  }
}

// -------------------------------------------------------------- Brevo OTP
async function sendOtpEmail(env, toEmail, code, purpose) {
  const key = env.BREVO_API_KEY;
  if (!key) return { emailed: false, note: "Email is not set up yet, so your code could not be sent. Please contact the Admin." };
  const subject = "Your Rehab Easy code";
  const text =
    `Your Rehab Easy code is ${code}.\n\n` +
    `It is valid for 2 minutes and can be used only once.\n` +
    `If you did not ask for this code, please ignore this email.\n\n` +
    `${BREVO_FOOTER}`;
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": key },
      body: JSON.stringify({
        sender: BREVO_FROM,
        to: [{ email: toEmail }],
        subject,
        textContent: text,
      }),
    });
    if (!res.ok) { console.log("Brevo OTP email failed, status", res.status); return { emailed: false, note: "Your code could not be sent by email. Please try again or contact the Admin." }; }
    // E2: never disclose the account email in the response — anyone who
    // knows a phone number could otherwise read the owner's email.
    return { emailed: true, note: "Your code was sent to your email." };
  } catch (e) {
    console.log("Brevo OTP email error", String(e?.message || e));
    return { emailed: false, note: "Your code could not be sent by email. Please try again or contact the Admin." };
  }
}

// Test Only OTP removed 24 Dec 2026 (Boss approved live deploy): the OTP
// code is NEVER returned in any API response. Email delivery only.

/** Issue a 6-digit OTP: store only its hash, email it when possible.
 *  Rate-limited (H2): max 5 sends/hour per phone — throws a 429 error
 *  when the cap is hit. The code itself is never exposed by this function
 *  to any API response; it travels by email only.
 *  The caller decides the exact response shape; this returns the facts. */
async function issueOtp(env, db, phone, purpose, email, extra = {}) {
  if (!(await checkRateLimit(db, `otp:phone:${phone}`, OTP_RATE_PER_PHONE))) throw rateLimitError();
  const code = randomCode();
  const codeHash = await sha256(code);
  await q(db, "UPDATE otps SET used = 1 WHERE phone = ? AND purpose = ? AND used = 0",
    phone, purpose).run(); // invalidate older unused codes for this purpose
  await q(db, "INSERT INTO otps (phone, purpose, code_hash, name, email, role, attempts, expires_at, used, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?)",
    phone, purpose, codeHash, extra.name || "", email || "", extra.role || "", now() + OTP_TTL_MS, now()).run();
  const sent = email ? await sendOtpEmail(env, email, code, purpose) : { emailed: false, note: "" };
  return { emailed: sent.emailed, note: sent.note };
}

/** Verify an OTP. Returns { ok } or { ok:false, error, locked }. */
async function verifyOtp(db, phone, purpose, code) {
  const row = await q(db,
    "SELECT * FROM otps WHERE phone = ? AND purpose = ? AND used = 0 ORDER BY created_at DESC LIMIT 1",
    phone, purpose).first();
  if (!row) return { ok: false, error: "This code has expired. Please request a new code." };
  if (row.expires_at <= now()) {
    await q(db, "UPDATE otps SET used = 1 WHERE id = ?", row.id).run();
    return { ok: false, error: "This code has expired. Please request a new code." };
  }
  if ((await sha256(String(code))) !== row.code_hash) {
    const attempts = (row.attempts || 0) + 1;
    await q(db, "UPDATE otps SET attempts = ? WHERE id = ?", attempts, row.id).run();
    const user = await getUserByPhone(db, phone);
    if (attempts >= MAX_TRIES) {
      // Kill the code after 3 wrong guesses so it cannot be guessed
      // further (matters for signup codes, which have no account to lock).
      await q(db, "UPDATE otps SET used = 1 WHERE id = ?", row.id).run();
      if (user) {
        // Force-lock: the OTP path must lock the ACCOUNT, not just count
        // on the OTP row — wrong OTPs never increment failed_attempts,
        // so a plain lockAccount() call here would compute tries=1 and
        // silently not lock (QA 5A T22).
        await lockAccount(db, user, `wrong ${purpose} code`, true);
        return { ok: false, error: "Too many wrong codes. Your account is locked for 15 minutes. Please contact the Admin.", locked: true };
      }
    }
    const left = MAX_TRIES - attempts;
    return { ok: false, error: `Please enter the correct code. ${left} ${left === 1 ? "try" : "tries"} left.` };
  }
  await q(db, "UPDATE otps SET used = 1 WHERE id = ?", row.id).run();
  return { ok: true, row };
}

// H1: PBKDF2-SHA256, 100k iterations. Stored pin_hash for a new/changed PIN
// is "pbkdf2$100000$<hex>"; legacy rows keep the old plain SHA-256 hex and
// verify through the legacy path, then get re-hashed on next successful login.
async function pbkdf2Hex(pin, saltHex) {
  const saltBytes = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key, 256);
  return hex(bits);
}
async function hashPin(pin, salt) {
  return `pbkdf2$${PBKDF2_ITERATIONS}$${await pbkdf2Hex(pin, salt)}`;
}
function isLegacyPin(user) {
  return typeof user.pin_hash === "string" && !user.pin_hash.startsWith("pbkdf2$");
}
async function checkPin(user, pin) {
  if (isLegacyPin(user)) return (await sha256(`${user.pin_salt}:${pin}`)) === user.pin_hash;
  const parts = String(user.pin_hash).split("$");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]) || PBKDF2_ITERATIONS;
  const saltBytes = new Uint8Array(user.pin_salt.match(/../g).map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" }, key, 256);
  return hex(bits) === parts[2];
}
// Re-hash a legacy PIN to PBKDF2 after a successful PIN check — the user
// keeps logging in with the same PIN, old hashes disappear over time.
async function rehashPinIfLegacy(db, user, pin) {
  if (!isLegacyPin(user)) return;
  const pinHash = await hashPin(pin, user.pin_salt);
  await q(db, "UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?", pinHash, now(), user.id).run();
}


// ------------------------------------------------- trusted device + Google
// A trusted device is bound after a full OTP (or Google) login. Only the
// SHA-256 of the device token is stored; the raw token lives in the
// phone's secure storage (Keychain/Keystore). Welcome shows the name and
// asks only for the PIN. A new/changed device has no token, so it must
// repeat the full phone + PIN + OTP process.
async function issueSession(db, user) {
  const token = randomHex(32);
  await q(db, "INSERT INTO sessions (user_id, token_hash, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)",
    user.id, await sha256(token), now() + SESSION_TTL_MS, now(), now()).run();
  return token;
}
async function issueTrustedDevice(db, userId, label = "") {
  const deviceToken = randomHex(32);
  await q(db, "INSERT INTO trusted_devices (user_id, token_hash, label, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)",
    userId, await sha256(deviceToken), String(label || "").slice(0, 80), now(), now()).run();
  return deviceToken;
}
async function findTrustedDevice(db, deviceToken) {
  if (!deviceToken || String(deviceToken).length < 10) return null;
  return q(db, "SELECT * FROM trusted_devices WHERE token_hash = ?",
    await sha256(String(deviceToken))).first();
}
// Google ID token verification, server-side only. Google's tokeninfo
// endpoint validates the signature and expiry; we additionally check the
// audience against our own client IDs, the issuer, and email_verified.
// The client secret is never needed for this flow and is never used.
const GOOGLE_WEB_CLIENT_ID = "112012823537-5oh3li25cgr9unjar701dgvssk71p1b2.apps.googleusercontent.com";
async function verifyGoogleIdToken(env, idToken) {
  const allowed = String(env.GOOGLE_CLIENT_IDS || GOOGLE_WEB_CLIENT_ID)
    .split(",").map((x) => x.trim()).filter(Boolean);
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) return null;
  const b64url = (x) => {
    const b = x.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(b + "=".repeat((4 - b.length % 4) % 4)),
      (c) => c.charCodeAt(0));
  };
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch { return null; }
  if (header.alg !== "RS256" || !header.kid) return null;
  let jwks;
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v3/certs");
    if (!res.ok) return null;
    jwks = await res.json();
  } catch { return null; }
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  try {
    const key = await crypto.subtle.importKey("jwk", jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key,
      b64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!valid) return null;
  } catch { return null; }
  if (!allowed.includes(payload.aud)) return null;
  if (!["accounts.google.com", "https://accounts.google.com"].includes(payload.iss)) return null;
  // email_verified is a boolean in Google ID tokens; accept the string
  // form too so a correct token is never rejected on type alone.
  if (!(payload.email_verified === true || payload.email_verified === "true") || !payload.email || !payload.sub) return null;
  if (Number(payload.exp) * 1000 <= now()) return null;
  // iat: reject only tokens issued in the future (clock skew allowance
  // 5 minutes). A token issued earlier in its 1-hour life is still
  // valid; expiry above is the real limit.
  if (Number(payload.iat) * 1000 > now() + 5 * 60 * 1000) return null;
  return { sub: String(payload.sub), email: String(payload.email).toLowerCase(), name: String(payload.name || "") };
}

// ============================================================ AUTH ACTIONS
const authActions = {
  async getbootstrap(env, db) {
    const row = await q(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
    return ok({ adminExists: (row?.n || 0) > 0, hasAdmin: (row?.n || 0) > 0, googleClientId: GOOGLE_WEB_CLIENT_ID, emailOtpEnabled: !!env.BREVO_API_KEY, queriesEnabled: true, formspreeEnabled: true, media: mediaLimits() });
  },

  async getemailotpstatus(env) {
    return ok({ emailOtpEnabled: !!env.BREVO_API_KEY });
  },

  async requestsignupcode(env, db, req, b) {
    const role = b.role;
    if (!["admin", "doctor", "patient"].includes(role)) return fail("Please choose Doctor or Patient.");
    const name = String(b.name || "").trim();
    const phone = normalizePhone(b.phone);
    const email = String(b.email || "").trim().toLowerCase();
    if (name.length < 2) return fail("Please enter your full name.");
    if (phone.length < 7) return fail("Please enter a valid phone number.");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("No email match. Please enter a valid email.");
    const existing = await getUserByPhone(db, phone);
    if (existing) return fail("An account already exists with this phone number. Please log in instead.");
    if (role === "admin") {
      const admins = await q(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
      if ((admins?.n || 0) > 0) return fail("An Admin account already exists. Please log in instead.");
      // First-Admin claim protection: only the project owner email may
      // create the first Admin, and the OTP goes to that email.
      if (email !== "rehabeasyapp@gmail.com")
        return fail("Only the project owner email can create the Admin account.");
    }
    if (role === "patient") {
      // Patient joins ONLY if a doctor already added them — name AND phone
      // must BOTH match the doctor's patient row (E7: check every row
      // with this phone; two doctors may share a phone, different names).
      const found = await findPatientSignupMatch(db, name, phone);
      if (found.duplicate)
        return fail(PATIENT_DUPLICATE_ERROR, 400, { errorCode: "patient_duplicate" });
      if (!found.match) {
        return fail("Please ask your doctor to add you first.", 400, {
          errorCode: "patient_not_added",
          hint: "Ask your doctor to add you first.",
        });
      }
    }
    await q(db, "DELETE FROM signup_requests WHERE phone = ?", phone).run();
    await q(db, "INSERT INTO signup_requests (phone, name, email, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
      phone, name, email, role, now(), now() + 10 * 60 * 1000).run();
    const issued = await issueOtp(env, db, phone, "signup", email || null, { name, email, role });
    await logEvent(db, null, name, "signup_code_requested", `role=${role}`);
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async completesignup(env, db, req, b) {
    const phone = normalizePhone(b.phone);
    const pin = String(b.pin || "");
    if (pin.length < 4 || pin.length > 8) return fail("PIN must be 4 to 8 digits.");
    if (!/^\d+$/.test(pin)) return fail("PIN must contain digits only.");
    const verified = await verifyOtp(db, phone, "signup", String(b.code || ""));
    if (!verified.ok) return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    const signupReq = await q(db, "SELECT * FROM signup_requests WHERE phone = ? ORDER BY created_at DESC LIMIT 1", phone).first();
    if (!signupReq) return fail("Your sign-up details have expired. Please start again.");
    const existing = await getUserByPhone(db, phone);
    if (existing) return fail("An account already exists with this phone number. Please log in instead.");
    const salt = randomHex(16);
    const pinHash = await hashPin(pin, salt);
    let status = "pending";
    let durationKey = "lifetime";
    let durationEndsAt = null;
    let patientId = null;
    if (signupReq.role === "admin") {
      const admins = await q(db, "SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").first();
      if ((admins?.n || 0) > 0) return fail("An Admin account already exists. Please log in instead.");
      status = "active"; // first Admin is active immediately, Lifetime
    }
    if (signupReq.role === "patient") {
      const found = await findPatientSignupMatch(db, signupReq.name, phone);
      if (found.duplicate)
        return fail(PATIENT_DUPLICATE_ERROR, 400, { errorCode: "patient_duplicate" });
      if (!found.match) {
        return fail("Please ask your doctor to add you first.", 400, { errorCode: "patient_not_added" });
      }
      status = "active";
      patientId = found.match.id;
    }
    const res = await q(db,
      `INSERT INTO users (role, name, phone, email, pin_hash, pin_salt, status, duration_key, duration_ends_at,
        language, mode, backup_frequency, patient_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'en', 'dark', 'daily', ?, ?, ?)`,
      signupReq.role, signupReq.name, phone, signupReq.email, pinHash, salt, status, durationKey, durationEndsAt,
      patientId, now(), now()).run();
    const userId = res.meta.last_row_id;
    await q(db, "DELETE FROM signup_requests WHERE phone = ?", phone).run();
    await logEvent(db, userId, signupReq.name, "signup_completed", `role=${signupReq.role} status=${status}`);
    return ok({
      userId,
      status,
      message: status === "pending"
        ? "Your account is created and waiting for Admin approval."
        : "Your account is ready. You can log in now.",
    });
  },

  async loginstart(env, db, req, b) {
    const phone = normalizePhone(b.phone);
    const pin = String(b.pin || "");
    const user = await getUserByPhone(db, phone);
    if (!user) return fail("No phone number match.", 400);
    const usable = accountUsable(user);
    if (!usable.ok) {
      await logEvent(db, user.id, user.name, "login_blocked", usable.error);
      return fail(usable.error, 400);
    }
    if (!(await checkPin(user, pin))) {
      const locked = await lockAccount(db, user, "wrong PIN");
      await logEvent(db, user.id, user.name, "login_wrong_pin", locked ? "locked" : "");
      if (locked) return fail("Too many wrong PINs. Your account is locked for 15 minutes. Please contact the Admin.", 400, { locked: true });
      const left = MAX_TRIES - (user.failed_attempts || 0) - 1;
      return fail(`Please enter the correct PIN. ${Math.max(left, 0)} ${left === 1 ? "try" : "tries"} left.`, 400);
    }
    await clearTries(db, user.id);
    await rehashPinIfLegacy(db, user, pin);
    const issued = await issueOtp(env, db, phone, "login", user.email || null);
    await logEvent(db, user.id, user.name, "login_code_issued", issued.emailed ? "emailed" : "test_box");
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async loginverify(env, db, req, b) {
    const phone = normalizePhone(b.phone);
    const user = await getUserByPhone(db, phone);
    // M6: one generic message for every pre-auth failure (no account,
    // pending/blocked/rejected/locked/expired all look the same).
    if (!user) return fail("No phone number match.", 400);
    const usable = accountUsable(user);
    if (!usable.ok) return fail(usable.error, 400);
    const verified = await verifyOtp(db, phone, "login", String(b.code || ""));
    if (!verified.ok) {
      await logEvent(db, user.id, user.name, "login_wrong_code", verified.error);
      return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    }
    await clearTries(db, user.id);
    const token = await issueSession(db, user);
    const deviceToken = await issueTrustedDevice(db, user.id, b.deviceLabel);
    await logEvent(db, user.id, user.name, "login_success", `role=${user.role}`);
    return ok({ token, deviceToken, user: publicUser(user) });
  },


  // Welcome screen: who is this trusted device? Name + role only.
  async trustedwho(env, db, req, b) {
    const device = await findTrustedDevice(db, b.deviceToken);
    if (!device) return fail("This device is not registered yet. Please log in with your phone number and PIN.", 401);
    const user = await getUserById(db, device.user_id);
    if (!user) return fail("This device is not registered yet. Please log in with your phone number and PIN.", 401);
    return ok({ name: user.name, role: user.role });
  },

  // Trusted-device login: Welcome name + PIN only, no phone, no OTP.
  async trustedlogin(env, db, req, b) {
    const device = await findTrustedDevice(db, b.deviceToken);
    if (!device) return fail("This device is not registered yet. Please log in with your phone number and PIN.", 401);
    const user = await getUserById(db, device.user_id);
    const usable = accountUsable(user);
    if (!usable.ok) return fail(usable.error, 400);
    if (!(await checkPin(user, String(b.pin || "")))) {
      const locked = await lockAccount(db, user, "wrong trusted PIN");
      await logEvent(db, user.id, user.name, "trusted_wrong_pin", locked ? "locked" : "");
      if (locked) return fail("Too many wrong PINs. Your account is locked for 15 minutes. Please contact the Admin.", 400, { locked: true });
      const left = MAX_TRIES - (user.failed_attempts || 0) - 1;
      return fail(`Please enter the correct PIN. ${Math.max(left, 0)} ${left === 1 ? "try" : "tries"} left.`, 400);
    }
    await clearTries(db, user.id);
    await rehashPinIfLegacy(db, user, String(b.pin || ""));
    // Rotate the device token on every trusted login: the client saves
    // the fresh token, the old one stops working immediately.
    const deviceToken = randomHex(32);
    await q(db, "UPDATE trusted_devices SET token_hash = ?, last_used_at = ? WHERE id = ?",
      await sha256(deviceToken), now(), device.id).run();
    const token = await issueSession(db, user);
    await logEvent(db, user.id, user.name, "trusted_login_success", `role=${user.role}`);
    return ok({ token, deviceToken, user: publicUser(user) });
  },

  // Sign in with Google: server verifies the ID token, then links it to
  // an EXISTING Admin/Doctor/Patient account by google_sub or verified
  // email. No new role is auto-created; Pending/blocked rules still apply.
  async googlelogin(env, db, req, b) {
    const profile = await verifyGoogleIdToken(env, String(b.idToken || ""));
    if (!profile) return fail("Google sign-in could not be verified.", 400);
    // Only a previously linked Google account may sign in. Email match
    // alone never auto-links (profile email is not verified), and no
    // new role is ever auto-created.
    const user = await q(db, "SELECT * FROM users WHERE google_sub = ?", profile.sub).first();
    if (!user) return fail("This Google account is not linked yet. Please log in with your phone number and PIN first, then link Google from Settings.", 400);
    const usable = accountUsable(user);
    if (!usable.ok) return fail(usable.error, 400);
    await clearTries(db, user.id);
    const token = await issueSession(db, user);
    const deviceToken = await issueTrustedDevice(db, user.id, b.deviceLabel);
    await logEvent(db, user.id, user.name, "google_login_success", `role=${user.role}`);
    return ok({ token, deviceToken, user: publicUser(user) });
  },

  // Link Google to the signed-in account (one Google = one account).
  async linkgoogle(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const profile = await verifyGoogleIdToken(env, String(b.idToken || ""));
    if (!profile) return fail("Google sign-in could not be verified.", 400);
    const other = await q(db, "SELECT * FROM users WHERE google_sub = ?", profile.sub).first();
    if (other && other.id !== a.user.id)
      return fail("This Google account is already linked to another account.", 400);
    await q(db, "UPDATE users SET google_sub = ?, updated_at = ? WHERE id = ?",
      profile.sub, now(), a.user.id).run();
    await logEvent(db, a.user.id, a.user.name, "google_linked", "");
    return ok({ message: "Google account linked. You can now sign in with Google." });
  },

  async logout(env, db, req, b) {
    const { user } = await requireAuth(db, req, b);
    if (!user) return fail("Your session has ended. Please log in again.", 401);
    const header = req.headers.get("Authorization") || "";
    const token = b?.token || (header.startsWith("Bearer ") ? header.slice(7) : "");
    if (token) await q(db, "DELETE FROM sessions WHERE token_hash = ?", await sha256(token)).run();
    await logEvent(db, user.id, user.name, "logout", "");
    return ok({});
  },

  // PIN-only re-entry after a session expired (no OTP involved).
  // { phone, pin, oldToken }: the old token's hash must exist and have
  // expired less than 24 hours ago. On success returns a fresh 1-hour
  // session. Wrong PIN counts toward the same 3-strike 15-minute lock
  // as login; pending/blocked/rejected/locked/expired accounts get the
  // same specific errors as login.
  async unlockwithpin(env, db, req, b) {
    const oldToken = String(b.oldToken || "");
    if (!oldToken || oldToken.length < 10)
      return fail("Your session has ended. Please log in again.", 401);
    const session = await q(db, "SELECT * FROM sessions WHERE token_hash = ?",
      await sha256(oldToken)).first();
    if (!session || session.expires_at <= now() - UNLOCK_WINDOW_MS)
      return fail("Your session has ended. Please log in again.", 401);
    const user = await getUserById(db, session.user_id);
    const usable = accountUsable(user);
    if (!usable.ok) {
      if (user) await logEvent(db, user.id, user.name, "unlock_blocked", usable.error);
      return fail(usable.error, 400);
    }
    if (!(await checkPin(user, String(b.pin || "")))) {
      const locked = await lockAccount(db, user, "wrong unlock PIN");
      await logEvent(db, user.id, user.name, "unlock_wrong_pin", locked ? "locked" : "");
      if (locked) return fail("Too many wrong PINs. Your account is locked for 15 minutes. Please contact the Admin.", 400, { locked: true });
      const left = MAX_TRIES - (user.failed_attempts || 0) - 1;
      return fail(`Please enter the correct PIN. ${Math.max(left, 0)} ${left === 1 ? "try" : "tries"} left.`, 400);
    }
    await clearTries(db, user.id);
    await rehashPinIfLegacy(db, user, String(b.pin || ""));
    await q(db, "DELETE FROM sessions WHERE id = ?", session.id).run();
    const token = randomHex(32);
    const tokenHash = await sha256(token);
    await q(db, "INSERT INTO sessions (user_id, token_hash, expires_at, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)",
      user.id, tokenHash, now() + SESSION_TTL_MS, now(), now()).run();
    await logEvent(db, user.id, user.name, "unlock_success", "pin re-entry");
    return ok({ token, user: publicUser(user) });
  },

  async requestpasswordresetcode(env, db, req, b) {
    const phone = normalizePhone(b.phone);
    const user = await getUserByPhone(db, phone);
    if (!user) return fail("No phone number match.", 400);
    if (b.email && String(b.email).trim().toLowerCase() !== String(user.email || "").toLowerCase())
      return fail("No email match.", 400);
    const usable = accountUsable(user);
    if (!usable.ok) return fail(usable.error, 400);
    const issued = await issueOtp(env, db, phone, "forgot_pin", user.email || null);
    await logEvent(db, user.id, user.name, "forgot_pin_code_issued", issued.emailed ? "emailed" : "test_box");
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async resetpinwithcode(env, db, req, b) {
    const phone = normalizePhone(b.phone);
    const pin = String(b.pin || "");
    if (pin.length < 4 || pin.length > 8 || !/^\d+$/.test(pin)) return fail("PIN must be 4 to 8 digits.");
    const user = await getUserByPhone(db, phone);
    if (!user) return fail("Phone number doesn't match — no account is registered with this number.");
    const verified = await verifyOtp(db, phone, "forgot_pin", String(b.code || ""));
    if (!verified.ok) return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    const salt = randomHex(16);
    const pinHash = await hashPin(pin, salt);
    await q(db, "UPDATE users SET pin_hash = ?, pin_salt = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
      pinHash, salt, now(), user.id).run();
    await endAllSessions(db, user.id); // old PIN stops working; log in again
    await logEvent(db, user.id, user.name, "pin_reset", "");
    return ok({ message: "Your PIN was changed. Please log in with the new PIN." });
  },

  async requestchangepincode(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const issued = await issueOtp(env, db, a.user.phone, "change_pin", a.user.email || null);
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async changepin(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const pin = String(b.pin || "");
    if (pin.length < 4 || pin.length > 8 || !/^\d+$/.test(pin)) return fail("PIN must be 4 to 8 digits.");
    const verified = await verifyOtp(db, a.user.phone, "change_pin", String(b.code || ""));
    if (!verified.ok) return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    const salt = randomHex(16);
    const pinHash = await hashPin(pin, salt);
    await q(db, "UPDATE users SET pin_hash = ?, pin_salt = ?, updated_at = ? WHERE id = ?",
      pinHash, salt, now(), a.user.id).run();
    await endAllSessions(db, a.user.id); // log in again with the new PIN
    await logEvent(db, a.user.id, a.user.name, "pin_changed", "");
    return ok({ message: "Your PIN was changed. Please log in again." });
  },

  async me(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    return ok({ user: publicUser(a.user) });
  },

  async updateprofile(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const name = String(b.name || "").trim();
    if (name.length < 2) return fail("Please enter your full name.");
    // E1: email is only touched when the client actually sends a
    // non-empty value; a missing/empty field must never wipe the
    // account email (OTP login/reset would be lost). Email still
    // cannot be changed here.
    const emailSent = b.email !== undefined && b.email !== null && String(b.email).trim() !== "";
    const newEmail = emailSent ? String(b.email).trim().toLowerCase() : String(a.user.email || "");
    if (emailSent && newEmail !== String(a.user.email || "").toLowerCase())
      return fail("Email cannot be changed here. Please contact the Admin.");
    await q(db,
      `UPDATE users SET name = ?, email = ?, qualification = ?, clinic = ?, timings = ?, bio = ?, updated_at = ? WHERE id = ?`,
      name, newEmail, String(b.qualification || ""), String(b.clinic || ""),
      String(b.timings || ""), String(b.bio || ""), now(), a.user.id).run();
    return ok({ user: publicUser({ ...a.user, name }) });
  },

  async updatesettings(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const language = String(b.language || a.user.language || "en").slice(0, 10);
    const mode = ["light", "dark"].includes(b.mode) ? b.mode : a.user.mode;
    const backupFrequency = ["daily", "weekly", "monthly"].includes(b.backupFrequency)
      ? b.backupFrequency : a.user.backup_frequency;
    await q(db, "UPDATE users SET language = ?, mode = ?, backup_frequency = ?, updated_at = ? WHERE id = ?",
      language, mode, backupFrequency, now(), a.user.id).run();
    return ok({ language, mode, backupFrequency });
  },

  async setmyphoto(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    // Phase 1: the client uploads the picture to the existing blob store and
    // passes its URL here. Pictures only — enforced by the client and by
    // mime-type check below when a data URL is supplied.
    const url = String(b.photoUrl || b.url || "");
    if (!url) return fail("Please choose a picture first.");
    // M5 + E6: only https:/blob: links or a capped, type-sniffed
    // data:image photo (<= 300 KB decoded) are accepted.
    const photoErr = validatePhotoUrl(url);
    if (photoErr) return fail(photoErr, photoErr.includes("too large") ? 413 : 400);
    await q(db, "UPDATE users SET photo_url = ?, updated_at = ? WHERE id = ?", url, now(), a.user.id).run();
    return ok({ photoUrl: url });
  },

  async deletemyphoto(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    await q(db, "UPDATE users SET photo_url = '', updated_at = ? WHERE id = ?", now(), a.user.id).run();
    return ok({});
  },
};

// ========================================================= PATIENT ACTIONS
async function loadPatientForDoctor(db, doctorId, patientId) {
  const p = await q(db, "SELECT * FROM patients WHERE id = ? AND doctor_id = ?", patientId, doctorId).first();
  return p || null;
}
/** Shared target check for addmedia/uploadmedia: section must be one of
 *  the three record sections; week must belong to this patient. */
async function validateMediaTarget(db, patient, b) {
  const targetKind = b.targetKind;
  if (!["section", "week"].includes(targetKind)) return { error: fail("Unknown media target.") };
  const sectionKind = targetKind === "section" ? (b.sectionKind || null) : null;
  const weekId = targetKind === "week" && b.weekId ? Number(b.weekId) : null;
  if (targetKind === "section" && !["documentation", "history", "assessment"].includes(sectionKind))
    return { error: fail("Unknown section.") };
  if (targetKind === "week") {
    const week = await q(db, "SELECT id FROM treatment_weeks WHERE id = ? AND patient_id = ?", weekId, patient.id).first();
    if (!week) return { error: fail("Week not found.", 404) };
  }
  return { targetKind, sectionKind, weekId };
}
function weekStatus(week) {
  if (!week.start_date) return "not_added"; // "Not added yet" — never "Upcoming"
  const start = new Date(week.start_date + "T00:00:00Z").getTime();
  const end = start + 7 * 24 * 60 * 60 * 1000;
  if (now() < start) return "upcoming";
  if (now() < end) return "current";
  return "completed";
}
/** Assemble one patient record from already-fetched rows (E5: callers
 *  batch-fetch sections/weeks/media for many patients in 3 JOIN queries
 *  instead of 3 queries per patient). */
function assemblePatientRecord(patient, sectionRows, weekRowsIn, mediaRows, forPatientView, doctorName) {
  const sectionMap = { documentation: "", history: "", assessment: "" };
  for (const s of sectionRows) sectionMap[s.kind] = s.text || "";
  const weekRows = weekRowsIn.map((w) => ({
    ...w,
    status: weekStatus(w),
    media: mediaRows.filter((m) => m.target_kind === "week" && m.week_id === w.id),
  }));
  const sectionMedia = (kind) => mediaRows.filter((m) => m.target_kind === "section" && m.section_kind === kind);
  if (forPatientView) {
    // Patient sees: own record only, current/upcoming weeks only,
    // doctor's name only. Past weeks are hidden from patients.
    const visible = weekRows.filter((w) => w.status === "current" || w.status === "upcoming" || w.status === "not_added");
    return {
      view: "patient",
      patient: {
        id: patient.id, name: patient.name, age: patient.age, gender: patient.gender,
        condition: patient.condition, diagnosis: patient.diagnosis, photo_url: patient.photo_url,
      },
      doctorName,
      sections: sectionMap,
      weeks: visible,
      sectionMedia: {
        documentation: sectionMedia("documentation"),
        history: sectionMedia("history"),
        assessment: sectionMedia("assessment"),
      },
    };
  }
  return {
    view: "doctor",
    patient,
    sections: sectionMap,
    weeks: weekRows,
    sectionMedia: {
      documentation: sectionMedia("documentation"),
      history: sectionMedia("history"),
      assessment: sectionMedia("assessment"),
    },
  };
}
async function fullPatientRecord(db, patient, forPatientView, doctorName) {
  const sections = await q(db, "SELECT kind, text FROM record_sections WHERE patient_id = ? ORDER BY kind", patient.id).all();
  const weeks = await q(db, "SELECT * FROM treatment_weeks WHERE patient_id = ? ORDER BY week_number", patient.id).all();
  const media = await q(db, "SELECT * FROM media WHERE patient_id = ? ORDER BY created_at", patient.id).all();
  return assemblePatientRecord(patient, sections.results || [], weeks.results || [], media.results || [], forPatientView, doctorName);
}

const patientActions = {
  async getdoctorhome(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors have a Home dashboard.", 403);
    const counts = await q(db, "SELECT COUNT(*) AS n FROM patients WHERE doctor_id = ?", a.user.id).first();
    const sess = await q(db, "SELECT COUNT(*) AS n, COALESCE(SUM(1),0) AS s FROM treatment_sessions WHERE doctor_id = ?", a.user.id).first();
    const recent = await q(db, "SELECT * FROM patients WHERE doctor_id = ? ORDER BY created_at DESC LIMIT 5", a.user.id).all();
    return ok({
      patientCount: counts?.n || 0,
      sessionCount: sess?.n || 0,
      recentPatients: recent.results || [],
    });
  },

  async listpatients(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can list patients.", 403);
    const rows = await q(db, "SELECT * FROM patients WHERE doctor_id = ? ORDER BY created_at DESC", a.user.id).all();
    return ok({ patients: rows.results || [] });
  },

  async addpatient(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can add patients.", 403);
    const name = String(b.name || "").trim();
    if (name.length < 2) return fail("Please enter the patient's name.");
    // E7: phone is required — the patient signs up with name + phone.
    if (!String(b.phone || "").trim()) return fail("Please enter the patient's phone number.");
    const phone = normalizePhone(b.phone);
    if (!isValidPhone(phone)) return fail("Please enter a valid phone number.");
    const age = b.age === null || b.age === undefined || b.age === "" ? null : Number(b.age);
    if (age !== null && (Number.isNaN(age) || age < 0 || age > 120)) return fail("Please enter a valid age.");
    const res = await q(db,
      `INSERT INTO patients (doctor_id, name, phone, age, gender, condition, diagnosis, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      a.user.id, name, phone, age, String(b.gender || ""), String(b.condition || ""), String(b.diagnosis || ""),
      now(), now()).run();
    const patientId = res.meta.last_row_id;
    // The three empty record sections are created with the patient.
    await db.batch([
      q(db, "INSERT INTO record_sections (patient_id, kind, text, updated_at) VALUES (?, 'documentation', '', ?)", patientId, now()),
      q(db, "INSERT INTO record_sections (patient_id, kind, text, updated_at) VALUES (?, 'history', '', ?)", patientId, now()),
      q(db, "INSERT INTO record_sections (patient_id, kind, text, updated_at) VALUES (?, 'assessment', '', ?)", patientId, now()),
    ]);
    await logEvent(db, a.user.id, a.user.name, "patient_added", name);
    return ok({ patientId });
  },

  async updatepatient(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can edit patients.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const name = String(b.name || patient.name).trim();
    if (name.length < 2) return fail("Please enter the patient's name.");
    // E7: the saved phone must stay a real number (empty keeps the old
    // one; a sent-but-invalid phone is refused, never stored).
    const phone = normalizePhone(b.phone || patient.phone);
    if (!isValidPhone(phone)) return fail("Please enter a valid phone number.");
    const age = b.age === null || b.age === undefined || b.age === "" ? null : Number(b.age);
    await q(db,
      `UPDATE patients SET name = ?, phone = ?, age = ?, gender = ?, condition = ?, diagnosis = ?, updated_at = ? WHERE id = ?`,
      name, phone, age, String(b.gender ?? patient.gender),
      String(b.condition ?? patient.condition), String(b.diagnosis ?? patient.diagnosis), now(), patient.id).run();
    return ok({});
  },

  async setpatientphoto(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can set a patient photo.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const url = String(b.photoUrl || b.url || "");
    if (!url) return fail("Please choose a picture first.");
    // M5 + E6: only https:/blob: links or a capped, type-sniffed
    // data:image photo (<= 300 KB decoded) are accepted.
    const photoErr = validatePhotoUrl(url);
    if (photoErr) return fail(photoErr, photoErr.includes("too large") ? 413 : 400);
    await q(db, "UPDATE patients SET photo_url = ?, updated_at = ? WHERE id = ?", url, now(), patient.id).run();
    return ok({ photoUrl: url });
  },

  async deletepatientphoto(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete a patient photo.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    await q(db, "UPDATE patients SET photo_url = '', updated_at = ? WHERE id = ?", now(), patient.id).run();
    return ok({});
  },

  async requestdeletepatientcode(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete patients.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const issued = await issueOtp(env, db, a.user.phone, "delete_patient", a.user.email || null);
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async deletepatient(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete patients.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const verified = await verifyOtp(db, a.user.phone, "delete_patient", String(b.code || ""));
    if (!verified.ok) return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    // Wrong OTP must NEVER delete: verification above gates everything.
    await db.batch([
      q(db, "DELETE FROM media_data WHERE media_id IN (SELECT id FROM media WHERE patient_id = ?)", patient.id),
      q(db, "DELETE FROM media WHERE patient_id = ?", patient.id),
      q(db, "DELETE FROM treatment_weeks WHERE patient_id = ?", patient.id),
      q(db, "DELETE FROM record_sections WHERE patient_id = ?", patient.id),
      q(db, "DELETE FROM treatment_sessions WHERE patient_id = ?", patient.id),
      q(db, "UPDATE users SET patient_id = NULL WHERE patient_id = ?", patient.id),
      q(db, "DELETE FROM patients WHERE id = ?", patient.id),
    ]);
    await logEvent(db, a.user.id, a.user.name, "patient_deleted", patient.name);
    return ok({});
  },

  async getpatientrecord(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const patientId = Number(b.patientId);
    if (a.user.role === "patient") {
      if (a.user.patient_id !== patientId) return fail("You can only view your own record.", 403);
      const patient = await q(db, "SELECT * FROM patients WHERE id = ?", patientId).first();
      if (!patient) return fail("Patient not found.", 404);
      const doctor = await getUserById(db, patient.doctor_id);
      return ok(await fullPatientRecord(db, patient, true, doctor?.name || "Doctor"));
    }
    if (a.user.role === "doctor") {
      const patient = await loadPatientForDoctor(db, a.user.id, patientId);
      if (!patient) return fail("Patient not found.", 404);
      return ok(await fullPatientRecord(db, patient, false));
    }
    return fail("Only doctors and patients can view a record.", 403);
  },

  async getmyrecord(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "patient" || !a.user.patient_id) return fail("Only patients have their own record.", 403);
    const patient = await q(db, "SELECT * FROM patients WHERE id = ?", a.user.patient_id).first();
    if (!patient) return fail("Patient not found.", 404);
    const doctor = await getUserById(db, patient.doctor_id);
    return ok(await fullPatientRecord(db, patient, true, doctor?.name || "Doctor"));
  },

  async savesection(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can edit a record.", 403);
    if (!["documentation", "history", "assessment"].includes(b.kind)) return fail("Unknown section.");
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const text = String(b.text || "");
    if (text.length > 20000) return fail("This section is too long.");
    await q(db, "UPDATE record_sections SET text = ?, updated_at = ? WHERE patient_id = ? AND kind = ?",
      text, now(), patient.id, b.kind).run();
    return ok({});
  },

  async addweek(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can add weeks.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const existing = await q(db, "SELECT MAX(week_number) AS m FROM treatment_weeks WHERE patient_id = ?", patient.id).first();
    const weekNumber = Number(b.weekNumber) || ((existing?.m || 0) + 1);
    if (weekNumber < 1 || weekNumber > 52) return fail("Week number must be between 1 and 52.");
    const dup = await q(db, "SELECT id FROM treatment_weeks WHERE patient_id = ? AND week_number = ?", patient.id, weekNumber).first();
    if (dup) return fail(`Week ${weekNumber} already exists for this patient.`);
    const res = await q(db,
      `INSERT INTO treatment_weeks (patient_id, week_number, start_date, exercises, outcomes, goals, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      patient.id, weekNumber, String(b.startDate || ""), String(b.exercises || ""),
      String(b.outcomes || ""), String(b.goals || ""), now(), now()).run();
    return ok({ weekId: res.meta.last_row_id, weekNumber });
  },

  async updateweek(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can edit weeks.", 403);
    const week = await q(db, "SELECT * FROM treatment_weeks WHERE id = ?", Number(b.weekId)).first();
    if (!week) return fail("Week not found.", 404);
    const patient = await loadPatientForDoctor(db, a.user.id, week.patient_id);
    if (!patient) return fail("Patient not found.", 404);
    await q(db,
      `UPDATE treatment_weeks SET start_date = ?, exercises = ?, outcomes = ?, goals = ?, updated_at = ? WHERE id = ?`,
      String(b.startDate ?? week.start_date), String(b.exercises ?? week.exercises),
      String(b.outcomes ?? week.outcomes), String(b.goals ?? week.goals), now(), week.id).run();
    return ok({});
  },

  async deleteweek(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete weeks.", 403);
    const week = await q(db, "SELECT * FROM treatment_weeks WHERE id = ?", Number(b.weekId)).first();
    if (!week) return fail("Week not found.", 404);
    const patient = await loadPatientForDoctor(db, a.user.id, week.patient_id);
    if (!patient) return fail("Patient not found.", 404);
    await db.batch([
      q(db, "DELETE FROM media_data WHERE media_id IN (SELECT id FROM media WHERE week_id = ?)", week.id),
      q(db, "DELETE FROM media WHERE week_id = ?", week.id),
      q(db, "DELETE FROM treatment_weeks WHERE id = ?", week.id),
    ]);
    return ok({});
  },

  async addmedia(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can add media.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const target = await validateMediaTarget(db, patient, b);
    if (target.error) return target.error;
    const mediaType = b.mediaType;
    if (!["image", "video"].includes(mediaType)) return fail("Media must be a picture or a video.");
    const sizeBytes = Number(b.sizeBytes || 0);
    // Legacy path: bytes live at an external https: URL; only metadata is
    // stored. Direct uploads from the app use uploadmedia (bytes in D1).
    const storageUrl = String(b.storageUrl || b.url || "");
    if (!storageUrl) return fail("The file could not be uploaded. Please try again.");
    // M5: media URLs must be https: (or blob:); data:/javascript: never.
    if (!isSafeUrl(storageUrl)) return fail("That file link is not allowed. Please upload the file again.");
    const res = await q(db,
      `INSERT INTO media (patient_id, target_kind, section_kind, week_id, media_type, file_name, mime_type,
        size_bytes, storage_url, storage_key, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      patient.id, target.targetKind, target.sectionKind, target.weekId, mediaType,
      String(b.fileName || "").slice(0, 120),
      String(b.mimeType || ""), sizeBytes, storageUrl, String(b.storageKey || ""),
      String(b.sha256 || ""), now()).run();
    return ok({ mediaId: res.meta.last_row_id, storageUrl });
  },

  // Free direct upload: file bytes are stored in D1 media_data as BLOB
  // chunks (migration 0005). Doctor-only, own patient only. Honest
  // limits: image <= 2 MB, video <= 5 MB (very short clips only — D1
  // cannot hold normal exercise videos), 60 MB stored per patient.
  // Body: { patientId, targetKind, sectionKind?, weekId?, mediaType,
  //         fileName, mimeType, dataBase64 } (raw base64 or data: URL).
  async uploadmedia(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can upload media.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const target = await validateMediaTarget(db, patient, b);
    if (target.error) return target.error;
    const mediaType = b.mediaType;
    if (!["image", "video"].includes(mediaType)) return fail("Media must be a picture or a video.");
    const maxBytes = mediaType === "image" ? MEDIA_MAX_IMAGE_BYTES : MEDIA_MAX_VIDEO_BYTES;
    const encoded = String(b.dataBase64 || "");
    if (!encoded) return fail("Please choose a file first.");
    // Reject oversize before decoding: base64 is ~4/3 the raw size.
    if (encoded.length > Math.ceil(maxBytes * 4 / 3) + 1024) {
      return fail(mediaType === "image"
        ? "This picture is too large. Please choose a picture under 5 MB."
        : "This video is too large. Please choose a video under 50 MB.",
        413, { errorCode: "media_too_large", ...mediaLimits() });
    }
    const bytes = decodeBase64(encoded);
    if (!bytes || !bytes.length) return fail("That file could not be read. Please choose the file again.");
    if (bytes.length > maxBytes) {
      return fail(mediaType === "image"
        ? "This picture is too large. Please choose a picture under 5 MB."
        : "This video is too large. Please choose a video under 50 MB.",
        413, { errorCode: "media_too_large", ...mediaLimits() });
    }
    const sniffed = sniffMediaMime(bytes);
    const allowed = mediaType === "image" ? MEDIA_IMAGE_MIMES : MEDIA_VIDEO_MIMES;
    if (!sniffed || !allowed.includes(sniffed)) {
      return fail(mediaType === "image"
        ? "Only JPG, PNG or WebP pictures can be saved."
        : "Only MP4, WebM or MOV videos can be saved.",
        400, { errorCode: "media_type_not_allowed", ...mediaLimits() });
    }
    const claimed = String(b.mimeType || "").toLowerCase();
    if (claimed && claimed !== sniffed)
      return fail("That file does not match its type. Please choose the file again.");
    const used = await q(db,
      "SELECT COALESCE(SUM(size_bytes), 0) AS n FROM media WHERE patient_id = ? AND storage_key = 'd1'",
      patient.id).first();
    if ((used?.n || 0) + bytes.length > MEDIA_MAX_PATIENT_BYTES) {
      return fail("This patient's saved pictures and videos have reached the 200 MB limit. Please delete old media first.",
        413, { errorCode: "media_quota_reached", ...mediaLimits() });
    }
    const fileName = String(b.fileName || (mediaType === "image" ? "picture" : "video"))
      .replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 120);
    const digest = hex(await crypto.subtle.digest("SHA-256", bytes));
    const res = await q(db,
      `INSERT INTO media (patient_id, target_kind, section_kind, week_id, media_type, file_name, mime_type,
        size_bytes, storage_url, storage_key, sha256, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 'd1', ?, ?)`,
      patient.id, target.targetKind, target.sectionKind, target.weekId, mediaType,
      fileName, sniffed, bytes.length, digest, now()).run();
    const mediaId = res.meta.last_row_id;
    try {
      const stmts = [];
      for (let i = 0, idx = 0; i < bytes.length; i += MEDIA_CHUNK_BYTES, idx++) {
        const chunk = bytes.slice(i, i + MEDIA_CHUNK_BYTES); // own buffer copy
        stmts.push(q(db, "INSERT INTO media_data (media_id, chunk_index, chunk) VALUES (?, ?, ?)",
          mediaId, idx, chunk.buffer));
      }
      // Batches of 40 statements; 50 MB video = ~29 chunks total.
      for (let s = 0; s < stmts.length; s += 40) await db.batch(stmts.slice(s, s + 40));
    } catch (e) {
      // Never leave a metadata row pointing at missing bytes (e.g.
      // migration 0005 not applied yet): roll the row back, fail honestly.
      try { await q(db, "DELETE FROM media WHERE id = ?", mediaId).run(); } catch { /* best effort */ }
      return fail("Media storage is not set up yet. Please contact the Admin.", 503,
        { errorCode: "media_store_not_configured" });
    }
    const storageUrl = `/api/media/${mediaId}`;
    await q(db, "UPDATE media SET storage_url = ? WHERE id = ?", storageUrl, mediaId).run();
    await logEvent(db, a.user.id, a.user.name, "media_uploaded", `${mediaType} ${bytes.length} bytes patient=${patient.id}`);
    return ok({ mediaId, storageUrl, sizeBytes: bytes.length, mimeType: sniffed, sha256: digest });
  },

  // Upload route discovery: the free D1 route and its honest limits.
  // No S3/paid store is configured or needed.
  async requestmediaupload(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can upload media.", 403);
    return ok({ method: "uploadmedia", readPath: "/api/media/<mediaId>", ...mediaLimits() });
  },

  async deletemedia(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete media.", 403);
    const m = await q(db, "SELECT * FROM media WHERE id = ?", Number(b.mediaId)).first();
    if (!m) return fail("Media not found.", 404);
    const patient = await loadPatientForDoctor(db, a.user.id, m.patient_id);
    if (!patient) return fail("Media not found.", 404);
    await db.batch([
      q(db, "DELETE FROM media_data WHERE media_id = ?", m.id),
      q(db, "DELETE FROM media WHERE id = ?", m.id),
    ]);
    return ok({ deleted: true });
  },

  async addsession(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can record sessions.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    if (!String(b.date || "").trim()) return fail("Please choose a date.");
    const res = await q(db,
      "INSERT INTO treatment_sessions (patient_id, doctor_id, date, note, created_at) VALUES (?, ?, ?, ?, ?)",
      patient.id, a.user.id, String(b.date), String(b.note || ""), now()).run();
    return ok({ sessionId: res.meta.last_row_id });
  },

  async deletesession(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete sessions.", 403);
    const s = await q(db, "SELECT * FROM treatment_sessions WHERE id = ? AND doctor_id = ?", Number(b.sessionId), a.user.id).first();
    if (!s) return fail("Session not found.", 404);
    await q(db, "DELETE FROM treatment_sessions WHERE id = ?", s.id).run();
    return ok({});
  },

  async listpatientextras(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can view these details.", 403);
    const patient = await loadPatientForDoctor(db, a.user.id, Number(b.patientId));
    if (!patient) return fail("Patient not found.", 404);
    const sess = await q(db, "SELECT * FROM treatment_sessions WHERE patient_id = ? ORDER BY date DESC", patient.id).all();
    return ok({
      sessions: sess.results || [],
    });
  },
};

// ========================================================== ADMIN ACTIONS
const adminActions = {
  async adminlistusers(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    // E5: constant 3 queries however many users exist (was ~2 per user,
    // past D1's 50-queries-per-invocation cap at ~24 users).
    const rows = await q(db, "SELECT * FROM users ORDER BY created_at DESC").all();
    const counts = await q(db, "SELECT doctor_id, COUNT(*) AS n FROM patients GROUP BY doctor_id").all();
    const logs = await q(db,
      `SELECT * FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at DESC, id DESC) AS rn
         FROM login_logs WHERE user_id IS NOT NULL
       ) WHERE rn <= 5 ORDER BY user_id, created_at DESC, id DESC`).all();
    const countByDoctor = new Map((counts.results || []).map((c) => [c.doctor_id, c.n]));
    const logsByUser = new Map();
    for (const l of logs.results || []) {
      const { rn, ...log } = l;
      if (!logsByUser.has(log.user_id)) logsByUser.set(log.user_id, []);
      logsByUser.get(log.user_id).push(log);
    }
    const users = (rows.results || []).map((u) => ({
      ...publicUser(u),
      patientCount: countByDoctor.get(u.id) || 0,
      recentActivity: logsByUser.get(u.id) || [],
    }));
    return ok({ users });
  },

  async adminlistpatients(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    // Read-only list: patient basics + doctor name. Record CONTENT is never
    // returned here — only via admindoctorrecords on a doctor's detail view.
    const rows = await q(db,
      `SELECT p.*, u.name AS doctor_name FROM patients p
        JOIN users u ON u.id = p.doctor_id ORDER BY p.created_at DESC`).all();
    return ok({ patients: rows.results || [] });
  },

  async admindoctorrecords(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const doctorId = Number(b.doctorId);
    const doctor = await getUserById(db, doctorId);
    if (!doctor || doctor.role !== "doctor") return fail("Doctor not found.", 404);
    const patients = await q(db, "SELECT * FROM patients WHERE doctor_id = ? ORDER BY created_at DESC", doctorId).all();
    // E5: 3 JOIN queries for ALL patients' sections/weeks/media (was 3
    // queries per patient; 16 patients already broke the D1 cap).
    const sections = await q(db,
      `SELECT s.patient_id, s.kind, s.text FROM record_sections s
        JOIN patients p ON p.id = s.patient_id WHERE p.doctor_id = ? ORDER BY s.kind`, doctorId).all();
    const weeks = await q(db,
      `SELECT w.* FROM treatment_weeks w
        JOIN patients p ON p.id = w.patient_id WHERE p.doctor_id = ? ORDER BY w.week_number`, doctorId).all();
    const media = await q(db,
      `SELECT m.* FROM media m
        JOIN patients p ON p.id = m.patient_id WHERE p.doctor_id = ? ORDER BY m.created_at`, doctorId).all();
    const byPatient = (rows) => {
      const map = new Map();
      for (const row of rows || []) {
        if (!map.has(row.patient_id)) map.set(row.patient_id, []);
        map.get(row.patient_id).push(row);
      }
      return map;
    };
    const sectionsBy = byPatient(sections.results);
    const weeksBy = byPatient(weeks.results);
    const mediaBy = byPatient(media.results);
    const records = (patients.results || []).map((p) => assemblePatientRecord(
      p, sectionsBy.get(p.id) || [], weeksBy.get(p.id) || [], mediaBy.get(p.id) || [], false));
    // L2: an admin opening a doctor's full patient records is logged.
    await logEvent(db, a.user.id, a.user.name, "admin_viewed_doctor_records", `${doctor.name} (${(patients.results || []).length} patients)`);
    return ok({ doctor: publicUser(doctor), records });
  },

  async adminloginlogs(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const search = String(b.search || "").trim();
    const filter = String(b.filter || "").trim();
    const limit = Math.min(Math.max(Number(b.limit) || 200, 1), 500);
    let rows;
    if (search) {
      rows = await q(db,
        "SELECT * FROM login_logs WHERE actor_name LIKE ? OR event LIKE ? OR detail LIKE ? ORDER BY created_at DESC LIMIT ?",
        `%${search}%`, `%${search}%`, `%${search}%`, limit).all();
    } else if (filter) {
      rows = await q(db, "SELECT * FROM login_logs WHERE event = ? ORDER BY created_at DESC LIMIT ?",
        filter, limit).all();
    } else {
      rows = await q(db, "SELECT * FROM login_logs ORDER BY created_at DESC LIMIT ?", limit).all();
    }
    return ok({ logs: rows.results || [] });
  },

  async adminsetuserstatus(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    if (!["approve", "reject", "block", "unblock"].includes(b.action)) return fail("Unknown action.");
    const target = await getUserById(db, Number(b.userId));
    if (!target) return fail("Account not found.", 404);
    if (target.id === a.user.id) return fail("You cannot change your own account status.");
    // E4: sane transitions only. Unblock must never approve a pending
    // doctor (that bypassed the approval-duration rule), approve/reject
    // only decide a pending account, block only stops an active one.
    const guards = {
      approve: ["pending", "Only a pending account can be approved."],
      reject: ["pending", "Only a pending account can be rejected."],
      block: ["active", "Only an active account can be blocked."],
      unblock: ["blocked", "Only a blocked account can be unblocked."],
    };
    const [fromStatus, guardError] = guards[b.action];
    if (target.status !== fromStatus) return fail(guardError);
    const map = { approve: "active", reject: "rejected", block: "blocked", unblock: "active" };
    const status = map[b.action];
    // Approve: duration starts at approval (never before).
    const endsAt = b.action === "approve" ? durationEndsAt(target.duration_key) : target.duration_ends_at;
    await q(db, "UPDATE users SET status = ?, duration_ends_at = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?",
      status, endsAt, now(), target.id).run();
    await logEvent(db, a.user.id, a.user.name, `admin_${b.action}`, `${target.name} (${target.phone})`);
    return ok({ status });
  },

  async adminsetduration(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    if (!["lifetime", "7days", "1month", "6months"].includes(b.durationKey)) return fail("Unknown duration.");
    const target = await getUserById(db, Number(b.userId));
    if (!target) return fail("Account not found.", 404);
    // L3: same self-check as adminsetuserstatus — the Admin cannot change
    // their own account duration.
    if (target.id === a.user.id) return fail("You cannot change your own account duration.");
    // Duration counts from today when the Admin sets it.
    const endsAt = durationEndsAt(b.durationKey);
    await q(db, "UPDATE users SET duration_key = ?, duration_ends_at = ?, updated_at = ? WHERE id = ?",
      b.durationKey, endsAt, now(), target.id).run();
    await logEvent(db, a.user.id, a.user.name, "admin_set_duration", `${target.name}: ${b.durationKey}`);
    return ok({ durationKey: b.durationKey, durationEndsAt: endsAt });
  },

  // M4 step 1: issue a fresh wipe code to the Admin's email. The code is
  // single-use, 2-minute, and never returned in the response (C1).
  async requestwipecode(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const issued = await issueOtp(env, db, a.user.phone, "wipe_data", a.user.email || null);
    await logEvent(db, a.user.id, a.user.name, "wipe_code_issued", issued.emailed ? "emailed" : "no_email");
    return ok({
      emailed: issued.emailed,
      note: issued.note || "Your code could not be sent by email. Please contact the Admin.",
    });
  },

  async wipealldata(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    if (String(b.confirm || "") !== "WIPE") return fail("Type WIPE to confirm deleting everything.");
    // M4 step 2: a fresh OTP, issued moments ago, is required IN ADDITION
    // to typing WIPE — a stolen/old admin session alone cannot wipe data.
    const verified = await verifyOtp(db, a.user.phone, "wipe_data", String(b.code || ""));
    if (!verified.ok) return fail(verified.error, 400, verified.locked ? { locked: true } : {});
    await db.batch([
      q(db, "DELETE FROM backup_chunks"), q(db, "DELETE FROM backups"),
      q(db, "DELETE FROM login_logs"), q(db, "DELETE FROM sessions"),
      q(db, "DELETE FROM otps"), q(db, "DELETE FROM signup_requests"), q(db, "DELETE FROM trusted_devices"),
      q(db, "DELETE FROM queries"),
      q(db, "DELETE FROM media_data"),
      q(db, "DELETE FROM media"), q(db, "DELETE FROM treatment_weeks"),
      q(db, "DELETE FROM record_sections"), q(db, "DELETE FROM treatment_sessions"),
      q(db, "DELETE FROM patients"), q(db, "DELETE FROM users"),
    ]);
    // The wipe deletes login_logs too, so this line is best-effort only.
    try { await logEvent(db, a.user.id, a.user.name, "wipe_all_data", "all data wiped after WIPE + OTP"); } catch { /* logs were wiped */ }
    return ok({ wiped: true });
  },
};

// ========================================================= BACKUP ACTIONS
async function buildSnapshot(db, doctorId) {
  // E5: 5 constant queries however many patients (was 1 + 4 per patient;
  // 15 patients = 73 queries, past D1's 50 cap). Snapshot shape and row
  // fields are unchanged, so old backups still restore and new backups
  // restore with the same code.
  const patients = await q(db, "SELECT * FROM patients WHERE doctor_id = ? ORDER BY id", doctorId).all();
  const sections = await q(db,
    `SELECT s.* FROM record_sections s
      JOIN patients p ON p.id = s.patient_id WHERE p.doctor_id = ? ORDER BY s.patient_id, s.id`, doctorId).all();
  const weeks = await q(db,
    `SELECT w.* FROM treatment_weeks w
      JOIN patients p ON p.id = w.patient_id WHERE p.doctor_id = ? ORDER BY w.patient_id, w.id`, doctorId).all();
  const media = await q(db,
    `SELECT m.* FROM media m
      JOIN patients p ON p.id = m.patient_id WHERE p.doctor_id = ? ORDER BY m.patient_id, m.id`, doctorId).all();
  const sessions = await q(db,
    `SELECT se.* FROM treatment_sessions se
      JOIN patients p ON p.id = se.patient_id WHERE p.doctor_id = ? ORDER BY se.patient_id, se.id`, doctorId).all();
  return {
    version: 1,
    app: "Rehab Easy",
    doctorId,
    exportedAt: new Date().toISOString(),
    patients: patients.results || [],
    sections: sections.results || [],
    weeks: weeks.results || [],
    media: media.results || [],
    sessions: sessions.results || [],
  };
}
async function storeBackup(db, doctorId, kind) {
  const snapshot = await buildSnapshot(db, doctorId);
  const text = JSON.stringify(snapshot);
  const hash = await sha256(text);
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK_CHARS) chunks.push(text.slice(i, i + CHUNK_CHARS));
  const res = await q(db,
    "INSERT INTO backups (doctor_id, kind, created_at, snapshot_sha256, chunk_count, byte_size) VALUES (?, ?, ?, ?, ?, ?)",
    doctorId, kind, now(), hash, chunks.length, text.length).run();
  const backupId = res.meta.last_row_id;
  const stmts = chunks.map((c, i) =>
    q(db, "INSERT INTO backup_chunks (backup_id, chunk_index, chunk_text) VALUES (?, ?, ?)", backupId, i, c));
  // D1 allows max 50 statements per batch call; chunk in groups of 40.
  for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
  await q(db, "UPDATE users SET last_backup_at = ? WHERE id = ?", now(), doctorId).run();
  // Keep only the last 10 backups per doctor. ORDER BY id DESC breaks
  // same-millisecond created_at ties deterministically (newest id wins).
  // E5: two constant DELETEs, not two queries per pruned backup.
  const pruneIds = "SELECT id FROM backups WHERE doctor_id = ? ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?";
  await db.batch([
    q(db, `DELETE FROM backup_chunks WHERE backup_id IN (${pruneIds})`, doctorId, MAX_BACKUPS),
    q(db, `DELETE FROM backups WHERE id IN (${pruneIds})`, doctorId, MAX_BACKUPS),
  ]);
  return { backupId, sha256: hash, chunkCount: chunks.length, byteSize: text.length };
}

// Structural validation of a parsed snapshot BEFORE any delete runs.
// Returns null when the snapshot is safe to restore, "ownership" when it
// belongs to another doctor, or "damaged" for any structural problem
// (missing arrays, patient rows for another doctor, child rows pointing
// at patients not in the snapshot, duplicate section/week keys that would
// violate the UNIQUE constraints mid-restore).
function validateSnapshot(snapshot, doctorId) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return "damaged";
  if (snapshot.app !== "Rehab Easy" || snapshot.doctorId !== doctorId) return "ownership";
  for (const k of ["patients", "sections", "weeks", "media", "sessions"]) {
    if (!Array.isArray(snapshot[k])) return "damaged";
  }
  const patientIds = new Set();
  for (const p of snapshot.patients) {
    if (p == null || p.id == null || p.doctor_id !== doctorId) return "damaged";
    patientIds.add(p.id);
  }
  const sectionKeys = new Set();
  for (const s of snapshot.sections) {
    if (s == null || s.id == null || !patientIds.has(s.patient_id) || !s.kind) return "damaged";
    const key = `${s.patient_id}:${s.kind}`;
    if (sectionKeys.has(key)) return "damaged";
    sectionKeys.add(key);
  }
  const weekKeys = new Set();
  for (const w of snapshot.weeks) {
    if (w == null || w.id == null || !patientIds.has(w.patient_id) || w.week_number == null) return "damaged";
    const key = `${w.patient_id}:${w.week_number}`;
    if (weekKeys.has(key)) return "damaged";
    weekKeys.add(key);
  }
  for (const m of snapshot.media) {
    if (m == null || m.id == null || !patientIds.has(m.patient_id)) return "damaged";
  }
  for (const se of snapshot.sessions) {
    if (se == null || se.id == null || !patientIds.has(se.patient_id)) return "damaged";
  }
  return null;
}


// ============================================================ QUERIES
// Queries form (Name, Phone Number, Reason of Contact, Subject, Message):
// saved to D1 for the Admin Panel inbox AND emailed via Formspree by the
// client (form "Rehab Easy Queries"). Honeypot + per-IP rate limit stop
// spam filling the inbox / Formspree free quota.
const queriesActions = {
  async submitquery(env, db, req, b) {
    // E3: the Queries form lives inside profile/Settings, so only a
    // logged-in user may submit. Admin inbox + Formspree flow unchanged.
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (String(b._gotcha || "").trim()) return ok({ saved: true }); // honeypot: silently drop bots
    const ip = req.headers.get("CF-Connecting-IP") || req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
    if (!(await checkRateLimit(db, `query:ip:${ip}`, 10)))
      return fail("Too many messages sent. Please wait a while and try again.", 429);
    const name = String(b.name || "").trim().slice(0, 80);
    const phone = normalizePhone(b.phone);
    const reason = String(b.reason || "").trim().slice(0, 80);
    const subject = String(b.subject || "").trim().slice(0, 160);
    const message = String(b.message || "").trim().slice(0, 2000);
    const source = String(b.source || "flutter-app").trim().slice(0, 40);
    if (name.length < 2) return fail("Please enter your name.");
    if (phone.length < 7) return fail("Please enter your phone number.");
    if (!subject) return fail("Please enter a subject.");
    if (message.length < 5) return fail("Please write your message.");
    const res = await q(db,
      "INSERT INTO queries (name, phone, reason, subject, message, source, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)",
      name, phone, reason, subject, message, source, now()).run();
    await logEvent(db, a.user.id, name, "query_submitted", subject);
    return ok({ saved: true, queryId: res.meta.last_row_id });
  },

  async adminlistqueries(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const rows = await q(db, "SELECT * FROM queries ORDER BY created_at DESC LIMIT 500").all();
    const queries = rows.results || [];
    return ok({ queries, newCount: queries.filter((x) => !x.is_read).length });
  },

  async adminmarkqueryread(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const id = Number(b.queryId ?? b.id);
    if (!id) return fail("Query not found.", 404);
    const res = await q(db, "UPDATE queries SET is_read = 1 WHERE id = ?", id).run();
    if (!res.meta.changes) return fail("Query not found.", 404);
    return ok({ read: true });
  },

  async admindeletequery(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    const roleErr = requireRole(a.user, ["admin"]);
    if (roleErr) return roleErr;
    const id = Number(b.queryId ?? b.id);
    if (!id) return fail("Query not found.", 404);
    const res = await q(db, "DELETE FROM queries WHERE id = ?", id).run();
    if (!res.meta.changes) return fail("Query not found.", 404);
    await logEvent(db, a.user.id, a.user.name, "admin_deleted_query", `query ${id}`);
    return ok({ deleted: true });
  },
};

const backupActions = {
  async backupnow(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can back up their data.", 403);
    const r = await storeBackup(db, a.user.id, "manual");
    await logEvent(db, a.user.id, a.user.name, "backup_created", `manual #${r.backupId}`);
    return ok({ backupId: r.backupId, sha256: r.sha256, byteSize: r.byteSize });
  },

  async listbackups(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can list backups.", 403);
    const rows = await q(db, "SELECT id, kind, created_at, snapshot_sha256, chunk_count, byte_size FROM backups WHERE doctor_id = ? ORDER BY created_at DESC LIMIT 10",
      a.user.id).all();
    return ok({ backups: rows.results || [] });
  },

  async deletebackup(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can delete backups.", 403);
    const row = await q(db, "SELECT id FROM backups WHERE id = ? AND doctor_id = ?", Number(b.backupId), a.user.id).first();
    if (!row) return fail("Backup not found.", 404);
    await db.batch([
      q(db, "DELETE FROM backup_chunks WHERE backup_id = ?", row.id),
      q(db, "DELETE FROM backups WHERE id = ?", row.id),
    ]);
    return ok({});
  },

  async restorebackup(env, db, req, b) {
    const a = await requireAuth(db, req, b);
    if (a.error) return a.error;
    if (a.user.role !== "doctor") return fail("Only doctors can restore backups.", 403);
    if (String(b.confirm || "") !== "RESTORE") return fail("Type RESTORE to confirm the restore.");
    const backup = await q(db, "SELECT * FROM backups WHERE id = ? AND doctor_id = ?", Number(b.backupId), a.user.id).first();
    if (!backup) return fail("Backup not found.", 404);
    const chunks = await q(db, "SELECT chunk_text FROM backup_chunks WHERE backup_id = ? ORDER BY chunk_index", backup.id).all();
    if ((chunks.results || []).length !== backup.chunk_count) return fail("This backup is incomplete and cannot be restored.");
    const text = (chunks.results || []).map((c) => c.chunk_text).join("");
    if ((await sha256(text)) !== backup.snapshot_sha256) return fail("This backup failed its integrity check and was not restored.");
    let snapshot;
    try { snapshot = JSON.parse(text); } catch { return fail("This backup is damaged and cannot be restored."); }
    // EVERYTHING is validated before any delete runs: chunk count, SHA-256
    // and JSON parse above, then structure + ownership here.
    const problem = validateSnapshot(snapshot, a.user.id);
    if (problem === "ownership") return fail("This backup does not belong to your account.");
    if (problem) return fail("This backup is damaged and cannot be restored.");
    // Safety net: snapshot the doctor's CURRENT data first, so a failed
    // restore can be undone by restoring the safety backup. If this
    // fails, abort before any delete runs. Stored with kind "manual"
    // (the schema only allows 'manual'/'auto'); the backup_restored log
    // line records its id as the safety backup. It counts toward the
    // last-10 backups and may prune the oldest one.
    let safety;
    try { safety = await storeBackup(db, a.user.id, "manual"); } catch {
      return fail("The restore could not be started. Your data was not changed.");
    }
    // Replace the doctor's current data. One batch (<= 50 statements) is
    // atomic in D1; larger restores span several batches and are NOT
    // fully atomic — residual risk is documented in DESIGN.md §3, and the
    // pre-restore safety backup above is the recovery path.
    const stmts = [
      // Backup snapshots carry media metadata only, never file bytes, so
      // restored media rows have no stored file (GET returns an honest
      // 404). Old chunks are removed here so nothing is orphaned.
      q(db, "DELETE FROM media_data WHERE media_id IN (SELECT id FROM media WHERE patient_id IN (SELECT id FROM patients WHERE doctor_id = ?))", a.user.id),
      q(db, "DELETE FROM media WHERE patient_id IN (SELECT id FROM patients WHERE doctor_id = ?)", a.user.id),
      q(db, "DELETE FROM treatment_weeks WHERE patient_id IN (SELECT id FROM patients WHERE doctor_id = ?)", a.user.id),
      q(db, "DELETE FROM record_sections WHERE patient_id IN (SELECT id FROM patients WHERE doctor_id = ?)", a.user.id),
      q(db, "DELETE FROM treatment_sessions WHERE doctor_id = ?", a.user.id),
      q(db, "DELETE FROM patients WHERE doctor_id = ?", a.user.id),
    ];
    for (const p of snapshot.patients || []) {
      stmts.push(q(db,
        "INSERT INTO patients (id, doctor_id, name, phone, age, gender, condition, diagnosis, photo_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        p.id, p.doctor_id, p.name, p.phone, p.age, p.gender, p.condition, p.diagnosis, p.photo_url, p.created_at, p.updated_at));
    }
    for (const s of snapshot.sections || []) {
      stmts.push(q(db, "INSERT INTO record_sections (id, patient_id, kind, text, updated_at) VALUES (?, ?, ?, ?, ?)",
        s.id, s.patient_id, s.kind, s.text, s.updated_at));
    }
    for (const w of snapshot.weeks || []) {
      stmts.push(q(db, "INSERT INTO treatment_weeks (id, patient_id, week_number, start_date, exercises, outcomes, goals, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        w.id, w.patient_id, w.week_number, w.start_date, w.exercises, w.outcomes, w.goals, w.created_at, w.updated_at));
    }
    for (const m of snapshot.media || []) {
      stmts.push(q(db,
        "INSERT INTO media (id, patient_id, target_kind, section_kind, week_id, media_type, file_name, mime_type, size_bytes, storage_url, storage_key, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        m.id, m.patient_id, m.target_kind, m.section_kind, m.week_id, m.media_type, m.file_name, m.mime_type,
        m.size_bytes, m.storage_url, m.storage_key, m.sha256, m.created_at));
    }
    for (const se of snapshot.sessions || []) {
      stmts.push(q(db, "INSERT INTO treatment_sessions (id, patient_id, doctor_id, date, note, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        se.id, se.patient_id, se.doctor_id, se.date, se.note, se.created_at));
    }
    if (stmts.length <= 50) await db.batch(stmts);
    else for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
    await logEvent(db, a.user.id, a.user.name, "backup_restored", `backup #${backup.id} (safety #${safety.backupId})`);
    return ok({ restoredBackupId: backup.id, safetyBackupId: safety.backupId });
  },

  // Scheduled maintenance — called by the Worker Cron Trigger, not by users.
  async runautobackups(env, db) {
    // L4: prune login_logs older than ~90 days on every daily cron run.
    try { await q(db, "DELETE FROM login_logs WHERE created_at < ?", now() - LOG_RETENTION_MS).run(); } catch { /* pruning must never break backups */ }
    const doctors = await q(db, "SELECT * FROM users WHERE role = 'doctor' AND status = 'active'").all();
    let made = 0;
    for (const d of doctors.results || []) {
      const last = d.last_backup_at || 0;
      // Honor the doctor's chosen frequency: daily >= 24h, weekly >= 7d,
      // monthly >= 30d since the last backup (manual or auto — both set
      // last_backup_at). Unknown/empty values fall back to daily. The old
      // code checked `dueDaily` with no frequency test, so weekly/monthly
      // doctors were auto-backed-up every day.
      const freq = d.backup_frequency || "daily";
      const intervalMs = freq === "weekly" ? 7 * 24 * 60 * 60 * 1000
        : freq === "monthly" ? 30 * 24 * 60 * 60 * 1000
        : 24 * 60 * 60 * 1000;
      if (now() - last >= intervalMs) {
        try { await storeBackup(db, d.id, "auto"); made++; } catch (e) {
          await logEvent(db, d.id, d.name, "auto_backup_failed", String(e?.message || e));
        }
      }
    }
    return ok({ backupsMade: made });
  },
};


// ------------------------------------------------------------ media read
// GET /api/media/<id> — authenticated byte read for D1-stored media.
// Doctor: own patients only. Patient: own record only, and week media
// only while that week is current or upcoming (past weeks stay hidden,
// same rule as the patient record view). Admin gets no byte access.
// Supports a single Range request so short videos can seek.
async function serveMedia(env, db, request, mediaId) {
  const user = await authUser(db, request, {});
  if (!user) return fail("Your session has ended. Please log in again.", 401);
  const m = await q(db, "SELECT * FROM media WHERE id = ?", mediaId).first();
  if (!m || m.storage_key !== "d1") return fail("Media not found.", 404);
  if (user.role === "doctor") {
    const patient = await loadPatientForDoctor(db, user.id, m.patient_id);
    if (!patient) return fail("Media not found.", 404);
  } else if (user.role === "patient") {
    if (user.patient_id !== m.patient_id) return fail("Media not found.", 404);
    if (m.target_kind === "week") {
      const week = await q(db, "SELECT * FROM treatment_weeks WHERE id = ?", m.week_id).first();
      const status = week ? weekStatus(week) : "completed";
      if (status !== "current" && status !== "upcoming") return fail("Media not found.", 404);
    }
  } else {
    return fail("Media not found.", 404);
  }
  const rows = await q(db, "SELECT chunk FROM media_data WHERE media_id = ? ORDER BY chunk_index", m.id).all();
  const chunks = (rows.results || []).map((r) =>
    r.chunk instanceof Uint8Array ? r.chunk : new Uint8Array(r.chunk));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (!total) return fail("This file is not available. Please ask your doctor to upload it again.", 404);
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  const safeName = String(m.file_name || "media").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "media";
  const headers = {
    "Content-Type": m.mime_type || "application/octet-stream",
    "Content-Disposition": `inline; filename="${safeName}"`,
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    ...SECURITY_HEADERS,
  };
  const range = request.headers.get("Range") || "";
  const rm = range.match(/^bytes=(\d*)-(\d*)$/);
  if (rm && (rm[1] || rm[2])) {
    let start = rm[1] ? Number(rm[1]) : Math.max(total - Number(rm[2]), 0);
    let end = rm[1] && rm[2] ? Math.min(Number(rm[2]), total - 1) : total - 1;
    if (start > end || start >= total) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    }
    const slice = bytes.slice(start, end + 1);
    return new Response(slice, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(slice.length) },
    });
  }
  return new Response(bytes, { status: 200, headers: { ...headers, "Content-Length": String(total) } });
}

// ------------------------------------------------------------------- router
const ACTIONS = { ...authActions, ...patientActions, ...adminActions, ...queriesActions, ...backupActions };

function corsHeaders(env, req) {
  // H4: CORS is locked to the single live origin. No "*" and no reflecting
  // the request Origin back — a browser only accepts the exact live origin.
  const allowed = env.PUBLIC_ORIGIN || LIVE_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const headers = corsHeaders(env, request);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    try {
      if (url.pathname === "/" && request.method === "GET") {
        return json({ app: "Rehab Easy", backend: "Cloudflare Workers + D1", emailOtpEnabled: !!env.BREVO_API_KEY }, 200, headers);
      }
      if (url.pathname === "/api/health" && request.method === "GET") {
        let mediaUploadEnabled = false;
        try {
          if (env.DB) { await q(env.DB, "SELECT media_id FROM media_data LIMIT 1").first(); mediaUploadEnabled = true; }
        } catch { mediaUploadEnabled = false; } // migration 0005 not applied yet
        return json({ ok: true, emailOtpEnabled: !!env.BREVO_API_KEY, mediaUploadEnabled, time: new Date().toISOString() }, 200, headers);
      }
      const mediaMatch = url.pathname.match(/^\/api\/media\/(\d+)$/);
      if (mediaMatch && request.method === "GET") {
        if (!env.DB) return fail("Database is not connected. Check the D1 binding.", 500);
        const out = await serveMedia(env, env.DB, request, Number(mediaMatch[1]));
        for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
        return out;
      }
      const m = url.pathname.match(/^\/api\/([a-z0-9]+)$/);
      if (!m || request.method !== "POST") return fail("Not found.", 404);
      const action = m[1];
      const handler = ACTIONS[action];
      if (!handler) return fail(`Unknown action: ${action}.`, 404);
      let body = {};
      try { body = await request.json(); } catch { body = {}; }
      // H2: per-IP cap on every OTP-issuing action (20/hour). The per-phone
      // cap (5/hour) is enforced inside issueOtp(). Either returns 429.
      const OTP_ACTIONS = new Set(["requestsignupcode", "loginstart", "requestpasswordresetcode", "requestchangepincode", "requestdeletepatientcode", "requestwipecode"]);
      if (OTP_ACTIONS.has(action)) {
        const ip = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() || "unknown";
        const db0 = env.DB;
        if (db0 && !(await checkRateLimit(db0, `otp:ip:${ip}`, OTP_RATE_PER_IP))) {
          return fail("Too many codes sent. Please wait a while and try again.", 429);
        }
      }
      const db = env.DB;
      if (!db) return fail("Database is not connected. Check the D1 binding.", 500);
      // runautobackups is scheduler-only; it is never a user API call.
      if (action === "runautobackups") return fail("This action runs on a schedule only.", 403);
      const result = await handler(env, db, request, body);
      const out = result instanceof Response ? result : json(result);
      for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
      return out;
    } catch (e) {
      // Rate-limit errors (thrown by issueOtp) keep their 429 status.
      if (e && e.status === 429) return fail(e.message || "Too many requests. Please wait a while and try again.", 429);
      return fail("Something went wrong. Please try again, or contact the Admin.", 500);
    }
  },

  // Cron Trigger: daily auto-backup, 03:19 PKT (22:19 UTC).
  async scheduled(event, env, ctx) {
    ctx.waitUntil((async () => {
      try { await backupActions.runautobackups(env, env.DB); } catch { /* logged per-doctor */ }
    })());
  },
};
