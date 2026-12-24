import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../models/user_role.dart';
import '../services/api_client.dart';
import 'notifications_screen.dart';
import 'patient_form_screen.dart';
import 'record_common.dart';
import 'section_edit_screen.dart';
import 'week_screens.dart';

/// Patient record, fixed Rehab Easy order: Documentation, History,
/// Assessment Plan, Treatment Plan Weeks, then Treatment Sessions
/// (doctor only). No Payments, no Appointments — same as web.
///
/// Doctor (with [patientId]): full record from `getpatientrecord`
/// plus sessions from `listpatientextras`; edit details, section
/// notes/media, weeks, sessions, patient photo, and OTP-protected
/// Delete Patient (wrong OTP never deletes — server-gated).
///
/// Patient (no [patientId], or patient role): own record only from
/// `getmyrecord`, current/upcoming weeks only, doctor's name only,
/// no edit buttons anywhere.
class PatientRecordScreen extends StatefulWidget {
  const PatientRecordScreen({super.key, required this.user, this.patientId});

  final AppUser user;

  /// Doctor view target. Null means the signed-in patient's own record.
  final int? patientId;

  @override
  State<PatientRecordScreen> createState() => _PatientRecordScreenState();
}

class _PatientRecordScreenState extends State<PatientRecordScreen> {
  JsonMap? _record;
  List<JsonMap> _sessions = <JsonMap>[];
  bool _loading = true;
  String? _error;

  final TextEditingController _sessionNote = TextEditingController();
  DateTime? _sessionDate;
  String? _sessionError;
  bool _addingSession = false;
  bool _deletingPatient = false;

  bool get _isPatientView =>
      widget.user.role == UserRole.patient || widget.patientId == null;

  JsonMap get _patient =>
      (_record?['patient'] as Map<dynamic, dynamic>?)
          ?.cast<String, dynamic>() ??
      <String, dynamic>{};

  JsonMap get _sections =>
      (_record?['sections'] as Map<dynamic, dynamic>?)
          ?.cast<String, dynamic>() ??
      <String, dynamic>{};

  JsonMap get _sectionMedia =>
      (_record?['sectionMedia'] as Map<dynamic, dynamic>?)
          ?.cast<String, dynamic>() ??
      <String, dynamic>{};

  List<JsonMap> get _weeks {
    final List<JsonMap> weeks = jList(_record?['weeks']);
    weeks.sort((JsonMap a, JsonMap b) =>
        (jInt(a, 'week_number') ?? 0).compareTo(jInt(b, 'week_number') ?? 0));
    if (_isPatientView) {
      // Defence in depth: the server already filters past weeks out.
      return weeks
          .where((JsonMap w) => <String>['current', 'upcoming', 'not_added']
              .contains(jStr(w, 'status')))
          .toList();
    }
    return weeks;
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _sessionNote.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final String token = await tokenOrThrow();
      final ApiClient api = ApiClient();
      if (_isPatientView) {
        final JsonMap record = await api.getMyRecord(token);
        if (!mounted) return;
        setState(() {
          _record = record;
          _sessions = <JsonMap>[];
          _loading = false;
        });
      } else {
        final List<Object> results = await Future.wait<Object>(<Future<Object>>[
          api.getPatientRecord(token, patientId: widget.patientId!),
          api
              .listPatientExtras(token, patientId: widget.patientId!)
              .then<Object>((List<JsonMap> sessions) => sessions)
              .catchError((Object _) => <JsonMap>[]),
        ]);
        if (!mounted) return;
        setState(() {
          _record = results[0] as JsonMap;
          _sessions = results[1] as List<JsonMap>;
          _loading = false;
        });
      }
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  // ------------------------------------------------------- doctor actions

  Future<void> _pickPatientPhoto() async {
    try {
      final PickedPhoto? photo = await pickPhotoWithChooser(context);
      if (photo == null || !mounted) return;
      final String token = await tokenOrThrow();
      await ApiClient().setPatientPhoto(
        token,
        patientId: widget.patientId!,
        photoUrl: photo.dataUrl,
      );
      if (!mounted) return;
      showToast(context, AppI18n.t('photoUpdated'));
      await _load();
    } on PhotoPickException catch (e) {
      if (mounted) showToast(context, e.message);
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    } catch (_) {
      if (mounted) {
        showToast(context, AppI18n.t('fileCouldNotRead'));
      }
    }
  }

  Future<void> _removePatientPhoto() async {
    final bool ok = await confirmDialog(
      context,
      title: AppI18n.t('removePhotoQ'),
      message: AppI18n.t('patientPhotoRemovedMsg'),
      okLabel: AppI18n.t('remove'),
    );
    if (!ok || !mounted) return;
    try {
      final String token = await tokenOrThrow();
      await ApiClient()
          .deletePatientPhoto(token, patientId: widget.patientId!);
      if (!mounted) return;
      showToast(context, AppI18n.t('photoRemoved'));
      await _load();
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    }
  }

  Future<void> _editDetails() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (BuildContext context) => PatientFormScreen(
          user: widget.user,
          patientId: widget.patientId,
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openSection(SectionMeta meta) async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (BuildContext context) => SectionEditScreen(
          patientId: widget.patientId!,
          kind: meta.kind,
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _addWeek() async {
    int next = 1;
    for (final JsonMap week in _weeks) {
      final int number = jInt(week, 'week_number') ?? 0;
      if (number >= next) next = number + 1;
    }
    final bool? changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (BuildContext context) => WeekFormScreen(
          patientId: widget.patientId!,
          nextWeekNumber: next,
        ),
      ),
    );
    if (changed == true && mounted) await _load();
  }

  Future<void> _openWeek(JsonMap week) async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (BuildContext context) => WeekDetailScreen(
          patientId: widget.patientId!,
          weekId: jInt(week, 'id') ?? 0,
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _pickSessionDate() async {
    final DateTime now = DateTime.now();
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: _sessionDate ?? now,
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 5),
    );
    if (picked != null && mounted) {
      setState(() => _sessionDate = picked);
    }
  }

