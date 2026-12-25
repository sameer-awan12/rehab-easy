import 'package:flutter/material.dart';

import '../i18n.dart';
import 'package:url_launcher/url_launcher.dart';

import '../models/admin_models.dart';
import '../models/app_user.dart';
import '../services/admin_api.dart';
import '../services/api_client.dart';
import '../services/session_store.dart';
import '../widgets/app_motion.dart' show CountUpText;
import '../widgets/common_widgets.dart';
import 'notifications_screen.dart';

/// Contact channel for a query sender. The number itself is never
/// shown as text.
enum QueryContactChannel { whatsapp, call }

/// Boss's Admin portal: Doctors, Patients, Queries, and Login
/// Activity, with real data from the server (AdminApi).
///
/// Counts come from the loaded data — never fake numbers. Actions call
/// the server and reload; a failed or not-yet-connected action says so
/// honestly instead of pretending to succeed. The Queries inbox UI is
/// complete, but its server action does not exist yet, so that tab
/// shows an honest empty state until the backend route is added.
class AdminHomeScreen extends StatefulWidget {
  const AdminHomeScreen({super.key, required this.user, this.api, this.store, this.initialTab = 0});

  final AppUser user;

  /// Injectable for tests; defaults to the real backend client.
  final AdminApi? api;
  final SessionStore? store;

  /// 0 Doctors, 1 Patients, 2 Queries, 3 Login Activity.
  final int initialTab;

  @override
  State<AdminHomeScreen> createState() => _AdminHomeScreenState();
}

