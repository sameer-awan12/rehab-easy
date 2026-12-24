# Rehab Easy — Flutter Mobile App

One proper Flutter mobile app for **Android + iOS**. The website is a
separate surface; this mobile app is separate from the website.

- Theme: **Clinical Teal + Slate**, following the phone theme by default
  (`ThemeMode.system`).
- Roles: Admin / Doctor / Patient. A doctor sees only their own
  patients; a patient sees only their own record and current/upcoming
  treatment weeks.
- Patient record order: Documentation, History, Assessment Plan,
  Treatment Plan (Weeks).
- Trusted-device login: a verified device asks only for the PIN on the
  Welcome screen. A new/changed device goes through OTP again.
- All app text is English, with a Salam greeting.
- **Free only.** No paid plan, no card, anywhere.
- Bundle ID (iOS): `com.rehabeasy.rehabEasy`
  (Android applicationId: `com.rehabeasy.rehab_easy`, generated from
  `--org com.rehabeasy --project-name rehab_easy`). Keep these
  consistent everywhere, including `sidestore-source.json`.

## Status: scaffold, build UNTESTED

This scaffold was hand-written on a machine **without the Flutter SDK**,
so nothing here has been compiled or run yet. Build, analyze, and tests
are all **UNTESTED** until the first GitHub Actions run (or a local
Flutter install) proves them. Do not treat this README as proof of a
working build.

The backend is **not connected**: `lib/services/api_client.dart` is a
stub with a placeholder base URL, no secret/key, and no live calls.
Brevo email OTP and Google token verification happen on the server
(TODOs in that file) once Boss approves connecting the live backend.
No fake patient/doctor data is seeded; screens show empty states.

The Flutter app must match the web app A to Z. Every web feature and
its honest Flutter status (Shell / TODO / Done) is tracked in
[FEATURE_PARITY.md](FEATURE_PARITY.md) — nothing there is marked Done
until it is tested on a real phone.

## Project structure

```
lib/
  main.dart                        App entry, ThemeMode.system
  theme/clinical_teal_theme.dart   Clinical Teal + Slate, light + dark
  models/user_role.dart            Admin / Doctor / Patient
  services/api_client.dart         Backend stub (no secrets, no calls)
  widgets/common_widgets.dart      R logo, Google button, empty state,
                                   bottom nav (active tab larger)
  screens/
    welcome_screen.dart            Splash / trusted-device PIN welcome
    login_screen.dart              Phone + PIN, Forgot PIN, Google
    sign_up_screen.dart            Role choice (Doctor / Patient)
    otp_screen.dart                6 boxes, auto-verify hook
    home_shell.dart                Role-based bottom navigation
    admin_home_screen.dart         Admin shell (empty states)
    doctor_home_screen.dart        Doctor home + patients list shell
    patient_record_screen.dart     Record in fixed section order
    settings_screen.dart           Settings shell, contact icons
    queries_screen.dart            Queries form shell
test/widget_test.dart              Welcome screen smoke test
FEATURE_PARITY.md                  Web-to-Flutter parity checklist
.github/workflows/build-check.yml  Free CI: analyze, Android, iOS IPA
sidestore-source.json              SideStore/AltStore source (placeholder)
```

Only the Flutter SDK is a dependency (`pubspec.yaml`); there are no
external packages. The Google button is a custom widget.

## Public repo setup (free)

1. Create a **public** GitHub repository (for example `rehab-easy-app`).
   Public repos get free GitHub Actions minutes, including macOS
   runners for the iOS build check.
2. Copy the **contents of this `flutter_app/` folder to the repo root**
   (so `pubspec.yaml` and `.github/workflows/build-check.yml` sit at the
   top level) and push.
3. The workflow runs on every push and pull request:
   - `flutter analyze` + `flutter test`
   - Android debug APK build check (Ubuntu runner)
   - iOS unsigned release build + `RehabEasy.ipa` artifact
     (macOS runner, `--no-codesign`, no signing secret)
4. Because the repo is public, **never commit a secret**: no Brevo key,
   no Google secret, no keystore, no Apple certificate. `.gitignore`
   already blocks the common ones. All secrets live on the server only.

