/// Admin portal data models for Rehab Easy.
///
/// The JSON shapes mirror the web Admin API (Cloudflare Worker actions):
/// - `adminlistusers`     -> `{ users: [{...publicUser, patientCount,
///   recentActivity}] }` (snake_case user columns)
/// - `adminlistpatients`  -> `{ patients: [{...patient, doctor_name}] }`
/// - `admindoctorrecords` -> `{ doctor, records: [fullPatientRecord] }`
///   where a record is `{ patient, sections: {documentation, history,
///   assessment}, weeks, sectionMedia }`
/// - `adminloginlogs`     -> `{ logs: [{id, user_id, actor_name, event,
///   detail, created_at}] }`
///
/// A PIN or password field is NEVER part of any model here. The server
/// strips PIN hashes before responding, and these parsers deliberately
/// ignore any such key even if one ever appears.
library;

import '../i18n.dart';

/// Doctor account status, same values as the web app.
enum DoctorStatus {
  pending,
  active,
  blocked,
  rejected;

  String get key => name;

  String get label {
    switch (this) {
      case DoctorStatus.pending:
        return AppI18n.t('pending');
      case DoctorStatus.active:
        return AppI18n.t('active');
      case DoctorStatus.blocked:
        return AppI18n.t('blocked');
      case DoctorStatus.rejected:
        return AppI18n.t('rejected');
    }
  }

  static DoctorStatus fromKey(Object? value) {
    switch (value) {
      case 'active':
        return DoctorStatus.active;
      case 'blocked':
        return DoctorStatus.blocked;
      case 'rejected':
        return DoctorStatus.rejected;
      case 'pending':
      default:
        return DoctorStatus.pending;
    }
  }
}

/// Doctor access duration, same keys/labels as the web app.
enum DoctorDuration {
  lifetime('lifetime'),
  sixMonths('6months'),
  oneMonth('1month'),
  sevenDays('7days');

  const DoctorDuration(this.key);

  final String key;

  String get label {
    switch (this) {
      case DoctorDuration.lifetime:
        return AppI18n.t('lifetime');
      case DoctorDuration.sixMonths:
        return AppI18n.t('sixMonths');
      case DoctorDuration.oneMonth:
        return AppI18n.t('oneMonth');
      case DoctorDuration.sevenDays:
        return AppI18n.t('sevenDays');
    }
  }

  static DoctorDuration fromKey(Object? value) {
    for (final DoctorDuration duration in DoctorDuration.values) {
      if (duration.key == value) {
        return duration;
      }
    }
    return DoctorDuration.lifetime;
  }
}

/// Admin action on a doctor account (`adminsetuserstatus` body action).
enum DoctorStatusAction {
  approve,
  reject,
  block,
  unblock;

  String get key => name;

  String get label {
    switch (this) {
      case DoctorStatusAction.approve:
        return AppI18n.t('approve');
      case DoctorStatusAction.reject:
        return AppI18n.t('reject');
      case DoctorStatusAction.block:
        return AppI18n.t('block');
      case DoctorStatusAction.unblock:
        return AppI18n.t('unblock');
    }
  }
}

/// A doctor as the Admin sees them. No PIN/password field, ever.
class AdminDoctor {
  const AdminDoctor({
    required this.id,
    required this.name,
    this.phone = '',
    this.email = '',
    this.status = DoctorStatus.pending,
    this.duration = DoctorDuration.lifetime,
    this.durationEndsAt,
    this.patientCount = 0,
    this.createdAt,
    this.recentActivity = const <LoginActivityEntry>[],
    this.qualification,
    this.clinic,
    this.timings,
    this.bio,
  });

  factory AdminDoctor.fromJson(Map<String, dynamic> json) {
    return AdminDoctor(
      id: _asInt(json['id']),
      name: _asString(json['name']),
      phone: _asString(json['phone']),
      email: _asString(json['email']),
      status: DoctorStatus.fromKey(json['status']),
      duration: DoctorDuration.fromKey(
        json['duration_key'] ?? json['durationKey'],
      ),
      durationEndsAt: _asDateTime(
        json['duration_ends_at'] ?? json['durationEndsAt'],
      ),
      patientCount: _asInt(json['patientCount'] ?? json['patient_count']),
      createdAt: _asDateTime(json['created_at'] ?? json['createdAt']),
      recentActivity: _asList(json['recentActivity'])
          .map(LoginActivityEntry.fromJson)
          .toList(),
      qualification: _asNullableString(json['qualification']),
      clinic: _asNullableString(json['clinic']),
      timings: _asNullableString(json['timings']),
      bio: _asNullableString(json['bio']),
    );
  }

