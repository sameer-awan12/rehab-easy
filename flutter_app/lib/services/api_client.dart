import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../i18n.dart';
import '../models/app_user.dart';

/// Real backend client for Rehab Easy.
///
/// Backend: Cloudflare Worker + D1 at [baseUrl], route POST /api/<action>
/// with a JSON body. Session token goes in the Authorization header.
///
/// Security rules:
/// - Brevo (email OTP) key lives ONLY on the server, never in this app.
/// - Google ID tokens are verified ONLY on the server.
/// - No secret, key, or token is hard-coded here. The Google Web Client
///   ID below is a public identifier, not a secret.
class ApiException implements Exception {
  const ApiException(this.message);
  final String message;
  @override
  String toString() => message;
}

class AuthResult {
  const AuthResult({required this.token, required this.user, this.deviceToken});
  final String token;
  final AppUser user;

  /// Returned once after a full OTP/Google login; store in secure storage
  /// so this device becomes trusted (Welcome name + PIN only next time).
  final String? deviceToken;
}

class ApiClient {
  ApiClient({http.Client? client}) : _client = client ?? http.Client();

  final http.Client _client;

  static const String baseUrl =
      'https://rehab-easy.rehabeasyapp.workers.dev';

  /// Public Web OAuth client ID (not a secret). Used as serverClientId so
  /// the ID token audience matches what the server verifies.
  static const String googleWebClientId =
      '112012823537-5oh3li25cgr9unjar701dgvssk71p1b2.apps.googleusercontent.com';

  Future<Map<String, dynamic>> call(
    String action, {
    Map<String, dynamic> body = const <String, dynamic>{},
    String? token,
    Duration timeout = const Duration(seconds: 20),
  }) async {
    http.Response res;
    try {
      res = await _client
          .post(
            Uri.parse('$baseUrl/api/$action'),
            headers: <String, String>{
              'Content-Type': 'application/json',
              if (token != null) 'Authorization': 'Bearer $token',
            },
            body: jsonEncode(body),
          )
          .timeout(timeout);
    } on TimeoutException {
      throw ApiException(AppI18n.t('noInternet'));
    } catch (_) {
      throw ApiException(AppI18n.t('noInternet'));
    }
    Map<String, dynamic> data;
    try {
      data = jsonDecode(res.body) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException(AppI18n.t('error'));
    }
    if (data['ok'] != true) {
      throw ApiException(
          (data['error'] as String?) ?? AppI18n.t('error'));
    }
    return data;
  }

  Future<bool> adminExists() async {
    final Map<String, dynamic> data = await call('getbootstrap');
    return data['adminExists'] == true;
  }

  /// Sign-up step 1: server emails a 6-digit Brevo OTP.
  Future<void> requestSignupCode({
    required String role,
    required String name,
    required String phone,
    required String email,
  }) async {
    await call('requestsignupcode', body: <String, dynamic>{
      'role': role,
      'name': name,
      'phone': phone,
      'email': email,
    });
  }

  /// Sign-up step 2: OTP + new PIN. Doctor starts Pending; first Admin
  /// and matched Patient start active (server decides).
  Future<String> completeSignup({
    required String phone,
    required String code,
    required String pin,
  }) async {
    final Map<String, dynamic> data =
        await call('completesignup', body: <String, dynamic>{
      'phone': phone,
      'code': code,
      'pin': pin,
    });
    return (data['message'] as String?) ?? AppI18n.t('accountReadyShort');
  }

  /// Login step 1: phone + PIN, server emails the OTP.
  Future<void> loginStart({required String phone, required String pin}) async {
    await call('loginstart',
        body: <String, dynamic>{'phone': phone, 'pin': pin});
  }

  /// Login step 2: OTP. Returns session + trusted-device token.
  Future<AuthResult> loginVerify({
    required String phone,
    required String code,
  }) async {
    final Map<String, dynamic> data =
        await call('loginverify', body: <String, dynamic>{
      'phone': phone,
      'code': code,
      'deviceLabel': 'mobile',
    });
    return AuthResult(
      token: data['token'] as String,
      deviceToken: data['deviceToken'] as String?,
      user: AppUser.fromJson(data['user'] as Map<String, dynamic>),
    );
  }

