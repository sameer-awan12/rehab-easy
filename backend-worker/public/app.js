/* ============================================================
   Rehab Easy — app shell (app.js)
   Owns: RE namespace, API client, router, session (1-hour
   inactivity lock), theme/language, bottom nav, toast/dialog,
   welcome/lock screens are owned by auth.js; app.js registers
   minimal fallbacks only if auth.js failed to load (see
   RE.ensureAuthFallbackScreens).
   Feature modules (auth.js, doctor.js, admin.js, patient.js,
   settings.js) register their screens on RE.screens — see the
   SCREEN CONTRACT at the bottom of this file.
   No secrets of any kind are stored or written by this file.
   ============================================================ */
(function () {
  "use strict";

  var RE = window.RE || {};
  window.RE = RE;

  /* ---------------- constants ---------------- */
  RE.SESSION_KEY = "rehab-easy-session";
  RE.THEME_KEY = "rehab-easy-theme";
  RE.LANG_KEY = "rehab-easy-lang";
  /** Client-side session: valid 1 hour from LAST ACTIVITY (not login). */
  RE.SESSION_TIMEOUT_MS = 60 * 60 * 1000;
  /** Screens on which the bottom nav is hidden. */
  RE.AUTH_SCREENS = ["welcome", "login", "signup", "lock", "forgotPin"];
  /** Home screen per role — first registered candidate wins in
   *  RE.goHome(): doctor "home", admin "adminHome", patient "myRecord". */
  RE.HOME_BY_ROLE = { doctor: "home", admin: "adminHome", patient: "myRecord" };

  /* ---------------- state ---------------- */
  RE.state = {
    token: null,      // server session token (1-hour sliding, server-side;
                    // PIN-only re-entry while it expired < 24h ago)
    user: null,       // publicUser object from the API: { id, role, name, phone, email, status, ... }
    role: null,       // "admin" | "doctor" | "patient"
    lang: "en",
    theme: "dark",
    screen: null,
    params: null,
    locked: false,    // true while the PIN-only lock screen is showing
  };

  /* Screen registry. Feature modules add to this, e.g.
     RE.screens.login = function (params) { ... } */
  RE.screens = RE.screens || {};

  /* ---------------- tiny helpers ---------------- */
  RE.el = function (html) {
    var tpl = document.createElement("template");
    tpl.innerHTML = String(html).trim();
    return tpl.content.firstElementChild;
  };

  RE.escape = function (s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  };

  /** i18n lookup via RE.I18N (i18n.js). English fallback, then the
   *  `fallback` arg (if given), then the key itself. */
  RE.t = function (key, vars, fallback) {
    var dict = (window.RE && RE.I18N) || {};
    var lang = RE.state.lang || "en";
    var found = (dict[lang] && dict[lang][key] != null) || (dict.en && dict.en[key] != null);
    var s = found
      ? ((dict[lang] && dict[lang][key] != null) ? dict[lang][key] : dict.en[key])
      : (fallback != null ? fallback : key);
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = String(s).split("{" + k + "}").join(String(vars[k]));
      });
    }
    return s;
  };

  /** Greeting word is always "Salam" — never "Hello". */
  RE.greet = function (name) {
    var first = String(name || "").trim().split(/\s+/)[0];
    return first ? "Salam, " + first : RE.t("patient.greeting");
  };

  /* ---------------- API client ---------------- */
  /**
   * RE.api(action, body) -> Promise<parsed JSON>
   * POST /api/<action> as JSON. Sends the stored token both in
   * body.token and as an Authorization: Bearer header.
   * On { ok:false } it THROWS an Error whose message is the server's
   * specific error verbatim (err.error / err.data hold the full body,
   * err.status the HTTP status). Screens must show err.message as-is —
   * never replace it with a generic message.
   * Transport failure (no response at all) throws an Error saying the
   * server could not be reached; that is the only non-server message.
   * A successful call refreshes the 1-hour lastActivity clock.
   */
  RE.api = async function (action, body) {
    var payload = Object.assign({}, body || {});
    if (RE.state.token) payload.token = RE.state.token;
    var res;
    try {
      res = await fetch("/api/" + action, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(RE.state.token ? { Authorization: "Bearer " + RE.state.token } : {}),
        },
        body: JSON.stringify(payload),
      });
    } catch (e) {
      var netErr = new Error(RE.t("couldNotReachServer"));
      netErr.status = 0;
      throw netErr;
    }
    var data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok || data.ok === false) {
      var err = new Error(data.error || RE.t("somethingWrongContactAdmin"));
      err.status = res.status;
      err.error = data.error || err.message;
      err.data = data; // full server body: { ok:false, error, locked?, errorCode?, ... }
      throw err;
    }
    RE.touchActivity();
    return data;
  };

  /* ---------------- session ---------------- */
  RE.loadStoredSession = function () {
    try {
      var raw = localStorage.getItem(RE.SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  };

  RE.saveSession = function () {
    if (!RE.state.token) return;
    try {
      localStorage.setItem(RE.SESSION_KEY, JSON.stringify({
        token: RE.state.token,
        user: RE.state.user,
        loginAt: RE.state.loginAt || Date.now(),
        lastActivity: RE.state.lastActivity || Date.now(),
      }));
    } catch (e) { /* storage full/blocked: session just won't survive reload */ }
  };

  /** Start (or replace) a session after loginverify returns { token, user }. */
  RE.setSession = function (token, user) {
    RE.state.token = token || null;
    RE.state.user = user || null;
    RE.state.role = user ? user.role : null;
    RE.state.locked = false;
    RE.state.loginAt = Date.now();
    RE.state.lastActivity = Date.now();
    RE.saveSession();
    if (user) RE.applyAccountPrefs(user);
  };

  /** Clear the local session entirely (logout / switch account / dead token). */
  RE.clearSession = function () {
    RE.state.token = null;
    RE.state.user = null;
    RE.state.role = null;
    RE.state.locked = false;
    RE.state.loginAt = null;
    RE.state.lastActivity = null;
    try { localStorage.removeItem(RE.SESSION_KEY); } catch (e) {}
    // auth.js session token goes too, so a logout really ends the
    // local session. re_device_token (and the remembered name in
    // re_user) are deliberately KEPT: the trusted device must still
    // get the Welcome "Salam, <name>" + PIN-only screen after logout.
    // Only "Use another account" forgets the device completely.
    try {
      localStorage.removeItem("re_token");
      localStorage.removeItem("re_token_expires_at");
    } catch (e) {}
  };

  /** Refresh the 1-hour inactivity clock; called on every successful API call. */
  RE.touchActivity = function () {
    if (!RE.state.token) return;
    RE.state.lastActivity = Date.now();
    RE.saveSession();
  };

  RE.sessionAgeMs = function () {
    if (!RE.state.lastActivity) return Infinity;
    return Date.now() - RE.state.lastActivity;
  };

  RE.isSessionExpired = function () {
    return !RE.state.token || RE.sessionAgeMs() > RE.SESSION_TIMEOUT_MS;
  };

  /**
   * Full logout: ends the server session too, then shows welcome.
   * NOTE: this is NOT what the 1-hour expiry does — expiry keeps the
   * server token so the lock screen can unlock with PIN only.
   */
  RE.logout = async function () {
    try { await RE.api("logout", {}); } catch (e) { /* already dead: still clear locally */ }
    RE.clearSession();
    RE.go("welcome");
  };

  /* ---------------- theme + language ---------------- */
  /** Default theme follows the phone/system theme; a manual Dark/Light
   *  choice is stored and wins on later visits. */
  RE.systemTheme = function () {
    try {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark" : "light";
    } catch (e) { return "light"; }
  };

  RE.setTheme = function (theme, sync) {
    theme = theme === "light" ? "light" : "dark";
    RE.state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(RE.THEME_KEY, theme);
      var phone = RE.state.user && RE.state.user.phone;
      if (phone) localStorage.setItem(RE.THEME_KEY + ":" + phone, theme);
    } catch (e) {}
    // Sync to the server when signed in (fire-and-forget; a failure
    // must never block the theme switch). Pass sync=false when just
    // applying a stored value (boot / login), not changing it.
    if (RE.state.token && sync !== false) {
      try { RE.api("updatesettings", { mode: theme }).catch(function () {}); } catch (e) {}
    }
    return theme;
  };

  RE.setLang = function (lang, sync) {
    if (!RE.I18N || !RE.I18N[lang]) lang = "en";
    RE.state.lang = lang;
    document.documentElement.setAttribute("lang", lang === "roman" ? "ur" : lang);
    var rtl = (RE.RTL_LANGS || ["ur", "ar", "fa"]).indexOf(lang) !== -1;
    document.documentElement.setAttribute("dir", rtl ? "rtl" : "ltr");
    try { localStorage.setItem(RE.LANG_KEY, RE.state.lang); } catch (e) {}
    if (RE.state.token && sync !== false) {
      try { RE.api("updatesettings", { language: lang }).catch(function () {}); } catch (e) {}
    }
    if (RE.state.screen) RE.go(RE.state.screen, RE.state.params || {});
    return RE.state.lang;
  };

  /** Apply stored prefs: per-account theme wins, then global, then dark. */
  RE.applyAccountPrefs = function (user) {
    var phone = user && user.phone;
    var theme = null, lang = null;
    try {
      if (phone) theme = localStorage.getItem(RE.THEME_KEY + ":" + phone);
      theme = theme || localStorage.getItem(RE.THEME_KEY);
      lang = localStorage.getItem(RE.LANG_KEY);
    } catch (e) {}
    // No saved manual choice -> follow the system theme. (The server
    // mode column defaults to "dark" for every account, so it cannot
    // tell a real choice from the default and is not used here.)
    if (!lang && user && user.language) lang = user.language;
    RE.setTheme(theme || RE.systemTheme(), false);
    RE.state.lang = lang || "en";
    document.documentElement.setAttribute("lang", RE.state.lang === "roman" ? "ur" : RE.state.lang);
    var rtl = (RE.RTL_LANGS || ["ur", "ar", "fa"]).indexOf(RE.state.lang) !== -1;
    document.documentElement.setAttribute("dir", rtl ? "rtl" : "ltr");
  };

  /* ---------------- toast + dialog ---------------- */
  RE.toast = function (msg, ms) {
    var root = document.getElementById("toast-root");
    if (!root) return;
    var el = RE.el('<div class="toast"></div>');
    el.textContent = String(msg);
    root.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, ms || 3500);
  };

  /**
   * RE.showDialog({ title, body, actions }) -> Promise<action value | null>
   * body: HTML string (already escaped by the caller where needed).
   * actions: [{ label, value, kind: "primary" | "ghost" | "danger" }].
   * Resolves with the clicked action's value, or null on backdrop/Esc.
   */
  RE.showDialog = function (opts) {
    opts = opts || {};
    var root = document.getElementById("dialog-root");
    return new Promise(function (resolve) {
      var done = false;
      function finish(value) {
        if (done) return;
        done = true;
        root.innerHTML = "";
        document.removeEventListener("keydown", onKey, true);
        resolve(value);
      }
      function onKey(e) { if (e.key === "Escape") finish(null); }
      var backdrop = RE.el('<div class="dialog-backdrop"></div>');
      var dialog = RE.el('<div class="dialog" role="dialog" aria-modal="true"></div>');
      if (opts.title) {
        var h = RE.el("<h2></h2>");
        h.textContent = opts.title;
        dialog.appendChild(h);
      }
      if (opts.body) {
        var b = RE.el('<div class="dialog-body"></div>');
        b.innerHTML = opts.body;
        dialog.appendChild(b);
      }
      var actionsEl = RE.el('<div class="dialog-actions"></div>');
      (opts.actions || [{ label: RE.t("ok"), value: true, kind: "primary" }]).forEach(function (a) {
        var btn = RE.el('<button type="button" class="btn btn-' + (a.kind || "primary") + '"></button>');
        btn.textContent = a.label;
        btn.addEventListener("click", function () { finish(a.value); });
        actionsEl.appendChild(btn);
      });
      dialog.appendChild(actionsEl);
      backdrop.appendChild(dialog);
      backdrop.addEventListener("click", function (e) { if (e.target === backdrop) finish(null); });
      root.innerHTML = "";
      root.appendChild(backdrop);
      document.addEventListener("keydown", onKey, true);
      var firstBtn = dialog.querySelector("button");
      if (firstBtn) firstBtn.focus();
    });
  };

  /* ---------------- bottom nav ---------------- */
  RE.renderNav = function (role) {
    role = role || RE.currentRole();
    var nav = document.getElementById("nav");
    var frame = document.getElementById("app-frame");
    var app = document.getElementById("app");
    var screen = RE.state.screen;
    var isAuth = RE.AUTH_SCREENS.indexOf(screen) !== -1 || !RE.state.token || RE.state.locked;
    if (isAuth || !nav) {
      if (nav) nav.hidden = true;
      if (frame) frame.classList.remove("wide");
      if (app) app.classList.add("no-nav");
      return;
    }
    var tabs;
    if (role === "patient") {
      tabs = [
        { screen: "myRecord", icon: "\u2764", label: RE.t("myRecord", null, RE.t("navMyRecord")) },
        { screen: "profile", icon: "\u263A", label: RE.t("profile") },
        { screen: "settings", icon: "\u2699", label: RE.t("settings") },
      ];
    } else {
      // Doctor + Admin: 4 tabs. (Admin's home screen is "adminHome".)
      tabs = [
        { screen: role === "admin" ? "adminHome" : "home", icon: "\u2302", label: RE.t("home") },
        { screen: "patients", icon: "\u263A", label: RE.t("patients") },
        { screen: "profile", icon: "\u263B", label: RE.t("profile") },
        { screen: "settings", icon: "\u2699", label: RE.t("settings") },
      ];
    }
    nav.innerHTML = "";
    // Active tab: match the resolved screen name too (e.g. the Home
    // tab is "home" but the rendered screen is "doctorHome").
    var activeGroups = {
      home: ["home", "doctorHome", "adminHome"],
      profile: ["profile", "doctorProfile", "patientProfile"],
      myRecord: ["myRecord", "myrecord", "patientRecord"],
    };
    tabs.forEach(function (tab) {
      var btn = RE.el('<button type="button" class="nav-tab"></button>');
      btn.setAttribute("data-screen", tab.screen);
      var group = activeGroups[tab.screen] || [tab.screen];
      var isActive = group.indexOf(screen) !== -1;
      if (isActive) btn.classList.add("active");
      btn.setAttribute("aria-current", isActive ? "page" : "false");
      var icon = RE.el('<span class="nav-icon" aria-hidden="true"></span>');
      icon.textContent = tab.icon;
      var label = RE.el('<span class="nav-label"></span>');
      label.textContent = tab.label;
      btn.appendChild(icon);
      btn.appendChild(label);
      btn.addEventListener("click", function () { RE.go(tab.screen); });
      nav.appendChild(btn);
    });
    nav.hidden = false;
    if (frame) frame.classList.add("wide");
    if (app) app.classList.remove("no-nav");
  };

  /* Screen-name aliases: reconciles the names different modules use
     (e.g. settings.js navigates to "admin", admin.js registers
     "adminPanel"; auth.js registers "forgotPin"; patient.js registers
     "myRecord"). Applied only when the requested name is NOT
     registered but the alias is. "home"/"profile" are resolved
     role-aware inside RE.go (doctorHome / doctorProfile, etc.). */
  RE.SCREEN_ALIASES = { admin: "adminPanel", myrecord: "myRecord", record: "patientRecord", forgot: "forgotPin" };

  /** Effective role: RE.state.role, falling back to the logged-in
   *  user's role. auth.js saveSession() sets token+user but historically
   *  not role, so right after a fresh login RE.state.role can be null
   *  while the user is known — the nav and the home/profile resolver
   *  must still pick the right tabs, otherwise "home" resolves to the
   *  unregistered plain "home" screen and the router falls back to
   *  welcome (looks exactly like being logged out). */
  RE.currentRole = function () {
    return RE.state.role || (RE.state.user && RE.state.user.role) || null;
  };

  /* Role-aware resolution for the generic names "home" and "profile":
     doctor.js registers doctorHome/doctorProfile, admin.js adminHome,
     patient.js myRecord/patientProfile — there is no plain "home" or
     "profile" screen. Returns the first registered candidate. */
  RE.resolveScreen = function (screen) {
    if (screen === "home") {
      var homes = { doctor: ["doctorHome", "home"], admin: ["adminHome", "home"], patient: ["myRecord", "myrecord", "patientRecord", "home"] };
      var hlist = homes[RE.currentRole()] || ["home"];
      for (var i = 0; i < hlist.length; i++) {
        if (typeof RE.screens[hlist[i]] === "function") return hlist[i];
      }
      return "home";
    }
    if (screen === "profile") {
      var profs = { doctor: ["doctorProfile", "profile"], patient: ["patientProfile", "profile"], admin: ["adminProfile", "profile"] };
      var plist = profs[RE.currentRole()] || ["profile"];
      for (var j = 0; j < plist.length; j++) {
        if (typeof RE.screens[plist[j]] === "function") return plist[j];
      }
      return "profile";
    }
    return screen;
  };

  /* ---------------- router ---------------- */
  /**
   * RE.go(screen, params): render RE.screens[screen](params) into #app.
   * Unknown screen -> welcome. Each screen function renders into #app
   * and binds its own events; it may be async.
   */
  RE.go = function (screen, params) {
    screen = RE.resolveScreen(screen);
    var fn = RE.screens[screen];
    if (typeof fn !== "function" && RE.SCREEN_ALIASES[screen]) {
      screen = RE.SCREEN_ALIASES[screen];
      fn = RE.screens[screen];
    }
    if (typeof fn !== "function") {
      screen = "welcome";
      fn = RE.screens.welcome;
    }
    RE.state.screen = screen;
    RE.state.params = params || null;
    var app = document.getElementById("app");
    if (app) {
      app.innerHTML = "";
      window.scrollTo(0, 0);
    }
    try {
      var out = fn(params || {});
      if (out && typeof out.catch === "function") {
        out.catch(function (e) {
          if (app) {
            var card = RE.el('<div class="card"></div>');
            var p = RE.el("<p></p>");
            p.textContent = (e && e.message) || RE.t("error");
            card.appendChild(p);
            app.appendChild(card);
          }
        });
      }
    } catch (e) {
      if (app) {
        var card2 = RE.el('<div class="card"></div>');
        var p2 = RE.el("<p></p>");
        p2.textContent = (e && e.message) || RE.t("error");
        card2.appendChild(p2);
        app.appendChild(card2);
      }
    }
    RE.renderNav(RE.state.role);
  };

  /** Home screen for the current role (after login / unlock / resume).
   *  Tries each registered candidate in order — modules name their
   *  home screens differently (doctor: "home", admin: "adminHome",
   *  patient: "myRecord"). */
  RE.goHome = function () {
    var candidates = { doctor: ["doctorHome", "home"], admin: ["adminHome", "home"], patient: ["myRecord", "myrecord", "patientRecord", "home"] };
    var list = candidates[RE.currentRole()] || ["home"];
    for (var i = 0; i < list.length; i++) {
      if (typeof RE.screens[list[i]] === "function") { RE.go(list[i]); return; }
    }
    RE.go(list[0]); // not registered yet: router falls back to welcome
  };

  /* ---------------- session expiry → lock screen ---------------- */
  /**
   * If the stored session is older than 1h of inactivity, show the
   * PIN-only lock screen. The server token is KEPT in storage on
   * purpose: `unlockwithpin` needs it as `oldToken` (it authenticates the
   * request), and the server session itself is 1-hour sliding
   * (unlock works while it expired < 24h ago). We never call
   * `logout` here — that would delete the server session and make
   * PIN-only unlock impossible.
   */
  RE.checkSessionExpiry = function () {
    if (!RE.state.token || RE.state.locked) return false;
    if (RE.isSessionExpired()) {
      RE.state.locked = true;
      RE.go("lock", { phone: RE.state.user ? RE.state.user.phone : "" });
      return true;
    }
    return false;
  };

  /* ------------- fallback auth screens (welcome + lock) ------------- */
  /**
   * auth.js OWNS the `welcome` and `lock` screens (it loads after this
   * file and registers the full versions). This function only registers
   * MINIMAL fallbacks, and ONLY when auth.js failed to load — so exactly
   * one definition of each screen ever exists (T3 #30). Called at the
   * start of RE.boot(), i.e. after every script has had a chance to
   * register. The fallback lock uses the REAL backend contract
   * (src/index.js `unlockwithpin` reads ONLY { pin, oldToken } — it
   * ignores body.token, the Authorization header and `phone`), and
   * adopts the fresh token via RE.setSession (same pattern as
   * settings.js Change-PIN step 1).
   */
  RE.ensureAuthFallbackScreens = function () {
    if (typeof RE.screens.welcome !== "function") {
      RE.screens.welcome = function () {
        var app = document.getElementById("app");
        if (!app) return;
        app.innerHTML =
          '<div class="screen-auth center">' +
          '<h1 class="brand-name" style="margin:12px 0 4px"' + '>' + RE.t("appName") + '<' + '/h1>' +
          '<p class="muted">' + RE.escape(RE.t("tagline")) + '</p>' +
          '<h2 style="margin-top:20px"' + '>' + RE.t("patient.greeting") + '<' + '/h2>' +
          '<div style="margin-top:20px;display:flex;flex-direction:column;gap:10px">' +
          '<button type="button" class="btn btn-primary" id="fb-go-login"' + '>' + RE.t("logInCap") + '<' + '/button>' +
          '<button type="button" class="btn btn-ghost" id="fb-go-signup"' + '>' + RE.t("signup") + '<' + '/button>' +
          '</div>' +
          '<p class="muted" style="margin-top:24px">Rehab Easy &copy; 2026</p>' +
          '</div>';
        var l = document.getElementById("fb-go-login");
        if (l) l.addEventListener("click", function () { RE.go("login"); });
        var s = document.getElementById("fb-go-signup");
        if (s) s.addEventListener("click", function () { RE.go("signup"); });
      };
    }
    if (typeof RE.screens.lock !== "function") {
      RE.screens.lock = function (params) {
        params = params || {};
        var phone = params.phone || (RE.state.user && RE.state.user.phone) || "";
        var name = (RE.state.user && RE.state.user.name) || "";
        var app = document.getElementById("app");
        if (!app) return;
        app.innerHTML =
          '<div class="screen-auth center">' +
          '<h1 class="brand-name" style="margin:12px 0 4px"' + '>' + RE.t("appName") + '<' + '/h1>' +
          '<h2 style="margin-top:20px">' + RE.escape(RE.greet(name)) + '</h2>' +
          '<p class="muted"' + '>' + RE.t("enterPinContinue") + '<' + '/p>' +
          '<label for="fb-lock-pin" style="text-align:left"' + '>' + RE.t("pin") + '<' + '/label>' +
          '<input id="fb-lock-pin" type="password" inputmode="numeric" pattern="[0-9]*" ' +
          'maxlength="8" autocomplete="current-password" placeholder="' + RE.escape(RE.t("enterYourPin")) + '">' +
          '<p class="field-error" id="fb-lock-error" role="alert"></p>' +
          '<button type="button" class="btn btn-primary" id="fb-lock-submit"' + '>' + RE.t("unlock") + '<' + '/button>' +
          '<button type="button" class="link-btn" id="fb-lock-switch"' + '>' + RE.t("useDifferentAccount") + '<' + '/button>' +
          (typeof RE.screens.forgotPin === "function"
            ? '<br><button type="button" class="link-btn" id="fb-lock-forgot"' + '>' + RE.t("forgotPinBtn") + '<' + '/button>'
            : "") +
          '</div>';
        var pinInput = document.getElementById("fb-lock-pin");
        var errEl = document.getElementById("fb-lock-error");
        var submit = document.getElementById("fb-lock-submit");
        if (pinInput) pinInput.focus();
        function doUnlock() {
          var pin = pinInput ? pinInput.value : "";
          if (!pin || pin.length < 4) {
            if (errEl) errEl.textContent = RE.t("pleaseEnterPin");
            return;
          }
          if (submit) { submit.disabled = true; submit.textContent = "Unlocking\u2026"; }
          // Exact backend shape: { pin, oldToken }. RE.api also injects
          // body.token + an Authorization header; the backend ignores
          // both for this action, so they are harmless here.
          RE.api("unlockwithpin", { pin: pin, oldToken: RE.state.token || "" }).then(function (res) {
            if (submit) { submit.disabled = false; submit.textContent = RE.t("unlock"); }
            if (res && res.token) RE.setSession(res.token, RE.state.user);
            RE.state.locked = false;
            RE.touchActivity();
            RE.saveSession();
            RE.goHome();
          }).catch(function (err) {
            if (submit) { submit.disabled = false; submit.textContent = RE.t("unlock"); }
            // Server session itself is gone (e.g. PIN was reset
            // elsewhere): no PIN can unlock it — back to full login.
            if (err && err.status === 401) {
              RE.clearSession();
              RE.toast(err.message);
              RE.go("welcome");
              return;
            }
            // Specific server error, verbatim (tries-left / 15-min lock).
            if (errEl) errEl.textContent = (err && err.message) || RE.t("error");
            if (pinInput) { pinInput.value = ""; pinInput.focus(); }
          });
        }
        if (submit) submit.addEventListener("click", doUnlock);
        if (pinInput) pinInput.addEventListener("keydown", function (e) { if (e.key === "Enter") doUnlock(); });
        var sw = document.getElementById("fb-lock-switch");
        if (sw) sw.addEventListener("click", function () { try { localStorage.removeItem("re_device_token"); localStorage.removeItem("re_phone"); } catch (e) {} RE.clearSession(); RE.go("welcome"); });
        var fb = document.getElementById("fb-lock-forgot");
        if (fb) fb.addEventListener("click", function () { RE.go("forgotPin", { phone: phone }); });
      };
    }
  };

  /* ------------- contact icons + mint banner (shared) -------------
   * Contact opens directly from icons only (WhatsApp / Call / Email).
   * The full number and email text are NEVER shown in the UI; they
   * exist only inside the link targets below. */
  var OWNER_WA_LINK = "https://wa.me/923394126983";
  var OWNER_TEL_LINK = "tel:+923394126983";
  var OWNER_MAIL_LINK = "mailto:rehabeasyapp@gmail.com";
  var FORMSPREE_ENDPOINT = "https://formspree.io/f/xyejblrn";

  var ICONS = {
    bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.5 14.4c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.25-.46-2.39-1.47-.88-.79-1.47-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.5 0 1.47 1.07 2.9 1.22 3.1.15.2 2.1 3.2 5.1 4.49.71.31 1.27.49 1.7.63.72.23 1.37.2 1.88.12.58-.09 1.76-.72 2.01-1.42.25-.7.25-1.29.17-1.42-.07-.13-.27-.2-.57-.35M12.04 21.79h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 1 1 8.38 4.63m0-21.79C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.54 0 11.88-5.34 11.88-11.9C23.92 5.34 18.58 0 12.04 0"/></svg>',
    call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    backup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  };
  RE.icons = ICONS;

  RE.contactIconsHTML = function () {
    return '<div class="re-contact-icons">' +
      '<a class="re-contact-icon" href="' + OWNER_WA_LINK + '" target="_blank" rel="noopener" aria-label="' + RE.escape(RE.t("whatsapp")) + '" title="' + RE.escape(RE.t("whatsapp")) + '">' + ICONS.whatsapp + "</a>" +
      '<a class="re-contact-icon" href="' + OWNER_TEL_LINK + '" aria-label="' + RE.escape(RE.t("call")) + '" title="' + RE.escape(RE.t("call")) + '">' + ICONS.call + "</a>" +
      '<a class="re-contact-icon" href="' + OWNER_MAIL_LINK + '" aria-label="' + RE.escape(RE.t("email")) + '" title="' + RE.escape(RE.t("email")) + '">' + ICONS.mail + "</a>" +
      "</div>";
  };

  /* Mint banner: only "Contact us" is underlined and linked. */
  RE.wantAppBannerHTML = function () {
    return '<p class="re-want-app"><span>' + RE.escape(RE.t("wantAppLike")) +
      '</span> <a href="https://sameerawan.online" target="_blank" rel="noopener">' +
      RE.escape(RE.t("contactUsLower")) + "</a></p>";
  };

  /* ------------- notifications (real derived list) -------------
   * Built fresh from server data every time; nothing is invented and
   * no push notification is claimed. Admin: pending doctors, doctor
   * access ending within 7 days, new queries. Doctor: account
   * status, access ending/ended, backup due. Patient: current and
   * upcoming treatment weeks only. */
  RE.bellHTML = function () {
    return '<button type="button" class="re-bell" data-re-bell="1" aria-label="' +
      RE.escape(RE.t("notifications")) + '" title="' +
      RE.escape(RE.t("notifications")) + '">' + ICONS.bell +
      '<span class="re-bell-badge" data-re-bell-badge hidden></span></button>';
  };

  RE.bindBell = function (root) {
    var scope = root || document;
    scope.querySelectorAll("[data-re-bell]").forEach(function (btn) {
      if (btn.getAttribute("data-re-bell-bound")) return;
      btn.setAttribute("data-re-bell-bound", "1");
      btn.addEventListener("click", function () { RE.go("notifications"); });
    });
    RE.refreshBellBadge();
  };

  function fmtDay(ms) {
    if (!ms) return "";
    var d = new Date(typeof ms === "string" && ms.length <= 10 ? ms + "T00:00:00" : ms);
    if (isNaN(d.getTime())) return String(ms);
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }

  RE.deriveNotifications = async function () {
    var role = RE.currentRole();
    var items = [];
    var now = Date.now();
    var DAY = 864e5;
    if (role === "admin") {
      var res = await Promise.all([
        RE.api("adminlistusers", {}),
        RE.api("adminlistqueries", {}).catch(function () { return { queries: [] }; }),
      ]);
      (res[0].users || []).forEach(function (u) {
        if (u.role !== "doctor") return;
        if (u.status === "pending") {
          items.push({
            icon: "clock",
            title: RE.t("doctorWaitingApproval"),
            message: u.name + (u.created_at ? " · " + fmtDay(u.created_at) : ""),
            screen: "adminPanel", params: { tab: "pending" },
          });
        } else if (u.status === "active" && u.duration_ends_at) {
          var days = Math.floor((u.duration_ends_at - now) / DAY);
          if (days >= 0 && days <= 7) {
            items.push({
              icon: "calendar",
              title: RE.t("doctorAccessEndingSoon"),
              message: u.name + " · " + RE.t("accessEndsOn", { date: fmtDay(u.duration_ends_at) }),
              screen: "adminPanel", params: { tab: "doctors" },
            });
          }
        }
      });
      ((res[1] && res[1].queries) || []).forEach(function (q) {
        if (q.is_read) return;
        items.push({
          icon: "mail",
          title: RE.t("newQuery"),
          message: q.name + (q.subject ? " · " + q.subject : ""),
          screen: "adminPanel", params: { tab: "queries" },
        });
      });
    } else if (role === "doctor") {
      var meRes = await RE.api("me", {});
      var me = meRes.user || {};
      if (me.status && me.status !== "active") {
        items.push({
          icon: "clock",
          title: me.status === "pending"
            ? RE.t("waitingAdminApproval")
            : RE.t("accountStatus", { status: me.status }),
          message: RE.t("contactAdmin"),
          screen: null,
        });
      }
      if (me.duration_ends_at) {
        var dDays = Math.floor((me.duration_ends_at - now) / DAY);
        if (dDays < 0) {
          items.push({
            icon: "clock",
            title: RE.t("accessEnded"),
            message: RE.t("accessEndedOn", { date: fmtDay(me.duration_ends_at) }),
            screen: null,
          });
        } else if (dDays <= 7) {
          items.push({
            icon: "calendar",
            title: RE.t("accessEndingSoon"),
            message: RE.t("accessEndsOnDate", { date: fmtDay(me.duration_ends_at) }),
            screen: null,
          });
        }
      }
      var freq = me.backup_frequency || "daily";
      var dueMs = freq === "weekly" ? 7 * DAY : freq === "monthly" ? 30 * DAY : DAY;
      var last = me.last_backup_at || 0;
      if (!last || now - last > dueMs) {
        items.push({
          icon: "backup",
          title: RE.t("backUpYourData"),
          message: RE.t("backupBanner", { time: last ? fmtDay(last) : RE.t("never") }) + " " +
            RE.t("tapBackupSettings"),
          screen: "settings", params: {},
        });
      }
    } else if (role === "patient") {
      var rec = await RE.api("getmyrecord", {});
      (rec.weeks || []).forEach(function (w) {
        if (w.status !== "current" && w.status !== "upcoming") return;
        items.push({
          icon: "calendar",
          title: RE.t("weekIsStatus", { n: w.week_number != null ? w.week_number : "",
              status: w.status === "current" ? RE.t("current") : RE.t("patient.upcomingWeek") }),
          message: w.start_date
            ? RE.t("startsDate", { date: fmtDay(w.start_date) }) + "."
            : RE.t("openMyRecordWeek"),
          screen: "myRecord", params: {},
        });
      });
    }
    return items;
  };

  var notifCache = { at: 0, items: null };
  RE.refreshBellBadge = function () {
    if (!RE.state.token || RE.state.locked) return;
    var apply = function (items) {
      document.querySelectorAll("[data-re-bell-badge]").forEach(function (badge) {
        badge.textContent = items.length > 9 ? "9+" : String(items.length);
        badge.hidden = items.length === 0;
      });
    };
    if (notifCache.items && Date.now() - notifCache.at < 60000) {
      apply(notifCache.items);
      return;
    }
    RE.deriveNotifications().then(function (items) {
      notifCache = { at: Date.now(), items: items };
      apply(items);
    }).catch(function () { /* badge stays hidden; the list screen shows the error */ });
  };

  RE.screens.notifications = function () {
    var app = document.getElementById("app");
    if (!app) return;
    if (!RE.state.token) { RE.go("welcome"); return; }
    app.innerHTML = '<div class="re-queries-wrap"><h1>' +
      RE.escape(RE.t("notifications")) + '</h1><p class="muted">' +
      RE.escape(RE.t("loading")) + "</p></div>";
    RE.deriveNotifications().then(function (items) {
      notifCache = { at: Date.now(), items: items };
      if (RE.state.screen !== "notifications") return;
      if (!items.length) {
        app.innerHTML = '<div class="re-queries-wrap"><h1>' +
          RE.escape(RE.t("notifications")) + "</h1>" +
          '<div class="re-empty-state"><span class="re-notif-icon">' + ICONS.bell + "</span>" +
          "<h2>" + RE.escape(RE.t("noNotifications")) + "</h2>" +
          "<p>" + RE.escape(RE.t("allCaughtUp")) +
          "</p></div></div>";
        return;
      }
      app.innerHTML = '<div class="re-queries-wrap"><h1>' +
        RE.escape(RE.t("notifications")) + "</h1>" +
        '<div class="re-notif-list">' + items.map(function (item, i) {
          return '<button type="button" class="re-notif-item' + (item.screen ? "" : " static") +
            '" data-notif="' + i + '"><span class="re-notif-icon">' + (ICONS[item.icon] || ICONS.bell) +
            '</span><span class="re-notif-text"><strong>' + RE.escape(item.title) + "</strong><span>" +
            RE.escape(item.message) + "</span></span>" +
            (item.screen ? '<span class="re-notif-chev">›</span>' : "") + "</button>";
        }).join("") + "</div></div>";
      app.querySelectorAll("[data-notif]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var item = items[Number(btn.getAttribute("data-notif"))];
          if (item && item.screen) RE.go(item.screen, item.params || {});
        });
      });
    }).catch(function (err) {
      if (RE.state.screen !== "notifications") return;
      app.innerHTML = '<div class="re-queries-wrap"><h1>' +
        RE.escape(RE.t("notifications")) + "</h1>" +
        '<div class="card"><p>' + RE.escape((err && err.message) || RE.t("error")) +
        '</p><button type="button" class="btn btn-primary" id="re-notif-retry">' +
        RE.escape(RE.t("tryAgain")) + "</button></div></div>";
      var retry = document.getElementById("re-notif-retry");
      if (retry) retry.addEventListener("click", function () { RE.screens.notifications(); });
    });
  };

  /* ------------- Queries form (profile / Settings / doctor profile) -------------
   * Fields: Name, Phone Number, Reason of Contact, Subject, Message.
   * Submits to the backend (Admin Panel inbox) and sends the Formspree
   * email copy to the project inbox, same as the mobile app. Never on
   * the login/front screen. */
  var QUERY_REASONS = [
    ["General Question", "generalQuestion"],
    ["Doctor Registration", "doctorRegistration"],
    ["Patient Help", "patientHelp"],
    ["Technical Issue", "technicalIssue"],
    ["Other", "other"],
  ];

  RE.screens.queries = function (params) {
    var app = document.getElementById("app");
    if (!app) return;
    if (!RE.state.token) { RE.go("welcome"); return; }
    var user = RE.state.user || {};
    var backScreen = (params && params.back) || "settings";
    app.innerHTML =
      '<div class="re-queries-wrap">' +
      '<button type="button" class="link-btn" id="re-q-back">← ' + RE.escape(RE.t("back")) + "</button>" +
      "<h1>" + RE.escape(RE.t("queries")) + "</h1>" +
      '<p class="muted">' + RE.escape(RE.t("queriesGreeting")) + "</p>" +
      '<div class="card">' +
      '<label for="re-q-name">' + RE.escape(RE.t("name")) + "</label>" +
      '<input id="re-q-name" type="text" autocomplete="name" maxlength="80" placeholder="' +
        RE.escape(RE.t("yourName")) + '" value="' + RE.escape(user.name || "") + '">' +
      '<p class="re-queries-err" id="err-re-q-name"></p>' +
      '<label for="re-q-phone">' + RE.escape(RE.t("phoneNumber")) + "</label>" +
      '<input id="re-q-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="03XX XXXXXXX" value="' +
        RE.escape(user.phone || "") + '">' +
      '<p class="re-queries-err" id="err-re-q-phone"></p>' +
      '<label for="re-q-reason">' + RE.escape(RE.t("reasonOfContact")) + "</label>" +
      '<select id="re-q-reason">' + QUERY_REASONS.map(function (r) {
        return '<option value="' + RE.escape(r[0]) + '">' + RE.escape(RE.t(r[1], null, r[0])) + "</option>";
      }).join("") + "</select>" +
      '<label for="re-q-subject">' + RE.escape(RE.t("subject")) + "</label>" +
      '<input id="re-q-subject" type="text" maxlength="160" placeholder="' + RE.escape(RE.t("subject")) + '">' +
      '<p class="re-queries-err" id="err-re-q-subject"></p>' +
      '<label for="re-q-message">' + RE.escape(RE.t("message")) + "</label>" +
      '<textarea id="re-q-message" maxlength="2000" placeholder="' +
        RE.escape(RE.t("writeYourMessage")) + '"></textarea>' +
      '<p class="re-queries-err" id="err-re-q-message"></p>' +
      '<p class="re-queries-err" id="err-re-q-form" role="alert"></p>' +
      '<button type="button" class="btn btn-primary" id="re-q-send">' +
        RE.escape(RE.t("sendQuery")) + "</button>" +
      '<p class="muted" style="text-align:center;margin-top:12px">' +
        RE.escape(RE.t("queriesPrivacyNote")) + "</p>" +
      "</div>" +
      '<p style="text-align:center;font-weight:700;margin:18px 0 4px">' +
        RE.escape(RE.t("contactUs")) + "</p>" +
      RE.contactIconsHTML() +
      "</div>";

    document.getElementById("re-q-back").addEventListener("click", function () { RE.go(backScreen); });

    function setErr(id, msg) {
      var el = document.getElementById(id);
      if (el) el.textContent = msg || "";
      return !msg;
    }
    function normPhone(raw) {
      var p = String(raw || "").trim().replace(/[\s\-()]/g, "");
      if (!p) return "";
      if (p.charAt(0) === "+") return p;
      if (p.indexOf("00") === 0) return "+" + p.slice(2);
      if (p.charAt(0) === "0") return "+92" + p.slice(1);
      if (/^\d+$/.test(p)) return "+92" + p;
      return "+" + p;
    }

    document.getElementById("re-q-send").addEventListener("click", async function () {
      var btn = this;
      var name = document.getElementById("re-q-name").value.trim();
      var phone = normPhone(document.getElementById("re-q-phone").value);
      var reason = document.getElementById("re-q-reason").value;
      var subject = document.getElementById("re-q-subject").value.trim();
      var message = document.getElementById("re-q-message").value.trim();
      var ok = true;
      ok = setErr("err-re-q-name", name.length < 2 ? RE.t("enterYourNameError") : "") && ok;
      ok = setErr("err-re-q-phone", phone.replace(/\D/g, "").length < 10 ? RE.t("enterPhoneNumberError") : "") && ok;
      ok = setErr("err-re-q-subject", !subject ? RE.t("enterSubjectError") : "") && ok;
      ok = setErr("err-re-q-message", message.length < 5 ? RE.t("writeMessageError") : "") && ok;
      setErr("err-re-q-form", "");
      if (!ok) return;
      btn.disabled = true;
      btn.textContent = RE.t("pleaseWait");
      try {
        /* 1) Admin Panel inbox (backend). Throws with the server's
         *    specific message on failure — shown verbatim below. */
        await RE.api("submitquery", {
          name: name, phone: phone, reason: reason,
          subject: subject, message: message, source: "web",
        });
        /* 2) Formspree email copy. Best-effort: the query is already
         *    saved in the Admin Panel, so an email failure must not
         *    fail the user or send anything twice. */
        try {
          await fetch(FORMSPREE_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({
              Name: name,
              "Phone Number": phone,
              "Reason of Contact": reason,
              Subject: subject,
              Message: message,
              source: "web",
              _subject: "Rehab Easy Query: " + subject,
              _gotcha: "",
            }),
          });
        } catch (e) { /* saved in Admin Panel already */ }
        notifCache = { at: 0, items: null };
        app.innerHTML =
          '<div class="re-queries-wrap"><div class="re-queries-success">' +
          '<span class="re-queries-check">' + ICONS.check + "</span>" +
          "<h1>" + RE.escape(RE.t("querySent")) + "</h1>" +
          '<p class="muted">' + RE.escape(RE.t("queryThanks")) + "</p>" +
          '<button type="button" class="btn btn-primary" id="re-q-done">' +
            RE.escape(RE.t("done")) + "</button>" +
          "</div></div>";
        document.getElementById("re-q-done").addEventListener("click", function () { RE.go(backScreen); });
      } catch (err) {
        btn.disabled = false;
        btn.textContent = RE.t("sendQuery");
        setErr("err-re-q-form", (err && err.message) ||
          RE.t("querySendFailed"));
      }
    });
  };

  /* ---------------- boot ---------------- */
  RE.boot = async function () {
    // Fallback auth screens first: only registers welcome/lock if
    // auth.js failed to load (auth.js owns the full versions).
    RE.ensureAuthFallbackScreens();
    // Theme/language first so the first paint is already themed.
    var storedTheme = null, storedLang = null;
    try {
      storedTheme = localStorage.getItem(RE.THEME_KEY);
      storedLang = localStorage.getItem(RE.LANG_KEY);
    } catch (e) {}
    RE.state.theme = (storedTheme === "light" || storedTheme === "dark")
      ? storedTheme : RE.systemTheme();
    document.documentElement.setAttribute("data-theme", RE.state.theme);
    RE.state.lang = storedLang || "en";
    document.documentElement.setAttribute("lang", RE.state.lang);

    var stored = RE.loadStoredSession();
    if (!stored || !stored.token) {
      RE.go("welcome");
    } else {
      RE.state.token = stored.token;
      RE.state.user = stored.user || null;
      RE.state.role = stored.user ? stored.user.role : null;
      RE.state.loginAt = stored.loginAt || null;
      RE.state.lastActivity = stored.lastActivity || stored.loginAt || 0;
      if (RE.state.user) RE.applyAccountPrefs(RE.state.user);
      if (RE.isSessionExpired()) {
        // >1h since last activity: PIN-only lock, no phone re-entry, no OTP.
        RE.state.locked = true;
        RE.go("lock", { phone: RE.state.user ? RE.state.user.phone : "" });
      } else {
        // <1h: resume. Validate the token; a dead server session (401)
        // goes to welcome, a network failure resumes offline-tolerant.
        try {
          var me = await RE.api("me", {});
          if (me && me.user) {
            RE.state.user = me.user;
            RE.state.role = me.user.role;
            RE.saveSession();
          }
          RE.goHome();
        } catch (e) {
          if (e && e.status === 401) {
            RE.clearSession();
            RE.go("welcome");
          } else {
            RE.goHome();
          }
        }
      }
    }

    // Re-check expiry when the user comes back, and once a minute.
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) RE.checkSessionExpiry();
    });
    window.addEventListener("focus", function () { RE.checkSessionExpiry(); });
    setInterval(function () { RE.checkSessionExpiry(); }, 60 * 1000);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { RE.boot(); });
  } else {
    RE.boot();
  }
})();

