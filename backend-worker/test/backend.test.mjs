// Local backend flow test: real Worker code + in-memory SQLite (D1 shape).
// No live deploy, no real data, no secrets. Test Only OTP was removed from
// production 24 Dec 2026 and must never come back: instead this harness
// stubs the Brevo email API (global fetch) and captures the code from the
// email the Worker tries to send — exactly where a real user reads it.
// Every OTP response is also checked to carry NO testCode field.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';

const sqlite = new DatabaseSync(':memory:');
for (const f of ['0001_init.sql', '0002_rate_limits.sql', '0003_trusted_google.sql', '0004_queries.sql', '0005_media_data.sql']) {
  sqlite.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
}
function stmt(sql, params = []) {
  params = params.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v));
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
const db = {
  prepare: (sql) => stmt(sql),
  batch: async (stmts) => { for (const s of stmts) await s.run(); },
};
// Fake Brevo: capture the OTP from the outgoing email body. The key is a
// local dummy so sendOtpEmail takes the real email path; no network call
// ever leaves this process for api.brevo.com.
const sentEmails = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  if (String(url).includes('api.brevo.com')) {
    const body = JSON.parse(opts.body);
    sentEmails.push({ to: body.to?.[0]?.email, text: body.textContent });
    return new Response(JSON.stringify({ messageId: 'local-test' }), { status: 201 });
  }
  return realFetch(url, opts);
};
function lastEmailedCode() {
  const last = sentEmails[sentEmails.length - 1];
  const m = last?.text.match(/code is (\d{6})/);
  return m ? m[1] : null;
}
const env = { DB: db, BREVO_API_KEY: 'local-test-dummy-key' };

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

// Bootstrap: D1 was wiped, so no Admin yet.
let r = await call('getbootstrap');
check('bootstrap adminExists=false', r.ok && r.adminExists === false, JSON.stringify(r));
check('bootstrap googleClientId present', !!r.googleClientId);

// Admin signup (Boss creates Admin in mobile)
r = await call('requestsignupcode', { role: 'admin', name: 'Sameer Awan', phone: '03394126983', email: 'rehabeasyapp@gmail.com' });
check('admin signup code emailed, never in response', r.ok && r.emailed === true && !('testCode' in r) && !!lastEmailedCode(), JSON.stringify(r));
const adminCode = lastEmailedCode();
r = await call('completesignup', { phone: '03394126983', code: '000000', pin: '1234' });
check('wrong OTP rejected specific', !r.ok && r.error.includes('Please enter the correct code.'), JSON.stringify(r));
r = await call('completesignup', { phone: '03394126983', code: adminCode, pin: '1234' });
check('admin signup complete active', r.ok && r.status === 'active', JSON.stringify(r));
r = await call('getbootstrap');
check('bootstrap adminExists=true', r.adminExists === true);

// Login errors specific
r = await call('loginstart', { phone: '03000000000', pin: '1234' });
check('wrong phone specific', !r.ok && r.error === 'No phone number match.', JSON.stringify(r));
r = await call('loginstart', { phone: '03394126983', pin: '9999' });
check('wrong PIN specific', !r.ok && r.error.startsWith('Please enter the correct PIN.'), JSON.stringify(r));

// Admin login + OTP
r = await call('loginstart', { phone: '03394126983', pin: '1234' });
check('admin login code emailed, never in response', r.ok && r.emailed === true && !('testCode' in r), JSON.stringify(r));
r = await call('loginverify', { phone: '03394126983', code: lastEmailedCode() });
check('admin login token+deviceToken+role', r.ok && !!r.token && !!r.deviceToken && r.user.role === 'admin', JSON.stringify(r));
const adminToken = r.token, deviceToken = r.deviceToken;
check('pin hash never returned', !!r.user && !('pin_hash' in r.user) && !('google_sub' in r.user));

r = await call('me', {}, adminToken);
check('me admin', r.ok && r.user.role === 'admin');
r = await call('adminlistusers', {}, adminToken);
check('admin portal list users', r.ok && r.users.length === 1);