  /// Welcome screen: name + role for this trusted device.
  Future<Map<String, dynamic>> trustedWho(String deviceToken) {
    return call('trustedwho',
        body: <String, dynamic>{'deviceToken': deviceToken});
  }

  /// Trusted-device login: PIN only.
  Future<AuthResult> trustedLogin({
    required String deviceToken,
    required String pin,
  }) async {
    final Map<String, dynamic> data =
        await call('trustedlogin', body: <String, dynamic>{
      'deviceToken': deviceToken,
      'pin': pin,
    });
    return AuthResult(
      token: data['token'] as String,
      user: AppUser.fromJson(data['user'] as Map<String, dynamic>),
    );
  }

  /// Google: app sends the ID token, server verifies it with Google and
  /// links it to an existing account. No new role is auto-created.
  Future<AuthResult> googleLogin(String idToken) async {
    final Map<String, dynamic> data =
        await call('googlelogin', body: <String, dynamic>{
      'idToken': idToken,
      'deviceLabel': 'mobile',
    });
    return AuthResult(
      token: data['token'] as String,
      deviceToken: data['deviceToken'] as String?,
      user: AppUser.fromJson(data['user'] as Map<String, dynamic>),
    );
  }

  Future<void> requestPinReset({
    required String phone,
    required String email,
  }) async {
    await call('requestpasswordresetcode',
        body: <String, dynamic>{'phone': phone, 'email': email});
  }

  Future<void> resetPin({
    required String phone,
    required String code,
    required String pin,
  }) async {
    await call('resetpinwithcode', body: <String, dynamic>{
      'phone': phone,
      'code': code,
      'pin': pin,
    });
  }

  Future<AppUser> me(String token) async {
    final Map<String, dynamic> data = await call('me', token: token);
    return AppUser.fromJson(data['user'] as Map<String, dynamic>);
  }

  Future<String> linkGoogle(String token, String idToken) async {
    final Map<String, dynamic> data = await call('linkgoogle',
        body: <String, dynamic>{'idToken': idToken}, token: token);
    return data['message'] as String? ?? AppI18n.t('googleLinkedShort');
  }

  Future<void> logout(String token) async {
    await call('logout', token: token);
  }

  // ------------------------------------------------------------ Admin
  Future<List<Map<String, dynamic>>> adminListUsers(String token) async {
    final Map<String, dynamic> data =
        await call('adminlistusers', token: token);
    return (data['users'] as List<dynamic>? ?? <dynamic>[])
        .cast<Map<String, dynamic>>();
  }

  Future<List<Map<String, dynamic>>> adminListPatients(String token) async {
    final Map<String, dynamic> data =
        await call('adminlistpatients', token: token);
    return (data['patients'] as List<dynamic>? ?? <dynamic>[])
        .cast<Map<String, dynamic>>();
  }

  Future<List<Map<String, dynamic>>> adminLoginLogs(String token) async {
    final Map<String, dynamic> data =
        await call('adminloginlogs', token: token);
    return (data['logs'] as List<dynamic>? ?? <dynamic>[])
        .cast<Map<String, dynamic>>();
  }

  Future<void> adminSetUserStatus(
    String token, {
    required int userId,
    required String action, // approve | reject | block | unblock
  }) async {
    await call('adminsetuserstatus', token: token, body: <String, dynamic>{
      'userId': userId,
      'action': action,
    });
  }

  Future<void> adminSetDuration(
    String token, {
    required int userId,
    required String durationKey, // lifetime | 7days | 1month | 6months
  }) async {
    await call('adminsetduration', token: token, body: <String, dynamic>{
      'userId': userId,
      'durationKey': durationKey,
    });
  }

