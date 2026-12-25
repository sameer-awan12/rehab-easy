/* Rehab Easy — auth screens (public/auth.js)
 * Owns ONLY the auth screens: welcome, login, signup, forgotPin,
 * lock (PIN-only re-entry), pending, adminSetup + a reusable OTP box.
 * Uses the shell global RE when present:
 *   RE.api(action, body)  RE.go(screen, params)  RE.t(key)
 *   RE.toast(msg)  RE.state  RE.renderNav(role)  RE.setTheme()
 * Falls back to plain fetch() against POST /api/<action> when RE.api
 * is not available, so this file also works standalone.
 * No secrets of any kind are stored or written here. PINs live only in
 * memory for the duration of a flow; tokens live in localStorage.
 * Backend contract: DESIGN.md §5 + src/index.js (action names, fields,
 * specific error strings). OTP responses carry { emailed, note };
 * the code itself is never returned to the browser.
 */
(function () {
  'use strict';

  var WA_NUMBER = '923394126983';          // owner/Admin WhatsApp (link target only, never shown)
  var ADMIN_EMAIL = 'rehabeasyapp@gmail.com';
  // Public Web OAuth client ID (not a secret). The server verifies the
  // ID token; the client secret is never used. Authorized JavaScript
  // origin: https://rehab-easy.rehabeasyapp.workers.dev
  var GOOGLE_WEB_CLIENT_ID = '112012823537-5oh3li25cgr9unjar701dgvssk71p1b2.apps.googleusercontent.com';
  var SESSION_MS = 60 * 60 * 1000;         // 1-hour client session
  var LS_TOKEN = 're_token';
  var LS_USER = 're_user';
  var LS_EXPIRES = 're_token_expires_at';
  var LS_PHONE = 're_phone';
  var LS_LANG = 're_lang';
  var LS_SPLASH = 're_splash_done';
  var LS_DEVICE = 're_device_token'; // trusted-device token (survives logout)

  // Country list: dial code + ISO code (flag served as an image, never emoji)
  var COUNTRIES = [
    ['pk', '+92', 'Pakistan'], ['in', '+91', 'India'], ['bd', '+880', 'Bangladesh'],
    ['af', '+93', 'Afghanistan'], ['np', '+977', 'Nepal'], ['lk', '+94', 'Sri Lanka'],
    ['ae', '+971', 'UAE'], ['sa', '+966', 'Saudi Arabia'], ['qa', '+974', 'Qatar'],
    ['kw', '+965', 'Kuwait'], ['om', '+968', 'Oman'], ['bh', '+973', 'Bahrain'],
    ['us', '+1', 'United States'], ['ca', '+1', 'Canada'], ['gb', '+44', 'United Kingdom'],
    ['au', '+61', 'Australia'], ['my', '+60', 'Malaysia'], ['id', '+62', 'Indonesia'],
    ['tr', '+90', 'Turkey'], ['ir', '+98', 'Iran']
  ];

  var EN = {
    welcome: 'Welcome', appTag: 'For Doctors & Physiotherapists',
    login: 'Login', signup: 'Sign Up', chooseLanguage: 'Choose Language',
    queries: 'Queries', back: 'Back', backToLogin: 'Back to Login',
    phone: 'Phone Number', enterPhone: 'Enter your phone number',
    pin: 'PIN', enterPin: 'Enter your PIN',
    createPin: 'Create PIN', enterCreatePin: 'Enter a 4 to 8 digit PIN',
    confirmPin: 'Confirm PIN', enterConfirmPin: 'Enter your PIN again',
    forgotPin: 'Forgot Password?', name: 'Full Name', enterName: 'Enter your full name',
    email: 'Email', enterEmail: 'Enter your email',
    enterOtp: 'Enter OTP', otpSent: 'OTP sent to your email and phone number.',
    resend: 'Resend Code', editDetails: 'Edit details',
    verify: 'Verify', continueBtn: 'Continue', createAccount: 'Create Account',
    saveNewPin: 'Save New PIN', unlock: 'Unlock',
    loginOtpInstead: 'Login with OTP instead',
    patientSub: 'Ask your doctor to add you first.',
    notAdded: 'Please ask your doctor to add you first.',
    pendingTitle: 'Waiting for Approval',
    pendingText: 'Your account is waiting for Admin approval. You can log in after approval.',
    adminTitle: 'Admin Account', enterPinTitle: 'Enter your PIN',
    codeExpired: 'This code has expired. Please request a new code.',
    codeExpiresIn: 'Code expires in', networkError: 'Network error. Please check your connection and try again.',
    pinMismatch: 'PINs do not match. Please enter the same PIN twice.',
    pinInvalid: 'PIN must be 4 to 8 digits.',
    nameRequired: 'Please enter your full name.',
    phoneRequired: 'Please enter a valid phone number.',
    emailRequired: 'Please enter a valid email.',
    codeRequired: 'Please enter the 6-digit code.',
    detailsIncomplete: 'Please complete your details first.',
    accountReady: 'Your account is ready. You can log in now.',
    pinChanged: 'Your PIN was changed. Please log in with the new PIN.',
    langSaved: 'Language saved.', whatsappAdmin: 'WhatsApp Admin', emailAdmin: 'Email Admin',
    orDivider: 'or', language: 'Language',
    notRegisteredYet: 'Not registered yet?', registerNow: 'Register now',
    forgotPinBtn: 'Forgot PIN?', wantAppLike: 'Want an app like Rehab Easy?',
    contactUsLower: 'Contact us', showPin: 'Show PIN', hidePin: 'Hide PIN',
    useAnotherAccount: 'Use another account',
    errCorrectPin: 'Please enter the correct PIN.',
    googleFailed: 'Google sign-in could not open. Check your internet connection and try again.'
  };

  function RE() { return window.RE || {}; }
  function t(k, vars) {
    try {
      var r = RE();
      if (typeof r.t === 'function') { var v = r.t(k, vars); if (typeof v === 'string' && v && v !== k) return v; }
    } catch (e) { /* use English fallback */ }
    return EN[k] || k;
  }
  function $(id) { return document.getElementById(id); }
  function appEl() { return document.getElementById('app'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    try { if (typeof RE().toast === 'function') { RE().toast(msg); return; } } catch (e) {}
    window.alert(msg);
  }
  function go(screen, params) {
    try { if (typeof RE().go === 'function') { RE().go(screen, params); return; } } catch (e) {}
    // Standalone fallback: render the screen directly if registered.
    if (RE().screens && typeof RE().screens[screen] === 'function') RE().screens[screen](params || {});
  }
  function setState(patch) {
    try { var r = RE(); if (r.state && typeof r.state === 'object') Object.assign(r.state, patch); } catch (e) {}
  }
  function renderNav(role) {
    try { if (typeof RE().renderNav === 'function') RE().renderNav(role); } catch (e) {}
  }

  // ---- API -------------------------------------------------------------
  function api(action, body) {
    var r = RE();
    var p;
    if (typeof r.api === 'function') {
      try { p = Promise.resolve(r.api(action, body || {})); }
      catch (e) { p = Promise.reject(e); }
    } else {
      p = fetch('/api/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      }).then(function (res) { return res.json(); });
    }
    return p.then(function (d) {
      if (d && typeof d === 'object') return d;
      return { ok: false, error: t('networkError') };
    }).catch(function (err) {
      // RE.api THROWS on { ok:false }: the Error carries the server's
      // specific message verbatim (err.message) plus the full body in
      // err.data ({ error, errorCode?, locked? }). Preserve all of it —
      // swallowing it as a generic "network error" would hide the
      // tries-left / lock / not-added messages the screens must show.
      if (err && err.data && typeof err.data === 'object') {
        return {
          ok: false,
          error: err.data.error || err.message || t('networkError'),
          errorCode: err.data.errorCode,
          locked: err.data.locked,
          status: err.status
        };
      }
      if (err && err.message) return { ok: false, error: err.message, status: err.status };
      return { ok: false, error: t('networkError') };
    });
  }

  // ---- session (localStorage; token only, never a PIN) ------------------
  function saveSession(token, user, deviceToken) {
    try {
      localStorage.setItem(LS_TOKEN, token);
      localStorage.setItem(LS_USER, JSON.stringify(user || null));
      localStorage.setItem(LS_EXPIRES, String(Date.now() + SESSION_MS));
      if (user && user.phone) localStorage.setItem(LS_PHONE, user.phone);
      if (deviceToken) localStorage.setItem(LS_DEVICE, deviceToken);
    } catch (e) {}
    // Role as well as token+user: RE.go/RE.renderNav/RE.resolveScreen
    // read RE.state.role to pick the Home/Profile tabs. Without it the
    // role stays null after a fresh login, the nav falls back to doctor
    // tabs, and tapping Home resolves the unregistered plain "home"
    // screen -> router falls back to welcome (looks like a logout).
    setState({ token: token, user: user || null, role: (user && user.role) ? user.role : null });
    // Sync to the SHELL session store too (rehab-easy-session): the
    // shell boots from that key, so without this a reload after login
    // would drop the session (and the PIN-only lock screen with it)
    // even though re_token exists. RE.saveSession no-ops when no token
    // is set, and setState above already set it.
    try { if (typeof RE().saveSession === 'function') RE().saveSession(); } catch (e) {}
  }
  function storedToken() { try { return localStorage.getItem(LS_TOKEN) || ''; } catch (e) { return ''; } }
  function storedPhone() { try { return localStorage.getItem(LS_PHONE) || ''; } catch (e) { return ''; } }
  function storedUser() {
    try { return JSON.parse(localStorage.getItem(LS_USER) || 'null'); } catch (e) { return null; }
  }
  function storedDeviceToken() { try { return localStorage.getItem(LS_DEVICE) || ''; } catch (e) { return ''; } }
  // "Use another account": forget this trusted device completely, so
  // the next login is the full phone + PIN + OTP process again.
  function forgetDevice() {
    try {
      localStorage.removeItem(LS_DEVICE);
      localStorage.removeItem(LS_PHONE);
      localStorage.removeItem(LS_TOKEN);
      localStorage.removeItem(LS_USER);
      localStorage.removeItem(LS_EXPIRES);
    } catch (e) {}
    try { if (typeof RE().clearSession === 'function') RE().clearSession(); } catch (e) {}
  }
  function refreshSessionExpiry() {
    try { localStorage.setItem(LS_EXPIRES, String(Date.now() + SESSION_MS)); } catch (e) {}
  }
  function goHome(user) {
    var role = (user && user.role) || (storedUser() && storedUser().role) || '';
    renderNav(role);
    var screens = (RE().screens) || {};
    var cands = role === 'doctor' ? ['home', 'doctorHome']
      : role === 'patient' ? ['home', 'patientHome']
      : role === 'admin' ? ['home', 'adminHome'] : ['home'];
    for (var i = 0; i < cands.length; i++) if (screens[cands[i]]) { go(cands[i]); return; }
    go('home');
  }

  // ---- phone normalisation (mirrors server normalizePhone) ------------
  function normPhone(raw, dial) {
    var p = String(raw || '').trim().replace(/[\s\-()]/g, '');
    if (!p) return '';
    if (p.charAt(0) === '+') return p;
    if (p.indexOf('00') === 0) return '+' + p.slice(2);
    dial = dial || '+92';
    if (p.charAt(0) === '0') return dial + p.slice(1);
    if (/^\d+$/.test(p)) return dial + p;
    return '+' + p;
  }
  function phoneDigits(p) { return String(p || '').replace(/\D/g, ''); }

  // ---- field errors -----------------------------------------------------
  function setErr(id, msg) { var e = $(id); if (e) e.textContent = msg || ''; }
  function clearErrs() {
    Array.prototype.forEach.call(document.querySelectorAll('.re-err'), function (e) { e.textContent = ''; });
  }
  // Route a server error to the field it belongs to. PIN errors -> PIN field,
  // unregistered phone -> phone field, account-status errors -> phone field.
  function routeError(err, map) {
    var msg = String((err && err.error) || err || '');
    if (!msg) return;
    // Code first: "Too many wrong codes..." also mentions locking.
    if (/correct code|wrong codes?|code has expired|OTP/i.test(msg) && map.code) { setErr(map.code, msg); return; }
    // Server wrong-PIN text is "Please enter the correct PIN. N tries
    // left." (login/trusted) or "PIN incorrect..." (unlock) — both,
    // plus PIN-format errors, belong under the PIN field, never phone.
    if (/correct PIN|PIN incorrect|wrong PINs?|PIN must/i.test(msg) && map.pin) { setErr(map.pin, msg); return; }
    if (map.phone) setErr(map.phone, msg);
    else if (map.form) setErr(map.form, msg);
    // PIN-only screens (lock) have no phone/form field: account-status
    // errors (pending/blocked/locked) must still be visible there.
    else if (map.pin) setErr(map.pin, msg);
    else if (map.code) setErr(map.code, msg);
  }

  // ---- styles (injected once; no entrance animations anywhere) ---------
  var STYLE_ID = 're-auth-style';
  function ensureStyle() {
    if ($(STYLE_ID)) return;
    var css =
      /* Clinical Teal front design (final screenshot): deep curved
       * header, circular white R logo, spaced REHAB EASY, dotted mint
       * body, teal pill buttons, mint Contact banner. Fits one mobile
       * page; compact rules shrink it further on short screens. */
      '.re-auth{max-width:480px;margin:-20px -16px -24px;min-height:100dvh;display:flex;flex-direction:column;color:#1E293B;font-family:inherit;background:linear-gradient(180deg,#E8F2F1 0%,#F2FAF9 55%,#ffffff 100%)}' +
      '.re-auth *{box-sizing:border-box}' +
      '.re-front-head{background:#0F2E2B;color:#fff;padding:24px 24px 32px;border-radius:0 0 24px 72px;position:relative;overflow:hidden;flex:0 0 auto}' +
      '.re-front-head:after{content:"";position:absolute;width:190px;height:190px;border-radius:50%;background:#16423E;top:-95px;right:-55px}' +
      '.re-brand-row{display:flex;align-items:center;gap:14px;position:relative;z-index:1}' +
      '.re-logo{width:44px;height:44px;flex:0 0 44px;border-radius:50%;background:#ffffff;display:flex;align-items:center;justify-content:center;overflow:hidden;box-shadow:0 6px 16px rgba(0,0,0,.25)}' +
      '.re-logo img{width:100%;height:100%;object-fit:cover;display:block}' +
      '.re-appname{font-size:19px;font-weight:800;letter-spacing:5.5px;color:#fff;margin:0;text-align:left;white-space:nowrap}' +
      '.re-apptag{color:#A7C4C0;font-size:13px;margin:3px 0 0;text-align:left}' +
      '.re-front-body{flex:1;display:flex;flex-direction:column;padding:16px 24px 18px;background-image:radial-gradient(rgba(15,118,110,.13) 1.2px,transparent 1.3px);background-size:18px 18px}' +
      '.re-h{font-size:31px;font-weight:800;margin:0 0 6px;color:#1E293B;text-align:left;line-height:1.15}' +
      '.re-sub{color:#52706B;font-size:14px;margin:0 0 14px;text-align:left}' +
      '.re-dots{display:flex;gap:6px;margin:0 0 14px}' +
      '.re-dot{width:8px;height:8px;border-radius:999px;background:#BFE3DE}' +
      '.re-dot.on{width:26px;background:#0F766E}' +
      '.re-card{background:#fff;border:1px solid #DCEBE8;border-radius:28px;padding:24px;box-shadow:0 10px 30px rgba(15,46,43,.08)}' +
      '.re-btn{display:block;width:100%;min-height:54px;border:0;border-radius:999px;font-size:16px;font-weight:700;cursor:pointer;text-align:center;padding:12px 16px;text-decoration:none;font-family:inherit}' +
      '.re-btn-primary{background:#0F766E;color:#fff;box-shadow:0 8px 20px rgba(15,118,110,.35)}' +
      '.re-btn-primary:disabled{opacity:.6;cursor:default}' +
      '.re-btn-ghost{background:#fff;color:#0F766E;border:1.5px solid #99F6E4}' +
      '.re-btn-link{background:none;border:0;color:#0F766E;font-size:14px;font-weight:700;cursor:pointer;padding:8px 4px;font-family:inherit;min-height:36px}' +
      '.re-field{margin-bottom:8px}' +
      '.re-label{display:block;font-size:14px;font-weight:700;color:#1E293B;margin-bottom:6px;text-align:left}' +
      '.re-input{width:100%;min-height:52px;border:1.5px solid #C9DDD9;border-radius:16px;padding:12px 14px;font-size:16px;background:#fff;color:#1E293B;outline:none;font-family:inherit}' +
      '.re-input:focus{border-color:#0F766E;box-shadow:0 0 0 3px rgba(15,118,110,.18)}' +
      '.re-input::placeholder{color:#7A948F}' +
      '.re-err{color:#dc2626;font-size:13px;min-height:16px;margin-top:4px;text-align:left}' +
      '.re-phone-row{display:flex;gap:8px;align-items:stretch}' +
      '.re-flagbox{flex:0 0 auto;display:flex;align-items:center;gap:6px;min-height:52px;border:1.5px solid #C9DDD9;border-radius:16px;background:#fff;padding:0 8px 0 12px}' +
      '.re-flagbox img{width:26px;height:19px;object-fit:cover;border-radius:3px;display:block}' +
      '.re-cc{border:0;background:transparent;color:#1E293B;font-size:15px;font-weight:700;padding:0;outline:none;font-family:inherit;max-width:74px}' +
      '.re-phone-row .re-input{flex:1;min-width:0}' +
      '.re-pin-wrap{position:relative}' +
      '.re-pin-wrap .re-input{padding-left:44px;padding-right:50px}' +
      '.re-pin-key{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#52706B;display:flex;pointer-events:none}' +
      '.re-pin-key svg{width:20px;height:20px}' +
      '.re-eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:44px;height:44px;border:0;background:none;color:#52706B;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}' +
      '.re-eye svg{width:22px;height:22px}' +
      '.re-forgot-row{text-align:right;margin-top:2px}' +
      '.re-register-row{text-align:center;color:#52706B;font-size:14px;margin-top:2px}' +
      '.re-register-row .re-btn-link{text-decoration:underline;padding:8px 2px}' +
      '.re-otp-row{display:flex;gap:8px;justify-content:center;margin:14px 0 6px}' +
      '.re-otp-box{width:46px;height:54px;text-align:center;font-size:22px;font-weight:700;border:1.5px solid #C9DDD9;border-radius:14px;background:#fff;color:#1E293B;outline:none;font-family:inherit}' +
      '.re-otp-box:focus{border-color:#0F766E;box-shadow:0 0 0 3px rgba(15,118,110,.18)}' +
      '.re-otp-line{color:#52706B;font-size:14px;text-align:center;margin:8px 0}' +
      '.re-otp-meta{display:flex;justify-content:space-between;align-items:center;margin-top:10px;gap:8px;flex-wrap:wrap}' +
      '.re-count{color:#52706B;font-size:13px}' +
      '.re-choice{display:block;width:100%;text-align:left;background:#fff;border:1.5px solid #C9DDD9;border-radius:20px;padding:18px;margin-bottom:12px;cursor:pointer;font-family:inherit}' +
      '.re-choice b{font-size:17px;color:#1E293B;display:block}' +
      '.re-choice span{color:#52706B;font-size:13px;display:block;margin-top:4px}' +
      '.re-choice:hover,.re-choice:focus{border-color:#0F766E;box-shadow:0 0 0 3px rgba(15,118,110,.14);outline:none}' +
      '.re-or{display:flex;align-items:center;gap:12px;margin:10px 0;color:#52706B;font-size:13px}' +
      '.re-or:before,.re-or:after{content:"";flex:1;height:1px;background:#C9DDD9}' +
      '.re-google{display:flex;justify-content:center;align-items:center;min-height:48px;background:#ffffff;border:1.5px solid #DCEBE8;border-radius:999px;padding:2px 8px}' +
      '.re-footer{text-align:center;color:#7A948F;font-size:13px;margin-top:18px}' +
      '.re-row-between{display:flex;justify-content:space-between;align-items:center;gap:8px}' +
      '.re-center{text-align:center}' +
      '.re-muted{color:#52706B;font-size:14px}' +
      '.re-overlay{position:fixed;inset:0;background:rgba(6,24,22,.55);display:flex;align-items:flex-end;justify-content:center;z-index:9999}' +
      '.re-sheet{background:#fff;border-radius:24px 24px 0 0;width:100%;max-width:480px;padding:20px;max-height:80vh;overflow:auto}' +
      '.re-sheet h3{margin:0 0 14px;font-size:18px;color:#1E293B}' +
      '.re-splash{position:fixed;inset:0;background:#0F2E2B;display:flex;align-items:center;justify-content:center;z-index:10000;transition:opacity .45s ease}' +
      '.re-splash.hide{opacity:0;pointer-events:none}' +
      '.re-splash .re-logo{width:84px;height:84px;flex-basis:84px;animation:re-spin 1.6s ease-in-out}' +
      '@keyframes re-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}' +
      '.re-banner-slot{margin-top:auto;padding-top:14px}' +
      /* Short screens: shrink so the front still fits one page. */
      '@media (max-height:720px){.re-front-head{padding:16px 22px 24px}.re-front-body{padding:12px 22px 14px}.re-h{font-size:27px}.re-dots{margin-bottom:10px}.re-input,.re-flagbox{min-height:48px}.re-btn{min-height:50px}.re-field{margin-bottom:4px}}' +
      '@media (max-height:600px){.re-front-head{padding:12px 20px 18px;border-radius:0 0 20px 52px}.re-logo{width:38px;height:38px;flex-basis:38px}.re-appname{font-size:16px;letter-spacing:4px}.re-h{font-size:24px}.re-or{margin:6px 0}.re-google{min-height:44px}}' +
      /* Dark theme (manual or system): same teal header, dark body. */
      'html[data-theme="dark"] .re-auth{color:#F2FAF9;background:linear-gradient(180deg,#0F2E2B 0%,#0B2724 60%,#081F1D 100%)}' +
      'html[data-theme="dark"] .re-front-body{background-image:radial-gradient(rgba(94,234,212,.12) 1.2px,transparent 1.3px)}' +
      'html[data-theme="dark"] .re-h,html[data-theme="dark"] .re-label,html[data-theme="dark"] .re-choice b{color:#F2FAF9}' +
      'html[data-theme="dark"] .re-card,html[data-theme="dark"] .re-input,html[data-theme="dark"] .re-flagbox,html[data-theme="dark"] .re-otp-box,html[data-theme="dark"] .re-choice{background:#16423E;border-color:rgba(204,251,241,.25);color:#F2FAF9}' +
      'html[data-theme="dark"] .re-cc{color:#F2FAF9}' +
      'html[data-theme="dark"] .re-btn-ghost{background:transparent;color:#5EEAD4;border-color:rgba(94,234,212,.45)}' +
      'html[data-theme="dark"] .re-btn-link{color:#5EEAD4}' +
      'html[data-theme="dark"] .re-sub,html[data-theme="dark"] .re-muted,html[data-theme="dark"] .re-register-row,html[data-theme="dark"] .re-otp-line,html[data-theme="dark"] .re-count,html[data-theme="dark"] .re-or{color:#A7C4C0}' +
      'html[data-theme="dark"] .re-sheet{background:#16423E}' +
      'html[data-theme="dark"] .re-sheet h3{color:#F2FAF9}' +
      '@media (prefers-color-scheme:dark){html:not([data-theme="light"]) .re-auth{color:#F2FAF9;background:linear-gradient(180deg,#0F2E2B 0%,#0B2724 60%,#081F1D 100%)}' +
      'html:not([data-theme="light"]) .re-front-body{background-image:radial-gradient(rgba(94,234,212,.12) 1.2px,transparent 1.3px)}' +
      'html:not([data-theme="light"]) .re-h,html:not([data-theme="light"]) .re-label,html:not([data-theme="light"]) .re-choice b{color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-card,html:not([data-theme="light"]) .re-input,html:not([data-theme="light"]) .re-flagbox,html:not([data-theme="light"]) .re-otp-box,html:not([data-theme="light"]) .re-choice{background:#16423E;border-color:rgba(204,251,241,.25);color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-cc{color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-btn-ghost{background:transparent;color:#5EEAD4;border-color:rgba(94,234,212,.45)}' +
      'html:not([data-theme="light"]) .re-btn-link{color:#5EEAD4}' +
      'html:not([data-theme="light"]) .re-sub,html:not([data-theme="light"]) .re-muted,html:not([data-theme="light"]) .re-register-row,html:not([data-theme="light"]) .re-otp-line,html:not([data-theme="light"]) .re-count,html:not([data-theme="light"]) .re-or{color:#A7C4C0}' +
      'html:not([data-theme="light"]) .re-sheet{background:#16423E}' +
      'html:not([data-theme="light"]) .re-sheet h3{color:#F2FAF9}' +
      '}';
    var s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = css;
    document.head.appendChild(s);
  }

  function logoHTML() {
    // Asal R logo image (embedded data URI, same art as the Flutter
    // assets/logo_r_light.png) inside the white circle, both themes.
    return '<img src="data:image/png;base64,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" alt="" aria-hidden="true">';
  }

  // Deep teal curved header: circular white R logo left, spaced
  // REHAB EASY, tagline under it. No Language button on the front
  // (Boss rule) — Language lives only in Settings.
  function headerHTML() {
    return '<header class="re-front-head"><div class="re-brand-row">' +
      '<div class="re-logo" aria-hidden="true">' + logoHTML() + '</div>' +
      '<div><h1 class="re-appname">REHAB EASY</h1>' +
      '<p class="re-apptag">' + esc(t('appTag')) + '</p></div>' +
      '</div></header>';
  }
  function dotsHTML() {
    return '<div class="re-dots" aria-hidden="true"><span class="re-dot on"></span><span class="re-dot"></span></div>';
  }
  // Mint banner: only "Contact us" is underlined and linked.
  function wantAppBanner() {
    try {
      if (typeof RE().wantAppBannerHTML === 'function') return RE().wantAppBannerHTML();
    } catch (e) {}
    return '<p class="re-want-app"><span>' + esc(t('wantAppLike')) + '</span> ' +
      '<a href="https://sameerawan.online" target="_blank" rel="noopener">' + esc(t('contactUsLower')) + '</a></p>';
  }

  // ---- shared popups ----------------------------------------------------
  function closeOverlay() { var o = document.querySelector('.re-overlay'); if (o) o.remove(); }
  function showSheet(title, innerHTML) {
    closeOverlay();
    var o = document.createElement('div');
    o.className = 're-overlay';
    o.innerHTML = '<div class="re-sheet" role="dialog"><h3>' + esc(title) + '</h3>' + innerHTML +
      '<button type="button" class="re-btn re-btn-ghost" data-close="1">' + esc(t('back')) + '</button></div>';
    o.addEventListener('click', function (e) {
      if (e.target === o || e.target.closest('[data-close]')) closeOverlay();
    });
    document.body.appendChild(o);
    return o;
  }
  // No Queries on the front/login form (Boss order): Queries lives
  // only in patient profile / Settings / Admin.
  function adminContactRow() {
    // Icons only: WhatsApp / Call / Email open directly; the full
    // number and email text are never shown.
    try {
      if (typeof RE().contactIconsHTML === 'function') return RE().contactIconsHTML();
    } catch (e) {}
    return '<div style="display:flex;gap:10px;margin-top:16px">' +
      '<a class="re-btn re-btn-ghost" style="flex:1" href="https://wa.me/' + WA_NUMBER + '" target="_blank" rel="noopener">' + esc(t('whatsappAdmin')) + '</a>' +
      '<a class="re-btn re-btn-ghost" style="flex:1" href="mailto:' + ADMIN_EMAIL + '">' + esc(t('emailAdmin')) + '</a></div>';
  }

  // ---- phone field (flag image + country select + number input) ---------
  function phoneFieldHTML(idPrefix, value) {
    var opts = COUNTRIES.map(function (c) {
      return '<option value="' + c[0] + '" data-dial="' + c[1] + '" title="' + esc(c[2]) + '"' + (c[0] === 'pk' ? ' selected' : '') + '>' +
        esc(c[1]) + '</option>';
    }).join('');
    return '<div class="re-field"><label class="re-label" for="' + idPrefix + '-phone">' + esc(t('phone')) + '</label>' +
      '<div class="re-phone-row">' +
        '<span class="re-flagbox"><img id="' + idPrefix + '-flag" src="https://flagcdn.com/w40/pk.png" alt="Pakistan flag">' +
        '<select id="' + idPrefix + '-cc" class="re-cc" aria-label="' + esc(t('countryCode')) + '">' + opts + '</select></span>' +
        '<input id="' + idPrefix + '-phone" class="re-input" type="tel" inputmode="tel" autocomplete="tel" placeholder="' + esc(t('enterPhone')) + '" value="' + esc(value || '') + '">' +
      '</div><div class="re-err" id="err-' + idPrefix + '-phone"></div></div>';
  }
  function wirePhoneField(idPrefix) {
    var sel = $(idPrefix + '-cc'), flag = $(idPrefix + '-flag');
    if (sel && flag) sel.addEventListener('change', function () {
      var cc = sel.value;
      flag.src = 'https://flagcdn.com/w40/' + cc + '.png';
      flag.alt = (sel.options[sel.selectedIndex] || {}).text || '';
    });
  }
  function readPhone(idPrefix) {
    var sel = $(idPrefix + '-cc');
    var dial = '+92';
    if (sel) { var opt = sel.options[sel.selectedIndex]; if (opt) dial = opt.getAttribute('data-dial') || dial; }
    var raw = $(idPrefix + '-phone') ? $(idPrefix + '-phone').value : '';
    return normPhone(raw, dial);
  }
  function emailFieldHTML(idPrefix, labelKey, phKey) {
    return '<div class="re-field"><label class="re-label" for="' + idPrefix + '-email">' + esc(t(labelKey || 'email')) + '</label>' +
      '<input id="' + idPrefix + '-email" class="re-input" type="email" inputmode="email" autocomplete="email" placeholder="' + esc(t(phKey || 'enterEmail')) + '">' +
      '<div class="re-err" id="err-' + idPrefix + '-email"></div></div>';
  }
  function wireLowercaseEmail(id) {
    var el = $(id); if (!el) return;
    el.addEventListener('input', function () {
      var v = el.value;
      if (v !== v.toLowerCase()) { var pos = el.selectionStart; el.value = v.toLowerCase(); try { el.setSelectionRange(pos, pos); } catch (e) {} }
    });
  }
  var KEY_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m11 12 9.5-9.5M15 5l3 3"/></svg>';
  var EYE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  function pinFieldHTML(id, labelKey, phKey, errId) {
    return '<div class="re-field"><label class="re-label" for="' + id + '">' + esc(t(labelKey)) + '</label>' +
      '<div class="re-pin-wrap"><span class="re-pin-key">' + KEY_SVG + '</span>' +
      '<input id="' + id + '" class="re-input" type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" placeholder="' + esc(t(phKey)) + '">' +
      '<button type="button" class="re-eye" data-eye-for="' + id + '" aria-label="' + esc(t('showPin')) + '" title="' + esc(t('showPin')) + '">' + EYE_SVG + '</button></div>' +
      '<div class="re-err" id="' + errId + '"></div></div>';
  }
  function validPin(pin) { return /^\d{4,8}$/.test(String(pin || '')); }

  // ---- reusable OTP box -------------------------------------------------
  // cfg: { onComplete(code), onResend() -> Promise<{emailed,note}>,
  //        onEdit(), autoVerify (bool), sent: {emailed, note} }
  // Exposed as RE.mountOtp so Settings / patient screens can reuse it
  // (change-PIN and delete-patient OTP steps).
  var OTP_TTL_S = 120;
  function mountOtp(container, cfg) {
    cfg = cfg || {};
    var box = typeof container === 'string' ? $(container) : container;
    if (!box) return null;
    var state = { sent: cfg.sent || null, timer: null, left: OTP_TTL_S };
    function stopTimer() { if (state.timer) { clearInterval(state.timer); state.timer = null; } }
    function renderSent() {
      var s = state.sent;
      var line = $('re-otp-line');
      if (!line) return;
      if (!s) { line.textContent = ''; return; }
      // Email failed: show the server's honest note. There is no
      // on-screen code box, so an empty box can never appear.
      line.textContent = s.emailed
        ? t('otpSent')
        : (s.note || t("codeCouldNotSendResend"));
    }
    function startTimer() {
      stopTimer();
      state.left = OTP_TTL_S;
      var c = $('re-otp-count');
      function tick() {
        if (c) {
          if (state.left > 0) c.textContent = t('codeExpiresIn') + ' ' + Math.floor(state.left / 60) + ':' + String(state.left % 60).padStart(2, '0');
          else c.textContent = t('codeExpired');
        }
        if (state.left <= 0) { stopTimer(); return; }
        state.left -= 1;
      }
      tick();
      state.timer = setInterval(tick, 1000);
    }
    box.innerHTML =
      '<h3 class="re-h" style="margin-top:8px">' + esc(t('enterOtp')) + '</h3>' +
      '<p class="re-otp-line" id="re-otp-line"></p>' +
      '<div class="re-otp-row" id="re-otp-row">' +
        [0, 1, 2, 3, 4, 5].map(function (i) {
          return '<input class="re-otp-box" type="text" inputmode="numeric" maxlength="1" autocomplete="' + (i === 0 ? 'one-time-code' : 'off') + '" data-i="' + i + '" aria-label="' + esc(t('digitN', { n: i + 1 })) + '">';
        }).join('') + '</div>' +
      '<div class="re-err" id="err-re-otp"></div>' +
      '<div class="re-otp-meta"><span class="re-count" id="re-otp-count"></span>' +
        '<span><button type="button" class="re-btn-link" id="re-otp-resend">' + esc(t('resend')) + '</button>' +
        (cfg.onEdit ? '<button type="button" class="re-btn-link" id="re-otp-edit">' + esc(t('editDetails')) + '</button>' : '') +
        '</span></div>' +
      (cfg.autoVerify ? '' : '<button type="button" class="re-btn re-btn-primary" id="re-otp-verify" style="margin-top:10px">' + esc(t('verify')) + '</button>');
    var inputs = Array.prototype.slice.call(box.querySelectorAll('.re-otp-box'));
    function getCode() { return inputs.map(function (i) { return i.value; }).join(''); }
    function setCode(code) {
      var d = String(code || '').replace(/\D/g, '').slice(0, 6);
      inputs.forEach(function (inp, i) { inp.value = d[i] || ''; });
      var idx = Math.min(d.length, 5);
      if (d.length === 6) maybeComplete(); else inputs[idx].focus();
    }
    function maybeComplete() {
      var code = getCode();
      if (code.length === 6 && typeof cfg.onComplete === 'function') cfg.onComplete(code);
    }
    inputs.forEach(function (inp, i) {
      inp.addEventListener('input', function () {
        inp.value = inp.value.replace(/\D/g, '').slice(0, 1);
        if (inp.value && i < 5) inputs[i + 1].focus();
        if (getCode().length === 6) maybeComplete();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !inp.value && i > 0) { inputs[i - 1].focus(); inputs[i - 1].value = ''; }
        if (e.key === 'ArrowLeft' && i > 0) inputs[i - 1].focus();
        if (e.key === 'ArrowRight' && i < 5) inputs[i + 1].focus();
      });
      inp.addEventListener('paste', function (e) {
        e.preventDefault();
        var text = (e.clipboardData || window.clipboardData || {}).getData('text') || '';
        setCode(text);
      });
    });
    var resendBtn = $('re-otp-resend');
    if (resendBtn && typeof cfg.onResend === 'function') {
      resendBtn.addEventListener('click', function () {
        resendBtn.disabled = true;
        Promise.resolve(cfg.onResend()).then(function (r) {
          resendBtn.disabled = false;
          if (r && r.ok) { apiObj.setSent({ emailed: !!r.emailed, note: r.note || '' }); }
          else if (r && r.error) setErr('err-re-otp', r.error);
        });
      });
    }
    var editBtn = $('re-otp-edit');
    if (editBtn && typeof cfg.onEdit === 'function') editBtn.addEventListener('click', cfg.onEdit);
    var verifyBtn = $('re-otp-verify');
    if (verifyBtn) verifyBtn.addEventListener('click', function () {
      var code = getCode();
      if (code.length !== 6) { setErr('err-re-otp', t('codeRequired')); return; }
      if (typeof cfg.onComplete === 'function') cfg.onComplete(code);
    });
    var apiObj = {
      getCode: getCode,
      setCode: setCode,
      focus: function () { if (inputs[0]) inputs[0].focus(); },
      clear: function () { inputs.forEach(function (i) { i.value = ''; }); setErr('err-re-otp', ''); },
      setSent: function (sent) {
        state.sent = sent || null;
        renderSent(); startTimer();
        apiObj.clear();
        apiObj.focus(); // auto-focus: code sent -> focus moves to the OTP box
      },
      destroy: stopTimer
    };
    if (state.sent) { renderSent(); startTimer(); apiObj.focus(); }
    return apiObj;
  }


  // ---- Sign in with Google (Google Identity Services) ------------------
  // The button only obtains an ID token in the browser. The SERVER
  // verifies it and only lets a previously linked existing account in;
  // no new role is auto-created. Shared with Settings (Link Google)
  // through RE.renderGoogleButton.
  var gisLoading = null;
  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.id) {
      return Promise.resolve();
    }
    if (gisLoading) return gisLoading;
    gisLoading = new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'https://accounts.google.com/gsi/client';
      sc.async = true;
      sc.onload = function () { resolve(); };
      sc.onerror = function () { gisLoading = null; reject(new Error('gis')); };
      document.head.appendChild(sc);
    });
    return gisLoading;
  }
  function renderGoogleButton(elId, errId, text, onCredential) {
    var el = $(elId);
    if (!el) return;
    loadGis().then(function () {
      if (!document.body.contains(el)) return; // screen changed meanwhile
      window.google.accounts.id.initialize({
        client_id: GOOGLE_WEB_CLIENT_ID,
        auto_select: false,
        cancel_on_tap_outside: true,
        callback: function (resp) {
          if (resp && resp.credential) onCredential(resp.credential);
          else if (errId) setErr(errId, t('googleFailed'));
        }
      });
      el.innerHTML = '';
      window.google.accounts.id.renderButton(el, {
        type: 'standard', theme: 'outline', size: 'large',
        text: text || 'signin_with', shape: 'pill',
        logo_alignment: 'center',
        width: Math.min(400, el.clientWidth || 320)
      });
    }).catch(function () {
      if (errId) setErr(errId, t('googleFailed'));
    });
  }
  try { RE().renderGoogleButton = renderGoogleButton; } catch (e) {}

  // ---- WELCOME ----------------------------------------------------------
  // Trusted-device rule (Boss): a device verified once (full phone +
  // PIN + OTP, or Google) keeps re_device_token across logout. Page
  // load / logout then lands here: trustedwho names the user and the
  // screen asks ONLY for the PIN — no phone, no OTP. A new/changed
  // device has no token and gets the normal Login front directly.
  // (The 1-hour rule is separate: a live session <1h opens directly
  // and >1h shows the lock screen; neither path reaches welcome.)
  function maybeSplash() {
    var firstOpen = false;
    try { firstOpen = !sessionStorage.getItem(LS_SPLASH); } catch (e) { firstOpen = true; }
    if (!firstOpen) return;
    var sp = document.createElement('div');
    sp.className = 're-splash';
    sp.innerHTML = '<div class="re-logo">' + logoHTML() + '</div>';
    document.body.appendChild(sp);
    try { sessionStorage.setItem(LS_SPLASH, '1'); } catch (e) {}
    setTimeout(function () { sp.classList.add('hide'); }, 1600);
    setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 2100);
  }

  function screenWelcome() {
    ensureStyle();
    if (!appEl()) return;
    var deviceToken = storedDeviceToken();
    if (deviceToken) { screenTrustedWelcome(deviceToken); return; }
    screenNormalWelcome();
  }

  // No extra Welcome step (Boss rule / final screenshot): a device
  // with no trusted token opens straight on the Login front, same as
  // Flutter. Sign Up opens from "Register now" on that screen. The
  // trusted-device path above still shows Salam + PIN only.
  function screenNormalWelcome() {
    screenLogin();
    maybeSplash();
    // No admin yet -> first-run Admin setup (no Admin button on this page;
    // the shell routes here only when getbootstrap says no admin exists).
    api('getbootstrap', {}).then(function (r) {
      if (r && r.ok && r.adminExists === false && !storedDeviceToken()) go('adminSetup');
    }).catch(function () {});
  }

  // Trusted Welcome: "Salam, <name>" + PIN only, same Clinical Teal
  // front design, fits one mobile page. Name comes from trustedwho;
  // the locally remembered name paints first so there is no blank wait.
  function screenTrustedWelcome(deviceToken) {
    var app = appEl(); if (!app) return;
    var remembered = storedUser();
    var name = (remembered && remembered.name) || '';
    var alive = true; // false once the user leaves via Use another account
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h" id="re-trusted-name">' + esc(name ? 'Salam, ' + name : t('welcome')) + '</h2>' + dotsHTML() +
      '<p class="re-sub">' + esc(t('enterPinTitle')) + '</p>' +
      pinFieldHTML('trusted-pin', 'pin', 'enterPin', 'err-trusted-pin') +
      '<button type="button" class="re-btn re-btn-primary" id="re-trusted-login">' + esc(t('login')) + '</button>' +
      '<div class="re-forgot-row">' +
        '<button type="button" class="re-btn-link" id="re-trusted-other">' + esc(t('useAnotherAccount')) + '</button></div>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    maybeSplash();
    var pinEl = $('trusted-pin');
    pinEl.addEventListener('input', function () { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 8); });
    $('re-trusted-other').addEventListener('click', function () {
      alive = false;
      forgetDevice();
      screenNormalWelcome();
    });
    function doTrustedLogin() {
      clearErrs();
      var pin = pinEl.value;
      if (!validPin(pin)) { setErr('err-trusted-pin', t('errCorrectPin')); pinEl.focus(); return; }
      var btn = $('re-trusted-login'); btn.disabled = true; btn.textContent = '…';
      api('trustedlogin', { deviceToken: deviceToken, pin: pin }).then(function (v) {
        if (!alive) return;
        btn.disabled = false; btn.textContent = t('login');
        if (!v.ok) {
          if (v.status === 401) {
            // Device no longer registered server-side: forget it and
            // fall back to the full phone + PIN + OTP login.
            alive = false;
            forgetDevice();
            toast(v.error || t('networkError'));
            screenNormalWelcome();
            return;
          }
          // Server text verbatim under the PIN field, e.g. the exact
          // "Please enter the correct PIN." plus tries left / lock.
          routeError(v, { pin: 'err-trusted-pin' });
          pinEl.value = ''; pinEl.focus();
          return;
        }
        // Save the session and the refreshed (rotated) device token.
        saveSession(v.token, v.user, v.deviceToken);
        toast(t('greeting', { name: v.user && v.user.name ? v.user.name : '' }) + '.');
        goHome(v.user);
      });
    }
    $('re-trusted-login').addEventListener('click', doTrustedLogin);
    pinEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') doTrustedLogin(); });
    pinEl.focus();
    // Who is this device? Name + role only, no phone, no OTP.
    api('trustedwho', { deviceToken: deviceToken }).then(function (r) {
      if (!alive || storedDeviceToken() !== deviceToken) return;
      if (r && r.ok && r.name) {
        var h = $('re-trusted-name');
        if (h) h.textContent = 'Salam, ' + r.name;
      } else if (r && r.status === 401) {
        alive = false;
        forgetDevice();
        screenNormalWelcome();
      }
      // Any other failure (offline): keep the remembered name and the
      // PIN field; trustedlogin will surface the real error on submit.
    }).catch(function () {});
  }

  // ---- LOGIN ------------------------------------------------------------
  function screenLogin(params) {
    ensureStyle();
    var app = appEl(); if (!app) return;
    params = params || {};
    var prePhone = params.phone || storedPhone();
    var pin = ''; // kept in memory only, for the OTP resend
    var otpApi = null;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('login')) + '</h2>' + dotsHTML() +
      '<div id="re-login-step1">' +
        phoneFieldHTML('login', prePhone) +
        pinFieldHTML('login-pin', 'pin', 'enterPin', 'err-login-pin') +
        '<button type="button" class="re-btn re-btn-primary" id="re-login-next">' + esc(t('login')) + '</button>' +
        '<div class="re-forgot-row">' +
          '<button type="button" class="re-btn-link" id="re-forgot">' + esc(t('forgotPinBtn')) + '</button>' +
        '</div>' +
        '<p class="re-register-row">' + esc(t('notRegisteredYet')) + ' ' +
          '<button type="button" class="re-btn-link" id="re-to-signup">' + esc(t('registerNow')) + '</button></p>' +
        '<div class="re-or">' + esc(t('orDivider')) + '</div>' +
        '<div class="re-google" id="re-google-btn"></div>' +
        '<div class="re-err" id="err-login-google" style="text-align:center"></div>' +
      '</div>' +
      '<div id="re-login-step2" style="display:none"></div>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    wirePhoneField('login');
    $('re-forgot').addEventListener('click', function () { go('forgotPin', { phone: readPhone('login') }); });
    $('re-to-signup').addEventListener('click', function () { go('signup'); });
    renderGoogleButton('re-google-btn', 'err-login-google', 'signin_with', function (credential) {
      setErr('err-login-google', '');
      api('googlelogin', { idToken: credential, deviceLabel: 'web' }).then(function (v) {
        if (!v.ok) { setErr('err-login-google', v.error || t('googleFailed')); return; }
        saveSession(v.token, v.user, v.deviceToken);
        toast(t('greeting', { name: v.user && v.user.name ? v.user.name : '' }) + '.');
        goHome(v.user);
      });
    });
    var pinInput = $('login-pin');
    pinInput.addEventListener('input', function () { pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 8); });

    function doLoginStart() {
      clearErrs();
      var phone = readPhone('login');
      pin = pinInput.value;
      if (phoneDigits(phone).length < 7) { setErr('err-login-phone', t('phoneRequired')); return; }
      if (!validPin(pin)) { setErr('err-login-pin', t('pinInvalid')); return; }
      var btn = $('re-login-next'); btn.disabled = true; btn.textContent = '…';
      api('loginstart', { phone: phone, pin: pin }).then(function (r) {
        btn.disabled = false; btn.textContent = t('login');
        if (!r.ok) { routeError(r, { phone: 'err-login-phone', pin: 'err-login-pin' }); return; }
        // PIN correct -> OTP step (server errors from here belong to the code).
        $('re-login-step1').style.display = 'none';
        var step2 = $('re-login-step2');
        step2.style.display = 'block';
        otpApi = mountOtp(step2, {
          autoVerify: true,
          sent: { emailed: !!r.emailed, note: r.note || '' },
          onResend: function () { return api('loginstart', { phone: phone, pin: pin }); },
          onEdit: function () {
            if (otpApi) otpApi.destroy();
            step2.style.display = 'none';
            $('re-login-step1').style.display = 'block';
            pinInput.focus();
          },
          onComplete: function (code) {
            setErr('err-re-otp', '');
            api('loginverify', { phone: phone, code: code, deviceLabel: 'web' }).then(function (v) {
              if (!v.ok) {
                routeError(v, { code: 'err-re-otp', phone: 'err-login-phone', pin: 'err-login-pin' });
                if (otpApi) otpApi.clear();
                return;
              }
              saveSession(v.token, v.user, v.deviceToken);
              toast(t('greeting', { name: v.user && v.user.name ? v.user.name : '' }) + '.');
              goHome(v.user);
            });
          }
        });
        if (otpApi) otpApi.setSent({ emailed: !!r.emailed, note: r.note || '' });
      });
    }
    $('re-login-next').addEventListener('click', doLoginStart);
    pinInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') doLoginStart(); });
    if (prePhone) pinInput.focus(); else { var ph = $('login-phone'); if (ph) ph.focus(); }
  }

  // ---- SIGNUP -----------------------------------------------------------
  function screenSignup() {
    ensureStyle();
    var app = appEl(); if (!app) return;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('signup')) + '</h2>' + dotsHTML() +
      '<button type="button" class="re-choice" id="re-role-doctor"><b' + '>' + t("physiotherapistDoctor") + '<' + '/b></button>' +
      '<button type="button" class="re-choice" id="re-role-patient"><b' + '>' + t("patient") + '<' + '/b><span>' + esc(t('patientSub')) + '</span></button>' +
      '<button type="button" class="re-btn-link" id="re-back-welcome" style="align-self:flex-start">← ' + esc(t('back')) + '</button>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    $('re-back-welcome').addEventListener('click', function () { go('welcome'); });
    $('re-role-doctor').addEventListener('click', function () { signupForm('doctor'); });
    $('re-role-patient').addEventListener('click', function () { signupForm('patient'); });
  }

  // One page per role: details -> OTP (auto-sent when details complete) ->
  // Create PIN + Confirm PIN -> Create Account. No "Request OTP" button.
  function signupForm(role) {
    var app = appEl(); if (!app) return;
    var isPatient = role === 'patient';
    var otpApi = null, sentKey = '', sending = false, otpShown = false;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + (isPatient ? t("patient") : t("physiotherapistDoctor")) + '</h2>' + dotsHTML() +
      '<div class="re-field"><label class="re-label" for="su-name">' + esc(t('name')) + '</label>' +
        '<input id="su-name" class="re-input" type="text" autocomplete="name" maxlength="80" placeholder="' + esc(t('enterName')) + '">' +
        '<div class="re-err" id="err-su-name"></div></div>' +
      phoneFieldHTML('su', '') +
      (isPatient ? '' : emailFieldHTML('su', 'email', 'enterEmail')) +
      '<div id="re-su-otp" style="display:none"></div>' +
      '<div id="re-su-notadded" style="display:none">' +
        '<div class="re-err" style="margin-bottom:8px">' + esc(t('notAdded')) + '</div>' +
        '<button type="button" class="re-btn re-btn-ghost" id="re-su-edit">' + esc(t('editDetails')) + '</button></div>' +
      pinFieldHTML('su-pin', 'createPin', 'enterCreatePin', 'err-su-pin') +
      pinFieldHTML('su-pin2', 'confirmPin', 'enterConfirmPin', 'err-su-pin2') +
      '<button type="button" class="re-btn re-btn-primary" id="re-su-create">' + esc(t('createAccount')) + '</button>' +
      '<button type="button" class="re-btn-link" id="re-back-signup" style="align-self:flex-start">← ' + esc(t('back')) + '</button>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div></div></div>';
    wirePhoneField('su');
    if (!isPatient) wireLowercaseEmail('su-email');
    $('re-back-signup').addEventListener('click', function () { go('signup'); });
    var nameEl = $('su-name'), pinEl = $('su-pin'), pin2El = $('su-pin2');
    [pinEl, pin2El].forEach(function (el) {
      el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, '').slice(0, 8); });
    });
    var editBtn = $('re-su-edit');
    if (editBtn) editBtn.addEventListener('click', function () {
      $('re-su-notadded').style.display = 'none';
      sentKey = ''; nameEl.focus();
    });

    function details() {
      var name = nameEl.value.trim();
      var phone = readPhone('su');
      var email = isPatient ? '' : (($('su-email') || {}).value || '').trim().toLowerCase();
      return { name: name, phone: phone, email: email };
    }
    function detailsValid(d) {
      if (d.name.length < 2) return false;
      if (phoneDigits(d.phone).length < 7) return false;
      if (!isPatient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return false;
      return true;
    }
    function maybeSendOtp() {
      var d = details();
      if (!detailsValid(d)) return;
      var key = d.name.toLowerCase() + '|' + d.phone + '|' + d.email;
      if (sending || key === sentKey) return;
      sending = true;
      api('requestsignupcode', { role: role, name: d.name, phone: d.phone, email: d.email }).then(function (r) {
        sending = false;
        if (!r.ok) {
          if (r.errorCode === 'patient_not_added') {
            $('re-su-notadded').style.display = 'block';
            if (otpApi) { otpApi.destroy(); otpApi = null; }
            $('re-su-otp').style.display = 'none'; otpShown = false;
            sentKey = ''; // allow retry after the doctor adds them
          } else {
            routeError(r, { phone: 'err-su-phone', form: 'err-su-name' });
          }
          return;
        }
        $('re-su-notadded').style.display = 'none';
        sentKey = key;
        var otpBox = $('re-su-otp');
        otpBox.style.display = 'block';
        if (!otpShown) {
          otpShown = true;
          otpApi = mountOtp(otpBox, {
            autoVerify: false, // code is verified together with the PIN at Create Account
            sent: { emailed: !!r.emailed, note: r.note || '' },
            onResend: function () { sentKey = ''; maybeSendOtp(); return Promise.resolve({ ok: false }); },
            onEdit: function () {
              if (otpApi) { otpApi.destroy(); otpApi = null; }
              otpBox.style.display = 'none'; otpShown = false; sentKey = '';
              nameEl.focus();
            },
            onComplete: function () { pinEl.focus(); }
          });
        }
        // Auto-focus: code sent -> focus moves from the email/details field to the OTP box.
        if (otpApi) otpApi.setSent({ emailed: !!r.emailed, note: r.note || '' });
      });
    }
    var deb = null;
    function scheduleSend() { clearTimeout(deb); deb = setTimeout(maybeSendOtp, 700); }
    nameEl.addEventListener('input', scheduleSend);
    $('su-phone').addEventListener('input', scheduleSend);
    $('su-cc').addEventListener('change', scheduleSend);
    if (!isPatient) $('su-email').addEventListener('input', scheduleSend);
    nameEl.addEventListener('change', maybeSendOtp);
    if (!isPatient) $('su-email').addEventListener('change', maybeSendOtp);

    $('re-su-create').addEventListener('click', function () {
      clearErrs();
      var d = details();
      if (d.name.length < 2) { setErr('err-su-name', t('nameRequired')); return; }
      if (phoneDigits(d.phone).length < 7) { setErr('err-su-phone', t('phoneRequired')); return; }
      if (!isPatient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { setErr('err-su-email', t('emailRequired')); return; }
      if (!otpApi || !otpShown) { setErr('err-su-name', t('detailsIncomplete')); maybeSendOtp(); return; }
      var code = otpApi.getCode();
      if (code.length !== 6) { setErr('err-re-otp', t('codeRequired')); otpApi.focus(); return; }
      var pin = pinEl.value, pin2 = pin2El.value;
      if (!validPin(pin)) { setErr('err-su-pin', t('pinInvalid')); return; }
      if (pin !== pin2) { setErr('err-su-pin2', t('pinMismatch')); return; }
      var btn = $('re-su-create'); btn.disabled = true; btn.textContent = '…';
      api('completesignup', { phone: d.phone, pin: pin, code: code }).then(function (r) {
        btn.disabled = false; btn.textContent = t('createAccount');
        if (!r.ok) {
          if (r.errorCode === 'patient_not_added') { $('re-su-notadded').style.display = 'block'; return; }
          routeError(r, { code: 'err-re-otp', phone: 'err-su-phone', pin: 'err-su-pin' });
          return;
        }
        if (r.status === 'pending') { go('pending'); return; }
        toast(t('accountReady'));
        go('login', { phone: d.phone });
      });
    });
    nameEl.focus();
  }

  // ---- FORGOT PIN -------------------------------------------------------
  // Phone -> OTP -> Create PIN + Confirm PIN -> Login.
  // Pending/blocked users cannot reset (server enforces it); unregistered
  // phone shows the server error. Old PIN keeps working until the new
  // PIN is saved (server ends all sessions only on reset).
  function screenForgotPin(params) {
    ensureStyle();
    var app = appEl(); if (!app) return;
    params = params || {};
    var otpApi = null, otpSent = false;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('forgotPinBtn')) + '</h2>' + dotsHTML() +
      '<div id="re-fp-step1">' +
        phoneFieldHTML('fp', params.phone || storedPhone()) +
        '<button type="button" class="re-btn re-btn-primary" id="re-fp-send">' + esc(t('continueBtn')) + '</button></div>' +
      '<div id="re-fp-step2" style="display:none">' +
        '<div id="re-fp-otp"></div>' +
        pinFieldHTML('fp-pin', 'createPin', 'enterCreatePin', 'err-fp-pin') +
        pinFieldHTML('fp-pin2', 'confirmPin', 'enterConfirmPin', 'err-fp-pin2') +
        '<button type="button" class="re-btn re-btn-primary" id="re-fp-save">' + esc(t('saveNewPin')) + '</button></div>' +
      '<button type="button" class="re-btn-link" id="re-back-login" style="align-self:flex-start">← ' + esc(t('backToLogin')) + '</button>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div></div></div>';
    wirePhoneField('fp');
    $('re-back-login').addEventListener('click', function () { go('login'); });
    var pinEl = $('fp-pin'), pin2El = $('fp-pin2');
    [pinEl, pin2El].forEach(function (el) {
      el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, '').slice(0, 8); });
    });
    function requestCode() {
      clearErrs();
      var phone = readPhone('fp');
      if (phoneDigits(phone).length < 7) { setErr('err-fp-phone', t('phoneRequired')); return; }
      var btn = $('re-fp-send'); btn.disabled = true; btn.textContent = '…';
      api('requestpasswordresetcode', { phone: phone }).then(function (r) {
        btn.disabled = false; btn.textContent = t('continueBtn');
        if (!r.ok) { routeError(r, { phone: 'err-fp-phone' }); return; }
        $('re-fp-step1').style.display = 'none';
        $('re-fp-step2').style.display = 'block';
        if (!otpSent) {
          otpSent = true;
          otpApi = mountOtp($('re-fp-otp'), {
            autoVerify: false,
            sent: { emailed: !!r.emailed, note: r.note || '' },
            onResend: function () { return api('requestpasswordresetcode', { phone: readPhone('fp') }); },
            onEdit: function () {
              if (otpApi) { otpApi.destroy(); otpApi = null; otpSent = false; }
              $('re-fp-step2').style.display = 'none';
              $('re-fp-step1').style.display = 'block';
            },
            onComplete: function () { pinEl.focus(); }
          });
        }
        if (otpApi) otpApi.setSent({ emailed: !!r.emailed, note: r.note || '' });
      });
    }
    $('re-fp-send').addEventListener('click', requestCode);
    $('re-fp-save').addEventListener('click', function () {
      clearErrs();
      var phone = readPhone('fp');
      var code = otpApi ? otpApi.getCode() : '';
      if (code.length !== 6) { setErr('err-re-otp', t('codeRequired')); if (otpApi) otpApi.focus(); return; }
      var pin = pinEl.value, pin2 = pin2El.value;
      if (!validPin(pin)) { setErr('err-fp-pin', t('pinInvalid')); return; }
      if (pin !== pin2) { setErr('err-fp-pin2', t('pinMismatch')); return; }
      var btn = $('re-fp-save'); btn.disabled = true; btn.textContent = '…';
      api('resetpinwithcode', { phone: phone, pin: pin, code: code }).then(function (r) {
        btn.disabled = false; btn.textContent = t('saveNewPin');
        if (!r.ok) { routeError(r, { code: 'err-re-otp', phone: 'err-fp-phone', pin: 'err-fp-pin' }); return; }
        toast(t('pinChanged'));
        go('login', { phone: phone });
      });
    });
  }

  // ---- LOCK (PIN-only re-entry after 1-hour session expiry) -------------
  // params: { phone }. Only a PIN field — no phone field, no OTP.
  // RESOLVED CONTRACT (src/index.js `unlockwithpin`, read 2026-12-07):
  // the backend reads ONLY { pin, oldToken } from the body. It does NOT
  // read `phone`, does NOT read body `token`, and does NOT read the
  // Authorization header for this action — so this screen sends exactly
  // { pin, oldToken } and nothing else. (DESIGN.md §5 lists
  // { phone, pin, oldToken }; `phone` is documented but ignored by the
  // implementation. The earlier "{pin} + token/Authorization" claim is
  // wrong: with no oldToken the backend returns 401 every time.)
  // oldToken = the stored (expired) token: the server session is 1-hour
  // sliding, and unlock works while it expired < 24h ago. A wrong PIN
  // counts toward the 3-strike 15-minute lock (server-side) and the
  // server returns the specific tries-left message. Success returns a
  // FRESH 1-hour token — it MUST be saved (the old token is deleted
  // server-side); keeping the old token would 401 every later call.
  function screenLock(params) {
    ensureStyle();
    var app = appEl(); if (!app) return;
    params = params || {};
    var phone = params.phone || storedPhone();
    // Old-token sources, in order: explicit param, the shell's live
    // session token (RE.state.token — the shell keeps the expired token
    // on purpose), then auth.js's own stored token.
    var st = RE().state || {};
    var oldToken = params.oldToken || params.token || st.token || storedToken();
    var lockName = (st.user && st.user.name) || (storedUser() && storedUser().name) || '';
    var lockFirst = String(lockName).trim().split(/\s+/)[0] || '';
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(lockFirst ? 'Salam, ' + lockFirst : t('welcome')) + '</h2>' + dotsHTML() +
      '<p class="re-sub">' + esc(t('enterPinTitle')) + '</p>' +
      pinFieldHTML('lock-pin', 'pin', 'enterPin', 'err-lock-pin') +
      '<button type="button" class="re-btn re-btn-primary" id="re-lock-unlock">' + esc(t('login')) + '</button>' +
      '<div class="re-center" style="margin-top:6px">' +
        '<button type="button" class="re-btn-link" id="re-lock-otp">' + esc(t('useAnotherAccount')) + '</button></div>' +
      adminContactRow() +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    var pinEl = $('lock-pin');
    pinEl.addEventListener('input', function () { pinEl.value = pinEl.value.replace(/\D/g, '').slice(0, 8); });
    function doUnlock() {
      clearErrs();
      var pin = pinEl.value;
      if (!validPin(pin)) { setErr('err-lock-pin', t('pinInvalid')); return; }
      var btn = $('re-lock-unlock'); btn.disabled = true; btn.textContent = '…';
      // Exact backend shape: { pin, oldToken } only. (RE.api also injects
      // body.token + an Authorization header; the backend ignores both
      // for this action, so they are harmless here.)
      api('unlockwithpin', { pin: pin, oldToken: oldToken }).then(function (r) {
        btn.disabled = false; btn.textContent = t('login');
        if (!r.ok) {
          if (/session has ended/i.test(r.error || '')) { go('login', { phone: phone }); return; }
          routeError(r, { pin: 'err-lock-pin' });
          pinEl.value = ''; pinEl.focus();
          return;
        }
        // Fresh 1-hour session from the server — save the NEW token.
        saveSession(r.token, r.user);
        goHome(r.user);
      });
    }
    $('re-lock-unlock').addEventListener('click', doUnlock);
    pinEl.addEventListener('keydown', function (e) { if (e.key === 'Enter') doUnlock(); });
    $('re-lock-otp').addEventListener('click', function () {
      forgetDevice();
      go('welcome');
    });
    pinEl.focus();
  }

  // ---- PENDING ----------------------------------------------------------
  function screenPending() {
    ensureStyle();
    var app = appEl(); if (!app) return;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('pendingTitle')) + '</h2>' + dotsHTML() +
      '<p class="re-sub">' + esc(t('pendingText')) + '</p>' +
      '<button type="button" class="re-btn re-btn-primary" id="re-pending-login">' + esc(t('login')) + '</button>' +
      adminContactRow() +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    $('re-pending-login').addEventListener('click', function () { go('login'); });
  }

  // ---- ADMIN SETUP (first admin only) -----------------------------------
  // Shown ONLY when no admin exists (getbootstrap.adminExists === false).
  // The first admin is active immediately (server-side). No explanatory line.
  function screenAdminSetup() {
    ensureStyle();
    var app = appEl(); if (!app) return;
    api('getbootstrap', {}).then(function (r) {
      if (r && r.ok && r.adminExists) { go('login'); }
    }).catch(function () {});
    // Reuse the doctor signup form layout with role "admin".
    var otpApi = null, sentKey = '', sending = false, otpShown = false;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML() +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('adminTitle')) + '</h2>' + dotsHTML() +
      '<div class="re-field"><label class="re-label" for="ad-name">' + esc(t('name')) + '</label>' +
        '<input id="ad-name" class="re-input" type="text" autocomplete="name" maxlength="80" placeholder="' + esc(t('enterName')) + '">' +
        '<div class="re-err" id="err-ad-name"></div></div>' +
      phoneFieldHTML('ad', '') +
      emailFieldHTML('ad', 'email', 'enterEmail') +
      '<div id="re-ad-otp" style="display:none"></div>' +
      pinFieldHTML('ad-pin', 'createPin', 'enterCreatePin', 'err-ad-pin') +
      pinFieldHTML('ad-pin2', 'confirmPin', 'enterConfirmPin', 'err-ad-pin2') +
      '<button type="button" class="re-btn re-btn-primary" id="re-ad-create">' + esc(t('createAccount')) + '</button>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div></div></div>';
    wirePhoneField('ad');
    wireLowercaseEmail('ad-email');
    var nameEl = $('ad-name'), pinEl = $('ad-pin'), pin2El = $('ad-pin2');
    [pinEl, pin2El].forEach(function (el) {
      el.addEventListener('input', function () { el.value = el.value.replace(/\D/g, '').slice(0, 8); });
    });
    function details() {
      return {
        name: nameEl.value.trim(),
        phone: readPhone('ad'),
        email: (($('ad-email') || {}).value || '').trim().toLowerCase()
      };
    }
    function maybeSendOtp() {
      var d = details();
      if (d.name.length < 2 || phoneDigits(d.phone).length < 7 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return;
      var key = d.name.toLowerCase() + '|' + d.phone + '|' + d.email;
      if (sending || key === sentKey) return;
      sending = true;
      api('requestsignupcode', { role: 'admin', name: d.name, phone: d.phone, email: d.email }).then(function (r) {
        sending = false;
        if (!r.ok) { routeError(r, { phone: 'err-ad-phone', form: 'err-ad-name' }); return; }
        sentKey = key;
        var otpBox = $('re-ad-otp');
        otpBox.style.display = 'block';
        if (!otpShown) {
          otpShown = true;
          otpApi = mountOtp(otpBox, {
            autoVerify: false,
            sent: { emailed: !!r.emailed, note: r.note || '' },
            onResend: function () { sentKey = ''; maybeSendOtp(); return Promise.resolve({ ok: false }); },
            onEdit: function () {
              if (otpApi) { otpApi.destroy(); otpApi = null; }
              otpBox.style.display = 'none'; otpShown = false; sentKey = '';
              nameEl.focus();
            },
            onComplete: function () { pinEl.focus(); }
          });
        }
        if (otpApi) otpApi.setSent({ emailed: !!r.emailed, note: r.note || '' });
      });
    }
    var deb = null;
    function scheduleSend() { clearTimeout(deb); deb = setTimeout(maybeSendOtp, 700); }
    ['ad-name', 'ad-phone', 'ad-email'].forEach(function (id) {
      var el = $(id); if (el) el.addEventListener('input', scheduleSend);
    });
    $('ad-cc').addEventListener('change', scheduleSend);
    $('re-ad-create').addEventListener('click', function () {
      clearErrs();
      var d = details();
      if (d.name.length < 2) { setErr('err-ad-name', t('nameRequired')); return; }
      if (phoneDigits(d.phone).length < 7) { setErr('err-ad-phone', t('phoneRequired')); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) { setErr('err-ad-email', t('emailRequired')); return; }
      if (!otpApi || !otpShown) { setErr('err-ad-name', t('detailsIncomplete')); maybeSendOtp(); return; }
      var code = otpApi.getCode();
      if (code.length !== 6) { setErr('err-re-otp', t('codeRequired')); otpApi.focus(); return; }
      var pin = pinEl.value, pin2 = pin2El.value;
      if (!validPin(pin)) { setErr('err-ad-pin', t('pinInvalid')); return; }
      if (pin !== pin2) { setErr('err-ad-pin2', t('pinMismatch')); return; }
      var btn = $('re-ad-create'); btn.disabled = true; btn.textContent = '…';
      api('completesignup', { phone: d.phone, pin: pin, code: code }).then(function (r) {
        btn.disabled = false; btn.textContent = t('createAccount');
        if (!r.ok) { routeError(r, { code: 'err-re-otp', phone: 'err-ad-phone', pin: 'err-ad-pin' }); return; }
        toast(t('accountReady'));
        go('login', { phone: d.phone });
      });
    });
    nameEl.focus();
  }

  // ---- registration -----------------------------------------------------
  function register() {
    if (!window.__reEyeBound) {
      window.__reEyeBound = true;
      document.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('[data-eye-for]') : null;
        if (!btn) return;
        var input = $(btn.getAttribute('data-eye-for'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.setAttribute('aria-label', t(show ? 'hidePin' : 'showPin'));
        btn.setAttribute('title', t(show ? 'hidePin' : 'showPin'));
        input.focus();
      });
    }
    var r = RE();
    r.screens = r.screens || {};
    r.screens.welcome = screenWelcome;
    r.screens.login = screenLogin;
    r.screens.signup = screenSignup;
    r.screens.forgotPin = screenForgotPin;
    r.screens.lock = screenLock;
    r.screens.pending = screenPending;
    r.screens.adminSetup = screenAdminSetup;
    // Reusable OTP box for other screens (change-PIN, delete-patient).
    r.mountOtp = mountOtp;
    window.RE = r;
  }
  register();
})();
