import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../services/api_client.dart';
import 'notifications_screen.dart';
import 'patient_form_screen.dart';
import 'patient_record_screen.dart';
import 'patients_screen.dart';
import 'record_common.dart';

/// Doctor Home, same content as web doctorHome: "Salam, Dr <name>",
/// today's date, backup reminder banner when due, Today card with
/// patient/session counts (count-up) and recent patients, Quick
/// Actions (+ Add New Patient / My Patients). Search, avatar and bell
/// sit in the header like the web home. A doctor only ever sees
/// their own patients (server rule on every action).
class DoctorHomeScreen extends StatefulWidget {
  const DoctorHomeScreen({super.key, required this.user});

  final AppUser user;

  @override
  State<DoctorHomeScreen> createState() => _DoctorHomeScreenState();
}

class _DoctorHomeScreenState extends State<DoctorHomeScreen> {
  final TextEditingController _search = TextEditingController();
  JsonMap? _home;
  JsonMap _me = <String, dynamic>{};
  List<JsonMap> _allPatients = <JsonMap>[];
  bool _loading = true;
  bool _backingUp = false;
  bool _bannerDismissed = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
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
      final List<Object> results = await Future.wait<Object>(<Future<Object>>[
        api.getDoctorHome(token),
        api.call('me', token: token).then<Object>((JsonMap data) =>
            (data['user'] as Map<dynamic, dynamic>?)
                    ?.cast<String, dynamic>() ??
                <String, dynamic>{}),
        api
            .listPatients(token)
            .then<Object>((List<JsonMap> rows) => rows)
            .catchError((Object _) => <JsonMap>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _home = results[0] as JsonMap;
        _me = results[1] as JsonMap;
        _allPatients = results[2] as List<JsonMap>;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  bool get _backupDue {
    if (_bannerDismissed) return false;
    final String frequency = jStr(_me, 'backup_frequency');
    final int last = jInt(_me, 'last_backup_at') ?? 0;
    final int dueMs = frequency == 'weekly'
        ? 7 * 86400000
        : frequency == 'monthly'
            ? 30 * 86400000
            : 86400000;
    return last == 0 ||
        DateTime.now().millisecondsSinceEpoch - last > dueMs;
  }

  String get _lastBackupText {
    final int last = jInt(_me, 'last_backup_at') ?? 0;
    if (last == 0) return AppI18n.t('never');
    final DateTime date = DateTime.fromMillisecondsSinceEpoch(last);
    return fmtDateShort(isoDate(date));
  }

  Future<void> _backupNow() async {
    setState(() => _backingUp = true);
    try {
      final String token = await tokenOrThrow();
      await ApiClient().backupNow(token);
      if (!mounted) return;
      showToast(context, AppI18n.t('backupDone'));
      _bannerDismissed = true;
      await _load();
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    } finally {
      if (mounted) setState(() => _backingUp = false);
    }
  }

  Future<void> _showBackups() async {
    List<JsonMap> backups = <JsonMap>[];
    String? error;
    try {
      final String token = await tokenOrThrow();
      backups = await ApiClient().listBackups(token);
    } on ApiException catch (e) {
      error = e.message;
    }
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (BuildContext dialogContext) => AlertDialog(
        title: Text(dialogContext.tr('backups')),
        content: SizedBox(
          width: double.maxFinite,
          child: error != null
              ? Text(error)
              : backups.isEmpty
                  ? Text(dialogContext.tr('noBackupsYet'))
                  : ListView(
                      shrinkWrap: true,
                      children: <Widget>[
                        for (final JsonMap backup in backups)
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.backup_outlined),
                            title: Text(
                              fmtDateShort(
                                isoDate(
                                  DateTime.fromMillisecondsSinceEpoch(
                                    jInt(backup, 'created_at') ?? 0,
                                  ),
                                ),
                              ),
                            ),
                            subtitle: Text(
                              '${jStr(backup, 'kind')} · '
                              '${((jInt(backup, 'byte_size') ?? 0) / 1024).toStringAsFixed(1)} KB',
                            ),
                          ),
                      ],
                    ),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(dialogContext.tr('close')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
            onPressed: () {
              Navigator.of(dialogContext).pop();
              _backupNow();
            },
            child: Text(dialogContext.tr('backupNow')),
          ),
        ],
      ),
    );
  }

  Future<void> _addPatient() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (BuildContext context) =>
            PatientFormScreen(user: widget.user),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openPatients() async {
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (BuildContext context) => PatientsScreen(
          user: widget.user,
          initialQuery: _search.text.trim(),
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openPatient(JsonMap patient) async {
    await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (BuildContext context) => PatientRecordScreen(
          user: widget.user,
          patientId: jInt(patient, 'id'),
        ),
      ),
    );
    if (mounted) await _load();
  }

