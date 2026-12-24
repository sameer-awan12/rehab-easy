import '../models/admin_models.dart';
import 'api_client.dart';

/// Typed Admin portal API for Rehab Easy, wrapping [ApiClient].
///
/// Each method maps to a web Admin action (Cloudflare Worker):
/// - [listDoctors]       -> `adminlistusers`
/// - [setDoctorStatus]   -> `adminsetuserstatus`
/// - [setDoctorDuration] -> `adminsetduration`
/// - [listPatients]      -> `adminlistpatients` (read-only)
/// - [doctorRecords]     -> `admindoctorrecords`
/// - [loginActivity]     -> `adminloginlogs`
///
/// Queries inbox is connected (24 Dec 2026): [listQueries] ->
/// `adminlistqueries`, [markQueryRead] -> `adminmarkqueryread`,
/// [deleteQuery] -> `admindeletequery`. Queries are saved in Cloudflare
/// D1 by `submitquery` and also emailed via Formspree.
///
/// Security rules:
/// - The Admin session token is sent with every call; the server
///   re-checks the admin role on each action.
/// - PINs/passwords are never requested, returned, or stored here.
/// - No secret or key is hard-coded in this file.
class AdminApi {
  AdminApi({ApiClient? client}) : _client = client ?? ApiClient();

  final ApiClient _client;

  /// All doctor accounts with status, duration, patient count, and
  /// recent activity.
  Future<List<AdminDoctor>> listDoctors(String token) async {
    final List<Map<String, dynamic>> users =
        await _client.adminListUsers(token);
    return users
        .where((Map<String, dynamic> user) {
          final Object? role = user['role'];
          return role == null || role == 'doctor';
        })
        .map(AdminDoctor.fromJson)
        .toList();
  }

  /// Approve, reject, block, or unblock a doctor. Approving starts the
  /// doctor's access duration from the approval moment (server rule);
  /// set the duration first with [setDoctorDuration], like the web app.
  /// Returns the new status reported by the server.
  Future<DoctorStatus> setDoctorStatus(
    String token, {
    required int doctorId,
    required DoctorStatusAction action,
  }) async {
    final Map<String, dynamic> data = await _client.call(
      'adminsetuserstatus',
      token: token,
      body: <String, dynamic>{'userId': doctorId, 'action': action.key},
    );
    return DoctorStatus.fromKey(data['status']);
  }

  /// Set a doctor's access duration. The duration counts from the day
  /// the Admin sets it (server rule); lifetime has no end date.
  Future<({DoctorDuration duration, DateTime? endsAt})> setDoctorDuration(
    String token, {
    required int doctorId,
    required DoctorDuration duration,
  }) async {
    final Map<String, dynamic> data = await _client.call(
      'adminsetduration',
      token: token,
      body: <String, dynamic>{
        'userId': doctorId,
        'durationKey': duration.key,
      },
    );
    return (
      duration: DoctorDuration.fromKey(data['durationKey']),
      endsAt: _epochMillisToDateTime(data['durationEndsAt']),
    );
  }

  /// Read-only patient overview with each patient's doctor name.
  /// Record content is never returned here (web rule).
  Future<List<AdminPatient>> listPatients(String token) async {
    final List<Map<String, dynamic>> patients =
        await _client.adminListPatients(token);
    return patients.map(AdminPatient.fromJson).toList();
  }

  /// Full patient records for one doctor. This is the only route
  /// through which the Admin views record content, and the server logs
  /// every such view.
  Future<DoctorRecordsResult> doctorRecords(
    String token, {
    required int doctorId,
  }) async {
    final Map<String, dynamic> data = await _client.call(
      'admindoctorrecords',
      token: token,
      body: <String, dynamic>{'doctorId': doctorId},
    );
    return DoctorRecordsResult.fromJson(data);
  }

  /// Queries inbox: messages from the Queries form, newest first.
  Future<List<AdminQuery>> listQueries(String token) async {
    final Map<String, dynamic> data =
        await _client.call('adminlistqueries', token: token);
    return AdminQuery.listFromJson(data);
  }

  /// Mark one query as read so its New badge clears.
  Future<void> markQueryRead(String token, {required int queryId}) async {
    await _client.call('adminmarkqueryread',
        token: token, body: <String, dynamic>{'queryId': queryId});
  }

  /// Delete one query from the Admin Panel inbox.
  Future<void> deleteQuery(String token, {required int queryId}) async {
    await _client.call('admindeletequery',
        token: token, body: <String, dynamic>{'queryId': queryId});
  }

  /// Login Activity entries for security review. [search] matches the
  /// actor name, event, or detail; [filter] is an event key such as
  /// `login_success` (empty means all activity), same as the web app.
  Future<List<LoginActivityEntry>> loginActivity(
    String token, {
    String search = '',
    String filter = '',
    int limit = 200,
  }) async {
    final Map<String, dynamic> data = await _client.call(
      'adminloginlogs',
      token: token,
      body: <String, dynamic>{
        'search': search,
        'filter': filter,
        'limit': limit,
      },
    );
    return LoginActivityEntry.listFromJson(data);
  }
}

DateTime? _epochMillisToDateTime(Object? value) {
  if (value is num && value > 0) {
    return DateTime.fromMillisecondsSinceEpoch(value.toInt());
  }
  if (value is String) {
    return DateTime.tryParse(value);
  }
  return null;
}
