# Rehab Easy — Web to Flutter Feature Parity Checklist

Boss's order: the Flutter app must be A to Z like the web app, with all
the same features. This checklist tracks every web feature against the
Flutter app honestly:

- **Shell** = screen/layout exists, backend not connected yet.
- **TODO** = not built yet; planned, not present.
- **Done** = built and verified. Nothing is Done until it is tested on a
  real phone; the whole build is currently **UNTESTED** (no Flutter SDK
  on the authoring machine).

Last updated 25 Dec 2026 after the retest fix pass (media upload wiring,
Google busy state, small-phone Login fit, dead test-only strings removed).
Backend behaviour is proven by the local Worker test suites; Flutter is
static-checked only until the first CI build + Boss's phone test.

No fake patient/doctor data is seeded anywhere. Empty states are shown
until the backend is connected with Boss's approval.

## Accounts and login

| Web feature | Flutter status | Where / next step |
|---|---|---|
| Trusted-device login: Welcome with name + PIN only, no phone/OTP every time | Built, UNTESTED | `welcome_screen.dart` via `trustedwho` / `trustedlogin`; wrong PIN: "Please enter the correct PIN." + tries left |
| Use another account | Shell | Welcome → Login navigation works in scaffold |
| Login with phone + PIN | Built, UNTESTED | `login_screen.dart` via `loginstart` + OTP; errors "No phone number match." / "Please enter the correct PIN."; compact one-page fit under 760 logical px height (~606px estimated), screenshot design kept |
| Forgot PIN | Built, UNTESTED | Login link via `requestpasswordresetcode` (Brevo email OTP, server-side); real email delivery UNTESTED |
| Sign in with Google (one full-width button) | Built, UNTESTED | Shared GoogleAuth service (account chooser every time) -> ID token -> server verifies (signature/aud/iss/exp), linked existing account only, no auto-create; backend google.test.mjs 13/13 PASS. Button shows spinner + disabled while busy. Android/iOS OAuth clients + Boss phone test pending |
| Sign up with role choice (Doctor / Patient) | Built, UNTESTED | `sign_up_screen.dart` via `requestsignupcode` / `completesignup`; Admin never self-registers |
| Patient signup: name + phone must match the doctor-added record | Built, UNTESTED | Server matches name+phone against the doctor-created patient (`patient_not_added` otherwise); backend test PASS |
| OTP verification, 6-digit, auto-verify | Built, UNTESTED | `otp_screen.dart` 6 boxes + auto-verify; Brevo sending/verify server-side (real delivery UNTESTED), wrong code: "Please enter the correct code." + tries left. No test-only code is ever shown |
| New/changed device goes through OTP again | Built, UNTESTED | Device token issued at OTP login; unknown device is rejected and must log in with phone + PIN + OTP |
| Logout | Built, UNTESTED | Settings slide-to-confirm -> server `logout` revokes the session; trusted device kept for Welcome PIN login; 1-hour session rule server-side |

## Admin

Admin portal UI is built (`admin_home_screen.dart`, tabs: Doctors /
Patients / Queries / Login Activity, summary counts from loaded data)
with typed models (`lib/models/admin_models.dart`, web API JSON shapes,
no PIN/password field ever) and a typed API layer
(`lib/services/admin_api.dart` over `api_client.dart`). Doctors,
patients, doctor records, and login activity load from the real
backend actions; every action reloads real data and failures show the
server message. All of it is **UNTESTED** (no Flutter SDK on the
authoring machine; needs `dart analyze` + real-phone check).