  // ----------------------------------------------------------- Doctor
  // Shapes below mirror backend-worker/src/index.js patientActions and
  // backupActions exactly. A doctor only ever sees their own patients;
  // the server enforces that on every action.

  /// `getdoctorhome` -> { patientCount, sessionCount, recentPatients }.
  Future<Map<String, dynamic>> getDoctorHome(String token) {
    return call('getdoctorhome', token: token);
  }

  /// `listpatients` -> { patients: [...] } (own patients, newest first).
  Future<List<Map<String, dynamic>>> listPatients(String token) async {
    final Map<String, dynamic> data = await call('listpatients', token: token);
    return _mapList(data['patients']);
  }

  /// `addpatient` { name, phone, age, gender, condition, diagnosis }
  /// -> { patientId }. The three empty record sections are created
  /// server-side with the patient.
  Future<int> addPatient(
    String token, {
    required String name,
    required String phone,
    required int? age,
    required String gender,
    required String condition,
    required String diagnosis,
  }) async {
    final Map<String, dynamic> data =
        await call('addpatient', token: token, body: <String, dynamic>{
      'name': name,
      'phone': phone,
      'age': age,
      'gender': gender,
      'condition': condition,
      'diagnosis': diagnosis,
    });
    return (data['patientId'] as num?)?.toInt() ?? 0;
  }