// Trusted device: Welcome name + PIN only
r = await call('trustedwho', { deviceToken });
check('trustedwho name', r.ok && r.name === 'Sameer Awan' && r.role === 'admin', JSON.stringify(r));
r = await call('trustedlogin', { deviceToken, pin: '9999' });
check('trusted wrong PIN specific', !r.ok && r.error.startsWith('Please enter the correct PIN.'));
r = await call('trustedlogin', { deviceToken, pin: '1234' });
check('trusted PIN-only login', r.ok && !!r.token && r.user.role === 'admin');
check('trusted login rotates device token', r.ok && !!r.deviceToken && r.deviceToken !== deviceToken);
const rotatedDeviceToken = r.deviceToken;
r = await call('trustedwho', { deviceToken });
check('old device token dead after rotation', !r.ok);
r = await call('trustedwho', { deviceToken: rotatedDeviceToken });
check('rotated device token works', r.ok && r.name === 'Sameer Awan');
r = await call('trustedlogin', { deviceToken: 'x'.repeat(40), pin: '1234' });
check('unknown device rejected', !r.ok);
r = await call('unlockwithpin', { oldToken: adminToken, pin: '9999' });
check('unlock wrong PIN exact start', !r.ok && r.error.startsWith('Please enter the correct PIN. ') && /\d+ tries? left\.$/.test(r.error), JSON.stringify(r));

// Doctor signup pending -> blocked -> approve -> login
r = await call('requestsignupcode', { role: 'doctor', name: 'Test Doctor', phone: '03001112222', email: 'doc@example.com' });
r = await call('completesignup', { phone: '03001112222', code: lastEmailedCode(), pin: '4321' });
check('doctor pending', r.ok && r.status === 'pending', JSON.stringify(r));
r = await call('loginstart', { phone: '03001112222', pin: '4321' });
check('pending doctor blocked specific', !r.ok && r.error.includes('waiting for Admin approval'), JSON.stringify(r));
r = await call('adminlistusers', {}, adminToken);
const doctor = r.users.find(u => u.role === 'doctor');
r = await call('adminsetuserstatus', { userId: doctor.id, action: 'approve' }, adminToken);
check('admin approves doctor', r.ok && r.status === 'active');
r = await call('loginstart', { phone: '03001112222', pin: '4321' });
r = await call('loginverify', { phone: '03001112222', code: lastEmailedCode() });
check('doctor login', r.ok && r.user.role === 'doctor');
const doctorToken = r.token;

// Doctor adds patient; patient signup name+phone match
r = await call('addpatient', { name: 'Test Patient', phone: '03003334444', condition: 'Back pain' }, doctorToken);
check('doctor adds patient', r.ok && !!r.patientId, JSON.stringify(r));
const patientId = r.patientId;
r = await call('requestsignupcode', { role: 'patient', name: 'Wrong Name', phone: '03003334444', email: 'pat@example.com' });
check('patient mismatch rejected', !r.ok && r.error.includes('ask your doctor to add you first'), JSON.stringify(r));
r = await call('requestsignupcode', { role: 'patient', name: 'Test Patient', phone: '03003334444', email: 'pat@example.com' });
r = await call('completesignup', { phone: '03003334444', code: lastEmailedCode(), pin: '1111' });
check('patient signup active', r.ok && r.status === 'active', JSON.stringify(r));
r = await call('loginstart', { phone: '03003334444', pin: '1111' });
r = await call('loginverify', { phone: '03003334444', code: lastEmailedCode() });
check('patient login', r.ok && r.user.role === 'patient');
const patientToken = r.token;
r = await call('getmyrecord', {}, patientToken);
check('patient own record + doctor name only', r.ok && r.view === 'patient' && r.doctorName === 'Test Doctor', JSON.stringify(r).slice(0, 200));
r = await call('adminlistusers', {}, patientToken);
check('patient cannot open Admin portal', !r.ok);
r = await call('listpatients', {}, patientToken);
check('patient cannot list patients', !r.ok);

// Google: invalid token rejected, no auto-create
r = await call('googlelogin', { idToken: 'invalid.token.value' });
check('google invalid token rejected', !r.ok && r.error.includes('Google sign-in could not be verified'), JSON.stringify(r));

// Forgot PIN
r = await call('requestpasswordresetcode', { phone: '03001112222', email: 'wrong@example.com' });
check('forgot PIN wrong email specific', !r.ok && r.error === 'No email match.', JSON.stringify(r));
r = await call('requestpasswordresetcode', { phone: '03001112222', email: 'doc@example.com' });
check('forgot PIN code emailed, never in response', r.ok && r.emailed === true && !('testCode' in r));
r = await call('resetpinwithcode', { phone: '03001112222', code: lastEmailedCode(), pin: '5555' });
check('PIN reset', r.ok, JSON.stringify(r));
r = await call('loginstart', { phone: '03001112222', pin: '5555' });
check('login with new PIN', r.ok && r.emailed === true && !('testCode' in r));