  final int id;
  final String name;
  final String phone;
  final String email;
  final DoctorStatus status;
  final DoctorDuration duration;

  /// Null for lifetime access.
  final DateTime? durationEndsAt;
  final int patientCount;
  final DateTime? createdAt;
  final List<LoginActivityEntry> recentActivity;
  final String? qualification;
  final String? clinic;
  final String? timings;
  final String? bio;

  /// Web duration key: lifetime / 6months / 1month / 7days.
  String get durationKey => duration.key;

  /// Parses the `adminlistusers` response (`{ users: [...] }`), keeping
  /// only doctor accounts when a role is present.
  static List<AdminDoctor> listFromUsersJson(Map<String, dynamic> json) {
    return _asList(json['users'])
        .where((Map<String, dynamic> user) {
          final Object? role = user['role'];
          return role == null || role == 'doctor';
        })
        .map(AdminDoctor.fromJson)
        .toList();
  }
}

/// A patient as listed for the Admin. The Patients tab is read-only:
/// a record never opens from here, only from the doctor's profile
/// (same rule as the web app).
class AdminPatient {
  const AdminPatient({
    required this.id,
    required this.name,
    this.phone = '',
    this.doctorName = '',
    this.doctorId,
    this.age,
    this.gender,
    this.condition,
    this.diagnosis,
  });

  factory AdminPatient.fromJson(Map<String, dynamic> json) {
    return AdminPatient(
      id: _asInt(json['id']),
      name: _asString(json['name']),
      phone: _asString(json['phone']),
      doctorName: _asString(json['doctor_name'] ?? json['doctorName']),
      doctorId: _asNullableInt(json['doctor_id'] ?? json['doctorId']),
      age: _asNullableInt(json['age']),
      gender: _asNullableString(json['gender']),
      condition: _asNullableString(json['condition']),
      diagnosis: _asNullableString(json['diagnosis']),
    );
  }

  final int id;
  final String name;
  final String phone;
  final String doctorName;
  final int? doctorId;
  final int? age;
  final String? gender;
  final String? condition;
  final String? diagnosis;

  /// Parses the `adminlistpatients` response (`{ patients: [...] }`).
  static List<AdminPatient> listFromJson(Map<String, dynamic> json) {
    return _asList(json['patients']).map(AdminPatient.fromJson).toList();
  }
}

/// One message from the Queries form, as saved in the Admin Panel.
class AdminQuery {
  const AdminQuery({
    required this.id,
    required this.name,
    this.phone = '',
    this.reason = '',
    this.subject = '',
    this.message = '',
    this.source = '',
    this.isRead = false,
    this.createdAt,
  });

  factory AdminQuery.fromJson(Map<String, dynamic> json) {
    return AdminQuery(
      id: _asInt(json['id']),
      name: _asString(json['name']),
      phone: _asString(json['phone'] ?? json['phone_number']),
      reason: _asString(
        json['reason'] ?? json['reason_of_contact'] ?? json['reasonOfContact'],
      ),
      subject: _asString(json['subject']),
      message: _asString(json['message']),
      source: _asString(json['source']),
      isRead: _asBool(json['is_read'] ?? json['isRead'] ?? json['read']),
      createdAt: _asDateTime(json['created_at'] ?? json['createdAt']),
    );
  }

  final int id;
  final String name;

  /// Kept for the WhatsApp/Call actions only; the UI never shows the
  /// number as text.
  final String phone;
  final String reason;
  final String subject;
  final String message;

  /// Where the query came from, e.g. the Welcome Queries form or a
  /// patient profile form.
  final String source;
  final bool isRead;
  final DateTime? createdAt;

  bool get isNew => !isRead;

  /// Parses a `{ queries: [...] }` response.
  static List<AdminQuery> listFromJson(Map<String, dynamic> json) {
    return _asList(json['queries']).map(AdminQuery.fromJson).toList();
  }
}

/// One Login Activity entry (`adminloginlogs`).
class LoginActivityEntry {
  const LoginActivityEntry({
    required this.id,
    this.userName = '',
    this.event = '',
    this.detail = '',
    this.createdAt,
    this.userId,
  });