  Future<void> _addSession() async {
    if (_sessionDate == null) {
      setState(() => _sessionError = AppI18n.t('chooseDate'));
      return;
    }
    setState(() {
      _sessionError = null;
      _addingSession = true;
    });
    try {
      final String token = await tokenOrThrow();
      await ApiClient().addSession(
        token,
        patientId: widget.patientId!,
        date: isoDate(_sessionDate!),
        note: _sessionNote.text.trim(),
      );
      if (!mounted) return;
      _sessionNote.clear();
      _sessionDate = null;
      showToast(context, AppI18n.t('sessionAdded'));
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _sessionError = e.message);
    } finally {
      if (mounted) setState(() => _addingSession = false);
    }
  }

  Future<void> _deleteSession(JsonMap session) async {
    final bool ok = await confirmDialog(
      context,
      title: AppI18n.t('deleteSessionQ'),
      message: AppI18n.t('deleteSessionMsg'),
      okLabel: AppI18n.t('delete'),
    );
    if (!ok || !mounted) return;
    try {
      final String token = await tokenOrThrow();
      await ApiClient()
          .deleteSession(token, sessionId: jInt(session, 'id') ?? 0);
      if (!mounted) return;
      showToast(context, AppI18n.t('sessionDeleted'));
      await _load();
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    }
  }

  /// Web flow exactly: confirm, request code, OTP dialog, delete.
  /// A wrong OTP shows the server message and deletes nothing.
  Future<void> _deletePatient() async {
    final String name = jStr(_patient, 'name');
    final bool ok = await confirmDialog(
      context,
      title: AppI18n.t('deletePatientQ'),
      message: AppI18n.t('deletePatientMsg', {'name': name}),
      okLabel: AppI18n.t('delete'),
    );
    if (!ok || !mounted) return;
    setState(() => _deletingPatient = true);
    try {
      final String token = await tokenOrThrow();
      final ApiClient api = ApiClient();
      final JsonMap issued = await api.requestDeletePatientCode(
        token,
        patientId: widget.patientId!,
      );
      if (!mounted) return;
      final String? code = await otpDialog(
        context,
        title: AppI18n.t('deletePatient'),
        message: issued['emailed'] == true
            ? AppI18n.t('otpSentEmail')
            : ((issued['note'] as String?) ??
                AppI18n.t('codeCouldNotSendAdmin')),
      );
      if (code == null || !mounted) return;
      await api.deletePatient(
        token,
        patientId: widget.patientId!,
        code: code,
      );
      if (!mounted) return;
      showToast(context, AppI18n.t('patientDeleted'));
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    } finally {
      if (mounted) setState(() => _deletingPatient = false);
    }
  }

  // ---------------------------------------------------------------- build

  /// Patient notifications from their own loaded record only:
  /// the current and upcoming treatment weeks. Past weeks are
  /// never shown to the patient (server rule, kept here too).
  List<AppNotification> get _patientNotifications {
    return <AppNotification>[
      for (final JsonMap week in _weeks)
        if (jStr(week, 'status') == 'current' ||
            jStr(week, 'status') == 'upcoming')
          AppNotification(
            icon: Icons.calendar_month_outlined,
            title: AppI18n.t('weekIsStatus', {
              'n': jInt(week, 'week_number') ?? '',
              'status': jStr(week, 'status') == 'current'
                  ? AppI18n.t('current')
                  : AppI18n.t('patient.upcomingWeek'),
            }),
            message: jStr(week, 'start_date').isEmpty
                ? AppI18n.t('openMyRecordWeek')
                : AppI18n.t('startsDate', {'date': fmtDateLong(jStr(week, 'start_date'))}),
          ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(_isPatientView
              ? context.tr('myRecord')
              : context.tr('patientRecord')),
        actions: <Widget>[
          if (_isPatientView)
            NotificationsBell(
              count: _patientNotifications.length,
              onPressed: () =>
                  openNotifications(context, _patientNotifications),
            ),
        ],
      ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: RecordSkeletonList(count: 3),
              )
            : _error != null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorCard(message: _error!, onRetry: _load),
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                      children: _isPatientView
                          ? _patientChildren(context)
                          : _doctorChildren(context),
                    ),
                  ),
      ),
    );
  }

  List<Widget> _doctorChildren(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final JsonMap patient = _patient;
    final String metaLine = <String>[
      if (jInt(patient, 'age') != null) '${jInt(patient, 'age')} yrs',
      if (jStr(patient, 'gender').isNotEmpty) jStr(patient, 'gender'),
      if (jStr(patient, 'phone').isNotEmpty) jStr(patient, 'phone'),
    ].join(' · ');
    final List<JsonMap> weeks = _weeks;
    return <Widget>[
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          AvatarPicker(
            photoUrl: jStr(patient, 'photo_url'),
            name: jStr(patient, 'name'),
            onTap: _pickPatientPhoto,
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  jStr(patient, 'name'),
                  style: theme.textTheme.headlineSmall,
                ),
                const SizedBox(height: 6),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: BoxDecoration(
                    color: theme.brightness == Brightness.dark
                        ? const Color(0xFF14532D)
                        : const Color(0xFFDCFCE7),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    context.tr('active'),
                    style: TextStyle(
                      color: theme.brightness == Brightness.dark
                          ? const Color(0xFFBBF7D0)
                          : const Color(0xFF166534),
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (metaLine.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 6),
                  Text(metaLine, style: theme.textTheme.bodySmall),
                ],
                if (jStr(patient, 'condition').isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Text.rich(
                    TextSpan(
                      style: theme.textTheme.bodySmall,
                      children: <InlineSpan>[
                        TextSpan(
                          text: context.tr('patient.condition') + ': ',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                        TextSpan(text: jStr(patient, 'condition')),
                      ],
                    ),
                  ),
                ],
                if (jStr(patient, 'diagnosis').isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Text.rich(
                    TextSpan(
                      style: theme.textTheme.bodySmall,
                      children: <InlineSpan>[
                        TextSpan(
                          text: context.tr('patient.diagnosis') + ': ',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                        TextSpan(text: jStr(patient, 'diagnosis')),
                      ],
                    ),
                  ),
                ],
                if (jStr(patient, 'photo_url').isNotEmpty)
                  TextButton(
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 32),
                      alignment: Alignment.centerLeft,
                    ),
                    onPressed: _removePatientPhoto,
                    child: Text(context.tr('patient.removePhoto')),
                  ),
              ],
            ),
          ),
        ],
      ),
      const SizedBox(height: 12),
      OutlinedButton(
        onPressed: _editDetails,
        child: Text(context.tr('editDetails')),
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(context.tr('patientRecord'),
                      style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              for (final SectionMeta meta in sectionOrder)
                _sectionRow(context, meta),
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      context.tr('treatmentPlanWeeks'),
                      style: theme.textTheme.titleMedium,
                    ),
                  ),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 40),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                    ),
                    onPressed: _addWeek,
                    child: Text(context.tr('plusAddWeek')),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              if (weeks.isEmpty)
                Text(context.tr('noWeeksYet'),
                    style: theme.textTheme.bodySmall)
              else
                for (final JsonMap week in weeks) ...<Widget>[
                  _weekCard(context, week),
                  const SizedBox(height: 10),
                ],
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(context.tr('treatmentSessions'),
                  style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              if (_sessions.isEmpty)
                Text(context.tr('noSessionsYet'),
                    style: theme.textTheme.bodySmall)
              else
                for (final JsonMap session in _sessions)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Text.rich(
                            TextSpan(
                              style: theme.textTheme.bodyMedium,
                              children: <InlineSpan>[
                                TextSpan(
                                  text: fmtDateShort(jStr(session, 'date')),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                if (jStr(session, 'note').isNotEmpty)
                                  TextSpan(
                                    text: ' — ${jStr(session, 'note')}',
                                  ),
                              ],
                            ),
                          ),
                        ),
                        TextButton(
                          style: TextButton.styleFrom(
                            foregroundColor: theme.colorScheme.error,
                            minimumSize: const Size(0, 36),
                          ),
                          onPressed: () => _deleteSession(session),
                          child: Text(context.tr('delete')),
                        ),
                      ],
                    ),
                  ),
              const SizedBox(height: 12),
              OutlinedButton.icon(
                onPressed: _pickSessionDate,
                icon: const Icon(Icons.calendar_month_outlined),
                label: Text(
                  _sessionDate == null
                      ? context.tr('sessionDate')
                      : fmtDateShort(isoDate(_sessionDate!)),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _sessionNote,
                maxLength: 500,
                decoration: InputDecoration(
                  hintText: context.tr('sessionNote'),
                  counterText: '',
                ),
              ),
              if (_sessionError != null) ...<Widget>[
                const SizedBox(height: 8),
                Text(
                  _sessionError!,
                  style: TextStyle(
                    color: theme.colorScheme.error,
                    fontSize: 13,
                  ),
                ),
              ],
              const SizedBox(height: 12),
              OutlinedButton(
                onPressed: _addingSession ? null : _addSession,
                child: Text(_addingSession ? context.tr('adding') : context.tr('addSession')),
              ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 16),
      FilledButton(
        style: FilledButton.styleFrom(
          backgroundColor: theme.colorScheme.error,
          foregroundColor: theme.colorScheme.onError,
        ),
        onPressed: _deletingPatient ? null : _deletePatient,
        child: Text(context.tr('delete') + ' ' + context.tr('patientSingular')),
      ),
    ];
  }

  Widget _sectionRow(BuildContext context, SectionMeta meta) {
    final ThemeData theme = Theme.of(context);
    final int mediaCount = jList(_sectionMedia[meta.kind]).length;
    return InkWell(
      onTap: () => _openSection(meta),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 14),
        child: Row(
          children: <Widget>[
            CircleAvatar(
              radius: 15,
              backgroundColor: theme.colorScheme.primaryContainer,
              child: Text(
                '${meta.number}',
                style: TextStyle(
                  color: theme.colorScheme.primary,
                  fontWeight: FontWeight.w700,
                  fontSize: 13,
                ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(meta.localizedTitle, style: theme.textTheme.titleMedium),
                  const SizedBox(height: 2),
                  Text(
                    sectionPreview(jStr(_sections, meta.kind)),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.bodySmall,
                  ),
                  if (mediaCount > 0)
                    Text(
                      mediaCount == 1
                          ? context.tr('fileCountOne')
                          : context.tr('filesCount',
                              {'count': mediaCount}),
                      style: TextStyle(
                        color: theme.colorScheme.primary,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                ],
              ),
            ),
            Icon(
              Icons.chevron_right,
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ],
        ),
      ),
    );
  }

  Widget _weekCard(BuildContext context, JsonMap week) {
    final ThemeData theme = Theme.of(context);
    return InkWell(
      onTap: () => _openWeek(week),
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          border: Border.all(color: theme.colorScheme.outline),
          borderRadius: BorderRadius.circular(16),
        ),
        child: Row(
          children: <Widget>[
            Text(
              context.tr('weekTitle', {'n': jInt(week, 'week_number') ?? ''}),
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                jStr(week, 'start_date').isEmpty
                    ? context.tr('patient.notAddedYet')
                    : fmtDateShort(jStr(week, 'start_date')),
                style: theme.textTheme.bodySmall,
              ),
            ),
            StatusPill(status: jStr(week, 'status')),
          ],
        ),
      ),
    );
  }

  // -------------------------------------------------------- patient view

  List<Widget> _patientChildren(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final JsonMap patient = _patient;
    final String name = jStr(patient, 'name');
    final String firstName =
        name.trim().isEmpty ? '' : name.trim().split(RegExp(r'\s+')).first;
    final String doctorName = jStr(_record, 'doctorName');
    final List<JsonMap> weeks = _weeks;
    return <Widget>[
      Text(
        firstName.isEmpty
                          ? context.tr('patient.greeting')
                          : context.tr('greeting', {'name': firstName}),
        style: theme.textTheme.headlineSmall,
      ),
      const SizedBox(height: 16),
      Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              PatientAvatar(
                photoUrl: jStr(patient, 'photo_url'),
                name: name,
                size: 72,
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      name.isEmpty ? context.tr('myRecord') : name,
                      style: theme.textTheme.titleLarge,
                    ),
                    const SizedBox(height: 8),
                    if (jInt(patient, 'age') != null)
                      _fact(context, context.tr('patient.age'),
                          '${jInt(patient, 'age')}'),
                    if (jStr(patient, 'gender').isNotEmpty)
                      _fact(context, context.tr('patient.gender'),
                          jStr(patient, 'gender')),
                    if (jStr(patient, 'condition').isNotEmpty)
                      _fact(context, context.tr('patient.condition'),
                          jStr(patient, 'condition')),
                    if (jStr(patient, 'diagnosis').isNotEmpty)
                      _fact(context, context.tr('patient.diagnosis'),
                          jStr(patient, 'diagnosis')),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
      if (doctorName.isNotEmpty) ...<Widget>[
        const SizedBox(height: 14),
        Text(context.tr('patient.yourDoctor') + ': $doctorName',
            style: theme.textTheme.bodyMedium),
      ],
      const SizedBox(height: 14),
      for (final SectionMeta meta in sectionOrder) ...<Widget>[
        _patientSectionCard(context, meta),
        const SizedBox(height: 14),
      ],
      Text(context.tr('patient.treatmentWeeks'),
          style: theme.textTheme.titleLarge),
      const SizedBox(height: 10),
      if (weeks.isEmpty)
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Text(context.tr('patient.nothingWritten'),
                style: theme.textTheme.bodyMedium),
          ),
        )
      else
        for (final JsonMap week in weeks) ...<Widget>[
          _patientWeekCard(context, week),
          const SizedBox(height: 14),
        ],
    ];
  }

  Widget _fact(BuildContext context, String label, String value) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 110,
            child: Text(label, style: theme.textTheme.bodySmall),
          ),
          Expanded(child: Text(value, style: theme.textTheme.bodyMedium)),
        ],
      ),
    );
  }

  Widget _patientSectionCard(BuildContext context, SectionMeta meta) {
    final ThemeData theme = Theme.of(context);
    final List<JsonMap> media = jList(_sectionMedia[meta.kind])
        .where(isDisplayableMedia)
        .toList();
    final String text = jStr(_sections, meta.kind).trim();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              '${meta.number}. ${meta.localizedTitle}',
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 8),
            Text(
              text.isEmpty ? context.tr('patient.nothingWritten') : text,
              style: theme.textTheme.bodyLarge?.copyWith(height: 1.5),
            ),
            if (media.isNotEmpty) ...<Widget>[
              const SizedBox(height: 14),
              Text(context.tr('patient.media'), style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              MediaGrid(
                items: media,
                showCaption: true,
                onTap: (JsonMap item) =>
                    showMediaViewer(context, item: item),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _patientWeekCard(BuildContext context, JsonMap week) {
    final ThemeData theme = Theme.of(context);
    final List<JsonMap> media = jList(week['media'])
        .where(isDisplayableMedia)
        .toList();
    Widget field(String label, String value) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          const SizedBox(height: 14),
          Text(label, style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            value.trim().isEmpty
                        ? context.tr('patient.nothingWritten')
                        : value,
            style: theme.textTheme.bodyLarge?.copyWith(height: 1.5),
          ),
        ],
      );
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    context.tr('weekTitle', {'n': jInt(week, 'week_number') ?? ''}),
                    style: theme.textTheme.titleMedium,
                  ),
                ),
                StatusPill(status: jStr(week, 'status'), patientLabel: true),
              ],
            ),
            if (jStr(week, 'start_date').isNotEmpty) ...<Widget>[
              const SizedBox(height: 6),
              Text(
                fmtDateLong(jStr(week, 'start_date')),
                style: theme.textTheme.bodySmall,
              ),
            ],
            field(context.tr('patient.exercises'), jStr(week, 'exercises')),
            field(context.tr('patient.outcomes'), jStr(week, 'outcomes')),
            field(context.tr('patient.goals'), jStr(week, 'goals')),
            if (media.isNotEmpty) ...<Widget>[
              const SizedBox(height: 14),
              Text(context.tr('patient.media'), style: theme.textTheme.titleMedium),
              const SizedBox(height: 8),
              MediaGrid(
                items: media,
                showCaption: true,
                onTap: (JsonMap item) =>
                    showMediaViewer(context, item: item),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
