/* Rehab Easy — Admin screens (admin.js)
 *
 * Admin-only screens for the Cloudflare rebuild. Uses the shell globals
 * provided by public/app.js: RE.api(action, body), RE.go(screen, params),
 * RE.t(key), RE.toast(msg), RE.showDialog(opts), RE.state.
 *
 * API actions used (see DESIGN.md §5 / src/index.js):
 *   adminlistusers      -> { users: [{...publicUser, patientCount, recentActivity}] }
 *   adminlistpatients   -> { patients: [{...patient, doctor_name}] } (read-only)
 *   admindoctorrecords  -> { doctor, records: [fullPatientRecord...] }
 *   adminloginlogs      -> { logs }  (body: { search, filter, limit })
 *   adminsetuserstatus  -> { status } (body: { userId, action: approve|reject|block|unblock })
 *   adminsetduration    -> { durationKey, durationEndsAt } (body: { userId, durationKey })
 *
 * Rules enforced here:
 *  - NEVER show a PIN or PIN hash (the API strips them; we never render
 *    pin_hash / pin_salt even if present).
 *  - NO payments, NO appointments anywhere.
 *  - NO "Email Codes / OTP Off" block in the Admin Panel.
 *  - Contact is icons only; the owner number/email text is never shown.
 *  - Admin CANNOT open a patient record from the Patients tab — records
 *    are only viewable from a doctor's own profile (doctorProfileAdmin).
 *  - Overflow fix: every card/grid is min-width:0 constrained, phone and
 *    email are on separate lines, long emails ellipsis, text wraps inside
 *    its box — mobile and laptop.
 */