// Queries: public submit saves to D1, Admin inbox read/delete, patient blocked
r = await call('submitquery', { name: 'Query Person', phone: '03005556666', reason: 'General Question', subject: 'Help', message: 'Please help me.', source: 'flutter-app' });
check('query submit saved', r.ok && r.saved && !!r.queryId, JSON.stringify(r));
const queryId = r.queryId;
r = await call('submitquery', { name: 'Bot', phone: '03005556666', subject: 'x', message: 'spam spam', _gotcha: 'filled' });
check('query honeypot dropped', r.ok && !r.queryId, JSON.stringify(r));
r = await call('adminlistqueries', {}, patientToken);
check('patient cannot list queries', !r.ok);
r = await call('adminlistqueries', {}, adminToken);
check('admin queries inbox', r.ok && r.queries.length === 1 && r.newCount === 1, JSON.stringify(r).slice(0,200));
r = await call('adminmarkqueryread', { queryId }, adminToken);
check('admin mark query read', r.ok && r.read);
r = await call('admindeletequery', { queryId }, adminToken);
check('admin delete query', r.ok && r.deleted);
r = await call('adminlistqueries', {}, adminToken);
check('queries inbox empty after delete', r.ok && r.queries.length === 0);

// Media: free D1 chunked storage (uploadmedia + GET /api/media/<id>)
// Doctor PIN was reset above, so log in again with the new PIN first
// (the loginstart above already emailed the code).
r = await call('loginverify', { phone: '03001112222', code: lastEmailedCode() });
check('doctor re-login after PIN reset', r.ok && r.user.role === 'doctor', JSON.stringify(r));
const doctorToken2 = r.token;