/* ============================================================
   SCREEN CONTRACT — for auth.js / doctor.js / admin.js /
   patient.js / settings.js (other agents)
   ------------------------------------------------------------
   Register:  RE.screens.<name> = function (params) { ... }
   Each screen renders into #app (clear it first only if needed —
   RE.go already empties #app) and binds its own events.
   Do NOT re-create #app / #nav / dialog / toast roots.

   Expected screen names (as actually registered by the modules):
     welcome   (auth.js; shell fallback only if auth.js absent) — entry
     login     (auth.js)           — phone + PIN, then OTP step
     signup    (auth.js)           — role choice, details, OTP, PIN
     forgotPin (auth.js)           — forgot PIN; alias "forgot" -> forgotPin
     lock      (auth.js; shell fallback only if auth.js absent) — PIN-only
               unlock with { pin, oldToken } + fresh-token adoption
     pending / adminSetup (auth.js)
     doctorHome (doctor.js)        — doctor dashboard; "home" resolves here
     adminHome (admin.js)          — admin dashboard; "home" resolves here
     adminPanel (admin.js)         — admin panel; alias "admin" -> adminPanel
     loginActivity / doctorProfileAdmin (admin.js)
     patients / addPatient / patientDetail / sectionEdit / weekDetail /
       weekForm (doctor.js)
     doctorProfile (doctor.js)     — "profile" resolves here for doctors
     myRecord  (patient.js)        — patient's own record (nav tab);
                                     aliases: "myrecord" -> myRecord,
                                     "record" -> patientRecord
     patientProfile (patient.js)   — "profile" resolves here for patients
     settings  (settings.js)       — theme, language, backup, change PIN
     notifications (app.js)        — real derived list; bell on home headers
     queries   (app.js)            — Queries form (profile/Settings only,
                                     never login/front) -> submitquery +
                                     Formspree email copy

   RE.go aliases (RE.SCREEN_ALIASES, only when the requested name is
   not registered): admin -> adminPanel, myrecord -> myRecord,
   record -> patientRecord, forgot -> forgotPin.
   RE.resolveScreen(screen): "home" -> doctorHome / adminHome /
   myRecord by role; "profile" -> doctorProfile / patientProfile by role.

   Shared helpers (use these, don't reinvent them):
     RE.api(action, body)          — POST /api/<action>; throws Error
                                     with the server's exact message.
                                     NEVER show a generic message
                                     instead of err.message.
     RE.go(screen, params)         — router (unknown -> welcome;
                                     aliases: admin->adminPanel,
                                     myrecord->myRecord, record->patientRecord)
     RE.goHome()                   — role home: doctor "home",
                                     admin "adminHome", patient "myRecord"
                                     (first registered candidate wins)
     RE.setSession(token, user)    — after loginverify success
     RE.logout()                   — server logout + welcome
     RE.toast(msg) / RE.showDialog({title, body, actions}) -> Promise
     RE.t(key, vars, fallback)     — i18n via RE.I18N, English fallback,
                                     then fallback, then the key itself
     RE.greet(name)                — "Salam, <First>" (never "Hello")
     RE.setTheme('dark'|'light') / RE.setLang(code)
     RE.el(html) / RE.escape(s)
     RE.state.{token,user,role,lang,theme,screen,params,locked}
     RE.touchActivity()            — refresh the 1h clock (RE.api
                                     already does this on success)

   API notes (backend src/index.js, DESIGN.md §5):
     - Actions are POST /api/<name>, e.g. loginstart {phone,pin},
       loginverify {phone,code} -> {token,user}, requestSignupCode,
       completeSignup, requestPasswordResetCode, resetPinWithCode,
       unlockwithpin is `unlockwithpin` {pin, oldToken} (oldToken =
       stored expired token; backend ignores body.token /
       Authorization / phone),
       me, updateProfile, updateSettings {language,mode,backupFrequency},
       getDoctorHome, listPatients, addPatient, getPatientRecord
       {patientId}, getMyRecord, saveSection, addWeek, addMedia,
       backupNow, listBackups, restoreBackup {backupId,confirm:"RESTORE"}.
     - Payments/appointments actions are REMOVED — do not call them.
     - OTP responses carry { emailed, note }: the code itself is
       never returned. When emailed is false, show the server note;
       there is no on-screen code box.
     - Error shape: { ok:false, error:"<specific English message>" }.
       Always surface error verbatim (incl. tries-left / lock text).
   ============================================================ */