  /// `updatepatient` { patientId, name, phone, age, gender, condition,
  /// diagnosis }.
  Future<void> updatePatient(
    String token, {
    required int patientId,
    required String name,
    required String phone,
    required int? age,
    required String gender,
    required String condition,
    required String diagnosis,
  }) async {
    await call('updatepatient', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'name': name,
      'phone': phone,
      'age': age,
      'gender': gender,
      'condition': condition,
      'diagnosis': diagnosis,
    });
  }

  /// `setpatientphoto` { patientId, photoUrl } -> { photoUrl }.
  /// [photoUrl] may be an https URL or a data:image URL (server rule M5);
  /// the app sends a compressed JPEG data URL, same as the web app.
  Future<String> setPatientPhoto(
    String token, {
    required int patientId,
    required String photoUrl,
  }) async {
    final Map<String, dynamic> data =
        await call('setpatientphoto', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'photoUrl': photoUrl,
    });
    return (data['photoUrl'] as String?) ?? photoUrl;
  }

  /// `deletepatientphoto` { patientId }.
  Future<void> deletePatientPhoto(String token,
      {required int patientId}) async {
    await call('deletepatientphoto',
        token: token, body: <String, dynamic>{'patientId': patientId});
  }

  /// `requestdeletepatientcode` { patientId } -> { emailed, note }.
  /// The OTP is emailed to the doctor; it is never returned in the
  /// response (Test Only OTP was removed before live deploy).
  Future<Map<String, dynamic>> requestDeletePatientCode(
    String token, {
    required int patientId,
  }) {
    return call('requestdeletepatientcode',
        token: token, body: <String, dynamic>{'patientId': patientId});
  }

  /// `deletepatient` { patientId, code }. The server verifies the OTP
  /// before deleting anything: a wrong code NEVER deletes.
  Future<void> deletePatient(
    String token, {
    required int patientId,
    required String code,
  }) async {
    await call('deletepatient', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'code': code,
    });
  }

  /// `getpatientrecord` { patientId } -> { view, patient, sections,
  /// weeks, sectionMedia } (doctor view; weeks carry `status` and
  /// their own `media` list).
  Future<Map<String, dynamic>> getPatientRecord(
    String token, {
    required int patientId,
  }) {
    return call('getpatientrecord',
        token: token, body: <String, dynamic>{'patientId': patientId});
  }

  /// `savesection` { patientId, kind, text } where kind is
  /// documentation | history | assessment.
  Future<void> saveSection(
    String token, {
    required int patientId,
    required String kind,
    required String text,
  }) async {
    await call('savesection', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'kind': kind,
      'text': text,
    });
  }

  /// `addweek` { patientId, weekNumber, startDate, exercises, outcomes,
  /// goals } -> { weekId, weekNumber }. [startDate] is yyyy-MM-dd or ''.
  Future<Map<String, dynamic>> addWeek(
    String token, {
    required int patientId,
    required int weekNumber,
    required String startDate,
    required String exercises,
    required String outcomes,
    required String goals,
  }) {
    return call('addweek', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'weekNumber': weekNumber,
      'startDate': startDate,
      'exercises': exercises,
      'outcomes': outcomes,
      'goals': goals,
    });
  }

  /// `updateweek` { weekId, startDate, exercises, outcomes, goals }.
  /// The server does not change the week number here.
  Future<void> updateWeek(
    String token, {
    required int weekId,
    required String startDate,
    required String exercises,
    required String outcomes,
    required String goals,
  }) async {
    await call('updateweek', token: token, body: <String, dynamic>{
      'weekId': weekId,
      'startDate': startDate,
      'exercises': exercises,
      'outcomes': outcomes,
      'goals': goals,
    });
  }

  /// `deleteweek` { weekId } (also removes the week's media rows).
  Future<void> deleteWeek(String token, {required int weekId}) async {
    await call('deleteweek',
        token: token, body: <String, dynamic>{'weekId': weekId});
  }

  /// `addmedia` { patientId, targetKind, sectionKind, weekId, mediaType,
  /// fileName, mimeType, sizeBytes, storageUrl } -> { mediaId,
  /// storageUrl }.
  ///
  /// Legacy metadata path: the server only accepts https:/blob:
  /// [storageUrl] values here (rule M5, no data: URLs). For files picked
  /// on the phone use [uploadMedia], which stores the bytes on the
  /// server (free D1 route) instead.
  Future<Map<String, dynamic>> addMedia(
    String token, {
    required int patientId,
    required String targetKind, // section | week
    String? sectionKind, // documentation | history | assessment
    int? weekId,
    required String mediaType, // image | video
    required String fileName,
    required String mimeType,
    required int sizeBytes,
    required String storageUrl,
  }) {
    return call('addmedia', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'targetKind': targetKind,
      'sectionKind': sectionKind,
      'weekId': weekId,
      'mediaType': mediaType,
      'fileName': fileName,
      'mimeType': mimeType,
      'sizeBytes': sizeBytes,
      'storageUrl': storageUrl,
    });
  }

  /// Media limits of the free server storage route (mirror of the
  /// Worker MEDIA_* constants; the server re-checks every upload).
  /// Pictures must be compressed under 2 MB by the app first; videos
  /// are very short clips only, under 5 MB.
  static const int mediaMaxImageBytes = 5 * 1024 * 1024;
  static const int mediaMaxVideoBytes = 50 * 1024 * 1024;

  /// `uploadmedia` — direct upload of a picked picture/video. The file
  /// bytes go base64 in the JSON body and are stored on the server;
  /// returns { mediaId, storageUrl, sizeBytes, mimeType, sha256 } where
  /// storageUrl is the authenticated read path `/api/media/<mediaId>`
  /// (fetch it with [fetchMediaBytes], never as a bare network image).
  /// Doctor-only, own patient only (server-enforced).
  Future<Map<String, dynamic>> uploadMedia(
    String token, {
    required int patientId,
    required String targetKind, // section | week
    String? sectionKind, // documentation | history | assessment
    int? weekId,
    required String mediaType, // image | video
    required String fileName,
    required String mimeType,
    required List<int> bytes,
  }) {
    final int maxBytes =
        mediaType == 'image' ? mediaMaxImageBytes : mediaMaxVideoBytes;
    if (bytes.length > maxBytes) {
      throw ApiException(mediaType == 'image'
          ? AppI18n.t('pictureTooLarge2mb')
          : AppI18n.t('videoTooLarge5mb'));
    }
    return call('uploadmedia',
        token: token,
        timeout: const Duration(seconds: 600), // 50 MB video upload
        body: <String, dynamic>{
          'patientId': patientId,
          'targetKind': targetKind,
          'sectionKind': sectionKind,
          'weekId': weekId,
          'mediaType': mediaType,
          'fileName': fileName,
          'mimeType': mimeType,
          'dataBase64': base64Encode(bytes),
        });
  }

  /// GET `/api/media/<mediaId>` with the session token. The server only
  /// serves the owning doctor, or the patient for their own section /
  /// current / upcoming week media. Returns the raw file bytes for
  /// Image.memory / a temp file for video playback.
  Future<Uint8List> fetchMediaBytes(String token,
      {required int mediaId}) async {
    http.Response res;
    try {
      res = await _client.get(
        Uri.parse('$baseUrl/api/media/$mediaId'),
        headers: <String, String>{'Authorization': 'Bearer $token'},
      ).timeout(const Duration(seconds: 60));
    } on TimeoutException {
      throw ApiException(AppI18n.t('noInternet'));
    } catch (_) {
      throw ApiException(AppI18n.t('noInternet'));
    }
    if (res.statusCode != 200) {
      String message = AppI18n.t('fileCouldNotLoaded');
      try {
        final Map<String, dynamic> data =
            jsonDecode(res.body) as Map<String, dynamic>;
        message = (data['error'] as String?) ?? message;
      } catch (_) {
        // Keep the plain message above.
      }
      throw ApiException(message);
    }
    return res.bodyBytes;
  }

  /// `deletemedia` { mediaId }.
  Future<void> deleteMedia(String token, {required int mediaId}) async {
    await call('deletemedia',
        token: token, body: <String, dynamic>{'mediaId': mediaId});
  }

  /// `addsession` { patientId, date, note } -> { sessionId }.
  /// Treatment Sessions only: there are no Payments/Appointments.
  Future<int> addSession(
    String token, {
    required int patientId,
    required String date, // yyyy-MM-dd
    required String note,
  }) async {
    final Map<String, dynamic> data =
        await call('addsession', token: token, body: <String, dynamic>{
      'patientId': patientId,
      'date': date,
      'note': note,
    });
    return (data['sessionId'] as num?)?.toInt() ?? 0;
  }

  /// `deletesession` { sessionId }.
  Future<void> deleteSession(String token, {required int sessionId}) async {
    await call('deletesession',
        token: token, body: <String, dynamic>{'sessionId': sessionId});
  }

  /// `listpatientextras` { patientId } -> { sessions: [...] },
  /// newest session date first.
  Future<List<Map<String, dynamic>>> listPatientExtras(
    String token, {
    required int patientId,
  }) async {
    final Map<String, dynamic> data = await call('listpatientextras',
        token: token, body: <String, dynamic>{'patientId': patientId});
    return _mapList(data['sessions']);
  }

  /// `backupnow` -> { backupId, sha256, byteSize }.
  Future<Map<String, dynamic>> backupNow(String token) {
    return call('backupnow', token: token);
  }

  /// `listbackups` -> { backups: [{ id, kind, created_at,
  /// snapshot_sha256, chunk_count, byte_size }] }, newest first, max 10.
  Future<List<Map<String, dynamic>>> listBackups(String token) async {
    final Map<String, dynamic> data =
        await call('listbackups', token: token);
    return _mapList(data['backups']);
  }

  // ---------------------------------------------------------- Patient

  /// `getmyrecord` -> { view: 'patient', patient, doctorName, sections,
  /// weeks, sectionMedia }. Own record only; weeks are current /
  /// upcoming / not-added only and the doctor is named only (server
  /// rule, re-checked in the UI).
  Future<Map<String, dynamic>> getMyRecord(String token) {
    return call('getmyrecord', token: token);
  }

  /// Backwards-compatible alias for [getMyRecord].
  Future<Map<String, dynamic>> myRecord(String token) => getMyRecord(token);

  // ---------------------------------------------- Profile and Settings
  /// Full own-user row (qualification, clinic, timings, bio,
  /// last_backup_at, language, mode...) for Profile/Settings.
  Future<Map<String, dynamic>> meRaw(String token) async {
    final Map<String, dynamic> data = await call('me', token: token);
    final Object? user = data['user'];
    return user is Map<String, dynamic> ? user : <String, dynamic>{};
  }

  Future<void> updateProfile(
    String token, {
    required String name,
    required String email,
    required String qualification,
    required String clinic,
    required String timings,
    required String bio,
  }) async {
    await call('updateprofile', token: token, body: <String, dynamic>{
      'name': name,
      'email': email,
      'qualification': qualification,
      'clinic': clinic,
      'timings': timings,
      'bio': bio,
    });
  }

  /// Server stores language + mode (light/dark). ThemeMode.system is a
  /// local-only choice, so Settings only sends mode for Light/Dark.
  Future<void> updateSettings(
    String token, {
    String? language,
    String? mode,
  }) async {
    await call('updatesettings', token: token, body: <String, dynamic>{
      if (language != null) 'language': language,
      if (mode != null) 'mode': mode,
    });
  }

  Future<void> setMyPhoto(String token, {required String photoUrl}) async {
    await call('setmyphoto',
        token: token, body: <String, dynamic>{'photoUrl': photoUrl});
  }

  Future<void> deleteMyPhoto(String token) async {
    await call('deletemyphoto', token: token);
  }

  /// Change PIN step 1: verify the current PIN. The server deletes the
  /// old session and returns a fresh token, which the caller must save.
  Future<String> unlockWithPin(String token, {required String pin}) async {
    final Map<String, dynamic> data = await call('unlockwithpin',
        body: <String, dynamic>{'pin': pin, 'oldToken': token});
    return (data['token'] as String?) ?? token;
  }

  /// Change PIN step 2: server emails the OTP.
  Future<Map<String, dynamic>> requestChangePinCode(String token) {
    return call('requestchangepincode', token: token);
  }

  /// Change PIN step 3: ends all sessions; user logs in again.
  Future<void> changePin(
    String token, {
    required String code,
    required String pin,
  }) async {
    await call('changepin', token: token, body: <String, dynamic>{
      'code': code,
      'pin': pin,
    });
  }

  // ------------------------------------------------------------ Queries
  /// Queries form: saved to the Admin Panel inbox (Cloudflare D1 via
  /// `submitquery`) AND emailed via the Rehab Easy Formspree form
  /// (same form the web app uses). Success only when at least the
  /// inbox save worked; never pretends a message was sent.
  static const String _formspreeEndpoint = 'https://formspree.io/f/xyejblrn';

  Future<void> submitQuery({
    required String token,
    required String name,
    required String phone,
    required String reason,
    required String subject,
    required String message,
    String source = 'flutter-app',
  }) async {
    // 1) Admin Panel inbox (D1). Throws ApiException on failure.
    await call('submitquery', token: token, body: <String, dynamic>{
      'name': name,
      'phone': phone,
      'reason': reason,
      'subject': subject,
      'message': message,
      'source': source,
    });
    // 2) Formspree email copy to the project inbox. If email fails the
    // query is still saved in the Admin Panel, so do not fail the user.
    try {
      await _client
          .post(
            Uri.parse(_formspreeEndpoint),
            headers: const <String, String>{
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: jsonEncode(<String, dynamic>{
              'Name': name,
              'Phone Number': phone,
              'Reason of Contact': reason,
              'Subject': subject,
              'Message': message,
              'source': source,
              '_subject': 'Rehab Easy Query: $subject',
              '_gotcha': '',
            }),
          )
          .timeout(const Duration(seconds: 20));
    } catch (_) {
      // Saved in Admin Panel already; email copy is best-effort.
    }
  }

  static List<Map<String, dynamic>> _mapList(Object? value) {
    if (value is! List) return <Map<String, dynamic>>[];
    return value
        .whereType<Map<dynamic, dynamic>>()
        .map((Map<dynamic, dynamic> e) => e.cast<String, dynamic>())
        .toList();
  }
}