async function getMedia(id, token, headers = {}) {
  return worker.fetch(new Request(`https://local/api/media/${id}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  }), env, {});
}
const jpegBytes = (n) => { const b = Buffer.alloc(n, 0x11); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xe0; return b; };
const mp4Bytes = (n) => { const b = Buffer.alloc(n, 0x22); b.write('ftypisom', 4, 'ascii'); return b; };

r = await call('requestmediaupload', {}, doctorToken2);
check('media route limits honest', r.ok && r.method === 'uploadmedia' && r.maxImageBytes === 2*1024*1024 && r.maxVideoBytes === 5*1024*1024, JSON.stringify(r));
r = await call('getbootstrap');
check('bootstrap media limits', r.ok && r.media?.maxVideoBytes === 5*1024*1024);
{
  const h = await worker.fetch(new Request('https://local/api/health'), env, {});
  const hj = await h.json();
  check('health mediaUploadEnabled after 0005', h.status === 200 && hj.ok && hj.mediaUploadEnabled === true, JSON.stringify(hj));
}

// 1.2 MB picture -> 2 D1 chunks; doctor + patient (section) can read it
const pic = jpegBytes(1_200_000);
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'documentation', mediaType: 'image', fileName: 'xray.jpg', mimeType: 'image/jpeg', dataBase64: pic.toString('base64') }, doctorToken2);
check('doctor uploads picture to D1', r.ok && !!r.mediaId && r.storageUrl === `/api/media/${r.mediaId}` && r.sizeBytes === pic.length, JSON.stringify(r).slice(0,200));
const picId = r.mediaId;
check('picture chunked under row cap', sqlite.prepare('SELECT COUNT(*) AS n, MAX(LENGTH(chunk)) AS m FROM media_data WHERE media_id = ?').get(picId).n === 2
  && sqlite.prepare('SELECT MAX(LENGTH(chunk)) AS m FROM media_data WHERE media_id = ?').get(picId).m <= 900_000);
{
  const res = await getMedia(picId, doctorToken2);
  const buf = Buffer.from(await res.arrayBuffer());
  check('doctor reads own patient picture bytes', res.status === 200 && buf.length === pic.length && buf[0] === 0xff && res.headers.get('content-type') === 'image/jpeg');
  const resP = await getMedia(picId, patientToken);
  check('patient reads own section picture', resP.status === 200 && (await resP.arrayBuffer()).byteLength === pic.length);
  const resRange = await getMedia(picId, patientToken, { Range: 'bytes=0-99' });
  check('range read for video seek', resRange.status === 206 && (await resRange.arrayBuffer()).byteLength === 100);
  const resAnon = await getMedia(picId, null);
  check('anonymous media read rejected', resAnon.status === 401);
}

// Week media: patient sees current week only, past week hidden
const today = new Date().toISOString().slice(0, 10);
r = await call('addweek', { patientId, weekNumber: 1, startDate: today, exercises: 'Walk' }, doctorToken2);
const currentWeekId = r.weekId;
r = await call('addweek', { patientId, weekNumber: 2, startDate: '2020-01-06', exercises: 'Old' }, doctorToken2);
const pastWeekId = r.weekId;
const vid = mp4Bytes(100_000);
r = await call('uploadmedia', { patientId, targetKind: 'week', weekId: currentWeekId, mediaType: 'video', fileName: 'walk.mp4', mimeType: 'video/mp4', dataBase64: vid.toString('base64') }, doctorToken2);
check('doctor uploads short video', r.ok && !!r.mediaId, JSON.stringify(r).slice(0,200));
const vidId = r.mediaId;
r = await call('uploadmedia', { patientId, targetKind: 'week', weekId: pastWeekId, mediaType: 'image', fileName: 'old.jpg', mimeType: 'image/jpeg', dataBase64: jpegBytes(5000).toString('base64') }, doctorToken2);
const pastPicId = r.mediaId;
check('patient reads current-week video', (await getMedia(vidId, patientToken)).status === 200);
check('patient cannot read past-week media', (await getMedia(pastPicId, patientToken)).status === 404);
check('doctor reads past-week media', (await getMedia(pastPicId, doctorToken2)).status === 200);

// Limits + type checks fail honestly, nothing stored
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'image', fileName: 'big.jpg', mimeType: 'image/jpeg', dataBase64: 'A'.repeat(3_000_000) }, doctorToken2);
check('oversize picture rejected specific', !r.ok && r.error.includes('under 2 MB'), JSON.stringify(r).slice(0,200));
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'video', fileName: 'long.mp4', mimeType: 'video/mp4', dataBase64: 'A'.repeat(7_200_000) }, doctorToken2);
check('oversize video rejected specific', !r.ok && r.error.includes('under 5 MB'), JSON.stringify(r).slice(0,200));
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'image', fileName: 'fake.jpg', mimeType: 'image/jpeg', dataBase64: Buffer.from('not a picture at all........').toString('base64') }, doctorToken2);
check('fake picture type rejected', !r.ok && r.error.includes('JPG, PNG or WebP'), JSON.stringify(r));
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'image', fileName: 'x.png', mimeType: 'image/png', dataBase64: jpegBytes(5000).toString('base64') }, doctorToken2);
check('mime mismatch rejected', !r.ok && r.error.includes('does not match its type'), JSON.stringify(r));
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'image', fileName: 'x.jpg', mimeType: 'image/jpeg', dataBase64: jpegBytes(5000).toString('base64') }, patientToken);
check('patient cannot upload media', !r.ok);

// Second doctor: no read, no upload, no delete on first doctor's patient
r = await call('requestsignupcode', { role: 'doctor', name: 'Other Doctor', phone: '03007778888', email: 'other@example.com' });
r = await call('completesignup', { phone: '03007778888', code: lastEmailedCode(), pin: '9999' });
r = await call('adminlistusers', {}, adminToken);
const otherDoctor = r.users.find(u => u.email === 'other@example.com');
r = await call('adminsetuserstatus', { userId: otherDoctor.id, action: 'approve' }, adminToken);
r = await call('loginstart', { phone: '03007778888', pin: '9999' });
r = await call('loginverify', { phone: '03007778888', code: lastEmailedCode() });
const otherToken = r.token;
check('other doctor cannot read media', (await getMedia(picId, otherToken)).status === 404);
r = await call('uploadmedia', { patientId, targetKind: 'section', sectionKind: 'history', mediaType: 'image', fileName: 'x.jpg', mimeType: 'image/jpeg', dataBase64: jpegBytes(5000).toString('base64') }, otherToken);
check('other doctor cannot upload to patient', !r.ok && r.error === 'Patient not found.', JSON.stringify(r));
r = await call('deletemedia', { mediaId: picId }, otherToken);
check('other doctor cannot delete media', !r.ok);

// Owner delete removes row + chunks; read after delete is 404
r = await call('deletemedia', { mediaId: picId }, doctorToken2);
check('owner deletes media', r.ok && r.deleted === true, JSON.stringify(r));
check('deleted media read 404', (await getMedia(picId, doctorToken2)).status === 404);
check('deleted media chunks gone', sqlite.prepare('SELECT COUNT(*) AS n FROM media_data WHERE media_id = ?').get(picId).n === 0);


console.log(`\nTOTAL pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
