/* Rehab Easy — Doctor screens.
 * Registers RE.screens.doctorHome, patients, addPatient, patientDetail,
 * sectionEdit, weekDetail, weekForm, doctorProfile.
 * Shell contract (public/app.js): RE.api(action, body), RE.go(screen, params),
 * RE.t(key), RE.toast(msg), RE.showDialog(opts), RE.state.
 * API actions come from src/index.js. No secrets are stored or written here.
 */
(function () {
  "use strict";
  var RE = (window.RE = window.RE || {});
  RE.screens = RE.screens || {};
  var app = function () { return document.getElementById("app"); };

  /* ---------- small helpers ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function tr(key, fb) {
    try {
      var vars = (fb && typeof fb === "object") ? fb : null;
      var v = RE.t && RE.t(key, vars);
      if (v && v !== key) return v;
    } catch (e) { /* fall through to English fallback */ }
    return vars ? key : fb;
  }
  function api(action, body) {
    if (typeof RE.api !== "function") return Promise.reject(new Error(tr("serviceUnavailable")));
    return Promise.resolve(RE.api(action, body || {}));
  }
  function go(screen, params) {
    if (typeof RE.go === "function") RE.go(screen, params || {});
  }
  function toast(msg) {
    try { if (typeof RE.toast === "function") { RE.toast(msg); return; } } catch (e) { /* fallback below */ }
    var t = document.createElement("div");
    t.className = "re-toast-fallback";
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3500);
  }
  function fmtDate(d) {
    if (!d) return "";
    var dt = new Date(String(d).length <= 10 ? d + "T00:00:00" : d);
    if (isNaN(dt.getTime())) return String(d);
    return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  function todayStr() {
    return new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  function initials(name) {
    var parts = String(name || "?").trim().split(/\s+/);
    return ((parts[0] || "?")[0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
  }
  function avatarHtml(url, name, size) {
    var s = size || 56;
    if (url) return '<span class="re-avatar" style="width:' + s + 'px;height:' + s + 'px"><img src="' + esc(url) + '" alt=""></span>';
    return '<span class="re-avatar re-avatar-initials" style="width:' + s + 'px;height:' + s + 'px">' + esc(initials(name)) + "</span>";
  }
  function statusLabel(st) {
    return { completed: tr("completed"), current: tr("current"), upcoming: tr("patient.upcomingWeek"), not_added: tr("patient.notAddedYet") }[st] || tr("patient.notAddedYet");
  }
  function setErr(id, msg) {
    var el = document.getElementById(id);
    if (el) el.textContent = msg || "";
    return !msg;
  }
  function clearErrs(root) {
    (root || document).querySelectorAll(".re-err").forEach(function (el) { el.textContent = ""; });
  }
  function failMsg(r) {
    if (r && r.error) return r.error;
    return tr("pleaseTryAgain");
  }
  function loadingHtml(title) {
    return '<div class="re-wrap"><div class="re-loading">' + esc(title || tr("loading")) + "</div></div>";
  }
  function errorHtml(msg, retryFn) {
    var id = "re-retry-" + Math.floor(Math.random() * 1e9);
    setTimeout(function () {
      var b = document.getElementById(id);
      if (b) b.addEventListener("click", retryFn);
    }, 0);
    return '<div class="re-wrap"><div class="re-card re-error-card"><p>' + esc(msg) + '</p>' +
      '<button id="' + id + '" class="re-btn re-btn-primary"' + '>' + tr("tryAgain") + '<' + '/button></div></div>';
  }

  /* ---------- modal + confirm + OTP dialogs (own overlay; RE.showDialog tried first for confirms) ---------- */
  function openModal(html) {
    closeModal();
    var ov = document.createElement("div");
    ov.className = "re-modal-overlay";
    ov.id = "re-modal";
    ov.innerHTML = '<div class="re-modal" role="dialog">' + html + "</div>";
    ov.addEventListener("click", function (e) { if (e.target === ov) closeModal(); });
    document.body.appendChild(ov);
    return ov;
  }
  function closeModal() {
    var m = document.getElementById("re-modal");
    if (m) m.remove();
  }
  function confirmDlg(title, message, okLabel) {
    // Try the shell dialog first when it behaves like a promise-based confirm.
    try {
      if (typeof RE.showDialog === "function") {
        var r = RE.showDialog({ title: title, body: esc(message), actions: [
          { label: okLabel || tr("delete"), value: true, kind: "danger" },
          { label: tr("cancel"), value: false, kind: "ghost" }
        ] });
        if (r && typeof r.then === "function") {
          return r.then(function (v) { return !!v; }).catch(function () { return confirmFallback(title, message, okLabel); });
        }
        if (typeof r === "boolean") return Promise.resolve(r);
      }
    } catch (e) { /* fall through to own modal */ }
    return confirmFallback(title, message, okLabel);
  }
  function confirmFallback(title, message, okLabel) {
    return new Promise(function (resolve) {
      var ov = openModal(
        '<h3 class="re-modal-title">' + esc(title) + "</h3>" +
        '<p class="re-modal-text">' + esc(message) + "</p>" +
        '<div class="re-modal-actions">' +
        '<button class="re-btn re-btn-ghost" id="re-modal-cancel"' + '>' + tr("cancel") + '<' + '/button>' +
        '<button class="re-btn re-btn-danger" id="re-modal-ok">' + esc(okLabel || tr("delete")) + "</button></div>");
      ov.querySelector("#re-modal-cancel").addEventListener("click", function () { closeModal(); resolve(false); });
      ov.querySelector("#re-modal-ok").addEventListener("click", function () { closeModal(); resolve(true); });
    });
  }
  function otpDlg(title, message) {
    return new Promise(function (resolve) {
      var ov = openModal(
        '<h3 class="re-modal-title">' + esc(title) + "</h3>" +
        '<p class="re-modal-text">' + esc(message) + "</p>" +
        '<label class="re-label" for="re-otp-input"' + '>' + tr("enterOtp") + '<' + '/label>' +
        '<input id="re-otp-input" class="re-input re-otp-input" inputmode="numeric" autocomplete="one-time-code" maxlength="6" ' + 'placeholder="' + tr("sixDigitCode") + '"' + '>' +
        '<div class="re-err" id="re-otp-err"></div>' +
        '<div class="re-modal-actions">' +
        '<button class="re-btn re-btn-ghost" id="re-modal-cancel"' + '>' + tr("cancel") + '<' + '/button>' +
        '<button class="re-btn re-btn-primary" id="re-modal-ok"' + '>' + tr("confirm") + '<' + '/button></div>');
      var input = ov.querySelector("#re-otp-input");
      input.focus();
      input.addEventListener("input", function () { input.value = input.value.replace(/\D/g, "").slice(0, 6); });
      input.addEventListener("paste", function (e) {
        e.preventDefault();
        var t = (e.clipboardData || window.clipboardData).getData("text") || "";
        input.value = t.replace(/\D/g, "").slice(0, 6);
      });
      ov.querySelector("#re-modal-cancel").addEventListener("click", function () { closeModal(); resolve(null); });
      ov.querySelector("#re-modal-ok").addEventListener("click", function () {
        if (input.value.length !== 6) { setErr("re-otp-err", tr("codeRequired")); return; }
        var v = input.value; closeModal(); resolve(v);
      });
    });
  }

  /* ---------- photo / media handling ----------
   * Phase 1: if the shell offers a file helper use it, otherwise the file is
   * read locally and its data URL is passed to the API as the photo/media URL
   * (the API stores the URL; bytes never go through D1 directly).
   *
   * PHOTO SIZE GUARD (technical cap, NOT a user upload limit — no count or
   * size limit is imposed on media): a photo stored as a data URL lands in
   * a TEXT column, and a D1 row caps at 2MB. Every PHOTO (avatar / patient
   * photo / image media) is therefore compressed to max 640px JPEG first;
   * if the compressed data URL would still exceed ~1.5MB it is refused
   * client-side with a specific message instead of a cryptic server
   * failure. VIDEOS are passed through unchanged — no limit is applied
   * to them here (they need the Phase-2 blob store; see src/index.js). */
  var MAX_PHOTO_DATA_URL = 1500000; // ~1.5MB chars — headroom under D1's 2MB row cap
  var PHOTO_TOO_LARGE_MSG = tr("photoTooLarge");
  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var maxSide = 640;
            var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
            var w = Math.max(1, Math.round(img.width * scale));
            var h = Math.max(1, Math.round(img.height * scale));
            var canvas = document.createElement("canvas");
            canvas.width = w; canvas.height = h;
            var ctx = canvas.getContext("2d");
            if (!ctx) { reject(new Error(tr("fileCouldNotRead"))); return; }
            ctx.drawImage(img, 0, 0, w, h);
            var url = canvas.toDataURL("image/jpeg", 0.82);
            if (!url || url.length > MAX_PHOTO_DATA_URL) reject(new Error(PHOTO_TOO_LARGE_MSG));
            else resolve(url);
          } catch (e) { reject(new Error(tr("fileCouldNotRead"))); }
        };
        img.onerror = function () { reject(new Error(tr("fileCouldNotRead"))); };
        img.src = String(fr.result);
      };
      fr.onerror = function () { reject(new Error(tr("fileCouldNotRead"))); };
      fr.readAsDataURL(file);
    });
  }
  function fileToUrl(file) {
    if (typeof RE.uploadFile === "function") {
      return Promise.resolve(RE.uploadFile(file)).then(function (r) {
        if (typeof r === "string") return r;
        if (r && r.url) return r.url;
        if (r && r.storageUrl) return r.storageUrl;
        throw new Error(tr("fileCouldNotAdded"));
      });
    }
    if (isImageFile(file)) return compressImageFile(file);
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(String(fr.result)); };
      fr.onerror = function () { reject(new Error(tr("fileCouldNotRead"))); };
      fr.readAsDataURL(file);
    });
  }
  function isVideoFile(f) { return (f.type || "").indexOf("video") === 0 || /\.(mp4|mov|webm|mkv|avi)$/i.test(f.name || ""); }
  function isImageFile(f) { return (f.type || "").indexOf("image") === 0; }

  /* Avatar picker: round avatar + camera icon only. Tap to choose / replace. */
  function avatarPickerHtml(currentUrl, name, inputId) {
    return '<div class="re-avatar-picker" id="re-avatar-wrap">' +
      '<button type="button" class="re-avatar-btn" id="re-avatar-btn" ' + 'aria-label="' + tr("changePhotoLower") + '"' + '>' +
      avatarHtml(currentUrl, name, 96) +
      '<span class="re-camera-badge"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg></span>' +
      "</button>" +
      '<input type="file" id="' + inputId + '" accept="image/*" capture="environment" hidden>' +
      "</div>";
  }
  function bindAvatarPicker(inputId, onPicked) {
    var input = document.getElementById(inputId);
    var btn = document.getElementById("re-avatar-btn");
    if (!input || !btn) return;
    btn.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () {
      var f = input.files && input.files[0];
      input.value = "";
      if (f) onPicked(f);
    });
  }

  /* ---------- media grid + viewer ---------- */
  // M5 (audit 2026-12-10): only https:/blob: media URLs are rendered.
  function safeMediaUrl(u) {
    if (typeof u !== "string" || !u) return false;
    try { var pr = new URL(u).protocol; return pr === "https:" || pr === "blob:"; } catch (e) { return false; }
  }
  function mediaGridHtml(items) {
    items = (items || []).filter(function (m) { return m && safeMediaUrl(m.storage_url); });
    if (!items || !items.length) return '<p class="re-empty"' + '>' + tr("nothingAddedYet") + '<' + '/p>';
    return '<div class="re-media-grid">' + items.map(function (m) {
      var isVid = m.media_type === "video";
      var inner = isVid
        ? '<video src="' + esc(m.storage_url) + '" preload="metadata" muted playsinline></video><span class="re-play-badge">▶</span>'
        : '<img src="' + esc(m.storage_url) + '" alt="' + esc(m.file_name || tr("photo")) + '" loading="lazy">';
      return '<button type="button" class="re-media-item" data-media-id="' + m.id + '" aria-label="' + esc(m.file_name || tr("media")) + '">' + inner + "</button>";
    }).join("") + "</div>";
  }
  function bindMediaGrid(items, onDeleted) {
    document.querySelectorAll(".re-media-item").forEach(function (el) {
      el.addEventListener("click", function () {
        var id = Number(el.getAttribute("data-media-id"));
        var m = (items || []).find(function (x) { return x.id === id; });
        if (m) openMediaViewer(m, onDeleted);
      });
    });
  }
  function openMediaViewer(m, onDeleted) {
    if (!m || !safeMediaUrl(m.storage_url)) return;
    var isVid = m.media_type === "video";
    var body = isVid
      ? '<video src="' + esc(m.storage_url) + '" controls autoplay playsinline class="re-viewer-media"></video>'
      : '<img src="' + esc(m.storage_url) + '" alt="' + esc(m.file_name || tr("photo")) + '" class="re-viewer-media">';
    var ov = openModal(
      body +
      '<p class="re-viewer-name">' + esc(m.file_name || tr("file")) + "</p>" +
      '<div class="re-modal-actions">' +
      '<button class="re-btn re-btn-ghost" id="re-viewer-close"' + '>' + tr("close") + '<' + '/button>' +
      '<button class="re-btn re-btn-danger" id="re-viewer-delete"' + '>' + tr("deleteMedia") + '<' + '/button></div>');
    ov.querySelector("#re-viewer-close").addEventListener("click", closeModal);
    ov.querySelector("#re-viewer-delete").addEventListener("click", function () {
      confirmDlg(tr("deleteMediaQ"), tr("deleteMediaMsg"), tr("delete")).then(function (ok) {
        if (!ok) return;
        api("deletemedia", { mediaId: m.id }).then(function (r) {
          if (!r.ok) { toast(failMsg(r)); return; }
          closeModal();
          toast(tr("mediaDeleted"));
          if (typeof onDeleted === "function") onDeleted();
        }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
      });
    });
  }
  function bindMediaAdd(inputId, onFiles) {
    var input = document.getElementById(inputId);
    if (!input) return;
    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = "";
      if (files.length) onFiles(files);
    });
  }
  function addMediaFiles(patientId, target, files, onDone) {
    // target: { targetKind: "section"|"week", sectionKind?, weekId? }
    var chain = Promise.resolve();
    var failed = [];
    files.forEach(function (f) {
      chain = chain.then(function () {
        return fileToUrl(f).then(function (url) {
          return api("addmedia", {
            patientId: patientId,
            targetKind: target.targetKind,
            sectionKind: target.sectionKind || null,
            weekId: target.weekId || null,
            mediaType: isVideoFile(f) ? "video" : "image",
            fileName: f.name || "",
            mimeType: f.type || "",
            sizeBytes: f.size || 0,
            storageUrl: url
          });
        }).then(function (r) {
          if (!r.ok) failed.push(failMsg(r));
        }).catch(function (e) { failed.push(e.message || tr("pleaseTryAgain")); });
      });
    });
    return chain.then(function () {
      if (failed.length) toast(failed[0]);
      else toast(files.length === 1 ? tr("added") : tr("allFilesAdded"));
      if (typeof onDone === "function") onDone();
    });
  }

  /* ---------- current user ---------- */
  function currentUser() {
    if (RE.state && RE.state.user) return Promise.resolve(RE.state.user);
    return api("me").then(function (r) {
      if (!r.ok) throw new Error(failMsg(r));
      if (RE.state) RE.state.user = r.user;
      return r.user;
    });
  }

  /* ================================================================
     1. doctorHome
     ================================================================ */
  RE.screens.doctorHome = function (params) {
    var root = app();
    if (!root) return;
    root.innerHTML = loadingHtml(tr("loading"));
    Promise.all([api("getdoctorhome"), currentUser()]).then(function (res) {
      var home = res[0], user = res[1];
      if (!home.ok) { root.innerHTML = errorHtml(failMsg(home), function () { RE.screens.doctorHome(params); }); return; }
      var name = (user && user.name) || "";
      var recent = home.recentPatients || [];
      // Backup reminder: due when never backed up, or past the chosen frequency.
      var freq = (user && user.backup_frequency) || "daily";
      var last = (user && user.last_backup_at) || 0;
      var dueMs = freq === "weekly" ? 7 * 864e5 : freq === "monthly" ? 30 * 864e5 : 864e5;
      var backupDue = !last || (Date.now() - last > dueMs);
      var dismissed = false;
      try { dismissed = sessionStorage.getItem("re-backup-banner-dismissed") === "1"; } catch (e) { /* ignore */ }
      var banner = "";
      if (backupDue && !dismissed) {
        banner = '<div class="re-card re-backup-banner" id="re-backup-banner">' +
          '<div><strong>' + esc(tr("backUpYourData")) + '</strong><p>' + esc(tr("backupBanner", { time: last ? fmtDate(new Date(last).toISOString().slice(0, 10)) : tr("never") })) + '</p></div>' +
          '<div class="re-banner-actions"><button class="re-btn re-btn-primary re-btn-sm" id="re-backup-now"' + '>' + tr("backUpNowCap") + '<' + '/button>' +
          '<button class="re-btn re-btn-ghost re-btn-sm" id="re-backup-dismiss"' + '>' + tr("later") + '<' + '/button></div></div>';
      }
      root.innerHTML = '<div class="re-wrap">' +
        '<header class="re-home-head re-head-row"><div><h1 class="re-greeting">' + esc(tr("greeting", { name: "Dr " + name })) + "</h1>" +
        '<p class="re-sub">' + esc(todayStr()) + "</p></div>" +
        (typeof RE.bellHTML === "function" ? RE.bellHTML() : "") + "</header>" +
        banner +
        '<section class="re-card"><h2 class="re-section-title"' + '>' + tr("today") + '<' + '/h2>' +
        '<p class="re-summary">' + esc(tr("todaySummary", { patients: home.patientCount || 0, sessions: home.sessionCount || 0 })) + "</p>" +
        (recent.length
          ? '<ul class="re-recent-list">' + recent.map(function (p) {
            return '<li><button type="button" class="re-recent-item" data-patient-id="' + p.id + '">' +
              avatarHtml(p.photo_url, p.name, 44) +
              '<span class="re-recent-text"><strong>' + esc(p.name) + "</strong>" +
              (p.condition ? "<span>" + esc(p.condition) + "</span>" : "") + "</span>" +
              '<span class="re-chevron">›</span></button></li>';
          }).join("") + "</ul>"
          : '<p class="re-empty"' + '>' + tr("noPatientsYetAdd") + '<' + '/p>') +
        "</section>" +
        '<section class="re-quick"><h2 class="re-section-title"' + '>' + tr("quickActions") + '<' + '/h2>' +
        '<div class="re-quick-grid">' +
        '<button class="re-btn re-btn-primary re-btn-big" id="re-qa-add"' + '>' + tr("plusAddNewPatient") + '<' + '/button>' +
        '<button class="re-btn re-btn-outline re-btn-big" id="re-qa-list"' + '>' + tr("myPatients") + '<' + '/button>' +
        "</div></section></div>";
      if (typeof RE.bindBell === "function") RE.bindBell(root);
      document.getElementById("re-qa-add").addEventListener("click", function () { go("addPatient"); });
      document.getElementById("re-qa-list").addEventListener("click", function () { go("patients"); });
      root.querySelectorAll(".re-recent-item").forEach(function (b) {
        b.addEventListener("click", function () { go("patientDetail", { patientId: Number(b.getAttribute("data-patient-id")) }); });
      });
      var bn = document.getElementById("re-backup-now");
      if (bn) bn.addEventListener("click", function () {
        bn.disabled = true;
        api("backupnow").then(function (r) {
          if (!r.ok) { toast(failMsg(r)); bn.disabled = false; return; }
          toast(tr("backupDone"));
          try { sessionStorage.setItem("re-backup-banner-dismissed", "1"); } catch (e) { /* ignore */ }
          if (RE.state && RE.state.user) RE.state.user.last_backup_at = Date.now();
          RE.screens.doctorHome(params);
        }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); bn.disabled = false; });
      });
      var bd = document.getElementById("re-backup-dismiss");
      if (bd) bd.addEventListener("click", function () {
        try { sessionStorage.setItem("re-backup-banner-dismissed", "1"); } catch (e) { /* ignore */ }
        var el = document.getElementById("re-backup-banner");
        if (el) el.remove();
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.doctorHome(params); });
    });
  };

  /* ================================================================
     2. patients
     ================================================================ */
  RE.screens.patients = function (params) {
    var root = app();
    if (!root) return;
    root.innerHTML = loadingHtml(tr("loadingPatients"));
    api("listpatients").then(function (r) {
      if (!r.ok) { root.innerHTML = errorHtml(failMsg(r), function () { RE.screens.patients(params); }); return; }
      var all = r.patients || [];
      root.innerHTML = '<div class="re-wrap">' +
        '<header class="re-page-head"><h1 class="re-page-title"' + '>' + tr("myPatients") + '<' + '/h1></header>' +
        '<div class="re-search"><input id="re-patient-search" class="re-input" type="search" ' + 'placeholder="' + tr("searchPatientsHint") + '"' + ' ' + 'aria-label="' + tr("searchPatientsLabel") + '"' + '></div>' +
        '<div class="re-patient-grid" id="re-patient-grid"></div>' +
        '<button class="re-btn re-btn-primary re-btn-big re-add-tile" id="re-add-patient"' + '>' + tr("plusAddNewPatient") + '<' + '/button></div>';
      var grid = document.getElementById("re-patient-grid");
      var search = document.getElementById("re-patient-search");
      function render(list) {
        if (!list.length) {
          grid.innerHTML = '<p class="re-empty re-empty-full">' + (all.length ? tr("noPatientsMatch") : tr("noPatientsYetAdd")) + "</p>";
          return;
        }
        grid.innerHTML = list.map(function (p) {
          return '<button type="button" class="re-card re-patient-card" data-patient-id="' + p.id + '">' +
            avatarHtml(p.photo_url, p.name, 56) +
            '<span class="re-patient-text"><strong>' + esc(p.name) + "</strong>" +
            (p.condition ? "<span>" + esc(p.condition) + "</span>" : (p.phone ? "<span>" + esc(p.phone) + "</span>" : "")) +
            "</span></button>";
        }).join("");
        grid.querySelectorAll(".re-patient-card").forEach(function (b) {
          b.addEventListener("click", function () { go("patientDetail", { patientId: Number(b.getAttribute("data-patient-id")) }); });
        });
      }
      render(all);
      search.addEventListener("input", function () {
        var q = search.value.trim().toLowerCase();
        if (!q) { render(all); return; }
        render(all.filter(function (p) {
          return (p.name || "").toLowerCase().indexOf(q) !== -1 ||
            (p.phone || "").toLowerCase().indexOf(q) !== -1 ||
            (p.condition || "").toLowerCase().indexOf(q) !== -1;
        }));
      });
      document.getElementById("re-add-patient").addEventListener("click", function () { go("addPatient"); });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.patients(params); });
    });
  };

  /* ================================================================
     3. addPatient (also used to edit an existing patient)
     ================================================================ */
  RE.screens.addPatient = function (params) {
    var root = app();
    if (!root) return;
    params = params || {};
    var patientId = params.patientId ? Number(params.patientId) : null;
    var editing = !!patientId;
    root.innerHTML = loadingHtml(editing ? tr("loadingPatient") : tr("addNewPatient"));
    var loadP = editing
      ? api("getpatientrecord", { patientId: patientId }).then(function (r) {
        if (!r.ok) throw new Error(failMsg(r));
        return r.patient;
      })
      : Promise.resolve(null);
    loadP.then(function (patient) {
      var p = patient || {};
      var pendingPhotoUrl = null; // chosen but not yet saved (new patient)
      var currentPhoto = p.photo_url || "";
      root.innerHTML = '<div class="re-wrap re-narrow">' +
        '<header class="re-page-head"><button type="button" class="re-back" id="re-back">‹ ' + esc(tr("back")) + '</button>' +
        '<h1 class="re-page-title">' + (editing ? tr("editPatient") : tr("addNewPatient")) + "</h1></header>" +
        '<form class="re-card re-form" id="re-patient-form" novalidate>' +
        '<div class="re-photo-row">' + avatarPickerHtml(currentPhoto, p.name || "", "re-photo-input") + "</div>" +
        '<div class="re-err re-form-err" id="err-form"></div>' +
        '<label class="re-label" for="re-f-name"' + '>' + tr("name") + '<' + '/label>' +
        '<input id="re-f-name" class="re-input" type="text" ' + 'placeholder="' + tr("enterPatientName") + '"' + ' value="' + esc(p.name || "") + '" maxlength="80">' +
        '<div class="re-err" id="err-name"></div>' +
        '<label class="re-label" for="re-f-phone"' + '>' + tr("phone") + '<' + '/label>' +
        '<input id="re-f-phone" class="re-input" type="tel" ' + 'placeholder="' + tr("enterPhoneNumberHint") + '"' + ' value="' + esc(p.phone || "") + '" maxlength="20">' +
        '<div class="re-err" id="err-phone"></div>' +
        '<label class="re-label" for="re-f-age"' + '>' + tr("patient.age") + '<' + '/label>' +
        '<input id="re-f-age" class="re-input" type="number" min="0" max="120" ' + 'placeholder="' + tr("enterAge") + '"' + ' value="' + esc(p.age == null ? "" : p.age) + '">' +
        '<div class="re-err" id="err-age"></div>' +
        '<label class="re-label" for="re-f-gender"' + '>' + tr("patient.gender") + '<' + '/label>' +
        '<select id="re-f-gender" class="re-input re-select">' +
        '<option value=""' + '>' + tr("selectGender") + '<' + '/option>' +
        '<option value="Male"' + (p.gender === "Male" ? " selected" : "") + ">" + esc(tr("male")) + "</option>" +
        '<option value="Female"' + (p.gender === "Female" ? " selected" : "") + ">" + esc(tr("female")) + "</option>" +
        '<option value="Other"' + (p.gender === "Other" ? " selected" : "") + ">" + esc(tr("other")) + "</option>" +
        "</select>" +
        '<div class="re-err" id="err-gender"></div>' +
        '<label class="re-label" for="re-f-condition"' + '>' + tr("patient.condition") + '<' + '/label>' +
        '<input id="re-f-condition" class="re-input" type="text" ' + 'placeholder="' + tr("enterCondition") + '"' + ' value="' + esc(p.condition || "") + '" maxlength="200">' +
        '<div class="re-err" id="err-condition"></div>' +
        '<label class="re-label" for="re-f-diagnosis"' + '>' + tr("patient.diagnosis") + '<' + '/label>' +
        '<input id="re-f-diagnosis" class="re-input" type="text" ' + 'placeholder="' + tr("enterDiagnosis") + '"' + ' value="' + esc(p.diagnosis || "") + '" maxlength="200">' +
        '<div class="re-err" id="err-diagnosis"></div>' +
        '<button type="submit" class="re-btn re-btn-primary re-btn-big re-submit" id="re-save-patient">' + (editing ? tr("saveChanges") : tr("addPatient")) + "</button>" +
        "</form></div>";
      document.getElementById("re-back").addEventListener("click", function () {
        go(editing ? "patientDetail" : "patients", editing ? { patientId: patientId } : {});
      });
      var onPhotoPicked = function (file) {
        fileToUrl(file).then(function (url) {
          var wrap = document.getElementById("re-avatar-wrap");
          if (wrap) wrap.outerHTML = avatarPickerHtml(url, document.getElementById("re-f-name").value || p.name || "", "re-photo-input");
          bindAvatarPicker("re-photo-input", onPhotoPicked);
          if (editing) {
            api("setpatientphoto", { patientId: patientId, photoUrl: url }).then(function (r) {
              if (!r.ok) toast(failMsg(r)); else { currentPhoto = url; toast(tr("photoUpdated")); }
            }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
          } else {
            pendingPhotoUrl = url;
            currentPhoto = url;
          }
        }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
      };
      bindAvatarPicker("re-photo-input", onPhotoPicked);
      document.getElementById("re-patient-form").addEventListener("submit", function (e) {
        e.preventDefault();
        clearErrs(root);
        var name = document.getElementById("re-f-name").value.trim();
        var phone = document.getElementById("re-f-phone").value.trim();
        var ageRaw = document.getElementById("re-f-age").value;
        var gender = document.getElementById("re-f-gender").value;
        var condition = document.getElementById("re-f-condition").value.trim();
        var diagnosis = document.getElementById("re-f-diagnosis").value.trim();
        var valid = true;
        if (name.length < 2) { setErr("err-name", tr("patientNameRequired")); valid = false; }
        if (!gender) { setErr("err-gender", tr("selectGenderError")); valid = false; }
        if (ageRaw !== "" && (isNaN(Number(ageRaw)) || Number(ageRaw) < 0 || Number(ageRaw) > 120)) {
          setErr("err-age", tr("validAgeError")); valid = false;
        }
        if (!valid) return;
        var btn = document.getElementById("re-save-patient");
        btn.disabled = true;
        var body = { name: name, phone: phone, age: ageRaw === "" ? null : Number(ageRaw), gender: gender, condition: condition, diagnosis: diagnosis };
        var call = editing
          ? api("updatepatient", Object.assign({ patientId: patientId }, body))
          : api("addpatient", body);
        call.then(function (r) {
          if (!r.ok) {
            var msg = failMsg(r);
            if (/name/i.test(msg)) setErr("err-name", msg);
            else if (/age/i.test(msg)) setErr("err-age", msg);
            else if (/phone/i.test(msg)) setErr("err-phone", msg);
            else setErr("err-form", msg);
            btn.disabled = false;
            return;
          }
          var id = editing ? patientId : r.patientId;
          var afterPhoto = Promise.resolve();
          if (!editing && pendingPhotoUrl && id) {
            afterPhoto = api("setpatientphoto", { patientId: id, photoUrl: pendingPhotoUrl }).catch(function () { /* photo is optional */ });
          }
          afterPhoto.then(function () {
            toast(editing ? tr("patientUpdated") : tr("patientAdded"));
            go("patientDetail", { patientId: id });
          });
        }).catch(function (err) { setErr("err-form", err.message || tr("pleaseTryAgain")); btn.disabled = false; });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.addPatient(params); });
    });
  };

  /* ================================================================
     4. patientDetail
     Fixed order: 1 Documentation, 2 History, 3 Assessment Plan,
     then Treatment Plan Weeks. Plus Treatment Sessions (kept).
     ================================================================ */
  var SECTION_ORDER = [
    { kind: "documentation", n: 1, titleKey: "documentation" },
    { kind: "history", n: 2, titleKey: "history" },
    { kind: "assessment", n: 3, titleKey: "assessmentPlan" }
  ];
  function sectionPreview(text) {
    var t = String(text || "").trim();
    if (!t) return tr("patient.nothingWritten");
    return t.length > 140 ? t.slice(0, 140) + "…" : t;
  }
  function loadRecord(patientId) {
    return api("getpatientrecord", { patientId: patientId }).then(function (r) {
      if (!r.ok) throw new Error(failMsg(r));
      return r;
    });
  }

  RE.screens.patientDetail = function (params) {
    var root = app();
    if (!root) return;
    params = params || {};
    var patientId = Number(params.patientId);
    if (!patientId) { root.innerHTML = errorHtml(tr("patientNotFound"), function () { go("patients"); }); return; }
    root.innerHTML = loadingHtml(tr("loadingRecord"));
    Promise.all([
      loadRecord(patientId),
      api("listpatientextras", { patientId: patientId }).then(function (r) { return r.ok ? (r.sessions || []) : []; }).catch(function () { return []; })
    ]).then(function (res) {
      var rec = res[0], sessions = res[1];
      var p = rec.patient;
      var weeks = (rec.weeks || []).slice().sort(function (a, b) { return a.week_number - b.week_number; });
      var media = rec.sectionMedia || {};
      root.innerHTML = '<div class="re-wrap">' +
        '<header class="re-page-head"><button type="button" class="re-back" id="re-back">‹ ' + esc(tr("myPatients")) + '</button>' +
        '<div class="re-detail-head">' +
        '<div class="re-detail-photo" id="re-detail-photo">' + avatarPickerHtml(p.photo_url, p.name, "re-detail-photo-input") + "</div>" +
        '<div class="re-detail-id"><h1 class="re-page-title">' + esc(p.name) + '</h1>' +
        '<span class="re-status-badge"' + '>' + tr("active") + '<' + '/span>' +
        '<p class="re-sub">' + [p.age != null ? esc(tr("yrs", { age: p.age })) : "", p.gender ? esc(p.gender) : "", p.phone ? esc(p.phone) : ""].filter(Boolean).join(" · ") + "</p>" +
        (p.condition ? '<p class="re-sub"><strong>' + esc(tr("patient.condition")) + ':</strong> ' + esc(p.condition) + "</p>" : "") +
        (p.diagnosis ? '<p class="re-sub"><strong>' + esc(tr("patient.diagnosis")) + ':</strong> ' + esc(p.diagnosis) + "</p>" : "") +
        (p.photo_url ? '<button type="button" class="re-link-btn" id="re-remove-photo"' + '>' + tr("removePhotoLower") + '<' + '/button>' : "") +
        "</div></div>" +
        '<div class="re-head-actions"><button class="re-btn re-btn-outline" id="re-edit-patient"' + '>' + tr("editDetailsCap") + '<' + '/button></div></header>' +
        '<section class="re-card"><h2 class="re-section-title"' + '>' + tr("patientRecord") + '<' + '/h2>' +
        SECTION_ORDER.map(function (s) {
          var m = media[s.kind] || [];
          return '<button type="button" class="re-section-row" data-kind="' + s.kind + '">' +
            '<span class="re-section-num">' + s.n + "</span>" +
            '<span class="re-section-text"><strong>' + esc(tr(s.titleKey)) + "</strong>" +
            '<span>' + esc(sectionPreview(rec.sections ? rec.sections[s.kind] : "")) + "</span>" +
            (m.length ? '<span class="re-media-count">' + esc(m.length === 1 ? tr("fileCountOne") : tr("filesCount", { count: m.length })) + "</span>" : "") +
            "</span><span class=\"re-chevron\">›</span></button>";
        }).join("") + "</section>" +
        '<section class="re-card"><div class="re-card-head"><h2 class="re-section-title"' + '>' + tr("treatmentPlanWeeks") + '<' + '/h2>' +
        '<button class="re-btn re-btn-primary re-btn-sm" id="re-add-week"' + '>' + tr("plusAddWeek") + '<' + '/button></div>' +
        (weeks.length
          ? '<div class="re-week-list">' + weeks.map(function (w) {
            return '<button type="button" class="re-week-card" data-week-id="' + w.id + '">' +
              '<span class="re-week-num">' + esc(tr("weekTitle", { n: w.week_number })) + "</span>" +
              '<span class="re-week-date">' + (w.start_date ? fmtDate(w.start_date) : tr("patient.notAddedYet")) + "</span>" +
              '<span class="re-status-pill re-st-' + (w.status || "not_added") + '">' + esc(statusLabel(w.status)) + "</span></button>";
          }).join("") + "</div>"
          : '<p class="re-empty"' + '>' + tr("noWeeksYet") + '<' + '/p>') +
        "</section>" +
        '<section class="re-card"><div class="re-card-head"><h2 class="re-section-title"' + '>' + tr("treatmentSessions") + '<' + '/h2></div>' +
        (sessions.length
          ? '<ul class="re-session-list">' + sessions.map(function (s) {
            return '<li class="re-session-row"><span><strong>' + esc(fmtDate(s.date)) + "</strong>" +
              (s.note ? " — " + esc(s.note) : "") + "</span>" +
              '<button type="button" class="re-link-btn re-danger-link" data-session-id="' + s.id + '"' + '>' + tr("delete") + '<' + '/button></li>';
          }).join("") + "</ul>"
          : '<p class="re-empty"' + '>' + tr("noSessionsYet") + '<' + '/p>') +
        '<form class="re-session-form" id="re-session-form">' +
        '<input id="re-session-date" class="re-input" type="date" ' + 'aria-label="' + tr("sessionDate") + '"' + '>' +
        '<input id="re-session-note" class="re-input" type="text" ' + 'placeholder="' + tr("sessionNote") + '"' + ' maxlength="500">' +
        '<button type="submit" class="re-btn re-btn-outline re-btn-sm"' + '>' + tr("addSession") + '<' + '/button></form>' +
        '<div class="re-err" id="err-session"></div></section>' +
        '<div class="re-danger-zone"><button class="re-btn re-btn-danger re-btn-big" id="re-delete-patient"' + '>' + tr("deletePatient") + '<' + '/button></div>' +
        "</div>";
      document.getElementById("re-back").addEventListener("click", function () { go("patients"); });
      document.getElementById("re-edit-patient").addEventListener("click", function () { go("addPatient", { patientId: patientId }); });
      bindAvatarPicker("re-detail-photo-input", function (file) {
        fileToUrl(file).then(function (url) {
          return api("setpatientphoto", { patientId: patientId, photoUrl: url });
        }).then(function (r) {
          if (!r.ok) { toast(failMsg(r)); return; }
          toast(tr("photoUpdated"));
          RE.screens.patientDetail(params);
        }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
      });
      var rmPhoto = document.getElementById("re-remove-photo");
      if (rmPhoto) rmPhoto.addEventListener("click", function () {
        confirmDlg(tr("removePhotoQ"), tr("patientPhotoRemovedMsg"), tr("remove")).then(function (ok) {
          if (!ok) return;
          api("deletepatientphoto", { patientId: patientId }).then(function (r) {
            if (!r.ok) { toast(failMsg(r)); return; }
            toast(tr("photoRemoved"));
            RE.screens.patientDetail(params);
          }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
        });
      });
      root.querySelectorAll(".re-section-row").forEach(function (b) {
        b.addEventListener("click", function () { go("sectionEdit", { patientId: patientId, kind: b.getAttribute("data-kind") }); });
      });
      root.querySelectorAll(".re-week-card").forEach(function (b) {
        b.addEventListener("click", function () { go("weekDetail", { patientId: patientId, weekId: Number(b.getAttribute("data-week-id")) }); });
      });
      document.getElementById("re-add-week").addEventListener("click", function () { go("weekForm", { patientId: patientId }); });
      root.querySelectorAll("[data-session-id]").forEach(function (b) {
        b.addEventListener("click", function () {
          confirmDlg(tr("deleteSessionQ"), tr("deleteSessionMsg"), tr("delete")).then(function (ok) {
            if (!ok) return;
            api("deletesession", { sessionId: Number(b.getAttribute("data-session-id")) }).then(function (r) {
              if (!r.ok) { toast(failMsg(r)); return; }
              toast(tr("sessionDeleted"));
              RE.screens.patientDetail(params);
            }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
          });
        });
      });
      document.getElementById("re-session-form").addEventListener("submit", function (e) {
        e.preventDefault();
        var date = document.getElementById("re-session-date").value;
        var note = document.getElementById("re-session-note").value.trim();
        if (!date) { setErr("err-session", tr("chooseDate")); return; }
        setErr("err-session", "");
        api("addsession", { patientId: patientId, date: date, note: note }).then(function (r) {
          if (!r.ok) { setErr("err-session", failMsg(r)); return; }
          toast(tr("sessionAdded"));
          RE.screens.patientDetail(params);
        }).catch(function (err) { setErr("err-session", err.message || tr("pleaseTryAgain")); });
      });
      document.getElementById("re-delete-patient").addEventListener("click", function () {
        confirmDlg(tr("deletePatientQ"), tr("deletePatientMsg", { name: p.name }), tr("delete")).then(function (ok) {
          if (!ok) return;
          api("requestdeletepatientcode", { patientId: patientId }).then(function (r) {
            if (!r.ok) { toast(failMsg(r)); return; }
            return otpDlg(tr("deletePatient"), r.emailed ? tr("otpSentEmail") : (r.note || tr("codeCouldNotSendAdmin")));
          }).then(function (code) {
            if (!code) return;
            return api("deletepatient", { patientId: patientId, code: code }).then(function (r2) {
              if (!r2.ok) { toast(failMsg(r2)); return; } // wrong OTP never deletes (server-gated)
              toast(tr("patientDeleted"));
              go("patients");
            });
          }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
        });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.patientDetail(params); });
    });
  };

  /* ================================================================
     5. sectionEdit — Documentation / History / Assessment Plan
     ================================================================ */
  RE.screens.sectionEdit = function (params) {
    var root = app();
    if (!root) return;
    params = params || {};
    var patientId = Number(params.patientId);
    var kind = params.kind;
    var meta = SECTION_ORDER.find(function (s) { return s.kind === kind; }) || SECTION_ORDER[0];
    if (!patientId || !kind) { root.innerHTML = errorHtml(tr("sectionNotFound"), function () { go("patients"); }); return; }
    root.innerHTML = loadingHtml(tr("loading"));
    loadRecord(patientId).then(function (rec) {
      var text = (rec.sections && rec.sections[kind]) || "";
      var items = (rec.sectionMedia && rec.sectionMedia[kind]) || [];
      root.innerHTML = '<div class="re-wrap re-narrow">' +
        '<header class="re-page-head"><button type="button" class="re-back" id="re-back">‹ ' + esc(rec.patient.name) + "</button>" +
        '<h1 class="re-page-title">' + meta.n + ". " + esc(meta.title) + "</h1></header>" +
        '<div class="re-card"><label class="re-label" for="re-section-text"' + '>' + tr("notes") + '<' + '/label>' +
        '<textarea id="re-section-text" class="re-input re-textarea" rows="8" ' + 'placeholder="' + tr("writeHere") + '"' + '>' + esc(text) + "</textarea>" +
        '<div class="re-err" id="err-section"></div>' +
        '<button class="re-btn re-btn-primary re-btn-big re-submit" id="re-save-section"' + '>' + tr("save") + '<' + '/button></div>' +
        '<section class="re-card"><div class="re-card-head"><h2 class="re-section-title">' + esc(tr("photosVideos")) + '</h2>' +
        '<button class="re-btn re-btn-outline re-btn-sm" id="re-add-media-btn"' + '>' + tr("addPhotosOrVideos") + '<' + '/button></div>' +
        '<input type="file" id="re-media-input" accept="image/*,video/*" multiple hidden>' +
        '<div id="re-media-wrap">' + mediaGridHtml(items) + "</div></section></div>";
      document.getElementById("re-back").addEventListener("click", function () { go("patientDetail", { patientId: patientId }); });
      bindMediaGrid(items, function () { RE.screens.sectionEdit(params); });
      document.getElementById("re-add-media-btn").addEventListener("click", function () { document.getElementById("re-media-input").click(); });
      bindMediaAdd("re-media-input", function (files) {
        addMediaFiles(patientId, { targetKind: "section", sectionKind: kind }, files, function () { RE.screens.sectionEdit(params); });
      });
      document.getElementById("re-save-section").addEventListener("click", function () {
        var btn = document.getElementById("re-save-section");
        btn.disabled = true;
        api("savesection", { patientId: patientId, kind: kind, text: document.getElementById("re-section-text").value }).then(function (r) {
          btn.disabled = false;
          if (!r.ok) { setErr("err-section", failMsg(r)); return; }
          toast(tr("saved"));
          go("patientDetail", { patientId: patientId });
        }).catch(function (e) { btn.disabled = false; setErr("err-section", e.message || tr("pleaseTryAgain")); });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.sectionEdit(params); });
    });
  };

  /* ================================================================
     6. weekDetail / weekForm
     ================================================================ */
  function weekFieldHtml(label, value) {
    return '<div class="re-week-field"><h3 class="re-field-title">' + esc(label) + "</h3>" +
      '<p class="re-field-text">' + (String(value || "").trim() ? esc(value) : tr("patient.nothingWritten")) + "</p></div>";
  }
  RE.screens.weekDetail = function (params) {
    var root = app();
    if (!root) return;
    params = params || {};
    var patientId = Number(params.patientId);
    var weekId = Number(params.weekId);
    if (!patientId || !weekId) { root.innerHTML = errorHtml(tr("weekNotFound"), function () { go("patients"); }); return; }
    root.innerHTML = loadingHtml(tr("loadingWeek"));
    loadRecord(patientId).then(function (rec) {
      var w = (rec.weeks || []).find(function (x) { return x.id === weekId; });
      if (!w) { root.innerHTML = errorHtml(tr("weekNotFound"), function () { go("patientDetail", { patientId: patientId }); }); return; }
      var items = w.media || [];
      root.innerHTML = '<div class="re-wrap re-narrow">' +
        '<header class="re-page-head"><button type="button" class="re-back" id="re-back">‹ ' + esc(rec.patient.name) + "</button>" +
        '<h1 class="re-page-title"' + '>' + tr("weekTitle", { n: w.week_number }) + ' <span class="re-status-pill re-st-' + (w.status || "not_added") + '">' + esc(statusLabel(w.status)) + "</span></h1>" +
        '<p class="re-sub">' + (w.start_date ? esc(tr("startsDate", { date: fmtDate(w.start_date) })) : tr("patient.notAddedYet")) + "</p></header>" +
        '<div class="re-card">' +
        weekFieldHtml(tr("patient.exercises"), w.exercises) +
        weekFieldHtml(tr("patient.outcomes"), w.outcomes) +
        weekFieldHtml(tr("patient.goals"), w.goals) +
        '<div class="re-row-actions"><button class="re-btn re-btn-primary" id="re-edit-week"' + '>' + tr("editWeek") + '<' + '/button>' +
        '<button class="re-btn re-btn-danger-outline" id="re-delete-week"' + '>' + tr("deleteWeek") + '<' + '/button></div></div>' +
        '<section class="re-card"><div class="re-card-head"><h2 class="re-section-title">' + esc(tr("photosVideos")) + '</h2>' +
        '<button class="re-btn re-btn-outline re-btn-sm" id="re-add-media-btn"' + '>' + tr("addPhotosOrVideos") + '<' + '/button></div>' +
        '<input type="file" id="re-media-input" accept="image/*,video/*" multiple hidden>' +
        '<div id="re-media-wrap">' + mediaGridHtml(items) + "</div></section></div>";
      document.getElementById("re-back").addEventListener("click", function () { go("patientDetail", { patientId: patientId }); });
      bindMediaGrid(items, function () { RE.screens.weekDetail(params); });
      document.getElementById("re-add-media-btn").addEventListener("click", function () { document.getElementById("re-media-input").click(); });
      bindMediaAdd("re-media-input", function (files) {
        addMediaFiles(patientId, { targetKind: "week", weekId: weekId }, files, function () { RE.screens.weekDetail(params); });
      });
      document.getElementById("re-edit-week").addEventListener("click", function () { go("weekForm", { patientId: patientId, weekId: weekId }); });
      document.getElementById("re-delete-week").addEventListener("click", function () {
        confirmDlg(tr("deleteWeekQ"), tr("deleteWeekMsg", { n: w.week_number }), tr("delete")).then(function (ok) {
          if (!ok) return;
          api("deleteweek", { weekId: weekId }).then(function (r) {
            if (!r.ok) { toast(failMsg(r)); return; }
            toast(tr("weekDeleted"));
            go("patientDetail", { patientId: patientId });
          }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
        });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.weekDetail(params); });
    });
  };

  RE.screens.weekForm = function (params) {
    var root = app();
    if (!root) return;
    params = params || {};
    var patientId = Number(params.patientId);
    var weekId = params.weekId ? Number(params.weekId) : null;
    if (!patientId) { root.innerHTML = errorHtml(tr("patientNotFound"), function () { go("patients"); }); return; }
    root.innerHTML = loadingHtml(tr("loading"));
    loadRecord(patientId).then(function (rec) {
      var editing = !!weekId;
      var w = editing ? (rec.weeks || []).find(function (x) { return x.id === weekId; }) : null;
      if (editing && !w) { root.innerHTML = errorHtml(tr("weekNotFound"), function () { go("patientDetail", { patientId: patientId }); }); return; }
      var maxN = (rec.weeks || []).reduce(function (m, x) { return Math.max(m, x.week_number || 0); }, 0);
      var nextN = editing ? w.week_number : maxN + 1;
      root.innerHTML = '<div class="re-wrap re-narrow">' +
        '<header class="re-page-head"><button type="button" class="re-back" id="re-back">‹ ' + esc(tr("back")) + '</button>' +
        '<h1 class="re-page-title">' + (editing ? tr("editWeekN", { n: w.week_number }) : tr("addWeekN", { n: nextN })) + "</h1></header>" +
        '<form class="re-card re-form" id="re-week-form" novalidate>' +
        '<div class="re-err re-form-err" id="err-form"></div>' +
        '<label class="re-label" for="re-f-weeknum"' + '>' + tr("weekNumber") + '<' + '/label>' +
        '<input id="re-f-weeknum" class="re-input" type="number" min="1" max="52" value="' + nextN + '">' +
        '<div class="re-err" id="err-weeknum"></div>' +
        '<label class="re-label" for="re-f-start"' + '>' + tr("startDate") + '<' + '/label>' +
        '<input id="re-f-start" class="re-input" type="date" value="' + esc(editing ? (w.start_date || "") : "") + '">' +
        '<div class="re-err" id="err-start"></div>' +
        '<label class="re-label" for="re-f-ex"' + '>' + tr("patient.exercises") + '<' + '/label>' +
        '<textarea id="re-f-ex" class="re-input re-textarea" rows="4" ' + 'placeholder="' + tr("writeHere") + '"' + '>' + esc(editing ? (w.exercises || "") : "") + "</textarea>" +
        '<label class="re-label" for="re-f-out"' + '>' + tr("patient.outcomes") + '<' + '/label>' +
        '<textarea id="re-f-out" class="re-input re-textarea" rows="4" ' + 'placeholder="' + tr("writeHere") + '"' + '>' + esc(editing ? (w.outcomes || "") : "") + "</textarea>" +
        '<label class="re-label" for="re-f-goals"' + '>' + tr("patient.goals") + '<' + '/label>' +
        '<textarea id="re-f-goals" class="re-input re-textarea" rows="4" ' + 'placeholder="' + tr("writeHere") + '"' + '>' + esc(editing ? (w.goals || "") : "") + "</textarea>" +
        '<button type="submit" class="re-btn re-btn-primary re-btn-big re-submit" id="re-save-week">' + (editing ? tr("saveChanges") : tr("addWeek")) + "</button>" +
        "</form></div>";
      document.getElementById("re-back").addEventListener("click", function () {
        go(editing ? "weekDetail" : "patientDetail", editing ? { patientId: patientId, weekId: weekId } : { patientId: patientId });
      });
      document.getElementById("re-week-form").addEventListener("submit", function (e) {
        e.preventDefault();
        clearErrs(root);
        var num = Number(document.getElementById("re-f-weeknum").value);
        var start = document.getElementById("re-f-start").value;
        var body = {
          startDate: start,
          exercises: document.getElementById("re-f-ex").value,
          outcomes: document.getElementById("re-f-out").value,
          goals: document.getElementById("re-f-goals").value
        };
        if (!num || num < 1 || num > 52) { setErr("err-weeknum", tr("weekNumberRange")); return; }
        var btn = document.getElementById("re-save-week");
        btn.disabled = true;
        var call = editing
          ? api("updateweek", Object.assign({ weekId: weekId }, body))
          : api("addweek", Object.assign({ patientId: patientId, weekNumber: num }, body));
        call.then(function (r) {
          btn.disabled = false;
          if (!r.ok) {
            var msg = failMsg(r);
            if (/week/i.test(msg) && /exist|between/i.test(msg)) setErr("err-weeknum", msg);
            else setErr("err-form", msg);
            return;
          }
          toast(editing ? tr("weekUpdated") : tr("weekAdded"));
          go("patientDetail", { patientId: patientId });
        }).catch(function (err) { btn.disabled = false; setErr("err-form", err.message || tr("pleaseTryAgain")); });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.weekForm(params); });
    });
  };

  /* ================================================================
     7. doctorProfile
     ================================================================ */
  RE.screens.doctorProfile = function (params) {
    var root = app();
    if (!root) return;
    root.innerHTML = loadingHtml(tr("loadingProfile"));
    currentUser().then(function (user) {
      var pendingPhotoUrl = null;
      root.innerHTML = '<div class="re-wrap re-narrow">' +
        '<header class="re-page-head"><h1 class="re-page-title"' + '>' + tr("myProfile") + '<' + '/h1></header>' +
        '<form class="re-card re-form" id="re-profile-form" novalidate>' +
        '<div class="re-photo-row">' + avatarPickerHtml(user.photo_url, user.name, "re-profile-photo-input") + "</div>" +
        (user.photo_url ? '<div class="re-photo-row"><button type="button" class="re-link-btn" id="re-remove-my-photo"' + '>' + tr("removePhotoLower") + '<' + '/button></div>' : "") +
        '<div class="re-err re-form-err" id="err-form"></div>' +
        '<label class="re-label" for="re-f-name"' + '>' + tr("name") + '<' + '/label>' +
        '<input id="re-f-name" class="re-input" type="text" ' + 'placeholder="' + tr("enterYourName") + '"' + ' value="' + esc(user.name || "") + '" maxlength="80">' +
        '<div class="re-err" id="err-name"></div>' +
        '<label class="re-label" for="re-f-email"' + '>' + tr("email") + '<' + '/label>' +
        '<input id="re-f-email" class="re-input" type="email" ' + 'placeholder="' + tr("enterEmail") + '"' + ' value="' + esc(user.email || "") + '" maxlength="120">' +
        '<div class="re-err" id="err-email"></div>' +
        '<label class="re-label" for="re-f-qual"' + '>' + tr("qualification") + '<' + '/label>' +
        '<input id="re-f-qual" class="re-input" type="text" ' + 'placeholder="' + tr("enterQualification") + '"' + ' value="' + esc(user.qualification || "") + '">' +
        '<label class="re-label" for="re-f-clinic"' + '>' + tr("clinic") + '<' + '/label>' +
        '<input id="re-f-clinic" class="re-input" type="text" ' + 'placeholder="' + tr("enterClinic") + '"' + ' value="' + esc(user.clinic || "") + '">' +
        '<label class="re-label" for="re-f-timings"' + '>' + tr("timings") + '<' + '/label>' +
        '<input id="re-f-timings" class="re-input" type="text" ' + 'placeholder="' + tr("enterTimings") + '"' + ' value="' + esc(user.timings || "") + '">' +
        '<label class="re-label" for="re-f-bio"' + '>' + tr("bio") + '<' + '/label>' +
        '<textarea id="re-f-bio" class="re-input re-textarea" rows="4" ' + 'placeholder="' + tr("writeShortBio") + '"' + '>' + esc(user.bio || "") + "</textarea>" +
        '<button type="submit" class="re-btn re-btn-primary re-btn-big re-submit" id="re-save-profile"' + '>' + tr("saveProfile") + '<' + '/button>' +
        "</form>" +
        '<section class="re-card"><h2 class="re-section-title">' + esc(tr("queries")) + "</h2>" +
        '<p class="re-sub">' + esc(tr("queriesGreeting")) + "</p>" +
        '<button type="button" class="re-btn re-btn-primary re-btn-big" id="re-doctor-queries">' +
          esc(tr("sendQuery")) + "</button>" +
        (typeof RE.contactIconsHTML === "function" ? RE.contactIconsHTML() : "") +
        "</section></div>";
      var onProfilePhotoPicked = function (file) {
        fileToUrl(file).then(function (url) {
          pendingPhotoUrl = url;
          var wrap = document.getElementById("re-avatar-wrap");
          if (wrap) wrap.outerHTML = avatarPickerHtml(url, document.getElementById("re-f-name").value || user.name || "", "re-profile-photo-input");
          bindAvatarPicker("re-profile-photo-input", onProfilePhotoPicked);
        }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
      };
      bindAvatarPicker("re-profile-photo-input", onProfilePhotoPicked);
      var queriesBtn = document.getElementById("re-doctor-queries");
      if (queriesBtn) queriesBtn.addEventListener("click", function () { go("queries", { back: "doctorProfile" }); });
      var rm = document.getElementById("re-remove-my-photo");
      if (rm) rm.addEventListener("click", function () {
        confirmDlg(tr("removePhotoQ"), tr("profilePhotoRemovedMsg"), tr("remove")).then(function (ok) {
          if (!ok) return;
          api("deletemyphoto").then(function (r) {
            if (!r.ok) { toast(failMsg(r)); return; }
            if (RE.state) RE.state.user = null;
            toast(tr("photoRemoved"));
            RE.screens.doctorProfile(params);
          }).catch(function (e) { toast(e.message || tr("pleaseTryAgain")); });
        });
      });
      document.getElementById("re-profile-form").addEventListener("submit", function (e) {
        e.preventDefault();
        clearErrs(root);
        var name = document.getElementById("re-f-name").value.trim();
        if (name.length < 2) { setErr("err-name", tr("nameRequired")); return; }
        var btn = document.getElementById("re-save-profile");
        btn.disabled = true;
        api("updateprofile", {
          name: name,
          email: document.getElementById("re-f-email").value.trim(),
          qualification: document.getElementById("re-f-qual").value.trim(),
          clinic: document.getElementById("re-f-clinic").value.trim(),
          timings: document.getElementById("re-f-timings").value.trim(),
          bio: document.getElementById("re-f-bio").value.trim()
        }).then(function (r) {
          if (!r.ok) {
            setErr("err-form", failMsg(r));
            btn.disabled = false;
            return;
          }
          var afterPhoto = pendingPhotoUrl
            ? api("setmyphoto", { photoUrl: pendingPhotoUrl }).catch(function () { /* photo is optional */ })
            : Promise.resolve();
          afterPhoto.then(function () {
            if (RE.state) RE.state.user = null; // force fresh `me` next time
            toast(tr("profileSaved"));
            btn.disabled = false;
            RE.screens.doctorProfile(params);
          });
        }).catch(function (err) { btn.disabled = false; setErr("err-form", err.message || tr("pleaseTryAgain")); });
      });
    }).catch(function (e) {
      root.innerHTML = errorHtml(e.message || tr("pleaseTryAgain"), function () { RE.screens.doctorProfile(params); });
    });
  };

  /* ---------- self-contained styles (namespaced re-*) ---------- */
  if (!document.getElementById("re-doctor-css")) {
    var st = document.createElement("style");
    st.id = "re-doctor-css";
    st.textContent = [
      ".re-wrap{max-width:960px;margin:0 auto;padding:16px 16px 96px}",
      ".re-narrow{max-width:640px}",
      ".re-loading{padding:48px 16px;text-align:center;color:#52706B}",
      ".re-card{background:#fff;border:1px solid #DCEBE8;border-radius:28px;padding:20px;margin-bottom:16px;box-shadow:0 2px 10px rgba(15,46,43,.05)}",
      ".re-error-card p{margin:0 0 14px;color:#b3261e}",
      ".re-greeting{font-size:26px;line-height:1.25;margin:4px 0;color:#0F2E2B}",
      ".re-page-title{font-size:22px;margin:0;color:#0F2E2B}",
      ".re-section-title{font-size:17px;margin:0 0 8px;color:#0F2E2B}",
      ".re-sub{color:#52706B;margin:4px 0;font-size:14px}",
      ".re-summary{color:#1E293B;font-size:15px;margin:6px 0 14px}",
      ".re-empty{color:#7A948F;font-size:14px;margin:8px 0}",
      ".re-empty-full{grid-column:1/-1;text-align:center;padding:24px 0}",
      ".re-back{background:none;border:0;color:#0F766E;font-size:15px;padding:4px 0;cursor:pointer;margin-bottom:8px}",
      ".re-page-head{margin-bottom:14px}",
      ".re-home-head{margin:8px 0 16px}",
      ".re-backup-banner{display:flex;gap:12px;align-items:center;justify-content:space-between;border-color:#99F6E4;background:#E8F2F1}",
      ".re-backup-banner p{margin:4px 0 0;color:#33524E;font-size:14px}",
      ".re-banner-actions{display:flex;gap:8px;flex-shrink:0}",
      ".re-recent-list{list-style:none;margin:0;padding:0}",
      ".re-recent-item{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid #E8F2F1;padding:10px 0;cursor:pointer}",
      ".re-recent-item:last-child{border-bottom:0}",
      ".re-recent-text{display:flex;flex-direction:column;flex:1;min-width:0}",
      ".re-recent-text strong{color:#0F2E2B;font-size:15px}",
      ".re-recent-text span{color:#7A948F;font-size:13px}",
      ".re-chevron{color:#A7C4C0;font-size:20px}",
      ".re-quick-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}",
      ".re-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:14px;border:1px solid transparent;padding:12px 18px;font-size:15px;cursor:pointer;background:#fff;color:#0F2E2B}",
      ".re-btn:disabled{opacity:.55;cursor:default}",
      ".re-btn-primary{background:linear-gradient(135deg,#0F766E,#115E59);color:#fff}",
      ".re-btn-outline{border-color:#BFE3DE;color:#115E59;background:#fff}",
      ".re-btn-ghost{color:#52706B}",
      ".re-btn-danger{background:#dc2626;color:#fff}",
      ".re-btn-danger-outline{border-color:#fca5a5;color:#b91c1c;background:#fff}",
      ".re-btn-big{width:100%;min-height:52px;font-size:16px}",
      ".re-btn-sm{padding:8px 14px;font-size:14px}",
      ".re-search{margin-bottom:16px}",
      ".re-patient-grid{display:grid;grid-template-columns:1fr;gap:12px;margin-bottom:16px}",
      "@media(min-width:640px){.re-patient-grid{grid-template-columns:1fr 1fr}}",
      "@media(min-width:1024px){.re-patient-grid{grid-template-columns:1fr 1fr 1fr}}",
      ".re-patient-card{display:flex;align-items:center;gap:14px;text-align:left;cursor:pointer;width:100%;margin-bottom:0}",
      ".re-patient-card:hover{border-color:#99F6E4}",
      ".re-patient-text{display:flex;flex-direction:column;min-width:0}",
      ".re-patient-text strong{color:#0F2E2B;font-size:16px}",
      ".re-patient-text span{color:#7A948F;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".re-add-tile{margin-top:4px}",
      ".re-avatar{border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#0F766E,#115E59);color:#fff;font-weight:600;flex-shrink:0}",
      ".re-avatar img{width:100%;height:100%;object-fit:cover;display:block}",
      ".re-avatar-initials{font-size:18px}",
      ".re-avatar-picker{display:inline-block}",
      ".re-avatar-btn{position:relative;border:0;background:none;padding:0;cursor:pointer;border-radius:50%}",
      ".re-camera-badge{position:absolute;right:-2px;bottom:-2px;width:30px;height:30px;border-radius:50%;background:#0F766E;color:#fff;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(15,46,43,.25)}",
      ".re-photo-row{display:flex;justify-content:center;margin:4px 0 8px}",
      ".re-link-btn{background:none;border:0;color:#0F766E;font-size:13px;padding:2px 0;cursor:pointer}",
      ".re-danger-link{color:#b91c1c}",
      ".re-form .re-label,.re-label{display:block;font-size:14px;font-weight:600;color:#1E293B;margin:14px 0 6px}",
      ".re-input{width:100%;box-sizing:border-box;border:1.5px solid #C9DDD9;border-radius:12px;padding:12px 14px;font-size:15px;color:#0F2E2B;background:#fff}",
      ".re-input:focus{outline:none;border-color:#0F766E;box-shadow:0 0 0 3px rgba(15,118,110,.15)}",
      ".re-input::placeholder{color:#7A948F}",
      ".re-textarea{resize:vertical;line-height:1.5}",
      ".re-select{appearance:auto}",
      ".re-err{display:block;text-align:left;color:#b3261e;font-size:13px;margin:6px 2px 0;min-height:0}",
      ".re-err:empty{display:none}",
      ".re-form-err{margin:0 0 4px}",
      ".re-submit{margin-top:20px}",
      ".re-detail-head{display:flex;gap:16px;align-items:flex-start;margin-top:8px}",
      ".re-detail-photo{flex-shrink:0}",
      ".re-detail-id{min-width:0}",
      ".re-status-badge{display:inline-block;background:#dcfce7;color:#166534;font-size:12px;font-weight:600;border-radius:999px;padding:3px 10px;margin-top:6px}",
      ".re-head-actions{margin-top:12px}",
      ".re-section-row{display:flex;align-items:center;gap:14px;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid #E8F2F1;padding:14px 0;cursor:pointer}",
      ".re-section-row:last-child{border-bottom:0}",
      ".re-section-num{width:30px;height:30px;border-radius:50%;background:#E8F2F1;color:#115E59;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0}",
      ".re-section-text{display:flex;flex-direction:column;flex:1;min-width:0}",
      ".re-section-text strong{color:#0F2E2B;font-size:15px}",
      ".re-section-text span{color:#7A948F;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".re-media-count{color:#0F766E !important;font-weight:600}",
      ".re-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}",
      ".re-card-head .re-section-title{margin:0}",
      ".re-week-list{display:flex;flex-direction:column;gap:10px}",
      ".re-week-card{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:#F2FAF9;border:1px solid #DCEBE8;border-radius:16px;padding:14px;cursor:pointer}",
      ".re-week-num{font-weight:700;color:#0F2E2B}",
      ".re-week-date{color:#52706B;font-size:14px;flex:1}",
      ".re-status-pill{font-size:12px;font-weight:600;border-radius:999px;padding:3px 10px;white-space:nowrap}",
      ".re-st-completed{background:#dcfce7;color:#166534}",
      ".re-st-current{background:#CCFBF1;color:#0F766E}",
      ".re-st-upcoming{background:#fef3c7;color:#92400e}",
      ".re-st-not_added{background:#e5e7eb;color:#4b5563}",
      ".re-session-list{list-style:none;margin:0 0 12px;padding:0}",
      ".re-session-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border-bottom:1px solid #E8F2F1;padding:10px 0;font-size:14px;color:#1E293B}",
      ".re-session-row:last-child{border-bottom:0}",
      ".re-session-form{display:grid;grid-template-columns:1fr;gap:10px}",
      "@media(min-width:640px){.re-session-form{grid-template-columns:150px 1fr auto}}",
      ".re-danger-zone{margin-top:8px}",
      ".re-week-field{margin-bottom:16px}",
      ".re-field-title{font-size:14px;color:#1E293B;margin:0 0 4px}",
      ".re-field-text{font-size:15px;color:#0F2E2B;margin:0;white-space:pre-wrap;line-height:1.55}",
      ".re-row-actions{display:flex;gap:10px;margin-top:8px}",
      ".re-media-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:8px}",
      "@media(min-width:640px){.re-media-grid{grid-template-columns:repeat(4,1fr)}}",
      ".re-media-item{position:relative;aspect-ratio:1;border:0;border-radius:14px;overflow:hidden;padding:0;cursor:pointer;background:#E8F2F1}",
      ".re-media-item img,.re-media-item video{width:100%;height:100%;object-fit:cover;display:block}",
      ".re-play-badge{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-size:22px;text-shadow:0 1px 6px rgba(0,0,0,.6);pointer-events:none}",
      ".re-modal-overlay{position:fixed;inset:0;background:rgba(15,46,43,.55);display:flex;align-items:center;justify-content:center;z-index:1000;padding:16px}",
      ".re-modal{background:#fff;border-radius:24px;padding:22px;max-width:480px;width:100%;max-height:90vh;overflow:auto;box-sizing:border-box}",
      ".re-modal-title{margin:0 0 8px;font-size:18px;color:#0F2E2B}",
      ".re-modal-text{color:#52706B;font-size:14px;margin:0 0 14px;line-height:1.5}",
      ".re-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:16px}",
      ".re-otp-input{letter-spacing:4px;text-align:center;font-size:20px}",
      ".re-viewer-media{width:100%;max-height:60vh;object-fit:contain;border-radius:14px;background:#0F2E2B;display:block}",
      ".re-viewer-name{color:#52706B;font-size:13px;margin:10px 0 0;word-break:break-all}",
      ".re-toast-fallback{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0F2E2B;color:#fff;padding:12px 18px;border-radius:12px;font-size:14px;z-index:2000;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:90vw}",
      "html[data-theme=\"dark\"] .re-card{background:#16423E;border-color:rgba(204,251,241,.18)}html[data-theme=\"dark\"] .re-greeting,html[data-theme=\"dark\"] .re-page-title,html[data-theme=\"dark\"] .re-section-title,html[data-theme=\"dark\"] .re-recent-text strong,html[data-theme=\"dark\"] .re-patient-text strong,html[data-theme=\"dark\"] .re-section-text strong,html[data-theme=\"dark\"] .re-week-num,html[data-theme=\"dark\"] .re-field-text,html[data-theme=\"dark\"] .re-modal-title{color:#F2FAF9}html[data-theme=\"dark\"] .re-sub,html[data-theme=\"dark\"] .re-empty,html[data-theme=\"dark\"] .re-recent-text span,html[data-theme=\"dark\"] .re-patient-text span,html[data-theme=\"dark\"] .re-section-text span,html[data-theme=\"dark\"] .re-week-date,html[data-theme=\"dark\"] .re-modal-text,html[data-theme=\"dark\"] .re-loading{color:#A7C4C0}html[data-theme=\"dark\"] .re-summary,html[data-theme=\"dark\"] .re-session-row,html[data-theme=\"dark\"] .re-form .re-label,html[data-theme=\"dark\"] .re-label,html[data-theme=\"dark\"] .re-field-title{color:#DCEBE8}html[data-theme=\"dark\"] .re-back,html[data-theme=\"dark\"] .re-link-btn{color:#5EEAD4}html[data-theme=\"dark\"] .re-backup-banner{background:#123B37;border-color:rgba(94,234,212,.35)}html[data-theme=\"dark\"] .re-backup-banner p{color:#DCEBE8}html[data-theme=\"dark\"] .re-recent-item,html[data-theme=\"dark\"] .re-section-row,html[data-theme=\"dark\"] .re-session-row{border-bottom-color:rgba(204,251,241,.14)}html[data-theme=\"dark\"] .re-btn{background:#16423E;color:#F2FAF9}html[data-theme=\"dark\"] .re-btn-primary{background:#0F766E;color:#fff}html[data-theme=\"dark\"] .re-btn-outline{border-color:rgba(94,234,212,.45);color:#5EEAD4;background:transparent}html[data-theme=\"dark\"] .re-btn-ghost{color:#A7C4C0;background:transparent}html[data-theme=\"dark\"] .re-input{background:#0B2724;border-color:rgba(204,251,241,.28);color:#F2FAF9}html[data-theme=\"dark\"] .re-section-num{background:#123B37;color:#5EEAD4}html[data-theme=\"dark\"] .re-week-card{background:#123B37;border-color:rgba(204,251,241,.18)}html[data-theme=\"dark\"] .re-modal{background:#16423E}html[data-theme=\"dark\"] .re-media-item{background:#123B37}",
      "@media (prefers-color-scheme:dark){html:not([data-theme=\"light\"]) .re-card{background:#16423E;border-color:rgba(204,251,241,.18)}html:not([data-theme=\"light\"]) .re-greeting,html:not([data-theme=\"light\"]) .re-page-title,html:not([data-theme=\"light\"]) .re-section-title,html:not([data-theme=\"light\"]) .re-recent-text strong,html:not([data-theme=\"light\"]) .re-patient-text strong,html:not([data-theme=\"light\"]) .re-section-text strong,html:not([data-theme=\"light\"]) .re-week-num,html:not([data-theme=\"light\"]) .re-field-text,html:not([data-theme=\"light\"]) .re-modal-title{color:#F2FAF9}html:not([data-theme=\"light\"]) .re-sub,html:not([data-theme=\"light\"]) .re-empty,html:not([data-theme=\"light\"]) .re-recent-text span,html:not([data-theme=\"light\"]) .re-patient-text span,html:not([data-theme=\"light\"]) .re-section-text span,html:not([data-theme=\"light\"]) .re-week-date,html:not([data-theme=\"light\"]) .re-modal-text,html:not([data-theme=\"light\"]) .re-loading{color:#A7C4C0}html:not([data-theme=\"light\"]) .re-summary,html:not([data-theme=\"light\"]) .re-session-row,html:not([data-theme=\"light\"]) .re-form .re-label,html:not([data-theme=\"light\"]) .re-label,html:not([data-theme=\"light\"]) .re-field-title{color:#DCEBE8}html:not([data-theme=\"light\"]) .re-back,html:not([data-theme=\"light\"]) .re-link-btn{color:#5EEAD4}html:not([data-theme=\"light\"]) .re-backup-banner{background:#123B37;border-color:rgba(94,234,212,.35)}html:not([data-theme=\"light\"]) .re-backup-banner p{color:#DCEBE8}html:not([data-theme=\"light\"]) .re-recent-item,html:not([data-theme=\"light\"]) .re-section-row,html:not([data-theme=\"light\"]) .re-session-row{border-bottom-color:rgba(204,251,241,.14)}html:not([data-theme=\"light\"]) .re-btn{background:#16423E;color:#F2FAF9}html:not([data-theme=\"light\"]) .re-btn-primary{background:#0F766E;color:#fff}html:not([data-theme=\"light\"]) .re-btn-outline{border-color:rgba(94,234,212,.45);color:#5EEAD4;background:transparent}html:not([data-theme=\"light\"]) .re-btn-ghost{color:#A7C4C0;background:transparent}html:not([data-theme=\"light\"]) .re-input{background:#0B2724;border-color:rgba(204,251,241,.28);color:#F2FAF9}html:not([data-theme=\"light\"]) .re-section-num{background:#123B37;color:#5EEAD4}html:not([data-theme=\"light\"]) .re-week-card{background:#123B37;border-color:rgba(204,251,241,.18)}html:not([data-theme=\"light\"]) .re-modal{background:#16423E}html:not([data-theme=\"light\"]) .re-media-item{background:#123B37}}",
    ].join("\n");
    document.head.appendChild(st);
  }
})();