| Web feature | Flutter status | Where / next step |
|---|---|---|
| Summary counts (Doctors / Pending / New Queries) | Built, UNTESTED | Admin home header; counts derived from loaded data, no fake numbers |
| Doctors list + search + status filter chips | Built, UNTESTED | Doctors tab via `adminlistusers`; status badge on each card |
| Approve / Reject / Block / Unblock doctors | Built, UNTESTED | Doctor detail screen via `adminsetuserstatus`, with confirm dialogs |
| Doctor access duration: Lifetime / 6 Months / 1 Month / 7 Days | Built, UNTESTED | Duration picker on doctor detail; Approve sets duration then approves (web order) via `adminsetduration`; expiry enforcement is server-side |
| Doctor detail + recent activity | Built, UNTESTED | Doctor detail screen; recent activity from `adminlistusers` |
| View doctor's patient records (fixed order) | Built, UNTESTED | "View patient records" via `admindoctorrecords`; Documentation → History → Assessment Plan → Treatment Plan (Weeks); media shown as file names only in Admin, viewing TODO (doctor/patient viewer works via authenticated bytes) |
| Patients overview (read-only, doctor name) | Built, UNTESTED | Patients tab via `adminlistpatients`; record never opens from here (web rule) |
| Admin Panel Queries inbox | Built, UNTESTED (live) | Backend connected 24 Dec 2026: D1 `queries` table (migration 0004), `submitquery`/`adminlistqueries`/`adminmarkqueryread`/`admindeletequery`, local test pass; live after deploy |
| Query WhatsApp / Call contact | Shell | Icon buttons on query detail, number never shown as text; opening WhatsApp/dialer TODO (no link package yet) |
| Login Activity + search + filter | Built, UNTESTED | Login Activity tab via `adminloginlogs`; same filter list as web; search/filter applied to loaded entries |
| Backup last date | Shell (label only) | Settings "Last Backup: Not connected yet"; backup system TODO |

## Doctor