class _AdminHomeScreenState extends State<AdminHomeScreen> {
  late final AdminApi _api;
  late final SessionStore _store;
  AdminPortalData _data = const AdminPortalData();
  bool _loading = true;
  bool _loadedOnce = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _api = widget.api ?? AdminApi();
    _store = widget.store ?? SessionStore();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final String? token = await _store.token();
      if (token == null) {
        throw ApiException(AppI18n.t('sessionEnded'));
      }
      final List<AdminDoctor> doctors = await _api.listDoctors(token);
      final List<AdminPatient> patients = await _api.listPatients(token);
      final List<LoginActivityEntry> activity =
          await _api.loginActivity(token);
      // The Queries inbox has no server action yet; treat that one
      // source as empty instead of failing the whole portal.
      List<AdminQuery> queries = const <AdminQuery>[];
      try {
        queries = await _api.listQueries(token);
      } on UnimplementedError {
        queries = const <AdminQuery>[];
      }
      if (!mounted) {
        return;
      }
      setState(() {
        _data = AdminPortalData(
          doctors: doctors,
          patients: patients,
          queries: queries,
          loginActivity: activity,
        );
        _loadedOnce = true;
      });
    } on ApiException catch (e) {
      if (!mounted) {
        return;
      }
      setState(() => _error = e.message);
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  /// Notifications derived only from the loaded portal data:
  /// pending doctors, new queries, and access ending within 7 days.
  List<AppNotification> _notifications(_AdminActions actions) {
    final List<AppNotification> items = <AppNotification>[];
    for (final AdminDoctor doctor in _data.doctors) {
      if (doctor.status == DoctorStatus.pending) {
        items.add(AppNotification(
          icon: Icons.hourglass_empty_outlined,
          title: AppI18n.t('doctorWaitingApproval'),
          message: doctor.createdAt == null
              ? doctor.name
              : '${doctor.name} · ${_formatDate(doctor.createdAt)}',
          onTap: () => _openDoctor(doctor, actions),
        ));
      } else if (doctor.status == DoctorStatus.active &&
          doctor.durationEndsAt != null) {
        final int days =
            doctor.durationEndsAt!.difference(DateTime.now()).inDays;
        if (days >= 0 && days <= 7) {
          items.add(AppNotification(
            icon: Icons.schedule_outlined,
            title: AppI18n.t('doctorAccessEndingSoon'),
            message: '${doctor.name} · ${AppI18n.t('accessEndsOn', {'date': _formatDate(doctor.durationEndsAt)})}',
            onTap: () => _openDoctor(doctor, actions),
          ));
        }
      }
    }
    for (final AdminQuery query in _data.queries.where(
      (AdminQuery q) => q.isNew,
    )) {
      items.add(AppNotification(
        icon: Icons.mail_outline,
        title: AppI18n.t('newQuery'),
        message: query.subject.isNotEmpty
            ? '${query.name} · ${query.subject}'
            : query.name,
        onTap: () async {
          await Navigator.of(context).push<void>(
            MaterialPageRoute<void>(
              builder: (BuildContext context) =>
                  _QueryDetailScreen(query: query, actions: actions),
            ),
          );
          if (mounted) await _load();
        },
      ));
    }
    return items;
  }

  void _openDoctor(AdminDoctor doctor, _AdminActions actions) {
    Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (BuildContext context) =>
            _DoctorDetailScreen(doctor: doctor, actions: actions),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final _AdminActions actions = _AdminActions(
      api: _api,
      tokenProvider: _store.token,
      onChanged: _load,
    );
    return DefaultTabController(
      length: 4,
      initialIndex: widget.initialTab.clamp(0, 3),
      child: Scaffold(
        appBar: AppBar(
          title: Text(AppI18n.t('admin')),
          actions: <Widget>[
            NotificationsBell(
              count: _notifications(actions).length,
              onPressed: () =>
                  openNotifications(context, _notifications(actions)),
            ),
            IconButton(
              onPressed: _loading ? null : _load,
              icon: const Icon(Icons.refresh),
              tooltip: context.tr('refresh'),
            ),
          ],
        ),
        body: SafeArea(
          child: _loading && !_loadedOnce
              ? const Center(child: CircularProgressIndicator())
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 16, 20, 0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Text(
                            context.tr('greeting', {'name': widget.user.name}),
                            textAlign: TextAlign.center,
                            style: theme.textTheme.headlineSmall,
                          ),
                          const SizedBox(height: 14),
                          Row(
                            children: <Widget>[
                              Expanded(
                                child: _SummaryCard(
                                  count: _data.doctorCount,
                                  label: context.tr('doctors'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: _SummaryCard(
                                  count: _data.pendingCount,
                                  label: context.tr('pending'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: _SummaryCard(
                                  count: _data.newQueryCount,
                                  label: context.tr('newQueries'),
                                ),
                              ),
                            ],
                          ),
                          if (_error != null) ...<Widget>[
                            const SizedBox(height: 14),
                            Text(
                              _error!,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: theme.colorScheme.error,
                              ),
                            ),
                            const SizedBox(height: 8),
                            OutlinedButton(
                              onPressed: _load,
                              child: Text(context.tr('tryAgain')),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    TabBar(
                      isScrollable: true,
                      tabAlignment: TabAlignment.start,
                      labelColor: theme.colorScheme.primary,
                      unselectedLabelColor:
                          theme.colorScheme.onSurfaceVariant,
                      indicatorColor: theme.colorScheme.primary,
                      tabs: <Widget>[
                        Tab(text: context.tr('doctors')),
                        Tab(text: context.tr('patients')),
                        Tab(text: context.tr('queries')),
                        Tab(text: context.tr('loginActivity')),
                      ],
                    ),
                    Expanded(
                      child: TabBarView(
                        children: <Widget>[
                          _DoctorsTab(data: _data, actions: actions),
                          _PatientsTab(patients: _data.patients),
                          _QueriesTab(
                            queries: _data.queries,
                            actions: actions,
                          ),
                          _LoginActivityTab(entries: _data.loginActivity),
                        ],
                      ),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

/// Action plumbing shared by the tabs and detail screens. Every action
/// goes to the server; on success the portal reloads real data, and on
/// failure the Admin sees the server's message. Nothing is faked.
class _AdminActions {
  const _AdminActions({
    required this.api,
    required this.tokenProvider,
    required this.onChanged,
  });

  final AdminApi api;
  final Future<String?> Function() tokenProvider;
  final Future<void> Function() onChanged;

  Future<bool> approve(
    BuildContext context,
    AdminDoctor doctor,
    DoctorDuration duration,
  ) {
    // Same order as the web app: set the duration, then approve, so the
    // access period starts at approval.
    return _run(context, (String token) async {
      await api.setDoctorDuration(
        token,
        doctorId: doctor.id,
        duration: duration,
      );
      await api.setDoctorStatus(
        token,
        doctorId: doctor.id,
        action: DoctorStatusAction.approve,
      );
    });
  }

  Future<bool> setStatus(
    BuildContext context,
    AdminDoctor doctor,
    DoctorStatusAction action,
  ) {
    return _run(context, (String token) async {
      await api.setDoctorStatus(token, doctorId: doctor.id, action: action);
    });
  }

  Future<bool> setDuration(
    BuildContext context,
    AdminDoctor doctor,
    DoctorDuration duration,
  ) {
    return _run(context, (String token) async {
      await api.setDoctorDuration(
        token,
        doctorId: doctor.id,
        duration: duration,
      );
    });
  }

  Future<bool> markQueryRead(BuildContext context, AdminQuery query) {
    return _run(context, (String token) async {
      await api.markQueryRead(token, queryId: query.id);
    });
  }

  Future<bool> deleteQuery(BuildContext context, AdminQuery query) {
    return _run(context, (String token) async {
      await api.deleteQuery(token, queryId: query.id);
    });
  }

  /// Loads one doctor's full patient records from the server. Returns
  /// null after showing the error, so the caller simply stays put.
  Future<DoctorRecordsResult?> loadRecords(
    BuildContext context,
    AdminDoctor doctor,
  ) async {
    try {
      final String? token = await tokenProvider();
      if (token == null) {
        throw ApiException(AppI18n.t('sessionEnded'));
      }
      return await api.doctorRecords(token, doctorId: doctor.id);
    } on ApiException catch (e) {
      if (context.mounted) {
        showPendingMessage(context, e.message);
      }
      return null;
    }
  }

  Future<void> contact(
    BuildContext context,
    AdminQuery query,
    QueryContactChannel channel,
  ) async {
    // Opens WhatsApp / the dialer directly, like web. The number is
    // never shown as text.
    String digits = query.phone.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.startsWith('0')) digits = '92${digits.substring(1)}';
    final Uri uri = channel == QueryContactChannel.whatsapp
        ? Uri.parse('https://wa.me/$digits')
        : Uri.parse('tel:+$digits');
    final bool opened =
        await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!opened && context.mounted) {
      showPendingMessage(context, AppI18n.t('couldNotOpen'));
    }
  }

  Future<bool> _run(
    BuildContext context,
    Future<void> Function(String token) action,
  ) async {
    try {
      final String? token = await tokenProvider();
      if (token == null) {
        throw ApiException(AppI18n.t('sessionEnded'));
      }
      await action(token);
      await onChanged();
      return true;
    } on ApiException catch (e) {
      if (context.mounted) {
        showPendingMessage(context, e.message);
      }
      return false;
    } on UnimplementedError {
      if (context.mounted) {
        showPendingMessage(
          context,
          AppI18n.t('notConnectedYet'),
        );
      }
      return false;
    }
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({required this.count, required this.label});

  final int count;
  final String label;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 14),
        child: Column(
          children: <Widget>[
            CountUpText(
              value: count,
              style: theme.textTheme.headlineSmall,
            ),
            const SizedBox(height: 2),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall,
            ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------- Doctors

class _DoctorsTab extends StatefulWidget {
  const _DoctorsTab({required this.data, required this.actions});

  final AdminPortalData data;
  final _AdminActions actions;

  @override
  State<_DoctorsTab> createState() => _DoctorsTabState();
}

class _DoctorsTabState extends State<_DoctorsTab> {
  final TextEditingController _searchController = TextEditingController();
  DoctorStatus? _filter;

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  List<AdminDoctor> get _visibleDoctors {
    final String query = _searchController.text.trim().toLowerCase();
    return widget.data.doctors.where((AdminDoctor doctor) {
      if (_filter != null && doctor.status != _filter) {
        return false;
      }
      if (query.isEmpty) {
        return true;
      }
      return doctor.name.toLowerCase().contains(query) ||
          doctor.phone.toLowerCase().contains(query) ||
          doctor.email.toLowerCase().contains(query);
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final List<AdminDoctor> doctors = _visibleDoctors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: _SearchField(
            controller: _searchController,
            hintText: context.tr('searchDoctors'),
            onChanged: () => setState(() {}),
          ),
        ),
        const SizedBox(height: 10),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Row(
            children: <Widget>[
              ChoiceChip(
                label: Text(context.tr('all')),
                selected: _filter == null,
                onSelected: (bool _) => setState(() => _filter = null),
              ),
              for (final DoctorStatus status in DoctorStatus.values) ...<Widget>[
                const SizedBox(width: 8),
                ChoiceChip(
                  label: Text(status.label),
                  selected: _filter == status,
                  onSelected: (bool _) => setState(() => _filter = status),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        Expanded(
          child: doctors.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  children: <Widget>[
                    if (widget.data.doctors.isEmpty)
                      EmptyState(
                        icon: Icons.medical_services_outlined,
                        title: AppI18n.t('noDoctorsYet'),
                        message: context.tr('newDoctorsWait'),
                      )
                    else
                      EmptyState(
                        icon: Icons.search_off_outlined,
                        title: AppI18n.t('noDoctorsMatch'),
                        message: AppI18n.t('tryDifferentSearchFilter'),
                      ),
                  ],
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  itemCount: doctors.length,
                  separatorBuilder: (BuildContext context, int index) =>
                      const SizedBox(height: 10),
                  itemBuilder: (BuildContext context, int index) {
                    final AdminDoctor doctor = doctors[index];
                    return _DoctorCard(
                      doctor: doctor,
                      onTap: () {
                        Navigator.of(context).push(
                          MaterialPageRoute<void>(
                            builder: (BuildContext context) =>
                                _DoctorDetailScreen(
                              doctor: doctor,
                              actions: widget.actions,
                            ),
                          ),
                        );
                      },
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _DoctorCard extends StatelessWidget {
  const _DoctorCard({required this.doctor, required this.onTap});

  final AdminDoctor doctor;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String durationText = doctor.duration == DoctorDuration.lifetime
        ? context.tr('lifetime')
        : context.tr('durationUntil', {'label': doctor.duration.label, 'date': _formatDate(doctor.durationEndsAt)});
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      doctor.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium,
                    ),
                    if (doctor.phone.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        doctor.phone,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                    if (doctor.email.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        doctor.email,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                    const SizedBox(height: 6),
                    Text(
                      context.tr('patientsCountDuration', {'count': doctor.patientCount, 'duration': durationText}),
                      style: theme.textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              _StatusBadge(status: doctor.status),
            ],
          ),
        ),
      ),
    );
  }
}

class _StatusBadge extends StatelessWidget {
  const _StatusBadge({required this.status});

  final DoctorStatus status;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool dark = theme.brightness == Brightness.dark;
    final Color color;
    switch (status) {
      case DoctorStatus.pending:
        color = dark ? const Color(0xFFFBBF24) : const Color(0xFFB45309);
      case DoctorStatus.active:
        color = theme.colorScheme.primary;
      case DoctorStatus.blocked:
        color = theme.colorScheme.error;
      case DoctorStatus.rejected:
        color = theme.colorScheme.onSurfaceVariant;
    }
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status.label,
        style: TextStyle(
          color: color,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _DoctorDetailScreen extends StatefulWidget {
  const _DoctorDetailScreen({required this.doctor, required this.actions});

  final AdminDoctor doctor;
  final _AdminActions actions;

  @override
  State<_DoctorDetailScreen> createState() => _DoctorDetailScreenState();
}

class _DoctorDetailScreenState extends State<_DoctorDetailScreen> {
  late DoctorDuration _selectedDuration;
  bool _loadingRecords = false;

  @override
  void initState() {
    super.initState();
    _selectedDuration = widget.doctor.duration;
  }

  Future<void> _confirmAndRun(
    DoctorStatusAction action,
    String message,
  ) async {
    final bool confirmed = await _confirm(
      context,
      title: AppI18n.t('actionDoctorQ', {'action': action.label}),
      message: message,
      actionLabel: action.label,
    );
    if (!confirmed || !mounted) {
      return;
    }
    final bool done =
        await widget.actions.setStatus(context, widget.doctor, action);
    if (done && mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _approve() async {
    final bool done = await widget.actions
        .approve(context, widget.doctor, _selectedDuration);
    if (done && mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _changeDuration() async {
    final bool done = await widget.actions
        .setDuration(context, widget.doctor, _selectedDuration);
    if (done && mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _viewRecords() async {
    setState(() => _loadingRecords = true);
    final DoctorRecordsResult? result =
        await widget.actions.loadRecords(context, widget.doctor);
    if (!mounted) {
      return;
    }
    setState(() => _loadingRecords = false);
    if (result == null) {
      return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (BuildContext context) => _DoctorRecordsScreen(
          doctor: result.doctor,
          records: result.records,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AdminDoctor doctor = widget.doctor;
    final bool canApprove = doctor.status == DoctorStatus.pending ||
        doctor.status == DoctorStatus.rejected;
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('doctor'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          children: <Widget>[
            Text(
              doctor.name,
              textAlign: TextAlign.center,
              style: theme.textTheme.headlineSmall,
            ),
            const SizedBox(height: 8),
            Center(child: _StatusBadge(status: doctor.status)),
            const SizedBox(height: 18),
            Card(
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                child: Column(
                  children: <Widget>[
                    _InfoRow(label: context.tr('phone'), value: doctor.phone),
                    _InfoRow(label: context.tr('email'), value: doctor.email),
                    _InfoRow(
                      label: context.tr('duration'),
                      value: doctor.duration == DoctorDuration.lifetime
                          ? context.tr('lifetime')
                          : context.tr('durationUntil', {'label': doctor.duration.label, 'date': _formatDate(doctor.durationEndsAt)}),
                    ),
                    _InfoRow(
                      label: context.tr('patients'),
                      value: '${doctor.patientCount}',
                    ),
                    _InfoRow(
                      label: context.tr('joined'),
                      value: _formatDate(doctor.createdAt),
                    ),
                    if (doctor.qualification != null)
                      _InfoRow(
                        label: context.tr('qualification'),
                        value: doctor.qualification!,
                      ),
                    if (doctor.clinic != null)
                      _InfoRow(label: context.tr('clinic'), value: doctor.clinic!),
                    if (doctor.timings != null)
                      _InfoRow(label: context.tr('timings'), value: doctor.timings!),
                    if (doctor.bio != null)
                      _InfoRow(label: context.tr('bio'), value: doctor.bio!),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 20),
            if (canApprove || doctor.status == DoctorStatus.active) ...<Widget>[
              FieldLabel(context.tr('accessDuration')),
              const SizedBox(height: 8),
              _DurationPicker(
                selected: _selectedDuration,
                onChanged: (DoctorDuration duration) =>
                    setState(() => _selectedDuration = duration),
              ),
              const SizedBox(height: 14),
            ],
            if (canApprove) ...<Widget>[
              FilledButton(
                onPressed: _approve,
                child: Text(context.tr('approve')),
              ),
              const SizedBox(height: 10),
            ],
            if (doctor.status == DoctorStatus.active) ...<Widget>[
              FilledButton(
                onPressed: _selectedDuration == doctor.duration
                    ? null
                    : _changeDuration,
                child: Text(context.tr('changeDuration')),
              ),
              const SizedBox(height: 10),
            ],
            if (doctor.status == DoctorStatus.blocked) ...<Widget>[
              FilledButton(
                onPressed: () => _confirmAndRun(
                  DoctorStatusAction.unblock,
                  context.tr('willBeAbleSignIn', {'name': doctor.name}),
                ),
                child: Text(context.tr('unblock')),
              ),
              const SizedBox(height: 10),
            ],
            if (doctor.status == DoctorStatus.pending ||
                doctor.status == DoctorStatus.active) ...<Widget>[
              OutlinedButton(
                onPressed: () => _confirmAndRun(
                  DoctorStatusAction.block,
                  context.tr('willNotBeAbleSignIn', {'name': doctor.name}),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: theme.colorScheme.error,
                ),
                child: Text(context.tr('block')),
              ),
              const SizedBox(height: 10),
            ],
            if (doctor.status == DoctorStatus.pending ||
                doctor.status == DoctorStatus.blocked) ...<Widget>[
              OutlinedButton(
                onPressed: () => _confirmAndRun(
                  DoctorStatusAction.reject,
                  context.tr('willNotBeApproved', {'name': doctor.name}),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: theme.colorScheme.error,
                ),
                child: Text(context.tr('reject')),
              ),
              const SizedBox(height: 10),
            ],
            OutlinedButton.icon(
              onPressed: _loadingRecords ? null : _viewRecords,
              icon: _loadingRecords
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.folder_outlined),
              label: Text(context.tr('viewPatientRecords')),
            ),
            if (doctor.recentActivity.isNotEmpty) ...<Widget>[
              const SizedBox(height: 22),
              Text(context.tr('recentActivity'), style: theme.textTheme.titleMedium),
              const SizedBox(height: 10),
              for (final LoginActivityEntry entry
                  in doctor.recentActivity) ...<Widget>[
                _ActivityCard(entry: entry),
                const SizedBox(height: 10),
              ],
            ],
          ],
        ),
      ),
    );
  }
}

class _DurationPicker extends StatelessWidget {
  const _DurationPicker({required this.selected, required this.onChanged});

  final DoctorDuration selected;
  final ValueChanged<DoctorDuration> onChanged;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: <Widget>[
        for (final DoctorDuration duration in DoctorDuration.values)
          ChoiceChip(
            label: Text(duration.label),
            selected: selected == duration,
            onSelected: (bool _) => onChanged(duration),
          ),
      ],
    );
  }
}

// ------------------------------------------------------- Doctor's records

class _DoctorRecordsScreen extends StatelessWidget {
  const _DoctorRecordsScreen({required this.doctor, required this.records});

  final AdminDoctor doctor;
  final List<DoctorPatientRecord> records;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('patientRecords'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          children: <Widget>[
            Text(
              doctor.name,
              textAlign: TextAlign.center,
              style: theme.textTheme.headlineSmall,
            ),
            const SizedBox(height: 6),
            Text(
              '${records.length} '
              '${records.length == 1 ? 'patient' : 'patients'}',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
            const SizedBox(height: 18),
            if (records.isEmpty)
              EmptyState(
                icon: Icons.people_outline,
                title: AppI18n.t('noPatientsYet'),
                message: AppI18n.t('noPatientsDoctor'),
              )
            else
              for (final DoctorPatientRecord record in records) ...<Widget>[
                _PatientRecordCard(record: record),
                const SizedBox(height: 12),
              ],
          ],
        ),
      ),
    );
  }
}

class _PatientRecordCard extends StatelessWidget {
  const _PatientRecordCard({required this.record});

  final DoctorPatientRecord record;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AdminPatient patient = record.patient;
    final List<String> subtitleParts = <String>[
      if (patient.condition != null) patient.condition!,
      if (patient.phone.isNotEmpty) patient.phone,
    ];
    return Card(
      child: ExpansionTile(
        shape: const Border(),
        collapsedShape: const Border(),
        title: Text(patient.name, style: theme.textTheme.titleMedium),
        subtitle: subtitleParts.isEmpty
            ? null
            : Text(
                subtitleParts.join(' · '),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall,
              ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
        expandedCrossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (patient.age != null || patient.gender != null)
            _InfoRow(
              label: context.tr('ageGender'),
              value: <String>[
                if (patient.age != null) '${patient.age}',
                if (patient.gender != null) patient.gender!,
              ].join(' · '),
            ),
          if (patient.condition != null)
            _InfoRow(label: context.tr('patient.condition'), value: patient.condition!),
          if (patient.diagnosis != null)
            _InfoRow(label: context.tr('patient.diagnosis'), value: patient.diagnosis!),
          const SizedBox(height: 8),
          _RecordSectionBlock(
            number: '1',
            title: AppI18n.t('documentation'),
            text: record.documentation,
            mediaNames: record.documentationMedia,
          ),
          _RecordSectionBlock(
            number: '2',
            title: AppI18n.t('history'),
            text: record.history,
            mediaNames: record.historyMedia,
          ),
          _RecordSectionBlock(
            number: '3',
            title: AppI18n.t('assessmentPlan'),
            text: record.assessmentPlan,
            mediaNames: record.assessmentMedia,
          ),
          Text(
            '4. ' + context.tr('treatmentPlanWeeks'),
            style: theme.textTheme.titleMedium,
          ),
          const SizedBox(height: 8),
          if (record.weeks.isEmpty)
            Text(
              context.tr('noTreatmentWeeks'),
              style: theme.textTheme.bodySmall,
            )
          else
            for (final TreatmentWeek week in record.weeks) ...<Widget>[
              _WeekCard(week: week),
              const SizedBox(height: 10),
            ],
        ],
      ),
    );
  }
}

class _RecordSectionBlock extends StatelessWidget {
  const _RecordSectionBlock({
    required this.number,
    required this.title,
    required this.text,
    required this.mediaNames,
  });

  final String number;
  final String title;
  final String text;
  final List<String> mediaNames;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text('$number. $title', style: theme.textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            text.trim().isEmpty ? context.tr('notRecordedYet') : text,
            style: theme.textTheme.bodyMedium,
          ),
          for (final String name in mediaNames) ...<Widget>[
            const SizedBox(height: 4),
            _MediaNameRow(name: name),
          ],
        ],
      ),
    );
  }
}

class _WeekCard extends StatelessWidget {
  const _WeekCard({required this.week});

  final TreatmentWeek week;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<Widget> lines = <Widget>[
      if (week.startDate.isNotEmpty)
        _InfoRow(label: context.tr('start'), value: week.startDate),
      if (week.exercises.trim().isNotEmpty)
        _InfoRow(label: context.tr('patient.exercises'), value: week.exercises),
      if (week.outcomes.trim().isNotEmpty)
        _InfoRow(label: context.tr('patient.outcomes'), value: week.outcomes),
      if (week.goals.trim().isNotEmpty)
        _InfoRow(label: context.tr('patient.goals'), value: week.goals),
    ];
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: theme.colorScheme.primaryContainer.withValues(alpha: 0.45),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            week.status.isEmpty
                ? context.tr('weekTitle', {'n': week.weekNumber})
                : context.tr('weekStatus', {'n': week.weekNumber, 'status': week.status}),
            style: theme.textTheme.titleMedium,
          ),
          if (lines.isEmpty) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              context.tr('noDetailsRecorded'),
              style: theme.textTheme.bodySmall,
            ),
          ] else
            ...lines,
          for (final String name in week.mediaNames) ...<Widget>[
            const SizedBox(height: 4),
            _MediaNameRow(name: name),
          ],
        ],
      ),
    );
  }
}

class _MediaNameRow extends StatelessWidget {
  const _MediaNameRow({required this.name});

  final String name;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      children: <Widget>[
        Icon(Icons.attach_file, size: 16, color: theme.colorScheme.primary),
        const SizedBox(width: 6),
        Expanded(
          child: Text(
            name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: theme.textTheme.bodySmall,
          ),
        ),
      ],
    );
  }
}

// --------------------------------------------------------------- Patients

class _PatientsTab extends StatefulWidget {
  const _PatientsTab({required this.patients});

  final List<AdminPatient> patients;

  @override
  State<_PatientsTab> createState() => _PatientsTabState();
}

class _PatientsTabState extends State<_PatientsTab> {
  final TextEditingController _searchController = TextEditingController();

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String query = _searchController.text.trim().toLowerCase();
    final List<AdminPatient> patients =
        widget.patients.where((AdminPatient patient) {
      if (query.isEmpty) {
        return true;
      }
      return patient.name.toLowerCase().contains(query) ||
          patient.doctorName.toLowerCase().contains(query) ||
          patient.phone.toLowerCase().contains(query);
    }).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _SearchField(
                controller: _searchController,
                hintText: context.tr('searchPatientsLabel'),
                onChanged: () => setState(() {}),
              ),
              const SizedBox(height: 8),
              Text(
                context.tr('readOnlyDoctorProfile'),
                style: theme.textTheme.bodySmall,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Expanded(
          child: patients.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  children: <Widget>[
                    if (widget.patients.isEmpty)
                      EmptyState(
                        icon: Icons.people_outline,
                        title: AppI18n.t('noPatientsYet'),
                        message: context.tr('patientsRegisteredAppear'),
                      )
                    else
                      EmptyState(
                        icon: Icons.search_off_outlined,
                        title: AppI18n.t('noPatientsMatchTitle'),
                        message: AppI18n.t('tryDifferentSearchOnly'),
                      ),
                  ],
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  itemCount: patients.length,
                  separatorBuilder: (BuildContext context, int index) =>
                      const SizedBox(height: 10),
                  itemBuilder: (BuildContext context, int index) {
                    final AdminPatient patient = patients[index];
                    // Read-only by design (web rule): no tap target, a
                    // record never opens from the Patients tab.
                    return Card(
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              patient.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.titleMedium,
                            ),
                            const SizedBox(height: 2),
                            Text(
                              patient.doctorName.isEmpty
                                  ? context.tr('doctorColon', {'name': '—'})
                                  : context.tr('doctorColon', {'name': patient.doctorName}),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodySmall,
                            ),
                            if (patient.phone.isNotEmpty) ...<Widget>[
                              const SizedBox(height: 2),
                              Text(
                                patient.phone,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodySmall,
                              ),
                            ],
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

// ---------------------------------------------------------------- Queries

class _QueriesTab extends StatelessWidget {
  const _QueriesTab({required this.queries, required this.actions});

  final List<AdminQuery> queries;
  final _AdminActions actions;

  @override
  Widget build(BuildContext context) {
    if (queries.isEmpty) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(20, 14, 20, 16),
        children: <Widget>[
          EmptyState(
            icon: Icons.mail_outline,
            title: AppI18n.t('noQueriesYet'),
            message: context.tr('queriesFormArrive'),
          ),
        ],
      );
    }
    return ListView.separated(
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 16),
      itemCount: queries.length,
      separatorBuilder: (BuildContext context, int index) =>
          const SizedBox(height: 10),
      itemBuilder: (BuildContext context, int index) {
        final AdminQuery query = queries[index];
        return _QueryCard(
          query: query,
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (BuildContext context) =>
                    _QueryDetailScreen(query: query, actions: actions),
              ),
            );
          },
        );
      },
    );
  }
}

class _QueryCard extends StatelessWidget {
  const _QueryCard({required this.query, required this.onTap});

  final AdminQuery query;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<String> metaParts = <String>[
      if (query.reason.isNotEmpty) query.reason,
      if (query.source.isNotEmpty) query.source,
      if (query.createdAt != null) _formatDate(query.createdAt),
    ];
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      query.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleMedium,
                    ),
                  ),
                  if (query.isNew) ...<Widget>[
                    const SizedBox(width: 8),
                    const _NewBadge(),
                  ],
                ],
              ),
              if (query.subject.isNotEmpty) ...<Widget>[
                const SizedBox(height: 2),
                Text(
                  query.subject,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodyMedium,
                ),
              ],
              if (metaParts.isNotEmpty) ...<Widget>[
                const SizedBox(height: 2),
                Text(
                  metaParts.join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall,
                ),
              ],
              if (query.message.isNotEmpty) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  query.message,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.bodySmall,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _NewBadge extends StatelessWidget {
  const _NewBadge();

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: scheme.primary,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        context.tr('newBadge'),
        style: TextStyle(
          color: scheme.onPrimary,
          fontSize: 12,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _QueryDetailScreen extends StatelessWidget {
  const _QueryDetailScreen({required this.query, required this.actions});

  final AdminQuery query;
  final _AdminActions actions;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('querySingular'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          children: <Widget>[
            Text(
              query.subject.isEmpty ? context.tr('querySingular') : query.subject,
              textAlign: TextAlign.center,
              style: theme.textTheme.headlineSmall,
            ),
            if (query.isNew) ...<Widget>[
              const SizedBox(height: 8),
              const Center(child: _NewBadge()),
            ],
            const SizedBox(height: 18),
            Card(
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                child: Column(
                  children: <Widget>[
                    _InfoRow(label: context.tr('name'), value: query.name),
                    _InfoRow(label: context.tr('reason'), value: query.reason),
                    _InfoRow(label: context.tr('source'), value: query.source),
                    _InfoRow(
                      label: context.tr('received'),
                      value: _formatDateTime(query.createdAt),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            FieldLabel(context.tr('message')),
            const SizedBox(height: 8),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    query.message.isEmpty ? context.tr('noMessage') : query.message,
                    style: theme.textTheme.bodyMedium,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 20),
            Row(
              children: <Widget>[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => actions.contact(
                      context,
                      query,
                      QueryContactChannel.whatsapp,
                    ),
                    icon: const Icon(Icons.chat_bubble_outline),
                    label: Text(context.tr('whatsapp')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => actions.contact(
                      context,
                      query,
                      QueryContactChannel.call,
                    ),
                    icon: const Icon(Icons.call_outlined),
                    label: Text(context.tr('call')),
                  ),
                ),
              ],
            ),
            if (query.isNew) ...<Widget>[
              const SizedBox(height: 10),
              FilledButton(
                onPressed: () async {
                  final bool done =
                      await actions.markQueryRead(context, query);
                  if (done && context.mounted) {
                    Navigator.of(context).pop();
                  }
                },
                child: Text(context.tr('markRead')),
              ),
            ],
            const SizedBox(height: 10),
            OutlinedButton(
              onPressed: () async {
                final bool confirmed = await _confirm(
                  context,
                  title: AppI18n.t('deleteQueryQ'),
                  message: AppI18n.t('deleteQueryMsg', {'name': query.name}),
                  actionLabel: AppI18n.t('delete'),
                );
                if (!confirmed || !context.mounted) {
                  return;
                }
                final bool done = await actions.deleteQuery(context, query);
                if (done && context.mounted) {
                  Navigator.of(context).pop();
                }
              },
              style: OutlinedButton.styleFrom(
                foregroundColor: theme.colorScheme.error,
              ),
              child: Text(context.tr('delete')),
            ),
          ],
        ),
      ),
    );
  }
}

// ----------------------------------------------------------- Login activity

class _LoginActivityTab extends StatefulWidget {
  const _LoginActivityTab({required this.entries});

  final List<LoginActivityEntry> entries;

  @override
  State<_LoginActivityTab> createState() => _LoginActivityTabState();
}

class _LoginActivityTabState extends State<_LoginActivityTab> {
  final TextEditingController _searchController = TextEditingController();
  String _filter = '';

  /// Same filter values/labels as the web Login Activity screen.
  List<({String value, String label})> _filters(BuildContext context) =>
      <({String value, String label})>[
    (value: '', label: context.tr('allActivity')),
    (value: 'login_success', label: context.tr('successfulLogins')),
    (value: 'login_wrong_pin', label: context.tr('wrongPinLabel')),
    (value: 'login_wrong_code', label: context.tr('wrongCodeLabel')),
    (value: 'login_code_issued', label: context.tr('codeIssued')),
    (value: 'login_blocked', label: context.tr('blockedLogins')),
    (value: 'signup_code_requested', label: context.tr('signupCodeRequested')),
    (value: 'signup_completed', label: context.tr('signupsCompleted')),
    (value: 'admin_approve', label: context.tr('approvals')),
    (value: 'admin_reject', label: context.tr('rejections')),
    (value: 'admin_block', label: context.tr('blocks')),
    (value: 'admin_unblock', label: context.tr('unblocks')),
    (value: 'admin_set_duration', label: context.tr('durationChanges')),
    (value: 'backup_created', label: context.tr('backupsCreated')),
    (value: 'backup_restored', label: context.tr('backupsRestored')),
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final String query = _searchController.text.trim().toLowerCase();
    final List<LoginActivityEntry> entries =
        widget.entries.where((LoginActivityEntry entry) {
      if (_filter.isNotEmpty && entry.event != _filter) {
        return false;
      }
      if (query.isEmpty) {
        return true;
      }
      return entry.userName.toLowerCase().contains(query) ||
          entry.event.toLowerCase().contains(query) ||
          entry.eventLabel.toLowerCase().contains(query) ||
          entry.detail.toLowerCase().contains(query);
    }).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _SearchField(
                controller: _searchController,
                hintText: context.tr('searchActivity'),
                onChanged: () => setState(() {}),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 16),
                decoration: BoxDecoration(
                  color: scheme.surface,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: scheme.outline),
                ),
                child: DropdownButtonHideUnderline(
                  child: DropdownButton<String>(
                    value: _filter,
                    isExpanded: true,
                    items: _filters(context)
                        .map(
                          (({String value, String label}) filter) =>
                              DropdownMenuItem<String>(
                            value: filter.value,
                            child: Text(filter.label),
                          ),
                        )
                        .toList(),
                    onChanged: (String? value) {
                      if (value != null) {
                        setState(() => _filter = value);
                      }
                    },
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Expanded(
          child: entries.isEmpty
              ? ListView(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  children: <Widget>[
                    if (widget.entries.isEmpty)
                      EmptyState(
                        icon: Icons.login_outlined,
                        title: AppI18n.t('noLoginActivityYet'),
                        message: context.tr('recentSigninsListed'),
                      )
                    else
                      EmptyState(
                        icon: Icons.search_off_outlined,
                        title: AppI18n.t('noActivityMatches'),
                        message: AppI18n.t('tryDifferentSearchFilter'),
                      ),
                  ],
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
                  itemCount: entries.length,
                  separatorBuilder: (BuildContext context, int index) =>
                      const SizedBox(height: 10),
                  itemBuilder: (BuildContext context, int index) =>
                      _ActivityCard(entry: entries[index]),
                ),
        ),
      ],
    );
  }
}

class _ActivityCard extends StatelessWidget {
  const _ActivityCard({required this.entry});

  final LoginActivityEntry entry;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Expanded(
                  child: Text(
                    entry.userName.isEmpty ? context.tr('unknown') : entry.userName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.titleMedium,
                  ),
                ),
                if (entry.createdAt != null) ...<Widget>[
                  const SizedBox(width: 10),
                  Text(
                    _formatDateTime(entry.createdAt),
                    style: theme.textTheme.bodySmall,
                  ),
                ],
              ],
            ),
            const SizedBox(height: 2),
            Text(entry.eventLabel, style: theme.textTheme.bodyMedium),
            if (entry.detail.isNotEmpty) ...<Widget>[
              const SizedBox(height: 2),
              Text(entry.detail, style: theme.textTheme.bodySmall),
            ],
          ],
        ),
      ),
    );
  }
}