  /// Notifications derived only from data already loaded from the
  /// server (account status/access, backup state, home counts).
  /// No push claim and no invented items.
  List<AppNotification> get _notifications {
    final List<AppNotification> items = <AppNotification>[];
    final String status = jStr(_me, 'status');
    if (status.isNotEmpty && status != 'active') {
      items.add(AppNotification(
        icon: Icons.hourglass_empty_outlined,
        title: status == 'pending'
            ? AppI18n.t('waitingAdminApproval')
            : AppI18n.t('accountStatus', {'status': status}),
        message: status == 'pending'
            ? AppI18n.t('accountWaitingMsg')
            : AppI18n.t('contactAdminAboutAccount'),
      ));
    }
    final int endsAt = jInt(_me, 'duration_ends_at') ?? 0;
    if (endsAt > 0) {
      final DateTime end = DateTime.fromMillisecondsSinceEpoch(endsAt);
      final int days = end.difference(DateTime.now()).inDays;
      if (days < 0) {
        items.add(AppNotification(
          icon: Icons.lock_clock_outlined,
          title: AppI18n.t('accessEnded'),
          message: AppI18n.t('accessEndedOn', {'date': fmtDateShort(isoDate(end))}),
        ));
      } else if (days <= 7) {
        items.add(AppNotification(
          icon: Icons.schedule_outlined,
          title: AppI18n.t('accessEndingSoon'),
          message: AppI18n.t('accessEndsOnDate', {'date': fmtDateShort(isoDate(end))}),
        ));
      }
    }
    if (!_loading && _error == null && _backupDue) {
      items.add(AppNotification(
        icon: Icons.backup_outlined,
        title: AppI18n.t('backUpYourData'),
        message: AppI18n.t('lastBackupWasTap', {'time': _lastBackupText}),
        onTap: _backupNow,
      ));
    }
    final int sessions = jInt(_home, 'sessionCount') ?? 0;
    if (sessions > 0) {
      items.add(AppNotification(
        icon: Icons.event_available_outlined,
        title: AppI18n.t('treatmentSessionsRecorded'),
        message: sessions == 1
            ? AppI18n.t('youHaveSessionOne')
            : AppI18n.t('youHaveSessions', {'count': sessions}),
        onTap: _openPatients,
      ));
    }
    if (_home != null && (jInt(_home, 'patientCount') ?? 0) == 0) {
      items.add(AppNotification(
        icon: Icons.person_add_outlined,
        title: AppI18n.t('addFirstPatientTitle'),
        message: AppI18n.t('noPatientsTapAdd'),
        onTap: _addPatient,
      ));
    }
    return items;
  }