Built against the real backend actions (no fake data; honest
empty/error states with Retry). All of it is **UNTESTED** until
`dart analyze` + a real-phone check pass. Media add is wired to the
free `uploadmedia` route (bytes stored server-side in D1): pictures
under 2 MB, very short videos under 5 MB, 60 MB per patient; the
server re-checks type/size and its specific error is shown — nothing
pretends a file saved. Uploaded media reads back through the
authenticated `/api/media/<id>` path (`fetchMediaBytes`), so the
grid and viewer show it; videos play in-app from a temp file
(free `video_player` + `path_provider`). Live Worker still needs
migration 0005 + deploy before this works live (Boss's order).

| Web feature | Flutter status | Where / next step |
|---|---|---|
| Doctor home: Salam, date, Today counts, recent patients, Quick Actions, backup banner | Built, UNTESTED | `doctor_home_screen.dart` via `getdoctorhome` + `me`; Back Up Now / Later |
| Patients list + search (name/phone/condition) + filter chips | Built, UNTESTED | `patients_screen.dart` via `listpatients`; chips All/Male/Female/Other |
| Doctor sees only own patients | Built, UNTESTED | Server enforces on every action; isolation test still needed |
| Add patient (photo, name, phone, age, gender, condition, diagnosis) | Built, UNTESTED | `patient_form_screen.dart` via `addpatient` + `setpatientphoto` |
| Edit patient | Built, UNTESTED | Same form via `updatepatient`; Edit Details on record |
| Delete patient (OTP-protected) | Built, UNTESTED | Confirm -> `requestdeletepatientcode` -> OTP dialog -> `deletepatient`; wrong OTP never deletes |
| Patient record fixed order: Documentation, History, Assessment Plan, Treatment Plan (Weeks) | Built, UNTESTED | `patient_record_screen.dart` via `getpatientrecord`; section rows with preview + media count |
| Section notes edit + Save | Built, UNTESTED | `section_edit_screen.dart` via `savesection` |
| Treatment weeks list + status pill + Add Week | Built, UNTESTED | Week cards (Current/Upcoming/Completed/Not added yet) |
| Week detail: Exercises/Outcomes/Goals, Edit Week, Delete Week | Built, UNTESTED | `week_screens.dart` via `updateweek` / `deleteweek` |
| Week form: Week Number, Start Date, Exercises, Outcomes, Goals | Built, UNTESTED | Via `addweek` / `updateweek` |
| Treatment sessions add (date + note) / delete | Built, UNTESTED | Via `listpatientextras` / `addsession` / `deletesession` |
| Media photos/videos: grid, viewer, delete | Built, UNTESTED | `record_common.dart` MediaGrid + viewer; uploaded media via `fetchMediaBytes` (authenticated), legacy https direct; delete via `deletemedia` clears cached bytes |
| Media add (camera/gallery/video) | Built, UNTESTED | Picker -> `uploadMedia()` with sniffed mime, busy snackbar, per-file honest result; partial success says "N added." + the server error |
| Patient photo camera + Remove photo | Built, UNTESTED | AvatarPicker via `setpatientphoto` / `deletepatientphoto` |
| No Payments / no Appointments | Done as a rule | Deliberately absent, same as web; only Treatment Sessions |

## Patient

| Web feature | Flutter status | Where / next step |
|---|---|---|
| Patient sees only own record, doctor name only | Built, UNTESTED | `patient_record_screen.dart` patient view via `getmyrecord`; extra-access test still needed |
| Record in fixed order with media | Built, UNTESTED | Documentation -> History -> Assessment Plan, read-only, media viewer |
| Current/upcoming treatment weeks only | Built, UNTESTED | Server filters; UI re-filters (current/upcoming/not_added), Exercises/Outcomes/Goals + media |
| Patient profile: photo camera, Remove photo, facts | Built, UNTESTED | `profile_screen.dart` via `me` + `getmyrecord` + `setmyphoto` / `deletemyphoto` |
| Patient Queries card + form | Built, UNTESTED | Contact icons + Queries form from Profile |

## Profile, Settings, Queries and contact

| Web feature | Flutter status | Where / next step |
|---|---|---|
| Doctor profile form: photo, Name, Email, Qualification, Clinic, Timings, Bio, Save Profile | Built, UNTESTED | `profile_screen.dart` via `me` + `updateprofile` + `setmyphoto` |
| Theme System / Light / Dark, real switch + saved locally | Built, UNTESTED | Settings picker -> `ThemePreference` (secure storage) -> `main.dart` ValueListenableBuilder; Light/Dark also synced via `updatesettings` |
| 16 languages list (native names, same codes as web) | Built, UNTESTED | Settings picker, saved locally + `updatesettings`; 265-key tables in all 16 languages (dead test-only string removed 25 Dec 2026), but some screens (admin/notifications/week/patient-form) still show English — wiring incomplete |
| Cloud Backup: Backup Now + Last backup line | Built, UNTESTED | Doctor only, via `backupnow` / `listbackups` |
| Change PIN: current PIN -> OTP (Resend) -> new PIN + confirm | Built, UNTESTED | Via `unlockwithpin` (fresh token saved) + `requestchangepincode` + `changepin`; ends sessions, log in again |
| Link Google | Built, UNTESTED | Settings via google_sign_in ID token + `linkgoogle` (server verifies) |
| Log Out (slide to confirm, server logout) | Built, UNTESTED | Settings; trusted device kept for Welcome PIN login |
| Admin Panel row last, Admin only | Built, UNTESTED | Settings |
| Queries form: Name, Phone Number, Reason of Contact, Subject, Message, real submit | Built, UNTESTED (live) | One path via `ApiClient.submitQuery`: saved to Admin inbox (D1) + emailed via Formspree "Rehab Easy Queries"; specific validation, success screen, honest error |
| Contact icons only (WhatsApp / Call / Email), no number/email text | Built, UNTESTED | `ContactIconRow` opens wa.me / tel: / mailto: directly |
| "Want an app like Rehab Easy? Contact us." banner, only "Contact us" underlined/linked | Built, UNTESTED | Settings + front page; opens https://sameerawan.online |

## Platform and delivery

| Item | Flutter status | Where / next step |
|---|---|---|
| One Flutter app, Android + iOS; website separate | Shell | This project; platform folders generated by CI/local `flutter create` |
| Public repo + free GitHub Actions (analyze, Android debug, iOS unsigned IPA) | Shell | `.github/workflows/build-check.yml`; first run UNTESTED |
| SideStore install on Boss's iPhone, free Apple ID, 7-day refresh | Shell (documented) | README SideStore steps; IPA artifact from CI; real install UNTESTED |
| `sidestore-source.json` | Shell (placeholder) | `downloadURL` is a placeholder until first public release |
| Bundle ID consistent (`com.rehabeasy.rehabEasy`) | Shell | README + source file; generated iOS project must match |
| Live deploy / publish | Not done, by order | Only when Boss says the version is ready |
| Paid plans/cards | None | Free only, everywhere |

## Order of work to reach full parity

1. First CI run green (analyze + Android + iOS IPA) — proves the build,
   including the new `video_player` / `path_provider` packages.
2. Live deploy on Boss's order: migration 0005 + Worker (media upload,
   Queries, Google, exact PIN errors), Brevo key connected, real OTP
   email test.
3. Boss installs via SideStore + Android APK; mobile layout check
   (Login one-page fit, media upload/view/delete, Google busy state).
4. Finish language wiring on the screens still in English; Admin media
   viewing; Query WhatsApp/Call opening.
5. Isolation testing on a real phone (doctor/patient extra-access
   checks), then development → testing → fix → re-testing on every
   feature, with Boss's real-phone confirmation as final proof.