First-time platform folders: this scaffold has no `android/` or `ios/`
folder yet (no SDK on the authoring machine). The CI workflow generates
them with `flutter create` while preserving `lib/`, `test/`, and the
config files. To generate them locally once Flutter is installed:

```bash
flutter create --platforms=android,ios --org com.rehabeasy --project-name rehab_easy .
git diff   # confirm lib/ and pubspec.yaml were not overwritten
```

Then commit `android/` and `ios/` so future builds are stable.

## Android APK build (free)

With Flutter installed locally:

```bash
flutter pub get
flutter analyze
flutter test
flutter build apk --debug     # build/app/outputs/flutter-apk/app-debug.apk
```

Or download the debug APK build from the GitHub Actions run. A release
APK for direct install can be built the same way with
`flutter build apk --release`; keep the signing keystore out of the
public repo.

## iPhone install via SideStore (free, 7-day signing)

Boss approved the SideStore route. The app is built as an **unsigned
IPA** by GitHub Actions; Boss signs it on his own iPhone with his own
free Apple ID through SideStore. No Apple Developer account and no
signing secret in CI.

### Get the IPA

1. Push to the public repo; wait for the **Build Check** workflow.
2. Open the run → **Artifacts** → download `RehabEasy-ipa`
   (contains `RehabEasy.ipa`). Artifacts expire after a while; re-run
   the workflow any time to rebuild.
   Later, the IPA can also be attached to a GitHub Release and linked
   from `sidestore-source.json` (see below).

### Install with SideStore (Boss, on iPhone)

1. Install **SideStore** on the iPhone following the official guide at
   sidestore.io (one-time setup; it uses a free Apple ID).
2. Open SideStore and sign in with **your own Apple ID**. The app is
   signed with your ID on your device; nobody else's certificate is
   involved.
3. In SideStore, tap **+** (or My Apps → add) and choose the downloaded
   `RehabEasy.ipa` file, then **Install**.
4. If iOS asks, trust the developer profile under
   Settings → General → VPN & Device Management.
5. Open Rehab Easy from the home screen.

### 7-day refresh

- A free Apple ID signature lasts **7 days**. Before it expires, open
  SideStore (on the same Wi-Fi / with its refresh setup) and tap
  **Refresh** for Rehab Easy. Refreshing re-signs the same app; it does
  not reinstall it.
- A free Apple ID can sideload a limited number of apps at a time
  (3 active apps) — keep that in mind if other sideloaded apps exist.
- **Your account and data stay safe on the server.** Refreshing or even
  reinstalling the app does not delete the account, patients, or
  records; sign in again and everything is still there. Only the local
  trusted-device PIN unlock may need the OTP step again after a full
  reinstall.

### SideStore source file

`sidestore-source.json` follows the AltStore/SideStore source format so
Rehab Easy can later be added to SideStore as a source and updated from
inside SideStore. Its `downloadURL` is a **placeholder**
(`REPLACE_WITH_PUBLIC_RELEASE_IPA_URL`) — it is not a real link. After
the first public GitHub Release with `RehabEasy.ipa` attached, replace
the placeholder with that release asset URL, set the real version/date/
size, and host the JSON at a stable public URL (for example the raw
file in the public repo). Until then, install by adding the IPA file
directly as above.

## What is paid — do NOT do these

- ❌ Apple Developer Program ($99/year) — not needed for SideStore.
- ❌ Google Play Console ($25) / Play Store release — not approved.
- ❌ Paid CI minutes or a private-repo macOS plan — public repo
  Actions are free.
- ❌ Any paid backend, email, or auth plan, and no card on file
  anywhere. Brevo/Formspree stay on free plans.
- ❌ Buying a domain for the app — not approved.
- ❌ Live deploy / publish of any surface until Boss says that version
  is ready.

## Backend connection checklist (later, on Boss's approval)

1. Set the real backend base URL in `lib/services/api_client.dart`.
2. Server-side only: Brevo key for email OTP; Google ID-token
   verification; PIN hashing and attempt rate-limits.
3. Test real OTP end to end, then remove any test-only code path.
4. Boss confirms on his real Android phone and iPhone before anything
   is called ready.
