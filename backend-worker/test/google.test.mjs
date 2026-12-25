// Google sign-in backend test: real Worker code + in-memory SQLite.
// A local RSA keypair stands in for Google: we sign ID tokens with it
// and stub the JWKS fetch, so signature/audience/issuer/expiry checks
// in verifyGoogleIdToken run for real. No live data, no secrets.
// Run: node test/google.test.mjs
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { generateKeyPairSync, createSign } from 'node:crypto';
import worker from '../src/index.js';

const sqlite = new DatabaseSync(':memory:');
for (const f of ['0001_init.sql', '0002_rate_limits.sql', '0003_trusted_google.sql', '0004_queries.sql', '0005_media_data.sql']) {
  sqlite.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
}
function stmt(sql, params = []) {
  return {
    bind: (...p) => stmt(sql, p),
    first: async () => sqlite.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: sqlite.prepare(sql).all(...params) }),
    run: async () => {
      const r = sqlite.prepare(sql).run(...params);
      return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
    },
  };
}
const db = { prepare: (sql) => stmt(sql), batch: async (ss) => { for (const s of ss) await s.run(); } };
const env = { DB: db };

// --- fake Google signing key + JWKS stub -------------------------------
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = publicKey.export({ format: 'jwk' });
jwk.kid = 'test-kid-1'; jwk.alg = 'RS256'; jwk.use = 'sig';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('googleapis.com/oauth2/v3/certs')) {
    return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'Content-Type': 'application/json' } });
  }
  return realFetch(url, opts);
};
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const WEB_CLIENT_ID = '112012823537-5oh3li25cgr9unjar701dgvssk71p1b2.apps.googleusercontent.com';
function idToken(over = {}) {
  const nowS = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', kid: 'test-kid-1', typ: 'JWT' };
  const payload = {
    iss: 'https://accounts.google.com', aud: WEB_CLIENT_ID,
    sub: 'google-sub-boss', email: 'rehabeasyapp@gmail.com',
    email_verified: true, name: 'Rehab Easy',
    iat: nowS - 60, exp: nowS + 3600, ...over,
  };
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const sig = createSign('RSA-SHA256').update(data).sign(privateKey);
  return `${data}.${b64url(sig)}`;
}

// --- seed existing accounts (Admin linked, Doctor pending linked) -----
const t = Date.now();
sqlite.prepare(`INSERT INTO users (role,name,phone,email,pin_hash,pin_salt,status,google_sub,created_at,updated_at)
  VALUES ('admin','Sameer Awan','+923394126983','rehabeasyapp@gmail.com','x','y','active','google-sub-boss',?,?)`).run(t, t);
sqlite.prepare(`INSERT INTO users (role,name,phone,email,pin_hash,pin_salt,status,google_sub,created_at,updated_at)
  VALUES ('doctor','Pending Doc','+923000000001','doc@example.com','x','y','pending','google-sub-pending',?,?)`).run(t, t);
sqlite.prepare(`INSERT INTO users (role,name,phone,email,pin_hash,pin_salt,status,google_sub,created_at,updated_at)
  VALUES ('doctor','Unlinked Doc','+923000000002','doc2@example.com','x','y','active','',?,?)`).run(t, t);

let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${extra}`); }
}
async function call(action, body = {}, token) {
  const res = await worker.fetch(new Request(`https://local/api/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }), env, {});
  return res.json();
}

// 1. Linked existing Admin signs in with Google -> session + device token
let r = await call('googlelogin', { idToken: idToken(), deviceLabel: 'mobile' });
check('linked admin google login', r.ok && !!r.token && !!r.deviceToken && r.user.role === 'admin', JSON.stringify(r));
check('google_sub never returned', r.ok && !('google_sub' in r.user));
const adminToken = r.token;

// 2. Unlinked Google account: rejected, NO new role auto-created
const before = sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n;
r = await call('googlelogin', { idToken: idToken({ sub: 'google-sub-stranger', email: 'stranger@example.com' }) });
check('unlinked google rejected specific', !r.ok && r.error.includes('not linked yet'), JSON.stringify(r));
check('no auto-create on google login', sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n === before);

// 3. Pending doctor cannot bypass approval with Google
r = await call('googlelogin', { idToken: idToken({ sub: 'google-sub-pending', email: 'doc@example.com' }) });
check('pending doctor google blocked', !r.ok, JSON.stringify(r));

// 4. Wrong audience / expired / bad signature rejected
r = await call('googlelogin', { idToken: idToken({ aud: 'someone-elses-client.apps.googleusercontent.com' }) });
check('wrong audience rejected', !r.ok && r.error.includes('could not be verified'), JSON.stringify(r));
r = await call('googlelogin', { idToken: idToken({ exp: Math.floor(Date.now() / 1000) - 10 }) });
check('expired token rejected', !r.ok, JSON.stringify(r));
const good = idToken();
r = await call('googlelogin', { idToken: good.slice(0, -4) + 'AAAA' });
check('tampered signature rejected', !r.ok, JSON.stringify(r));
r = await call('googlelogin', { idToken: 'invalid.token.value' });
check('garbage token rejected', !r.ok, JSON.stringify(r));

// 5. Link Google from a signed-in session, then sign in with it
// (seed a session for the unlinked doctor directly)
import { createHash, randomBytes } from 'node:crypto';
const docSession = randomBytes(32).toString('hex');
const docId = sqlite.prepare("SELECT id FROM users WHERE email='doc2@example.com'").get().id;
sqlite.prepare('INSERT INTO sessions (user_id, token_hash, expires_at, created_at, last_used_at) VALUES (?,?,?,?,?)')
  .run(docId, createHash('sha256').update(docSession).digest('hex'), t + 3600e3, t, t);
r = await call('linkgoogle', { idToken: idToken({ sub: 'google-sub-doc2', email: 'doc2@example.com' }) }, docSession);
check('link google from settings session', r.ok && r.message.includes('linked'), JSON.stringify(r));
r = await call('googlelogin', { idToken: idToken({ sub: 'google-sub-doc2', email: 'doc2@example.com' }) });
check('linked doctor google login after link', r.ok && r.user.role === 'doctor', JSON.stringify(r));

// 6. One Google account cannot link to a second Rehab Easy account
r = await call('linkgoogle', { idToken: idToken() }, docSession);
check('already-linked google cannot relink', !r.ok && r.error.includes('already linked'), JSON.stringify(r));

// 7. Bootstrap exposes the public web client ID for the web button
r = await call('getbootstrap');
check('bootstrap googleClientId is web client', r.ok && r.googleClientId === WEB_CLIENT_ID, JSON.stringify(r));

console.log(`\nGoogle test: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