(function () {
  "use strict";

  var RE = window.RE || (window.RE = {});
  RE.screens = RE.screens || {};

  /* Contact icons are shared from app.js (RE.contactIconsHTML). */

  var DURATIONS = [
    { key: "lifetime", labelKey: "lifetime" },
    { key: "6months", labelKey: "sixMonths" },
    { key: "1month", labelKey: "oneMonth" },
    { key: "7days", labelKey: "sevenDays" },
  ];

  var LOG_FILTERS = [
    { value: "", labelKey: "allActivity" },
    { value: "login_success", labelKey: "successfulLogins" },
    { value: "login_wrong_pin", labelKey: "wrongPinLabel" },
    { value: "login_wrong_code", labelKey: "wrongCodeLabel" },
    { value: "login_code_issued", labelKey: "codeIssued" },
    { value: "login_blocked", labelKey: "blockedLogins" },
    { value: "signup_code_requested", labelKey: "signupCodeRequested" },
    { value: "signup_completed", labelKey: "signupsCompleted" },
    { value: "admin_approve", labelKey: "approvals" },
    { value: "admin_reject", labelKey: "rejections" },
    { value: "admin_block", labelKey: "blocks" },
    { value: "admin_unblock", labelKey: "unblocks" },
    { value: "admin_set_duration", labelKey: "durationChanges" },
    { value: "backup_created", labelKey: "backupsCreated" },
    { value: "backup_restored", labelKey: "backupsRestored" },
  ];

  /* ---------------- helpers ---------------- */

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function t(key, fallback) {
    try {
      if (RE && typeof RE.t === "function") {
        var vars = (fallback && typeof fallback === "object") ? fallback : null;
        var v = RE.t(key, vars);
        if (v && v !== key) return v;
      }
    } catch (e) { /* fall through */ }
    return (fallback && typeof fallback === "object") ? key : fallback;
  }

  function toast(msg) {
    try {
      if (RE && typeof RE.toast === "function") { RE.toast(msg); return; }
    } catch (e) { /* fall through */ }
    var el = document.getElementById("re-toast-fallback");
    if (!el) {
      el = document.createElement("div");
      el.id = "re-toast-fallback";
      el.className = "re-toast-fallback";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.display = "block";
    setTimeout(function () { el.style.display = "none"; }, 3500);
  }

  function fmtDate(ms) {
    if (!ms) return "—";
    var d = new Date(typeof ms === "string" ? Date.parse(ms) : ms);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) +
      " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }

  function fmtDay(ms) {
    if (!ms) return t("lifetime");
    var d = new Date(typeof ms === "string" ? Date.parse(ms) : ms);
    if (isNaN(d.getTime())) return "—";
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function durationLabel(key) {
    for (var i = 0; i < DURATIONS.length; i++) {
      if (DURATIONS[i].key === key) return t(DURATIONS[i].labelKey);
    }
    return key || "—";
  }

  function statusLabel(s) {
    return { pending: t("pending"), active: t("active"), blocked: t("blocked"), rejected: t("rejected") }[s] || s || "—";
  }

  function go(screen, params) {
    if (RE && typeof RE.go === "function") RE.go(screen, params || {});
  }

  function api(action, body) {
    if (RE && typeof RE.api === "function") return RE.api(action, body || {});
    return Promise.reject(new Error("RE.api is not available."));
  }

  /* Confirm dialog: prefer the shell's RE.showDialog when it resolves to a
   * boolean; otherwise fall back to the native confirm(). Server errors are
   * always shown as-is (err.message / err.error). */
  function confirmDlg(title, message, okText) {
    try {
      if (RE && typeof RE.showDialog === "function") {
        var r = RE.showDialog({
          title: title, body: esc(message),
          actions: [
            { label: okText || t("yes"), value: true, kind: "danger" },
            { label: t("cancel"), value: false, kind: "ghost" }
          ]
        });
        if (r && typeof r.then === "function") {
          return r.then(function (v) {
            if (typeof v === "boolean") return v;
            if (v && typeof v.confirmed === "boolean") return v.confirmed;
            if (v === undefined || v === null) return false;
            return !!v;
          });
        }
        if (typeof r === "boolean") return Promise.resolve(r);
      }
    } catch (e) { /* fall through to native confirm */ }
    return Promise.resolve(window.confirm(title + "\n\n" + message));
  }

  function showError(err) {
    var msg = (err && (err.error || err.message)) || t("error");
    toast(msg);
    return msg;
  }

  function initials(name) {
    return String(name || "?").trim().split(/\s+/).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "?";
  }

  function avatarHtml(user, size) {
    var px = size || 56;
    var photo = user && user.photo_url ? String(user.photo_url) : "";
    // M5: only https:/blob:/data:image: photo URLs are rendered as <img src>.
    if (photo) { try { var pr = new URL(photo).protocol; if (!(pr === "https:" || pr === "blob:" || /^data:image\//i.test(photo))) photo = ""; } catch (e) { photo = ""; } }
    var inner = photo
      ? '<img src="' + esc(photo) + '" alt="" class="re-avatar-img" />'
      : '<span class="re-avatar-initials">' + esc(initials(user && user.name)) + "</span>";
    return '<span class="re-avatar" style="width:' + px + 'px;height:' + px + 'px">' + inner +
      '<span class="re-avatar-cam" ' + 'title="' + t("photo") + '"' + '>&#128247;</span></span>';
  }

  /* ---------------- overflow-safe CSS (injected once) ----------------
   * The known Admin Panel overflow bug: long emails / phone numbers pushed
   * cards wider than the screen and clipped headings. Fix: border-box
   * everywhere, min-width:0 on every grid child, phone/email on separate
   * block lines, long values ellipsis + break-word, and no fixed widths. */
  var CSS_DONE = false;
  function ensureCss() {
    if (CSS_DONE || !document.head) return;
    CSS_DONE = true;
    var css = [
      ".re-adm,.re-adm *{box-sizing:border-box}",
      ".re-adm{width:100%;max-width:100%;min-width:0;padding:16px}",
      ".re-adm h1,.re-adm h2,.re-adm h3{overflow-wrap:break-word;word-break:break-word}",
      ".re-adm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px;width:100%}",
      ".re-adm-card{background:var(--card,#fff);border:1px solid var(--border,#e5e7eb);border-radius:14px;padding:14px;min-width:0;max-width:100%;overflow:hidden}",
      ".re-adm-card h3{margin:0 0 4px;font-size:15px}",
      ".re-adm-num{font-size:26px;font-weight:700;line-height:1.2}",
      ".re-adm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;min-width:0}",
      ".re-adm-col{min-width:0;flex:1 1 auto}",
      ".re-adm-name{font-weight:700;font-size:15px;overflow-wrap:break-word;word-break:break-word}",
      ".re-adm-line{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--card-muted,#6b7280)}",
      ".re-adm-line.wrap{white-space:normal;overflow-wrap:break-word;word-break:break-word}",
      ".re-adm-badge{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}",
      ".re-adm-badge.pending{background:#fef3c7;color:#92400e}",
      ".re-adm-badge.active{background:#dcfce7;color:#166534}",
      ".re-adm-badge.blocked{background:#fee2e2;color:#991b1b}",
      ".re-adm-badge.rejected{background:#e5e7eb;color:#374151}",
      ".re-adm-btn{border:1px solid var(--border,#d1d5db);background:var(--card,#fff);color:var(--card-text,#111827);border-radius:10px;padding:8px 12px;font-size:14px;cursor:pointer;white-space:nowrap}",
      ".re-adm-btn.primary{background:#0F766E;border-color:#0F766E;color:#fff}",
      ".re-adm-btn.danger{color:#b91c1c;border-color:#fecaca}",
      ".re-adm-btn:disabled{opacity:.5;cursor:default}",
      ".re-adm-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}",
      ".re-adm-tab{border:1px solid var(--border,#d1d5db);background:transparent;color:var(--text,#111827);border-radius:999px;padding:7px 14px;font-size:14px;cursor:pointer;white-space:nowrap}",
      ".re-adm-tab.on{background:#0F766E;border-color:#0F766E;color:#fff}",
      ".re-adm-list{display:flex;flex-direction:column;gap:10px;width:100%;min-width:0}",
      ".re-adm-empty{padding:24px 12px;text-align:center;color:var(--card-muted,#6b7280)}",
      ".re-adm-search{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}",
      ".re-adm-input,.re-adm-select{flex:1 1 160px;min-width:0;border:1px solid var(--input-border,#d1d5db);border-radius:10px;padding:9px 11px;font-size:14px;background:var(--input-bg,#fff);color:var(--input-text,#111827)}",
      ".re-logbox{height:420px;max-height:60vh;overflow-y:auto;overflow-x:hidden;border:1px solid var(--border,#e5e7eb);border-radius:12px;padding:6px;min-width:0}",
      ".re-logrow{display:grid;grid-template-columns:minmax(0,1fr);gap:2px;padding:9px 10px;border-bottom:1px solid var(--border,#f3f4f6);min-width:0}",
      ".re-logrow:last-child{border-bottom:none}",
      ".re-logmeta{font-size:12px;color:var(--card-muted,#6b7280);overflow-wrap:break-word;word-break:break-word}",
      ".re-avatar{position:relative;display:inline-flex;flex:none;border-radius:50%;background:linear-gradient(135deg,#0F2E2B,#115E59);color:#fff;align-items:center;justify-content:center;overflow:visible}",
      ".re-avatar-img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}",
      ".re-avatar-initials{font-weight:700;font-size:18px}",
      ".re-avatar-cam{position:absolute;right:-2px;bottom:-2px;width:20px;height:20px;border-radius:50%;background:var(--card,#fff);border:1px solid var(--border,#d1d5db);display:flex;align-items:center;justify-content:center;font-size:11px;line-height:1}",
      ".re-profile-head{display:flex;gap:14px;align-items:center;min-width:0;flex-wrap:wrap}",
      ".re-kv{display:grid;grid-template-columns:minmax(90px,140px) minmax(0,1fr);gap:6px 10px;font-size:14px}",
      ".re-kv dt{color:var(--card-muted,#6b7280)}",
      ".re-kv dd{margin:0;min-width:0;overflow-wrap:break-word;word-break:break-word}",
      ".re-section{margin:16px 0}",
      ".re-section h3{margin:0 0 8px}",
      ".re-toast-fallback{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#111827;color:#fff;padding:10px 16px;border-radius:10px;font-size:14px;z-index:9999;display:none;max-width:92vw;overflow-wrap:break-word}",
      "@media (max-width:480px){.re-adm{padding:12px}.re-adm-num{font-size:22px}.re-kv{grid-template-columns:minmax(0,1fr)}}",
    ].join("\n");
    var st = document.createElement("style");
    st.setAttribute("data-re-admin", "1");
    st.textContent = css;
    document.head.appendChild(st);
  }

  function appEl() {
    return document.getElementById("app") || document.body;
  }

  function render(html) {
    ensureCss();
    var el = appEl();
    el.innerHTML = '<div class="re-adm">' + html + "</div>";
    return el.querySelector(".re-adm");
  }

  function spinnerHtml(msg) {
    return '<p class="re-adm-empty">' + esc(msg || t("loading")) + "</p>";
  }

  /* ---------------- shared data ---------------- */

  function loadUsers() {
    return api("adminlistusers", {}).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || t("couldNotLoadDoctors"));
      return r.users || [];
    });
  }

  function doctorsOnly(users) {
    return (users || []).filter(function (u) { return u.role === "doctor"; });
  }

  function durationPickerHtml(userId, currentKey) {
    return '<div class="re-adm-row" style="margin-top:8px">' +
      DURATIONS.map(function (d) {
        return '<button type="button" class="re-adm-btn' + (d.key === currentKey ? " primary" : "") +
          '" data-duration="' + d.key + '" data-user="' + userId + '">' + d.label + "</button>";
      }).join("") + "</div>";
  }

  /* Approve flow: Admin picks a duration (clock starts at approval), then
   * we set the duration and approve. Two calls, in order. */
  function approveDoctor(user, onDone) {
    var root = render(
      "<h1" + ">" + t("approve") + " " + esc(user.name) + "</h1>" +
      "<p>Choose how long this doctor can use Rehab Easy. The duration starts today, at approval.</p>" +
      '<div class="re-adm-card"><div class="re-adm-name">' + esc(user.name) + "</div>" +
      '<span class="re-adm-line">' + esc(user.phone || "") + "</span>" +
      '<span class="re-adm-line">' + esc(user.email || "") + "</span></div>" +
      "<h3" + ">" + t("duration") + "<" + "/h3>" + durationPickerHtml(user.id, user.duration_key || "lifetime") +
      '<div class="re-adm-row" style="margin-top:16px">' +
      '<button type="button" class="re-adm-btn" id="re-cancel-approve"' + '>' + t("cancel") + '<' + '/button></div>' +
      '<p class="re-adm-line wrap" id="re-approve-note"></p>'
    );
    root.querySelector("#re-cancel-approve").addEventListener("click", function () { go("adminPanel", { tab: "pending" }); });
    root.querySelectorAll("[data-duration]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var key = btn.getAttribute("data-duration");
        btn.disabled = true;
        var note = root.querySelector("#re-approve-note");
        note.textContent = "Approving…";
        api("adminsetduration", { userId: user.id, durationKey: key })
          .then(function (r1) {
            if (!r1 || !r1.ok) throw new Error(r1.error || t("couldNotSetDuration"));
            return api("adminsetuserstatus", { userId: user.id, action: "approve" });
          })
          .then(function (r2) {
            if (!r2 || !r2.ok) throw new Error(r2.error || t("couldNotApprove"));
            toast(user.name + " approved for " + durationLabel(key) + ".");
            if (typeof onDone === "function") onDone();
            go("adminPanel", { tab: "pending" });
          })
          .catch(function (err) { btn.disabled = false; note.textContent = ""; showError(err); });
      });
    });
  }

  function setStatus(user, action, confirmTitle, confirmMsg, successMsg, onDone) {
    confirmDlg(confirmTitle, confirmMsg, action === "approve" ? t("approve") : t("yes"))
      .then(function (yes) {
        if (!yes) return;
        return api("adminsetuserstatus", { userId: user.id, action: action })
          .then(function (r) {
            if (!r || !r.ok) throw new Error(r.error || t("couldNotUpdateAccount"));
            toast(successMsg);
            if (typeof onDone === "function") onDone();
          })
          .catch(showError);
      });
  }

  /* ---------------- 1. adminHome ---------------- */

  RE.screens.adminHome = function (params) {
    var me = (RE.state && RE.state.user) || {};
    var root = render('<div class="re-head-row"><div><h1' + '>' + t("patient.greeting") + (me.name ? ", " + esc(me.name) : "") + "</h1>" +
      '<p class="re-adm-line wrap"' + '>' + t("adminRehabEasy") + '<' + '/p></div>' +
      (typeof RE.bellHTML === "function" ? RE.bellHTML() : "") + "</div>" +
      '<div id="re-adm-totals">' + spinnerHtml(t("loadingTotals")) + "</div>" +
      '<div class="re-adm-row" style="margin-top:14px">' +
      '<button type="button" class="re-adm-btn primary" id="re-open-panel"' + '>' + t("adminPanel") + '<' + '/button></div>' +
      '<div class="re-adm-card" style="margin-top:14px"><h3' + '>' + t("queries") + '<' + '/h3>' +
      '<p class="re-adm-line wrap" id="re-adm-queries-line">' + esc(t("loadingQueries")) + '</p>' +
      '<div class="re-adm-row" style="margin-top:8px">' +
      '<button type="button" class="re-adm-btn primary" id="re-open-queries">' + esc(t("openQueries")) + '</button></div>' +
      (typeof RE.contactIconsHTML === "function" ? RE.contactIconsHTML() : "") + "</div>");
    if (typeof RE.bindBell === "function") RE.bindBell(root);
    root.querySelector("#re-open-panel").addEventListener("click", function () { go("adminPanel", {}); });
    root.querySelector("#re-open-queries").addEventListener("click", function () { go("adminPanel", { tab: "queries" }); });
    api("adminlistqueries", {}).then(function (r) {
      var line = root.querySelector("#re-adm-queries-line");
      if (!line) return;
      var n = (r && r.newCount) || 0;
      line.textContent = n ? (n === 1 ? t("newQueryCountOne") : t("newQueryCount", { count: n })) : t("noNewQueries");
    }).catch(function () {
      var line = root.querySelector("#re-adm-queries-line");
      if (line) line.textContent = t("queriesCouldNotLoaded");
    });

    Promise.all([
      loadUsers().catch(function (e) { return null; }),
      api("adminlistpatients", {}).catch(function () { return null; }),
    ]).then(function (res) {
      var users = res[0];
      var pats = res[1];
      var box = root.querySelector("#re-adm-totals");
      if (!box) return;
      if (!users) { box.innerHTML = '<p class="re-adm-empty"' + '>' + t("couldNotLoadTotals") + '<' + '/p>'; return; }
      var docs = doctorsOnly(users);
      var pending = docs.filter(function (u) { return u.status === "pending"; }).length;
      var active = docs.filter(function (u) { return u.status === "active"; }).length;
      var blocked = docs.filter(function (u) { return u.status === "blocked"; }).length;
      var totalPatients = pats && pats.ok ? (pats.patients || []).length
        : docs.reduce(function (n, u) { return n + (u.patientCount || 0); }, 0);
      box.innerHTML =
        '<div class="re-adm-grid">' +
        card(t("doctors"), docs.length) + card(t("pendingApprovals"), pending) +
        card(t("activeDoctors"), active) + card(t("blockedDoctors"), blocked) +
        card(t("patients"), totalPatients) + "</div>";
    });

    function card(label, n) {
      return '<div class="re-adm-card"><div class="re-adm-num">' + n + '</div><div class="re-adm-line wrap">' + esc(label) + "</div></div>";
    }
  };

  /* ---------------- 1b. adminProfile ----------------
   * Owner/Admin profile. Same design as doctor/patient profile and the
   * mobile app: round photo + camera badge + "Change photo" button,
   * photo saves at once (setmyphoto), "Remove photo" (deletemyphoto).
   * Account facts stay read-only; links to Admin Panel and Settings. */
  var MAX_PHOTO_DATA_URL = 1500000;
  function compressPhotoFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || (file.type || "").indexOf("image") !== 0) {
        reject(new Error(t("patient.photoNotImage"))); return;
      }
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var scale = Math.min(1, 640 / Math.max(img.width, img.height));
            var canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            var ctx = canvas.getContext("2d");
            if (!ctx) { reject(new Error(t("fileCouldNotRead"))); return; }
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            var url = canvas.toDataURL("image/jpeg", 0.82);
            if (!url || url.length > MAX_PHOTO_DATA_URL)
              reject(new Error(t("photoTooLarge")));
            else resolve(url);
          } catch (e) { reject(new Error(t("fileCouldNotRead"))); }
        };
        img.onerror = function () { reject(new Error(t("fileCouldNotRead"))); };
        img.src = String(fr.result);
      };
      fr.onerror = function () { reject(new Error(t("fileCouldNotRead"))); };
      fr.readAsDataURL(file);
    });
  }
  RE.screens.adminProfile = function (params) {
    var me = (RE.state && RE.state.user) || {};
    var root = render("<h1" + ">" + t("myProfile") + "<" + "/h1>" +
      '<div class="re-adm-card"><div style="display:flex;flex-direction:column;align-items:center;gap:6px">' +
      '<button type="button" id="re-prof-photo-btn" ' + 'aria-label="' + t("changePhotoLower") + '"' + ' style="background:none;border:none;padding:0;cursor:pointer;line-height:0">' +
      avatarHtml(me, 84) + "</button>" +
      '<input type="file" id="re-prof-photo-input" accept="image/*" hidden>' +
      '<button type="button" class="re-adm-btn" id="re-prof-change-photo" style="padding:6px 14px;font-size:13px"' + '>' + t("changePhotoLower") + '<' + '/button>' +
      (me.photo_url ? '<button type="button" class="re-adm-btn danger" id="re-prof-remove-photo" style="padding:6px 14px;font-size:13px"' + '>' + t("removePhotoLower") + '<' + '/button>' : "") +
      '<div class="re-adm-name" style="font-size:18px;text-align:center">' + esc(me.name || t("admin")) + "</div>" +
      '<span class="re-adm-badge ' + esc(me.status || "") + '">' + esc(statusLabel(me.status)) + "</span></div>" +
      '<dl class="re-kv" style="margin-top:10px">' +
      "<dt" + ">" + t("role") + "<" + "/dt><dd" + ">" + t("admin") + "<" + "/dd>" +
      "<dt" + ">" + t("duration") + "<" + "/dt><dd>" + esc(durationLabel(me.duration_key)) +
      (me.duration_key && me.duration_key !== "lifetime" ? " · until " + esc(fmtDay(me.duration_ends_at)) : "") + "</dd>" +
      "<dt" + ">" + t("joined") + "<" + "/dt><dd>" + esc(fmtDay(me.created_at)) + "</dd>" +
      "<dt" + ">" + t("lastBackup") + "<" + "/dt><dd>" + esc(me.last_backup_at ? fmtDate(me.last_backup_at) : "—") + "</dd>" +
      "</dl></div>" +
      '<div class="re-adm-row" style="margin-top:14px">' +
      '<button type="button" class="re-adm-btn primary" id="re-prof-panel"' + '>' + t("adminPanel") + '<' + '/button>' +
      '<button type="button" class="re-adm-btn" id="re-prof-settings"' + '>' + t("settings") + '<' + '/button></div>');
    var input = root.querySelector("#re-prof-photo-input");
    function pickPhoto() { if (input) input.click(); }
    root.querySelector("#re-prof-photo-btn").addEventListener("click", pickPhoto);
    root.querySelector("#re-prof-change-photo").addEventListener("click", pickPhoto);
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      input.value = "";
      if (!f) return;
      compressPhotoFile(f).then(function (url) {
        return api("setmyphoto", { photoUrl: url }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || t("yourPhotoCouldNotSave"));
          if (RE.state && RE.state.user) RE.state.user.photo_url = r.photoUrl || url;
          toast(t("patient.photoSaved"));
          RE.screens.adminProfile(params);
        });
      }).catch(function (e) { toast(e.message || t("pleaseTryAgain")); });
    });
    var rm = root.querySelector("#re-prof-remove-photo");
    if (rm) rm.addEventListener("click", function () {
      confirmDlg(t("removePhotoQ"), t("profilePhotoRemovedMsg"), t("remove")).then(function (ok) {
        if (!ok) return;
        api("deletemyphoto", {}).then(function (r) {
          if (!r || !r.ok) { toast((r && r.error) || t("pleaseTryAgain")); return; }
          if (RE.state && RE.state.user) RE.state.user.photo_url = "";
          toast(t("patient.photoRemoved"));
          RE.screens.adminProfile(params);
        }).catch(function (e) { toast(e.message || t("pleaseTryAgain")); });
      });
    });
    root.querySelector("#re-prof-panel").addEventListener("click", function () { go("adminPanel", {}); });
    root.querySelector("#re-prof-settings").addEventListener("click", function () { go("settings", {}); });
  };

  /* ---------------- 2. adminPanel ---------------- */

  RE.screens.adminPanel = function (params) {
    var tab = (params && params.tab) || "pending";
    var root = render(
      "<h1" + ">" + t("adminPanel") + "<" + "/h1>" +
      '<div class="re-adm-tabs" role="tablist">' +
      tabBtn("pending", t("pending")) + tabBtn("doctors", t("allDoctors")) +
      tabBtn("queries", t("queries")) +
      tabBtn("activity", t("loginActivity")) + tabBtn("patients", t("patients")) +
      "</div>" +
      '<div id="re-panel-body">' + spinnerHtml(t("loading")) + "</div>" +
      '<div class="re-adm-row" style="margin-top:14px">' +
      '<button type="button" class="re-adm-btn" id="re-back-home"' + '>' + t("backToHome") + '<' + '/button></div>'
    );
    function tabBtn(key, label) {
      return '<button type="button" class="re-adm-tab' + (tab === key ? " on" : "") +
        '" data-tab="' + key + '">' + esc(label) + "</button>";
    }
    root.querySelector("#re-back-home").addEventListener("click", function () { go("adminHome", {}); });
    root.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { go("adminPanel", { tab: b.getAttribute("data-tab") }); });
    });
    var body = root.querySelector("#re-panel-body");
    if (tab === "pending") renderPending(body);
    else if (tab === "doctors") renderAllDoctors(body);
    else if (tab === "queries") renderQueries(body);
    else if (tab === "activity") renderLoginActivity(body, { inPanel: true });
    else renderPatientsTab(body);
  };

  function doctorCardHtml(u, opts) {
    opts = opts || {};
    var name = esc(u.name || t("doctor"));
    var phone = esc(u.phone || "");
    var email = esc(u.email || "");
    var status = '<span class="re-adm-badge ' + esc(u.status || "") + '">' + esc(statusLabel(u.status)) + "</span>";
    var dur = t("durationColon", { duration: durationLabel(u.duration_key) }) +
      (u.duration_key === "lifetime" ? "" : " · " + t("untilDate", { date: fmtDay(u.duration_ends_at) }));
    var html = '<div class="re-adm-card"><div class="re-adm-row">' + avatarHtml(u, 48) +
      '<div class="re-adm-col"><div class="re-adm-name">' + name + "</div>" +
      '<span class="re-adm-line">' + phone + "</span>" +
      '<span class="re-adm-line">' + email + "</span>" +
      '<span class="re-adm-line wrap">' + esc(dur) + "</span>" +
      '<span class="re-adm-line wrap">Patients: ' + (u.patientCount || 0) +
      " · Joined: " + esc(fmtDay(u.created_at)) + "</span></div>" +
      '<div class="re-adm-col" style="flex:0 0 auto">' + status + "</div></div>";
    if (opts.actions) html += '<div class="re-adm-row" style="margin-top:10px">' + opts.actions + "</div>";
    return html + "</div>";
  }

  function refreshPanel(tab) { go("adminPanel", { tab: tab }); }

  function renderPending(body) {
    body.innerHTML = spinnerHtml(t("loadingPendingDoctors"));
    loadUsers().then(function (users) {
      var pending = doctorsOnly(users).filter(function (u) { return u.status === "pending"; });
      if (!pending.length) {
        body.innerHTML = '<p class="re-adm-empty"' + '>' + t("noPendingApprovals") + '<' + '/p>';
        return;
      }
      body.innerHTML = '<div class="re-adm-list">' + pending.map(function (u) {
        return doctorCardHtml(u, {
          actions:
            '<button type="button" class="re-adm-btn primary" data-approve="' + u.id + '"' + '>' + t("approve") + '<' + '/button>' +
            '<button type="button" class="re-adm-btn danger" data-reject="' + u.id + '"' + '>' + t("reject") + '<' + '/button>' +
            '<button type="button" class="re-adm-btn" data-view="' + u.id + '"' + '>' + t("viewProfile") + '<' + '/button>',
        });
      }).join("") + "</div>";
      bindDoctorButtons(body, pending, "pending");
    }).catch(function (err) {
      body.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>";
    });
  }

  function renderAllDoctors(body) {
    body.innerHTML = spinnerHtml(t("loadingDoctors"));
    loadUsers().then(function (users) {
      var docs = doctorsOnly(users);
      if (!docs.length) { body.innerHTML = '<p class="re-adm-empty">' + esc(t("noDoctorsYet")) + "</p>"; return; }
      body.innerHTML = '<div class="re-adm-list">' + docs.map(function (u) {
        var actions =
          '<button type="button" class="re-adm-btn" data-view="' + u.id + '"' + '>' + t("viewProfile") + '<' + '/button>';
        if (u.status === "active") {
          actions += '<button type="button" class="re-adm-btn danger" data-block="' + u.id + '"' + '>' + t("block") + '<' + '/button>';
        } else if (u.status === "blocked") {
          actions += '<button type="button" class="re-adm-btn" data-unblock="' + u.id + '"' + '>' + t("unblock") + '<' + '/button>';
        } else if (u.status === "rejected") {
          actions += '<button type="button" class="re-adm-btn" data-approve="' + u.id + '"' + '>' + t("approve") + '<' + '/button>';
        }
        if (u.status === "active" || u.status === "blocked") {
          actions += '<button type="button" class="re-adm-btn" data-toggle-duration="' + u.id + '"' + '>' + t("changeDuration") + '<' + '/button>';
        }
        return doctorCardHtml(u, { actions: actions }) +
          '<div class="re-adm-card" id="re-dur-' + u.id + '" style="display:none;margin-top:-6px">' +
          "<h3>" + esc(t("changeDurationFor", { name: u.name })) + "</h3>" +
          '<p class="re-adm-line wrap"' + '>' + t("newDurationStartsToday") + '<' + '/p>' +
          durationPickerHtml(u.id, u.duration_key) + "</div>";
      }).join("") + "</div>";
      bindDoctorButtons(body, docs, "doctors");
      body.querySelectorAll("[data-toggle-duration]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var box = body.querySelector("#re-dur-" + btn.getAttribute("data-toggle-duration"));
          if (box) box.style.display = box.style.display === "none" ? "block" : "none";
        });
      });
      body.querySelectorAll("[data-user]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var userId = Number(btn.getAttribute("data-user"));
          var key = btn.getAttribute("data-duration");
          var u = docs.find(function (d) { return d.id === userId; });
          if (!u) return;
          confirmDlg(t("changeDurationTitle"),
            t("setDurationMsg", { name: u.name, duration: durationLabel(key) }),
            t("change")).then(function (yes) {
            if (!yes) return;
            api("adminsetduration", { userId: userId, durationKey: key })
              .then(function (r) {
                if (!r || !r.ok) throw new Error(r.error || t("couldNotChangeDuration"));
                toast(t("durationSetMsg", { duration: durationLabel(key), name: u.name }));
                refreshPanel("doctors");
              }).catch(showError);
          });
        });
      });
    }).catch(function (err) {
      body.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>";
    });
  }

  function bindDoctorButtons(scope, users, tab) {
    function find(id) { return users.find(function (u) { return String(u.id) === String(id); }); }
    scope.querySelectorAll("[data-view]").forEach(function (b) {
      b.addEventListener("click", function () { go("doctorProfileAdmin", { doctorId: Number(b.getAttribute("data-view")) }); });
    });
    scope.querySelectorAll("[data-approve]").forEach(function (b) {
      b.addEventListener("click", function () {
        var u = find(b.getAttribute("data-approve"));
        if (u) approveDoctor(u, function () { refreshPanel(tab); });
      });
    });
    scope.querySelectorAll("[data-reject]").forEach(function (b) {
      b.addEventListener("click", function () {
        var u = find(b.getAttribute("data-reject"));
        if (!u) return;
        setStatus(u, "reject", t("rejectDoctor"),
          t("rejectDoctorMsg", { name: u.name, phone: u.phone || "" }),
          t("nameRejected", { name: u.name }), function () { refreshPanel(tab); });
      });
    });
    scope.querySelectorAll("[data-block]").forEach(function (b) {
      b.addEventListener("click", function () {
        var u = find(b.getAttribute("data-block"));
        if (!u) return;
        setStatus(u, "block", t("blockDoctor"),
          t("blockDoctorMsg", { name: u.name }),
          t("nameBlocked", { name: u.name }), function () { refreshPanel(tab); });
      });
    });
    scope.querySelectorAll("[data-unblock]").forEach(function (b) {
      b.addEventListener("click", function () {
        var u = find(b.getAttribute("data-unblock"));
        if (!u) return;
        setStatus(u, "unblock", t("unblockDoctor"),
          t("unblockDoctorMsg", { name: u.name }),
          t("nameUnblocked", { name: u.name }), function () { refreshPanel(tab); });
      });
    });
  }

  /* Queries inbox: real submissions from the Queries form
   * (submitquery). Mark read / delete hit the backend actions. */
  function renderQueries(body) {
    body.innerHTML = spinnerHtml(t("loadingQueries"));
    api("adminlistqueries", {}).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || t("couldNotLoadQueries"));
      var list = r.queries || [];
      if (!list.length) {
        body.innerHTML = '<p class="re-adm-empty">' + esc(t("noQueriesYet")) + "</p>";
        return;
      }
      body.innerHTML = '<div class="re-adm-list">' + list.map(function (q) {
        return '<div class="re-adm-card">' +
          '<div class="re-adm-row"><div class="re-adm-col">' +
          '<div class="re-adm-name">' + esc(q.subject || t("querySingular")) + "</div>" +
          '<span class="re-adm-line wrap">' + esc(q.name || "") +
            (q.reason ? " · " + esc(q.reason) : "") + "</span>" +
          '<span class="re-adm-line wrap">' + esc(fmtDate(q.created_at)) + "</span>" +
          "</div>" +
          (q.is_read ? "" : '<span class="re-adm-badge pending">' + esc(t("newBadge")) + "</span>") +
          "</div>" +
          '<p class="re-adm-line wrap" style="margin-top:8px;white-space:pre-wrap">' + esc(q.message || "") + "</p>" +
          '<div class="re-adm-row" style="margin-top:10px">' +
          (q.phone ? '<a class="re-adm-btn" href="https://wa.me/' + esc(String(q.phone).replace(/\D/g, "")) +
            '" target="_blank" rel="noopener"' + '>' + t("whatsapp") + '<' + '/a>' : "") +
          (q.is_read ? "" : '<button type="button" class="re-adm-btn primary" data-query-read="' + q.id + '">' + esc(t("markReadLower")) + '</button>') +
          '<button type="button" class="re-adm-btn danger" data-query-delete="' + q.id + '"' + '>' + t("delete") + '<' + '/button>' +
          "</div></div>";
      }).join("") + "</div>";
      body.querySelectorAll("[data-query-read]").forEach(function (b) {
        b.addEventListener("click", function () {
          b.disabled = true;
          api("adminmarkqueryread", { queryId: Number(b.getAttribute("data-query-read")) })
            .then(function () { renderQueries(body); })
            .catch(function (err) { b.disabled = false; showError(err); });
        });
      });
      body.querySelectorAll("[data-query-delete]").forEach(function (b) {
        b.addEventListener("click", function () {
          confirmDlg(t("deleteQueryQ"), t("thisQueryWillDeleted"), t("delete")).then(function (yes) {
            if (!yes) return;
            api("admindeletequery", { queryId: Number(b.getAttribute("data-query-delete")) })
              .then(function () { toast(t("queryDeleted")); renderQueries(body); })
              .catch(showError);
          });
        });
      });
    }).catch(function (err) {
      body.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>";
    });
  }

  function renderPatientsTab(body) {
    body.innerHTML = spinnerHtml(t("loadingPatients"));
    api("adminlistpatients", {}).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || t("couldNotLoadPatients"));
      var list = r.patients || [];
      if (!list.length) { body.innerHTML = '<p class="re-adm-empty">' + esc(t("noPatientsYet")) + "</p>"; return; }
      body.innerHTML = '<p class="re-adm-line wrap">' + esc(t("readOnlyWeb")) + "</p>" +
        '<div class="re-adm-list">' + list.map(function (p) {
          return '<div class="re-adm-card"><div class="re-adm-row">' + avatarHtml(p, 44) +
            '<div class="re-adm-col"><div class="re-adm-name">' + esc(p.name || t("patient")) + "</div>" +
            '<span class="re-adm-line">' + esc(p.phone || "") + "</span>" +
            '<span class="re-adm-line wrap">' + esc(p.condition || "") + "</span>" +
            '<span class="re-adm-line wrap">' + esc(t("doctorColon", { name: p.doctor_name || "—" })) + "</span></div></div></div>";
        }).join("") + "</div>";
    }).catch(function (err) {
      body.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>";
    });
  }

  /* ---------------- 5. loginActivity ---------------- */

  function logLabel(event) {
    var map = {
      login_success: t("loginSuccessful"), login_wrong_pin: t("wrongPinLabel"),
      login_wrong_code: t("wrongCodeLabel"), login_code_issued: t("loginCodeIssued"),
      login_blocked: t("loginBlocked"), signup_code_requested: t("signupCodeRequested"),
      signup_completed: t("signupCompleted"), admin_approve: t("doctorApproved"),
      admin_reject: t("doctorRejected"), admin_block: t("doctorBlocked"),
      admin_unblock: t("doctorUnblocked"), admin_set_duration: t("durationChanged"),
      backup_created: t("backupCreated"), backup_restored: t("backupRestored"),
      auto_backup_failed: t("autoBackupFailed"),
    };
    return map[event] || String(event || "").replace(/_/g, " ");
  }

  function renderLoginActivity(body, opts) {
    body.innerHTML =
      '<div class="re-adm-search">' +
      '<input type="search" class="re-adm-input" id="re-log-search" ' + 'placeholder="' + t("searchNameEvent") + '"' + ' ' + 'aria-label="' + t("searchLoginActivity") + '"' + ' />' +
      '<select class="re-adm-select" id="re-log-filter" ' + 'aria-label="' + t("filterLoginActivity") + '"' + '>' +
      LOG_FILTERS.map(function (f) { return '<option value="' + f.value + '">' + esc(t(f.labelKey)) + "</option>"; }).join("") +
      "</select></div>" +
      '<div class="re-logbox" id="re-logbox">' + spinnerHtml(t("loadingLoginActivity")) + "</div>";
    var box = body.querySelector("#re-logbox");
    var searchEl = body.querySelector("#re-log-search");
    var filterEl = body.querySelector("#re-log-filter");
    var timer = null;

    function load() {
      var search = searchEl.value.trim();
      var filter = filterEl.value;
      box.innerHTML = spinnerHtml(t("loadingLoginActivity"));
      api("adminloginlogs", { search: search, filter: filter, limit: 200 })
        .then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.error) || t("couldNotLoadLoginActivity"));
          var logs = r.logs || [];
          if (!logs.length) { box.innerHTML = '<p class="re-adm-empty"' + '>' + t("noLoginActivityFound") + '<' + '/p>'; return; }
          box.innerHTML = logs.map(function (l) {
            return '<div class="re-logrow"><div class="re-adm-name">' + esc(logLabel(l.event)) + "</div>" +
              '<div class="re-adm-line wrap">' + esc(l.actor_name || "—") +
              (l.detail ? " — " + esc(l.detail) : "") + "</div>" +
              '<div class="re-logmeta">' + esc(fmtDate(l.created_at)) + "</div></div>";
          }).join("");
        })
        .catch(function (err) { box.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>"; });
    }
    function debounced() {
      clearTimeout(timer);
      timer = setTimeout(load, 350);
    }
    searchEl.addEventListener("input", debounced);
    filterEl.addEventListener("change", load);
    load();
  }

  RE.screens.loginActivity = function (params) {
    var root = render("<h1" + ">" + t("loginActivity") + "<" + "/h1>" +
      '<div id="re-log-body"></div>' +
      '<div class="re-adm-row" style="margin-top:14px">' +
      '<button type="button" class="re-adm-btn" id="re-log-back"' + '>' + t("backToAdminPanel") + '<' + '/button></div>');
    root.querySelector("#re-log-back").addEventListener("click", function () { go("adminPanel", { tab: "activity" }); });
    renderLoginActivity(root.querySelector("#re-log-body"), {});
  };

  /* ---------------- 4. doctorProfileAdmin ---------------- */

  RE.screens.doctorProfileAdmin = function (params) {
    var doctorId = params && (params.doctorId || params.doctor_id || (params.doctor && params.doctor.id));
    var root = render("<h1" + ">" + t("doctorProfile") + "<" + "/h1>" +
      '<div id="re-doc-body">' + spinnerHtml("Loading doctor profile…") + "</div>" +
      '<div class="re-adm-row" style="margin-top:14px">' +
      '<button type="button" class="re-adm-btn" id="re-doc-back"' + '>' + t("backToAdminPanel") + '<' + '/button></div>');
    root.querySelector("#re-doc-back").addEventListener("click", function () { go("adminPanel", { tab: "doctors" }); });
    if (!doctorId) {
      root.querySelector("#re-doc-body").innerHTML = '<p class="re-adm-empty"' + '>' + t("noDoctorSelected") + '<' + '/p>';
      return;
    }
    var body = root.querySelector("#re-doc-body");
    api("admindoctorrecords", { doctorId: Number(doctorId) }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || t("couldNotLoadThisDoctor"));
      var d = r.doctor || {};
      var records = r.records || [];
      var html =
        '<div class="re-adm-card"><div class="re-profile-head">' + avatarHtml(d, 72) +
        '<div class="re-adm-col"><div class="re-adm-name" style="font-size:18px">' + esc(d.name || t("doctor")) + "</div>" +
        '<span class="re-adm-badge ' + esc(d.status || "") + '">' + esc(statusLabel(d.status)) + "</span> " +
        '<span class="re-adm-line wrap">Duration: ' + esc(durationLabel(d.duration_key)) +
        (d.duration_key === "lifetime" ? "" : " · until " + esc(fmtDay(d.duration_ends_at))) + "</span></div></div>" +
        '<dl class="re-kv" style="margin-top:10px">' +
        "<dt" + ">" + t("phone") + "<" + "/dt><dd>" + esc(d.phone || "—") + "</dd>" +
        "<dt" + ">" + t("email") + "<" + "/dt><dd>" + esc(d.email || "—") + "</dd>" +
        "<dt" + ">" + t("qualification") + "<" + "/dt><dd>" + esc(d.qualification || "—") + "</dd>" +
        "<dt" + ">" + t("clinic") + "<" + "/dt><dd>" + esc(d.clinic || "—") + "</dd>" +
        "<dt" + ">" + t("timings") + "<" + "/dt><dd>" + esc(d.timings || "—") + "</dd>" +
        "<dt" + ">" + t("bio") + "<" + "/dt><dd>" + esc(d.bio || "—") + "</dd>" +
        "<dt" + ">" + t("language") + "<" + "/dt><dd>" + esc(d.language || "—") + "</dd>" +
        "<dt" + ">" + t("joined") + "<" + "/dt><dd>" + esc(fmtDay(d.created_at)) + "</dd>" +
        "<dt" + ">" + t("lastBackup") + "<" + "/dt><dd>" + esc(d.last_backup_at ? fmtDate(d.last_backup_at) : "—") + "</dd>" +
        "</dl></div>";

      html += '<div class="re-section"><h3>' + esc(t("patientsCountTitle", { count: records.length })) + "</h3>";
      if (!records.length) {
        html += '<p class="re-adm-empty"' + '>' + t("noPatientsDoctor") + '<' + '/p>';
      } else {
        html += '<div class="re-adm-list">' + records.map(function (rec, i) {
          var p = rec.patient || {};
          return '<div class="re-adm-card"><div class="re-adm-row">' + avatarHtml(p, 44) +
            '<div class="re-adm-col"><div class="re-adm-name">' + esc(p.name || t("patient")) + "</div>" +
            '<span class="re-adm-line">' + esc(p.phone || "") + "</span>" +
            '<span class="re-adm-line wrap">' + esc(p.condition || "") + "</span></div></div>" +
            '<div class="re-adm-row" style="margin-top:10px">' +
            '<button type="button" class="re-adm-btn" data-rec="' + i + '"' + '>' + t("viewRecordsOfPatient") + '<' + '/button></div>' +
            '<div id="re-rec-' + i + '" style="display:none;margin-top:12px"></div></div>';
        }).join("") + "</div>";
      }
      html += "</div>";
      body.innerHTML = html;

      body.querySelectorAll("[data-rec]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var i = Number(btn.getAttribute("data-rec"));
          var rec = records[i];
          var box = body.querySelector("#re-rec-" + i);
          if (!box || !rec) return;
          if (box.style.display === "none") {
            box.innerHTML = recordHtml(rec);
            box.style.display = "block";
            btn.textContent = t("hideRecords");
          } else {
            box.style.display = "none";
            btn.textContent = t("viewRecordsOfPatient");
          }
        });
      });
    }).catch(function (err) {
      body.innerHTML = '<p class="re-adm-empty">' + esc(showError(err)) + "</p>";
    });
  };

  function recordHtml(rec) {
    var p = rec.patient || {};
    var s = rec.sections || {};
    var weeks = rec.weeks || [];
    var media = rec.sectionMedia || {};
    function sectionBlock(title, kind) {
      var items = (media[kind] || []).map(function (m) {
        return '<span class="re-adm-line wrap">' + esc(m.file_name || m.storage_url || t("media")) + "</span>";
      }).join("");
      return '<div class="re-adm-card" style="margin-top:8px"><h3>' + esc(title) + "</h3>" +
        '<p class="re-adm-line wrap">' + esc(s[kind] || "—") + "</p>" + items + "</div>";
    }
    var html = '<div class="re-adm-card" style="background:var(--surface-soft,#f9fafb)">' +
      '<div class="re-adm-name">' + esc(p.name || t("patient")) + " — " + esc(t("fullRecord")) + "</div>" +
      '<span class="re-adm-line">' + esc(t("ageColon", { age: p.age == null ? "—" : p.age })) + " · " + esc(p.gender || "—") + "</span>" +
      '<span class="re-adm-line wrap">' + esc(t("conditionColon", { value: p.condition || "—" })) + "</span>" +
      '<span class="re-adm-line wrap">' + esc(t("diagnosisColon", { value: p.diagnosis || "—" })) + "</span></div>" +
      sectionBlock("1. " + t("documentation"), "documentation") +
      sectionBlock("2. " + t("history"), "history") +
      sectionBlock("3. " + t("assessmentPlan"), "assessment");
    html += '<div class="re-section"><h3' + '>' + t("patient.treatmentWeeks") + '<' + '/h3>';
    if (!weeks.length) html += '<p class="re-adm-empty"' + '>' + t("noTreatmentWeeks") + '<' + '/p>';
    else {
      html += weeks.map(function (w) {
        var wm = (w.media || []).map(function (m) {
          return '<span class="re-adm-line wrap">' + esc(m.file_name || t("media")) + "</span>";
        }).join("");
        return '<div class="re-adm-card" style="margin-top:8px"><div class="re-adm-name"' + '>' + t("patient.week") + ' ' + esc(w.week_number) +
          " · " + esc(w.status || "") + "</div>" +
          '<span class="re-adm-line wrap">' + esc(t("start")) + ': ' + esc(w.start_date || "—") + "</span>" +
          '<p class="re-adm-line wrap"><strong>' + esc(t("patient.exercises")) + ':</strong> ' + esc(w.exercises || "—") + "</p>" +
          '<p class="re-adm-line wrap"><strong>' + esc(t("patient.outcomes")) + ':</strong> ' + esc(w.outcomes || "—") + "</p>" +
          '<p class="re-adm-line wrap"><strong>' + esc(t("patient.goals")) + ':</strong> ' + esc(w.goals || "—") + "</p>" + wm + "</div>";
      }).join("");
    }
    return html + "</div>";
  }

  // Expose a tiny handle for the shell/tests (no secrets, read-only info).
  RE.admin = {
    screens: ["adminHome", "adminPanel", "adminProfile", "doctorProfileAdmin", "loginActivity"],

  };
})();