  factory LoginActivityEntry.fromJson(Map<String, dynamic> json) {
    return LoginActivityEntry(
      id: _asInt(json['id']),
      userName: _asString(
        json['actor_name'] ?? json['userName'] ?? json['name'],
      ),
      event: _asString(json['event']),
      detail: _asString(json['detail']),
      createdAt: _asDateTime(json['created_at'] ?? json['createdAt']),
      userId: _asNullableInt(json['user_id'] ?? json['userId']),
    );
  }

  final int id;
  final String userName;
  final String event;
  final String detail;
  final DateTime? createdAt;
  final int? userId;

  /// Human-readable event name, same wording as the web filter list.
  String get eventLabel {
    Map<String, String> labels = <String, String>{
      'login_success': AppI18n.t('successfulLogin'),
      'login_wrong_pin': AppI18n.t('wrongPinLabel'),
      'login_wrong_code': AppI18n.t('wrongCodeLabel'),
      'login_code_issued': AppI18n.t('codeIssued'),
      'login_blocked': AppI18n.t('blockedLogin'),
      'signup_code_requested': AppI18n.t('signupCodeRequested'),
      'signup_completed': AppI18n.t('signupCompleted'),
      'admin_approve': AppI18n.t('approved'),
      'admin_reject': AppI18n.t('rejected'),
      'admin_block': AppI18n.t('blocked'),
      'admin_unblock': AppI18n.t('unblocks'),
      'admin_set_duration': AppI18n.t('durationChanged'),
      'admin_viewed_doctor_records': AppI18n.t('viewedDoctorRecords'),
      'backup_created': AppI18n.t('backupCreated'),
      'backup_restored': AppI18n.t('backupRestored'),
    };
    final String? known = labels[event];
    if (known != null) {
      return known;
    }
    if (event.isEmpty) {
      return AppI18n.t('activity');
    }
    final String spaced = event.replaceAll('_', ' ');
    return spaced[0].toUpperCase() + spaced.substring(1);
  }

  /// Parses the `adminloginlogs` response (`{ logs: [...] }`).
  static List<LoginActivityEntry> listFromJson(Map<String, dynamic> json) {
    return _asList(json['logs']).map(LoginActivityEntry.fromJson).toList();
  }
}

/// One treatment week inside a patient record.
class TreatmentWeek {
  const TreatmentWeek({
    required this.weekNumber,
    this.status = '',
    this.startDate = '',
    this.exercises = '',
    this.outcomes = '',
    this.goals = '',
    this.mediaNames = const <String>[],
  });

  factory TreatmentWeek.fromJson(Map<String, dynamic> json) {
    return TreatmentWeek(
      weekNumber: _asInt(json['week_number'] ?? json['weekNumber']),
      status: _asString(json['status']),
      startDate: _asString(json['start_date'] ?? json['startDate']),
      exercises: _asString(json['exercises']),
      outcomes: _asString(json['outcomes']),
      goals: _asString(json['goals']),
      mediaNames: _mediaNames(json['media']),
    );
  }

  final int weekNumber;
  final String status;
  final String startDate;
  final String exercises;
  final String outcomes;
  final String goals;
  final List<String> mediaNames;
}

/// A patient's full record, in the fixed Rehab Easy order:
/// Documentation, History, Assessment Plan, Treatment Plan (Weeks).
class DoctorPatientRecord {
  const DoctorPatientRecord({
    required this.patient,
    this.documentation = '',
    this.history = '',
    this.assessmentPlan = '',
    this.weeks = const <TreatmentWeek>[],
    this.documentationMedia = const <String>[],
    this.historyMedia = const <String>[],
    this.assessmentMedia = const <String>[],
  });

  factory DoctorPatientRecord.fromJson(Map<String, dynamic> json) {
    final Map<String, dynamic> sections = _asMap(json['sections']);
    final Map<String, dynamic> sectionMedia = _asMap(json['sectionMedia']);
    return DoctorPatientRecord(
      patient: AdminPatient.fromJson(_asMap(json['patient'])),
      documentation: _asString(sections['documentation']),
      history: _asString(sections['history']),
      assessmentPlan: _asString(sections['assessment']),
      weeks: _asList(json['weeks']).map(TreatmentWeek.fromJson).toList(),
      documentationMedia: _mediaNames(sectionMedia['documentation']),
      historyMedia: _mediaNames(sectionMedia['history']),
      assessmentMedia: _mediaNames(sectionMedia['assessment']),
    );
  }

