import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../services/api_client.dart';
import '../widgets/common_widgets.dart';
import 'patient_form_screen.dart';
import 'patient_record_screen.dart';
import 'record_common.dart';

/// My Patients list, same as web patients screen: search by name,
/// phone or condition, patient cards (avatar, name, condition or
/// phone), "+ Add New Patient" tile at the end. Filter chips
/// (All / Male / Female / Other) narrow the same own-patients list.
/// A doctor only ever sees their own patients (server rule).
class PatientsScreen extends StatefulWidget {
  const PatientsScreen({super.key, required this.user, this.initialQuery = ''});

  final AppUser user;
  final String initialQuery;

  @override
  State<PatientsScreen> createState() => _PatientsScreenState();
}

class _PatientsScreenState extends State<PatientsScreen> {
  late final TextEditingController _search =
      TextEditingController(text: widget.initialQuery);
  List<JsonMap> _patients = <JsonMap>[];
  String _chip = 'All';
  bool _loading = true;
  String? _error;

  static const List<String> _chips = <String>['All', 'Male', 'Female', 'Other'];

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
      final List<JsonMap> rows = await ApiClient().listPatients(token);
      if (!mounted) return;
      setState(() {
        _patients = rows;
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

  List<JsonMap> get _visible {
    final String query = _search.text.trim().toLowerCase();
    return _patients.where((JsonMap patient) {
      if (_chip != 'All' && jStr(patient, 'gender') != _chip) return false;
      if (query.isEmpty) return true;
      return jStr(patient, 'name').toLowerCase().contains(query) ||
          jStr(patient, 'phone').toLowerCase().contains(query) ||
          jStr(patient, 'condition').toLowerCase().contains(query);
    }).toList();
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

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final List<JsonMap> visible = _visible;
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('myPatients'))),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
            children: <Widget>[
              TextField(
                controller: _search,
                onChanged: (String value) => setState(() {}),
                decoration: InputDecoration(
                  hintText: context.tr('searchPatientsHint'),
                  prefixIcon: const Icon(Icons.search),
                ),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                children: <Widget>[
                  for (final String chip in _chips)
                    ChoiceChip(
                      label: Text(context.tr(chip.toLowerCase())),
                      selected: _chip == chip,
                      onSelected: (bool selected) {
                        if (selected) setState(() => _chip = chip);
                      },
                    ),
                ],
              ),
              const SizedBox(height: 16),
              if (_loading)
                const RecordSkeletonList(count: 3)
              else if (_error != null)
                ErrorCard(message: _error!, onRetry: _load)
              else if (visible.isEmpty)
                EmptyState(
                  icon: Icons.people_outline,
                  title: _patients.isEmpty
                      ? context.tr('noPatientsYet')
                      : context.tr('noPatientsMatch'),
                  message: _patients.isEmpty
                      ? context.tr('addFirstPatientBelow')
                      : context.tr('tryDifferentSearch'),
                )
              else
                for (final JsonMap patient in visible) ...<Widget>[
                  Card(
                    child: InkWell(
                      onTap: () => _openPatient(patient),
                      borderRadius: BorderRadius.circular(14),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Row(
                          children: <Widget>[
                            PatientAvatar(
                              photoUrl: jStr(patient, 'photo_url'),
                              name: jStr(patient, 'name'),
                              size: 56,
                            ),
                            const SizedBox(width: 14),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(
                                    jStr(patient, 'name'),
                                    style: theme.textTheme.titleMedium,
                                  ),
                                  if (jStr(patient, 'condition').isNotEmpty ||
                                      jStr(patient, 'phone').isNotEmpty)
                                    Text(
                                      jStr(patient, 'condition').isNotEmpty
                                          ? jStr(patient, 'condition')
                                          : jStr(patient, 'phone'),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: theme.textTheme.bodySmall,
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
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
              const SizedBox(height: 4),
              FilledButton(
                onPressed: _addPatient,
                child: Text('+ ' + context.tr('addNewPatient')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
