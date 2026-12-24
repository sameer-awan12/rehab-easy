import 'package:flutter/material.dart';

import '../i18n.dart';

import '../models/app_user.dart';
import '../services/api_client.dart';
import '../widgets/common_widgets.dart';
import 'patient_record_screen.dart';
import 'record_common.dart';

/// Add New Patient / Edit Patient, same fields, labels, placeholders
/// and validation as the web form (doctor.js addPatient):
/// photo picker, Name, Phone, Age, Gender, Condition, Diagnosis.
///
/// Editing loads the patient through `getpatientrecord`; a photo
/// picked while editing saves immediately (`setpatientphoto`, toast
/// "Photo updated."), a photo picked for a new patient is saved right
/// after `addpatient`. On success the patient's record opens, like web.
class PatientFormScreen extends StatefulWidget {
  const PatientFormScreen({super.key, required this.user, this.patientId});

  final AppUser user;

  /// Null adds a new patient; otherwise this patient is edited.
  final int? patientId;

  @override
  State<PatientFormScreen> createState() => _PatientFormScreenState();
}

class _PatientFormScreenState extends State<PatientFormScreen> {
  final TextEditingController _name = TextEditingController();
  final TextEditingController _phone = TextEditingController();
  final TextEditingController _age = TextEditingController();
  final TextEditingController _condition = TextEditingController();
  final TextEditingController _diagnosis = TextEditingController();

  String _gender = '';
  String _photoUrl = '';
  String? _pendingPhotoUrl;
  bool _loading = false;
  bool _saving = false;
  String? _loadError;
  String? _formError;
  String? _nameError;
  String? _phoneError;
  String? _ageError;
  String? _genderError;

  bool get _editing => widget.patientId != null;

