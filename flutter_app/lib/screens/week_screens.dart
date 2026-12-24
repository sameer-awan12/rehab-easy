import 'package:flutter/material.dart';

import '../i18n.dart';

import '../services/api_client.dart';
import '../widgets/common_widgets.dart';
import 'record_common.dart';

/// Treatment week detail + form, same as web weekDetail / weekForm:
/// Week N with status pill, Starts date (or Not added yet),
/// Exercises / Outcomes / Goals, Edit Week, Delete Week,
/// Photos & Videos. The form has Week Number, Start Date,
/// Exercises, Outcomes, Goals and Add Week / Save Changes.
class WeekDetailScreen extends StatefulWidget {
  const WeekDetailScreen({
    super.key,
    required this.patientId,
    required this.weekId,
  });

  final int patientId;
  final int weekId;

  @override
  State<WeekDetailScreen> createState() => _WeekDetailScreenState();
}

class _WeekDetailScreenState extends State<WeekDetailScreen> {
  JsonMap? _week;
  String _patientName = '';
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final String token = await tokenOrThrow();
      final JsonMap record = await ApiClient()
          .getPatientRecord(token, patientId: widget.patientId);
      final JsonMap patient =
          (record['patient'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
      final List<JsonMap> weeks = jList(record['weeks']);
      JsonMap? week;
      for (final JsonMap candidate in weeks) {
        if (jInt(candidate, 'id') == widget.weekId) week = candidate;
      }
      if (!mounted) return;
      setState(() {
        _patientName = jStr(patient, 'name');
        _week = week;
        _loading = false;
        _error = week == null ? AppI18n.t('weekNotFound') : null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _edit() async {
    final bool? changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(
        builder: (BuildContext context) => WeekFormScreen(
          patientId: widget.patientId,
          week: _week,
        ),
      ),
    );
    if (changed == true && mounted) await _load();
  }

  Future<void> _delete() async {
    final int number = jInt(_week, 'week_number') ?? 0;
    final bool ok = await confirmDialog(
      context,
      title: AppI18n.t('deleteWeekQ'),
      message: AppI18n.t('deleteWeekMsg', {'n': number}),
      okLabel: AppI18n.t('delete'),
    );
    if (!ok || !mounted) return;
    try {
      final String token = await tokenOrThrow();
      await ApiClient().deleteWeek(token, weekId: widget.weekId);
      if (!mounted) return;
      showToast(context, AppI18n.t('weekDeleted'));
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    }
  }

  Future<void> _addMedia() async {
    final bool changed = await addMediaFlow(
      context,
      patientId: widget.patientId,
      targetKind: 'week',
      weekId: widget.weekId,
    );
    if (changed && mounted) await _load();
  }

  Future<void> _openMedia(JsonMap item) async {
    await showMediaViewer(
      context,
      item: item,
      onDelete: () => deleteMediaFlow(context, item: item, onDone: _load),
    );
  }

  Widget _field(String label, String value) {
    final ThemeData theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(label, style: theme.textTheme.labelLarge),
          const SizedBox(height: 4),
          Text(
            value.trim().isEmpty ? context.tr('patient.nothingWritten') : value,
            style: theme.textTheme.bodyLarge?.copyWith(height: 1.55),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final JsonMap? week = _week;
    return Scaffold(
      appBar: AppBar(
        title: Text(
          week == null ? context.tr('patient.week') : context.tr('weekTitle', {'n': jInt(week, 'week_number') ?? ''}),
        ),
      ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: RecordSkeletonList(count: 2),
              )
            : _error != null || week == null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorCard(
                      message: _error ?? AppI18n.t('weekNotFound'),
                      onRetry: _load,
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                      children: <Widget>[
                        if (_patientName.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 8),
                            child: Text(
                              _patientName,
                              style: theme.textTheme.bodySmall,
                            ),
                          ),
                        Row(
                          children: <Widget>[
                            StatusPill(status: jStr(week, 'status')),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                jStr(week, 'start_date').isEmpty
                                    ? context.tr('patient.notAddedYet')
                                    : context.tr('startsDate', {'date': fmtDateShort(jStr(week, 'start_date'))}),
                                style: theme.textTheme.bodySmall,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                _field(context.tr('patient.exercises'), jStr(week, 'exercises')),
                                _field(context.tr('patient.outcomes'), jStr(week, 'outcomes')),
                                _field(context.tr('patient.goals'), jStr(week, 'goals')),
                                Row(
                                  children: <Widget>[
                                    Expanded(
                                      child: FilledButton(
                                        onPressed: _edit,
                                        child: Text(context.tr('editWeek')),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: OutlinedButton(
                                        style: OutlinedButton.styleFrom(
                                          foregroundColor:
                                              theme.colorScheme.error,
                                          side: BorderSide(
                                            color: theme.colorScheme.error,
                                          ),
                                        ),
                                        onPressed: _delete,
                                        child: Text(context.tr('deleteWeek')),
                                      ),
                                    ),
                                  ],
                                ),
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
                                        context.tr('photosVideos'),
                                        style: theme.textTheme.titleMedium,
                                      ),
                                    ),
                                    OutlinedButton(
                                      style: OutlinedButton.styleFrom(
                                        minimumSize: const Size(0, 40),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 14,
                                        ),
                                      ),
                                      onPressed: _addMedia,
                                      child: Text(
                                        context.tr('addPhotosOrVideos'),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 12),
                                MediaGrid(
                                  items: jList(week['media']),
                                  onTap: _openMedia,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
      ),
    );
  }
}

/// Add Week N / Edit Week N form. [week] null adds the next week
/// ([nextWeekNumber] from the record); otherwise that week is edited.
/// The week number cannot be changed while editing because the server
/// `updateweek` action does not change it (web form silently ignores
/// it — the app does not pretend otherwise).
class WeekFormScreen extends StatefulWidget {
  const WeekFormScreen({
    super.key,
    required this.patientId,
    this.week,
    this.nextWeekNumber = 1,
  });

  final int patientId;
  final JsonMap? week;
  final int nextWeekNumber;

  @override
  State<WeekFormScreen> createState() => _WeekFormScreenState();
}

class _WeekFormScreenState extends State<WeekFormScreen> {
  late final TextEditingController _weekNumber;
  final TextEditingController _exercises = TextEditingController();
  final TextEditingController _outcomes = TextEditingController();
  final TextEditingController _goals = TextEditingController();
  DateTime? _startDate;
  bool _saving = false;
  String? _formError;
  String? _weekNumberError;

  bool get _editing => widget.week != null;
  int get _number =>
      _editing ? (jInt(widget.week, 'week_number') ?? 1) : widget.nextWeekNumber;

  @override
  void initState() {
    super.initState();
    _weekNumber = TextEditingController(text: '$_number');
    if (_editing) {
      _startDate = parseDateOnly(jStr(widget.week, 'start_date'));
      _exercises.text = jStr(widget.week, 'exercises');
      _outcomes.text = jStr(widget.week, 'outcomes');
      _goals.text = jStr(widget.week, 'goals');
    }
  }

  @override
  void dispose() {
    _weekNumber.dispose();
    _exercises.dispose();
    _outcomes.dispose();
    _goals.dispose();
    super.dispose();
  }

  Future<void> _pickStartDate() async {
    final DateTime now = DateTime.now();
    final DateTime? picked = await showDatePicker(
      context: context,
      initialDate: _startDate ?? now,
      firstDate: DateTime(now.year - 5),
      lastDate: DateTime(now.year + 5),
    );
    if (picked != null && mounted) {
      setState(() => _startDate = picked);
    }
  }

  Future<void> _save() async {
    final int? number = int.tryParse(_weekNumber.text.trim());
    setState(() {
      _formError = null;
      _weekNumberError = number == null || number < 1 || number > 52
          ? context.tr('weekNumberRange')
          : null;
    });
    if (_weekNumberError != null) return;
    setState(() => _saving = true);
    try {
      final String token = await tokenOrThrow();
      final ApiClient api = ApiClient();
      final String startDate = _startDate == null ? '' : isoDate(_startDate!);
      if (_editing) {
        await api.updateWeek(
          token,
          weekId: jInt(widget.week, 'id') ?? 0,
          startDate: startDate,
          exercises: _exercises.text,
          outcomes: _outcomes.text,
          goals: _goals.text,
        );
      } else {
        await api.addWeek(
          token,
          patientId: widget.patientId,
          weekNumber: number!,
          startDate: startDate,
          exercises: _exercises.text,
          outcomes: _outcomes.text,
          goals: _goals.text,
        );
      }
      if (!mounted) return;
      showToast(context, _editing ? AppI18n.t('weekUpdated') : AppI18n.t('weekAdded'));
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      final String message = e.message;
      setState(() {
        if (message.toLowerCase().contains('week') &&
            (message.toLowerCase().contains('exist') ||
                message.toLowerCase().contains('between'))) {
          _weekNumberError = message;
        } else {
          _formError = message;
        }
        _saving = false;
      });
    }
  }

  Widget _textArea(String label, TextEditingController controller) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        const SizedBox(height: 14),
        FieldLabel(label),
        const SizedBox(height: 6),
        TextField(
          controller: controller,
          minLines: 4,
          maxLines: null,
          decoration: InputDecoration(hintText: context.tr('writeHere')),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(_editing ? context.tr('editWeekN', {'n': _number}) : context.tr('addWeekN', {'n': _number})),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
          children: <Widget>[
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    if (_formError != null) ...<Widget>[
                      Text(
                        _formError!,
                        style: TextStyle(
                          color: theme.colorScheme.error,
                          fontSize: 13,
                        ),
                      ),
                      const SizedBox(height: 8),
                    ],
                    FieldLabel(context.tr('weekNumber')),
                    const SizedBox(height: 6),
                    TextField(
                      controller: _weekNumber,
                      enabled: !_editing,
                      keyboardType: TextInputType.number,
                    ),
                    if (_weekNumberError != null) ...<Widget>[
                      const SizedBox(height: 6),
                      Text(
                        _weekNumberError!,
                        style: TextStyle(
                          color: theme.colorScheme.error,
                          fontSize: 13,
                        ),
                      ),
                    ],
                    const SizedBox(height: 14),
                    FieldLabel(context.tr('startDate')),
                    const SizedBox(height: 6),
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _pickStartDate,
                            icon: const Icon(Icons.calendar_month_outlined),
                            label: Text(
                              _startDate == null
                                  ? context.tr('chooseStartDate')
                                  : fmtDateShort(isoDate(_startDate!)),
                            ),
                          ),
                        ),
                        if (_startDate != null) ...<Widget>[
                          const SizedBox(width: 8),
                          TextButton(
                            onPressed: () =>
                                setState(() => _startDate = null),
                            child: Text(context.tr('clear')),
                          ),
                        ],
                      ],
                    ),
                    _textArea(context.tr('patient.exercises'), _exercises),
                    _textArea(context.tr('patient.outcomes'), _outcomes),
                    _textArea(context.tr('patient.goals'), _goals),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _saving ? null : _save,
                      child: Text(
                        _saving
                            ? context.tr('common.saving')
                            : _editing
                                ? context.tr('saveChanges')
                                : context.tr('addWeek'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