  List<JsonMap> get _searchResults {
    final String query = _search.text.trim().toLowerCase();
    if (query.isEmpty) return <JsonMap>[];
    return _allPatients
        .where((JsonMap patient) =>
            jStr(patient, 'name').toLowerCase().contains(query) ||
            jStr(patient, 'phone').toLowerCase().contains(query) ||
            jStr(patient, 'condition').toLowerCase().contains(query))
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String name =
        jStr(_me, 'name').isNotEmpty ? jStr(_me, 'name') : widget.user.name;
    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          context.tr('greeting', {'name': 'Dr $name'}),
                          style: theme.textTheme.headlineSmall,
                        ),
                        const SizedBox(height: 4),
                        Text(todayLong(), style: theme.textTheme.bodySmall),
                      ],
                    ),
                  ),
                  NotificationsBell(
                    count: _notifications.length,
                    onPressed: () =>
                        openNotifications(context, _notifications),
                  ),
                  const SizedBox(width: 4),
                  PatientAvatar(
                    photoUrl: jStr(_me, 'photo_url'),
                    name: name,
                    size: 44,
                  ),
                ],
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _search,
                onChanged: (String value) => setState(() {}),
                onSubmitted: (String value) => _openPatients(),
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  hintText: context.tr('searchPatientsHint'),
                  prefixIcon: const Icon(Icons.search),
                ),
              ),
              if (_search.text.trim().isNotEmpty) ...<Widget>[
                const SizedBox(height: 12),
                if (_searchResults.isEmpty)
                  Text(
                    context.tr('noPatientsMatch'),
                    style: theme.textTheme.bodySmall,
                  )
                else
                  for (final JsonMap patient in _searchResults)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Card(
                        child: ListTile(
                        leading: PatientAvatar(
                          photoUrl: jStr(patient, 'photo_url'),
                          name: jStr(patient, 'name'),
                          size: 44,
                        ),
                        title: Text(jStr(patient, 'name')),
                        subtitle: jStr(patient, 'condition').isEmpty
                            ? null
                            : Text(jStr(patient, 'condition')),
                          trailing: const Icon(Icons.chevron_right),
                          onTap: () => _openPatient(patient),
                        ),
                      ),
                    ),
              ],
              const SizedBox(height: 16),
              if (_loading)
                const RecordSkeletonList(count: 3)
              else if (_error != null)
                ErrorCard(message: _error!, onRetry: _load)
              else ...<Widget>[
                if (_backupDue) ...<Widget>[
                  _backupBanner(context),
                  const SizedBox(height: 16),
                ],
                _todayCard(context),
                const SizedBox(height: 20),
                Text(context.tr('quickActions'), style: theme.textTheme.titleMedium),
                const SizedBox(height: 12),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: _pastelTile(
                        context,
                        icon: Icons.person_add_outlined,
                        label: '+ ' + context.tr('addNewPatient'),
                        light: const Color(0xFFE6F4F1),
                        dark: const Color(0xFF123B38),
                        onTap: _addPatient,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _pastelTile(
                        context,
                        icon: Icons.people_outline,
                        label: context.tr('myPatients'),
                        light: const Color(0xFFDBEAFE),
                        dark: const Color(0xFF1E3A8A),
                        onTap: _openPatients,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                _pastelTile(
                  context,
                  icon: Icons.backup_outlined,
                  label: context.tr('backups'),
                  subtitle: context.tr('lastBackup') + ': $_lastBackupText',
                  light: const Color(0xFFFEF3C7),
                  dark: const Color(0xFF78350F),
                  onTap: _showBackups,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _backupBanner(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(context.tr('backUpYourData'),
                style: theme.textTheme.titleMedium),
            const SizedBox(height: 4),
            Text(
              context.tr('backupReminder', {'time': _lastBackupText}),
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 12),
            Row(
              children: <Widget>[
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 44),
                    ),
                    onPressed: _backingUp ? null : _backupNow,
                    child: Text(_backingUp
                        ? context.tr('backingUp')
                        : context.tr('backupNow')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, 44),
                    ),
                    onPressed: () =>
                        setState(() => _bannerDismissed = true),
                    child: Text(context.tr('later')),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _todayCard(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final int patientCount = jInt(_home, 'patientCount') ?? 0;
    final int sessionCount = jInt(_home, 'sessionCount') ?? 0;
    final List<JsonMap> recent = jList(_home?['recentPatients']);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(context.tr('today'), style: theme.textTheme.titleMedium),
            const SizedBox(height: 14),
            Row(
              children: <Widget>[
                Expanded(
                  child: _countStat(
                    context,
                    value: patientCount,
                    label: patientCount == 1
                        ? context.tr('patientSingular')
                        : context.tr('patients'),
                  ),
                ),
                Expanded(
                  child: _countStat(
                    context,
                    value: sessionCount,
                    label: sessionCount == 1
                        ? context.tr('treatmentSession')
                        : context.tr('treatmentSessions'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            if (recent.isEmpty)
              Text(
                context.tr('noPatientsYetAdd'),
                style: theme.textTheme.bodySmall,
              )
            else
              SizedBox(
                height: 148,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: recent.length,
                  separatorBuilder: (BuildContext context, int index) =>
                      const SizedBox(width: 12),
                  itemBuilder: (BuildContext context, int index) {
                    final JsonMap patient = recent[index];
                    return InkWell(
                      onTap: () => _openPatient(patient),
                      borderRadius: BorderRadius.circular(14),
                      child: Container(
                        width: 150,
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: theme.colorScheme.outline,
                          ),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            PatientAvatar(
                              photoUrl: jStr(patient, 'photo_url'),
                              name: jStr(patient, 'name'),
                              size: 44,
                            ),
                            const SizedBox(height: 10),
                            Text(
                              jStr(patient, 'name'),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.titleMedium,
                            ),
                            if (jStr(patient, 'condition').isNotEmpty)
                              Text(
                                jStr(patient, 'condition'),
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodySmall,
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _countStat(
    BuildContext context, {
    required int value,
    required String label,
  }) {
    final ThemeData theme = Theme.of(context);
    return Column(
      children: <Widget>[
        CountUpText(
          value: value,
          style: theme.textTheme.headlineSmall?.copyWith(
            color: theme.colorScheme.primary,
            fontSize: 32,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          textAlign: TextAlign.center,
          style: theme.textTheme.bodySmall,
        ),
      ],
    );
  }

  Widget _pastelTile(
    BuildContext context, {
    required IconData icon,
    required String label,
    String? subtitle,
    required Color light,
    required Color dark,
    required VoidCallback onTap,
  }) {
    final ThemeData theme = Theme.of(context);
    final bool isDark = theme.brightness == Brightness.dark;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        constraints: const BoxConstraints(minHeight: 76),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: isDark ? dark : light,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            Icon(icon, color: theme.colorScheme.primary, size: 28),
            const SizedBox(height: 8),
            Text(
              label,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            if (subtitle != null) ...<Widget>[
              const SizedBox(height: 2),
              Text(
                subtitle,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