  final AdminPatient patient;
  final String documentation;
  final String history;
  final String assessmentPlan;
  final List<TreatmentWeek> weeks;
  final List<String> documentationMedia;
  final List<String> historyMedia;
  final List<String> assessmentMedia;
}

/// The `admindoctorrecords` response: one doctor plus the full records
/// of that doctor's patients. This is the only route through which the
/// Admin views record content.
class DoctorRecordsResult {
  const DoctorRecordsResult({
    required this.doctor,
    this.records = const <DoctorPatientRecord>[],
  });

  factory DoctorRecordsResult.fromJson(Map<String, dynamic> json) {
    return DoctorRecordsResult(
      doctor: AdminDoctor.fromJson(_asMap(json['doctor'])),
      records: _asList(json['records'])
          .map(DoctorPatientRecord.fromJson)
          .toList(),
    );
  }

  final AdminDoctor doctor;
  final List<DoctorPatientRecord> records;
}

/// Everything the Admin portal screen renders, in one immutable bundle.
/// Defaults to empty: no fake counts or seeded people. The portal loads
/// real data via AdminApi and rebuilds with a filled bundle.
class AdminPortalData {
  const AdminPortalData({
    this.doctors = const <AdminDoctor>[],
    this.patients = const <AdminPatient>[],
    this.queries = const <AdminQuery>[],
    this.loginActivity = const <LoginActivityEntry>[],
    this.recordsByDoctorId = const <int, List<DoctorPatientRecord>>{},
  });

  final List<AdminDoctor> doctors;
  final List<AdminPatient> patients;
  final List<AdminQuery> queries;
  final List<LoginActivityEntry> loginActivity;

  /// Full patient records keyed by doctor id, loaded on demand from
  /// `admindoctorrecords` when the Admin opens a doctor's records.
  final Map<int, List<DoctorPatientRecord>> recordsByDoctorId;

  int get doctorCount => doctors.length;

  int get pendingCount =>
      doctors.where((AdminDoctor d) => d.status == DoctorStatus.pending)
          .length;

  int get newQueryCount =>
      queries.where((AdminQuery q) => q.isNew).length;
}

// --- Small tolerant JSON helpers (web rows mix snake_case columns with
// a few camelCase additions, and dates arrive as epoch milliseconds).

int _asInt(Object? value) {
  if (value is int) {
    return value;
  }
  if (value is num) {
    return value.toInt();
  }
  if (value is String) {
    return int.tryParse(value) ?? 0;
  }
  return 0;
}

int? _asNullableInt(Object? value) {
  if (value == null) {
    return null;
  }
  if (value is num) {
    return value.toInt();
  }
  if (value is String) {
    return int.tryParse(value);
  }
  return null;
}

String _asString(Object? value) {
  if (value == null) {
    return '';
  }
  return value.toString();
}

String? _asNullableString(Object? value) {
  if (value == null) {
    return null;
  }
  final String text = value.toString().trim();
  return text.isEmpty ? null : text;
}

bool _asBool(Object? value) {
  if (value is bool) {
    return value;
  }
  if (value is num) {
    return value != 0;
  }
  if (value is String) {
    return value == '1' || value.toLowerCase() == 'true';
  }
  return false;
}

/// Accepts epoch milliseconds (web rows), epoch seconds, or an ISO
/// date-time string.
DateTime? _asDateTime(Object? value) {
  if (value == null) {
    return null;
  }
  if (value is num) {
    final int raw = value.toInt();
    if (raw <= 0) {
      return null;
    }
    // Values below ~2001 in milliseconds are really epoch seconds.
    final int millis = raw < 100000000000 ? raw * 1000 : raw;
    return DateTime.fromMillisecondsSinceEpoch(millis);
  }
  if (value is String) {
    return DateTime.tryParse(value);
  }
  return null;
}

Map<String, dynamic> _asMap(Object? value) {
  if (value is Map<String, dynamic>) {
    return value;
  }
  if (value is Map) {
    return value.map(
      (Object? key, Object? entry) =>
          MapEntry<String, dynamic>(key.toString(), entry),
    );
  }
  return <String, dynamic>{};
}

List<Map<String, dynamic>> _asList(Object? value) {
  if (value is List) {
    return value.map(_asMap).toList();
  }
  return <Map<String, dynamic>>[];
}

List<String> _mediaNames(Object? value) {
  return _asList(value)
      .map(
        (Map<String, dynamic> media) =>
            _asString(media['file_name'] ?? media['fileName'] ?? media['name']),
      )
      .where((String name) => name.isNotEmpty)
      .toList();
}