// ----------------------------------------------------------------- Shared

class _SearchField extends StatelessWidget {
  const _SearchField({
    required this.controller,
    required this.hintText,
    required this.onChanged,
  });

  final TextEditingController controller;
  final String hintText;
  final VoidCallback onChanged;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: controller,
      onChanged: (String _) => onChanged(),
      decoration: InputDecoration(
        hintText: hintText,
        prefixIcon: const Icon(Icons.search),
        suffixIcon: controller.text.isEmpty
            ? null
            : IconButton(
                icon: const Icon(Icons.clear),
                tooltip: context.tr('clearSearch'),
                onPressed: () {
                  controller.clear();
                  onChanged();
                },
              ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 118,
            child: Text(label, style: theme.textTheme.bodySmall),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              value.trim().isEmpty ? '—' : value,
              style: theme.textTheme.bodyMedium,
            ),
          ),
        ],
      ),
    );
  }
}

Future<bool> _confirm(
  BuildContext context, {
  required String title,
  required String message,
  required String actionLabel,
}) async {
  final bool? result = await showDialog<bool>(
    context: context,
    builder: (BuildContext dialogContext) {
      return AlertDialog(
        title: Text(title, textAlign: TextAlign.center),
        content: Text(message, textAlign: TextAlign.center),
        actionsAlignment: MainAxisAlignment.center,
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: Text(context.tr('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            style: FilledButton.styleFrom(
              minimumSize: const Size(120, 48),
            ),
            child: Text(actionLabel),
          ),
        ],
      );
    },
  );
  return result ?? false;
}

List<String> get _monthNames => <String>[
  AppI18n.t('monthJan'), AppI18n.t('monthFeb'), AppI18n.t('monthMar'), AppI18n.t('monthApr'),
  AppI18n.t('monthMay'), AppI18n.t('monthJun'), AppI18n.t('monthJul'), AppI18n.t('monthAug'),
  AppI18n.t('monthSep'), AppI18n.t('monthOct'), AppI18n.t('monthNov'), AppI18n.t('monthDec'),
];

String _formatDate(DateTime? date) {
  if (date == null) {
    return '—';
  }
  return '${date.day} ${_monthNames[date.month - 1]} ${date.year}';
}

String _formatDateTime(DateTime? date) {
  if (date == null) {
    return '—';
  }
  final int hour12 = date.hour % 12 == 0 ? 12 : date.hour % 12;
  final String minute = date.minute.toString().padLeft(2, '0');
  final String period = date.hour < 12 ? 'AM' : 'PM';
  return '${_formatDate(date)}, $hour12:$minute $period';
}
