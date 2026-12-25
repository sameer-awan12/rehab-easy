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

  var LANGUAGES = [
    ['en', 'English'], ['ur', 'Urdu'], ['roman', 'Roman Urdu'],
    ['ar', 'Arabic'], ['hi', 'Hindi'], ['pa', 'Punjabi'],
    ['ps', 'Pashto'], ['sd', 'Sindhi'], ['bn', 'Bengali'],
    ['tr', 'Turkish'], ['fa', 'Persian'], ['es', 'Spanish'],
    ['fr', 'French'], ['de', 'German'], ['zh', 'Chinese'], ['ru', 'Russian']
  ];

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
      '.re-logo{width:44px;height:44px;flex:0 0 44px;border-radius:50%;background:#ffffff;color:#0F766E;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:800;box-shadow:0 6px 16px rgba(0,0,0,.25)}' +
      '.re-appname{font-size:19px;font-weight:800;letter-spacing:5.5px;color:#fff;margin:0;text-align:left;white-space:nowrap}' +
      '.re-apptag{color:#A7C4C0;font-size:13px;margin:3px 0 0;text-align:left}' +
      '.re-lang-btn{margin-left:auto;position:relative;z-index:1;background:transparent;border:1px solid rgba(204,251,241,.45);color:#CCFBF1;border-radius:999px;padding:7px 13px;font:inherit;font-size:13px;font-weight:700;cursor:pointer;min-height:36px}' +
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
      '.re-lang-list{display:flex;flex-direction:column;gap:6px;max-height:60vh;overflow:auto}' +
      '.re-lang-item{display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;background:#fff;border:1px solid #DCEBE8;border-radius:14px;padding:12px 14px;font-size:15px;cursor:pointer;color:#1E293B;font-family:inherit}' +
      '.re-lang-item.sel{border-color:#0F766E;background:#E8F2F1;font-weight:700}' +
      '.re-overlay{position:fixed;inset:0;background:rgba(6,24,22,.55);display:flex;align-items:flex-end;justify-content:center;z-index:9999}' +
      '.re-sheet{background:#fff;border-radius:24px 24px 0 0;width:100%;max-width:480px;padding:20px;max-height:80vh;overflow:auto}' +
      '.re-sheet h3{margin:0 0 14px;font-size:18px;color:#1E293B}' +
      '.re-splash{position:fixed;inset:0;background:#0F2E2B;display:flex;align-items:center;justify-content:center;z-index:10000;transition:opacity .45s ease}' +
      '.re-splash.hide{opacity:0;pointer-events:none}' +
      '.re-splash .re-logo{width:84px;height:84px;flex-basis:84px;font-size:44px;animation:re-spin 1.6s ease-in-out}' +
      '@keyframes re-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}' +
      '.re-banner-slot{margin-top:auto;padding-top:14px}' +
      /* Short screens: shrink so the front still fits one page. */
      '@media (max-height:720px){.re-front-head{padding:16px 22px 24px}.re-front-body{padding:12px 22px 14px}.re-h{font-size:27px}.re-dots{margin-bottom:10px}.re-input,.re-flagbox{min-height:48px}.re-btn{min-height:50px}.re-field{margin-bottom:4px}}' +
      '@media (max-height:600px){.re-front-head{padding:12px 20px 18px;border-radius:0 0 20px 52px}.re-logo{width:38px;height:38px;flex-basis:38px;font-size:20px}.re-appname{font-size:16px;letter-spacing:4px}.re-h{font-size:24px}.re-or{margin:6px 0}.re-google{min-height:44px}}' +
      /* Dark theme (manual or system): same teal header, dark body. */
      'html[data-theme="dark"] .re-auth{color:#F2FAF9;background:linear-gradient(180deg,#0F2E2B 0%,#0B2724 60%,#081F1D 100%)}' +
      'html[data-theme="dark"] .re-front-body{background-image:radial-gradient(rgba(94,234,212,.12) 1.2px,transparent 1.3px)}' +
      'html[data-theme="dark"] .re-h,html[data-theme="dark"] .re-label,html[data-theme="dark"] .re-choice b{color:#F2FAF9}' +
      'html[data-theme="dark"] .re-card,html[data-theme="dark"] .re-input,html[data-theme="dark"] .re-flagbox,html[data-theme="dark"] .re-otp-box,html[data-theme="dark"] .re-choice,html[data-theme="dark"] .re-lang-item{background:#16423E;border-color:rgba(204,251,241,.25);color:#F2FAF9}' +
      'html[data-theme="dark"] .re-cc{color:#F2FAF9}' +
      'html[data-theme="dark"] .re-btn-ghost{background:transparent;color:#5EEAD4;border-color:rgba(94,234,212,.45)}' +
      'html[data-theme="dark"] .re-btn-link{color:#5EEAD4}' +
      'html[data-theme="dark"] .re-sub,html[data-theme="dark"] .re-muted,html[data-theme="dark"] .re-register-row,html[data-theme="dark"] .re-otp-line,html[data-theme="dark"] .re-count,html[data-theme="dark"] .re-or{color:#A7C4C0}' +
      'html[data-theme="dark"] .re-sheet{background:#16423E}' +
      'html[data-theme="dark"] .re-sheet h3{color:#F2FAF9}' +
      'html[data-theme="dark"] .re-lang-item.sel{background:#123B37}' +
      '@media (prefers-color-scheme:dark){html:not([data-theme="light"]) .re-auth{color:#F2FAF9;background:linear-gradient(180deg,#0F2E2B 0%,#0B2724 60%,#081F1D 100%)}' +
      'html:not([data-theme="light"]) .re-front-body{background-image:radial-gradient(rgba(94,234,212,.12) 1.2px,transparent 1.3px)}' +
      'html:not([data-theme="light"]) .re-h,html:not([data-theme="light"]) .re-label,html:not([data-theme="light"]) .re-choice b{color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-card,html:not([data-theme="light"]) .re-input,html:not([data-theme="light"]) .re-flagbox,html:not([data-theme="light"]) .re-otp-box,html:not([data-theme="light"]) .re-choice,html:not([data-theme="light"]) .re-lang-item{background:#16423E;border-color:rgba(204,251,241,.25);color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-cc{color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-btn-ghost{background:transparent;color:#5EEAD4;border-color:rgba(94,234,212,.45)}' +
      'html:not([data-theme="light"]) .re-btn-link{color:#5EEAD4}' +
      'html:not([data-theme="light"]) .re-sub,html:not([data-theme="light"]) .re-muted,html:not([data-theme="light"]) .re-register-row,html:not([data-theme="light"]) .re-otp-line,html:not([data-theme="light"]) .re-count,html:not([data-theme="light"]) .re-or{color:#A7C4C0}' +
      'html:not([data-theme="light"]) .re-sheet{background:#16423E}' +
      'html:not([data-theme="light"]) .re-sheet h3{color:#F2FAF9}' +
      'html:not([data-theme="light"]) .re-lang-item.sel{background:#123B37}}';
    var s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = css;
    document.head.appendChild(s);
  }

  function logoSVG() {
    // Circular white R logo (theme-aware: white circle on the deep
    // teal header in both light and dark).
    return 'R';
  }

  // Deep teal curved header: circular white R logo left, spaced
  // REHAB EASY, tagline under it, small Language button right.
  function headerHTML(withLang) {
    return '<header class="re-front-head"><div class="re-brand-row">' +
      '<div class="re-logo" aria-hidden="true">' + logoSVG() + '</div>' +
      '<div><h1 class="re-appname">REHAB EASY</h1>' +
      '<p class="re-apptag">' + esc(t('appTag')) + '</p></div>' +
      (withLang ? '<button type="button" class="re-lang-btn" id="re-choose-lang">' + esc(t('language')) + '</button>' : '') +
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
  function showLanguagePopup(onPick) {
    var cur = '';
    try { cur = localStorage.getItem(LS_LANG) || 'en'; } catch (e) { cur = 'en'; }
    var items = LANGUAGES.map(function (l) {
      return '<button type="button" class="re-lang-item' + (l[0] === cur ? ' sel' : '') + '" data-lang="' + l[0] + '">' +
        '<span>' + esc(l[1]) + '</span>' + (l[0] === cur ? '<span>✓</span>' : '') + '</button>';
    }).join('');
    var o = showSheet(t('chooseLanguage'), '<div class="re-lang-list">' + items + '</div>');
    o.addEventListener('click', function (e) {
      var b = e.target.closest('[data-lang]'); if (!b) return;
      var code = b.getAttribute('data-lang');
      try { localStorage.setItem(LS_LANG, code); } catch (err) {}
      setState({ language: code });
      // Apply live: RE.setLang persists (shell key), sets lang/dir and
      // re-renders the current screen. Safe here — the popup is only
      // opened from the welcome screen, so no in-progress form state
      // exists to lose. Without this the pick applied only on next boot.
      try { if (typeof RE().setLang === "function") RE().setLang(code); } catch (e) {}
      closeOverlay();
      toast(t('langSaved'));
      if (typeof onPick === 'function') onPick(code);
    });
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
  // device has no token and gets the normal Login / Sign Up welcome.
  // (The 1-hour rule is separate: a live session <1h opens directly
  // and >1h shows the lock screen; neither path reaches welcome.)
  function maybeSplash() {
    var firstOpen = false;
    try { firstOpen = !sessionStorage.getItem(LS_SPLASH); } catch (e) { firstOpen = true; }
    if (!firstOpen) return;
    var sp = document.createElement('div');
    sp.className = 're-splash';
    sp.innerHTML = '<div class="re-logo">' + logoSVG() + '</div>';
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

  function screenNormalWelcome() {
    var app = appEl(); if (!app) return;
    app.innerHTML =
      '<div class="re-auth">' + headerHTML(true) +
      '<div class="re-front-body">' +
      '<h2 class="re-h">' + esc(t('welcome')) + '</h2>' + dotsHTML() +
      '<div style="display:flex;flex-direction:column;gap:12px;margin-top:8px">' +
        '<button type="button" class="re-btn re-btn-primary" id="re-go-login">' + esc(t('login')) + '</button>' +
        '<button type="button" class="re-btn re-btn-ghost" id="re-go-signup">' + esc(t('signup')) + '</button>' +
      '</div>' +
      '<div class="re-banner-slot">' + wantAppBanner() + '</div>' +
      '</div></div>';
    $('re-go-login').addEventListener('click', function () { go('login'); });
    $('re-go-signup').addEventListener('click', function () { go('signup'); });
    $('re-choose-lang').addEventListener('click', function () { showLanguagePopup(); });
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
      '<div class="re-auth">' + headerHTML(true) +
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
    $('re-choose-lang').addEventListener('click', function () { showLanguagePopup(); });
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
      '<div class="re-auth">' + headerHTML(true) +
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
    $('re-choose-lang').addEventListener('click', function () { showLanguagePopup(); });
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
      '<div class="re-auth">' + headerHTML(false) +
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
      '<div class="re-auth">' + headerHTML(false) +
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
      '<div class="re-auth">' + headerHTML(false) +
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
      '<div class="re-auth">' + headerHTML(false) +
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
      '<div class="re-auth">' + headerHTML(false) +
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
      '<div class="re-auth">' + headerHTML(false) +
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