  @override
  void initState() {
    super.initState();
    if (_editing) _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _age.dispose();
    _condition.dispose();
    _diagnosis.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final String token = await tokenOrThrow();
      final JsonMap record = await ApiClient()
          .getPatientRecord(token, patientId: widget.patientId!);
      final JsonMap patient =
          (record['patient'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
      if (!mounted) return;
      setState(() {
        _name.text = jStr(patient, 'name');
        _phone.text = jStr(patient, 'phone');
        final int? age = jInt(patient, 'age');
        _age.text = age == null ? '' : '$age';
        _gender = jStr(patient, 'gender');
        _condition.text = jStr(patient, 'condition');
        _diagnosis.text = jStr(patient, 'diagnosis');
        _photoUrl = jStr(patient, 'photo_url');
        _loading = false;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loadError = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _pickPhoto() async {
    try {
      final PickedPhoto? photo = await pickPhotoWithChooser(context);
      if (photo == null || !mounted) return;
      setState(() => _photoUrl = photo.dataUrl);
      if (_editing) {
        final String token = await tokenOrThrow();
        await ApiClient().setPatientPhoto(
          token,
          patientId: widget.patientId!,
          photoUrl: photo.dataUrl,
        );
        if (!mounted) return;
        showToast(context, AppI18n.t('photoUpdated'));
      } else {
        _pendingPhotoUrl = photo.dataUrl;
      }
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

  Future<void> _save() async {
    final String name = _name.text.trim();
    final String ageRaw = _age.text.trim();
    setState(() {
      _formError = null;
      _nameError = name.length < 2 ? AppI18n.t('patientNameRequired') : null;
      _phoneError = null;
      _genderError = _gender.isEmpty ? AppI18n.t('selectGenderError') : null;
      final int? age = int.tryParse(ageRaw);
      _ageError = ageRaw.isNotEmpty && (age == null || age < 0 || age > 120)
          ? AppI18n.t('validAgeError')
          : null;
    });
    if (_nameError != null || _genderError != null || _ageError != null) {
      return;
    }
    setState(() => _saving = true);
    try {
      final String token = await tokenOrThrow();
      final ApiClient api = ApiClient();
      final int? age = ageRaw.isEmpty ? null : int.parse(ageRaw);
      final int patientId;
      if (_editing) {
        patientId = widget.patientId!;
        await api.updatePatient(
          token,
          patientId: patientId,
          name: name,
          phone: _phone.text.trim(),
          age: age,
          gender: _gender,
          condition: _condition.text.trim(),
          diagnosis: _diagnosis.text.trim(),
        );
      } else {
        patientId = await api.addPatient(
          token,
          name: name,
          phone: _phone.text.trim(),
          age: age,
          gender: _gender,
          condition: _condition.text.trim(),
          diagnosis: _diagnosis.text.trim(),
        );
        if (_pendingPhotoUrl != null && patientId > 0) {
          try {
            await api.setPatientPhoto(
              token,
              patientId: patientId,
              photoUrl: _pendingPhotoUrl!,
            );
          } on ApiException {
            // Web ignores this failure; the app says so honestly
            // instead of pretending the photo saved.
            if (mounted) {
              showToast(
                context,
                AppI18n.t('patientAddedPhotoFailed'),
              );
            }
          }
        }
      }
      if (!mounted) return;
      showToast(context, _editing ? AppI18n.t('patientUpdated') : AppI18n.t('patientAdded'));
      if (_editing) {
        // Back to the record that opened this form; it reloads.
        Navigator.of(context).pop(true);
        return;
      }
      await Navigator.of(context).pushReplacement(
        MaterialPageRoute<void>(
          builder: (BuildContext context) => PatientRecordScreen(
            user: widget.user,
            patientId: patientId,
          ),
        ),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      // Same field routing as web: name / age / phone errors land
      // under their field, everything else at the top of the form.
      final String message = e.message;
      setState(() {
        if (message.toLowerCase().contains('name')) {
          _nameError = message;
        } else if (message.toLowerCase().contains('age')) {
          _ageError = message;
        } else if (message.toLowerCase().contains('phone')) {
          _phoneError = message;
        } else {
          _formError = message;
        }
        _saving = false;
      });
    }
  }

  Widget _fieldError(String? error) {
    if (error == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Text(
        error,
        style: TextStyle(
          color: Theme.of(context).colorScheme.error,
          fontSize: 13,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(_editing ? AppI18n.t('editPatient') : AppI18n.t('addNewPatient')),
      ),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: RecordSkeletonList(count: 2),
              )
            : _loadError != null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorCard(message: _loadError!, onRetry: _load),
                  )
                : ListView(
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                    children: <Widget>[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: <Widget>[
                              Center(
                                child: AvatarPicker(
                                  photoUrl: _photoUrl,
                                  name: _name.text,
                                  onTap: _pickPhoto,
                                ),
                              ),
                              if (_formError != null) ...<Widget>[
                                const SizedBox(height: 12),
                                Text(
                                  _formError!,
                                  style: TextStyle(
                                    color: theme.colorScheme.error,
                                    fontSize: 13,
                                  ),
                                ),
                              ],
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('name')),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _name,
                                maxLength: 80,
                                textCapitalization: TextCapitalization.words,
                                decoration: InputDecoration(
                                  hintText: context.tr('enterPatientName'),
                                  counterText: '',
                                ),
                              ),
                              _fieldError(_nameError),
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('phone')),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _phone,
                                maxLength: 20,
                                keyboardType: TextInputType.phone,
                                decoration: InputDecoration(
                                  hintText: context.tr('enterPhoneNumberHint'),
                                  counterText: '',
                                ),
                              ),
                              _fieldError(_phoneError),
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('patient.age')),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _age,
                                keyboardType: TextInputType.number,
                                decoration: InputDecoration(
                                  hintText: context.tr('enterAge'),
                                ),
                              ),
                              _fieldError(_ageError),
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('patient.gender')),
                              const SizedBox(height: 6),
                              DropdownButtonFormField<String>(
                                initialValue:
                                    _gender.isEmpty ? null : _gender,
                                hint: Text(context.tr('selectGender')),
                                items: <DropdownMenuItem<String>>[
                                  DropdownMenuItem<String>(
                                    value: 'Male',
                                    child: Text(context.tr('male')),
                                  ),
                                  DropdownMenuItem<String>(
                                    value: 'Female',
                                    child: Text(context.tr('female')),
                                  ),
                                  DropdownMenuItem<String>(
                                    value: 'Other',
                                    child: Text(context.tr('other')),
                                  ),
                                ],
                                onChanged: (String? value) =>
                                    setState(() => _gender = value ?? ''),
                              ),
                              _fieldError(_genderError),
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('patient.condition')),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _condition,
                                maxLength: 200,
                                decoration: InputDecoration(
                                  hintText: context.tr('enterCondition'),
                                  counterText: '',
                                ),
                              ),
                              const SizedBox(height: 14),
                              FieldLabel(context.tr('patient.diagnosis')),
                              const SizedBox(height: 6),
                              TextField(
                                controller: _diagnosis,
                                maxLength: 200,
                                decoration: InputDecoration(
                                  hintText: context.tr('enterDiagnosis'),
                                  counterText: '',
                                ),
                              ),
                              const SizedBox(height: 20),
                              FilledButton(
                                onPressed: _saving ? null : _save,
                                child: Text(
                                  _saving
                                      ? context.tr('common.saving')
                                      : _editing
                                          ? context.tr('saveChanges')
                                          : context.tr('addPatient'),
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
