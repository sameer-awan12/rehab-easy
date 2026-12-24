import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../models/user_role.dart';
import '../services/api_client.dart';
import '../widgets/common_widgets.dart';
import 'queries_screen.dart';
import 'record_common.dart';

/// Profile, same as web:
/// - Owner/Admin: round photo + camera + Change photo button, photo
///   saves at once, Remove photo (web adminProfile, same design).
/// - Doctor (doctorProfile): round photo + camera, Remove photo,
///   Name, Email, Qualification, Clinic, Timings, Bio, Save Profile.
/// - Patient (patientProfile): photo + camera, Remove photo, own
///   facts (Age / Gender / Condition / Diagnosis / Phone / Email),
///   Queries card with contact icons and the Queries form.
/// Only the signed-in user's own details are ever shown.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key, required this.user});

  final AppUser user;

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  final TextEditingController _name = TextEditingController();
  final TextEditingController _email = TextEditingController();
  final TextEditingController _qualification = TextEditingController();
  final TextEditingController _clinic = TextEditingController();
  final TextEditingController _timings = TextEditingController();
  final TextEditingController _bio = TextEditingController();

  JsonMap _me = <String, dynamic>{};
  JsonMap _patient = <String, dynamic>{};
  String _photoUrl = '';
  String? _pendingPhotoUrl;
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _formError;
  String? _nameError;

  bool get _isPatient => widget.user.role == UserRole.patient;
  bool get _isAdmin => widget.user.role == UserRole.admin;

  String get _displayName {
    final String patientName = jStr(_patient, 'name');
    if (_isPatient && patientName.isNotEmpty) return patientName;
    final String meName = jStr(_me, 'name');
    return meName.isNotEmpty ? meName : widget.user.name;
  }

  @override
  void initState() {
    super.initState();
    _name.text = widget.user.name;
    _email.text = widget.user.email;
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _qualification.dispose();
    _clinic.dispose();
    _timings.dispose();
    _bio.dispose();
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
      final JsonMap me = await api.meRaw(token);
      JsonMap patient = <String, dynamic>{};
      if (_isPatient) {
        try {
          final JsonMap record = await api.getMyRecord(token);
          patient = (record['patient'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
        } on ApiException {
          // Record details must not block the profile (web rule).
        }
      }
      if (!mounted) return;
      setState(() {
        _me = me;
        _patient = patient;
        _photoUrl = jStr(me, 'photo_url').isNotEmpty
            ? jStr(me, 'photo_url')
            : jStr(patient, 'photo_url');
        _pendingPhotoUrl = null;
        _name.text = jStr(me, 'name').isNotEmpty
            ? jStr(me, 'name')
            : widget.user.name;
        _email.text = jStr(me, 'email').isNotEmpty
            ? jStr(me, 'email')
            : widget.user.email;
        _qualification.text = jStr(me, 'qualification');
        _clinic.text = jStr(me, 'clinic');
        _timings.text = jStr(me, 'timings');
        _bio.text = jStr(me, 'bio');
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

  Future<void> _pickPhoto() async {
    try {
      final PickedPhoto? photo = await pickPhotoWithChooser(context);
      if (photo == null || !mounted) return;
      if (_isPatient || _isAdmin) {
        // Patient and Owner/Admin photo saves at once
        // (web patientProfile / adminProfile).
        final String token = await tokenOrThrow();
        await ApiClient().setMyPhoto(token, photoUrl: photo.dataUrl);
        if (!mounted) return;
        setState(() => _photoUrl = photo.dataUrl);
        showToast(context, AppI18n.t('patient.photoSaved'));
      } else {
        // Doctor photo saves with Save Profile (web doctorProfile).
        setState(() {
          _pendingPhotoUrl = photo.dataUrl;
          _photoUrl = photo.dataUrl;
        });
      }
    } on PhotoPickException catch (e) {
      if (mounted) showToast(context, e.message);
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    } catch (_) {
      if (mounted) {
        showToast(
            context, AppI18n.t('couldNotReadPicture'));
      }
    }
  }

  Future<void> _removePhoto() async {
    final bool ok = await confirmDialog(
      context,
      title: AppI18n.t('patient.removePhoto'),
      message: AppI18n.t('patient.removePhotoConfirm'),
      okLabel: AppI18n.t('patient.removePhoto'),
    );
    if (!ok || !mounted) return;
    try {
      final String token = await tokenOrThrow();
      await ApiClient().deleteMyPhoto(token);
      if (!mounted) return;
      setState(() {
        _photoUrl = '';
        _pendingPhotoUrl = null;
      });
      showToast(context, AppI18n.t('patient.photoRemoved'));
    } on ApiException catch (e) {
      if (mounted) showToast(context, e.message);
    }
  }

  Future<void> _saveProfile() async {
    final String name = _name.text.trim();
    setState(() {
      _nameError = name.length < 2 ? AppI18n.t('nameRequired') : null;
      _formError = null;
    });
    if (_nameError != null) return;
    setState(() => _saving = true);
    try {
      final String token = await tokenOrThrow();
      final ApiClient api = ApiClient();
      await api.updateProfile(
        token,
        name: name,
        email: _email.text.trim().toLowerCase(),
        qualification: _qualification.text.trim(),
        clinic: _clinic.text.trim(),
        timings: _timings.text.trim(),
        bio: _bio.text.trim(),
      );
      if (_pendingPhotoUrl != null) {
        try {
          await api.setMyPhoto(token, photoUrl: _pendingPhotoUrl!);
        } catch (_) {
          // Photo is optional; the profile is already saved (web rule).
          if (mounted) {
            showToast(context, AppI18n.t('profileSavedPhotoFailed'));
          }
        }
      }
      if (!mounted) return;
      showToast(context, AppI18n.t('profileSaved'));
      await _load();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _formError = e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _field({
    required String label,
    required TextEditingController controller,
    required String hint,
    IconData? icon,
    TextInputType? keyboardType,
    int? maxLength,
    int minLines = 1,
    int maxLines = 1,
    String? error,
    TextCapitalization capitalization = TextCapitalization.none,
    ValueChanged<String>? onChanged,
  }) {
    final ThemeData theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        FieldLabel(label),
        const SizedBox(height: 7),
        TextField(
          controller: controller,
          keyboardType: keyboardType,
          maxLength: maxLength,
          minLines: minLines,
          maxLines: maxLines,
          textCapitalization: capitalization,
          onChanged: onChanged,
          decoration: appInputDecoration(context, hintText: hint, icon: icon),
        ),
        if (error != null) ...<Widget>[
          const SizedBox(height: 6),
          Text(error, style: TextStyle(color: theme.colorScheme.error)),
        ],
        const SizedBox(height: 8),
      ],
    );
  }

  Widget _fact(String label, String value) {
    if (value.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 110,
            child: Text(label,
                style: Theme.of(context).textTheme.bodySmall),
          ),
          Expanded(child: Text(value)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final String firstName = _displayName.trim().split(RegExp(r'\s+')).first;
    return Scaffold(
      appBar: AppBar(
          title: Text(_isPatient
              ? context.tr('profile')
              : context.tr('myProfile'))),
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
            children: <Widget>[
              Text(
                firstName.isEmpty
                            ? context.tr('patient.greeting')
                            : context.tr('greeting', {'name': firstName}),
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall,
              ),
              const SizedBox(height: 16),
              if (_loading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 32),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_error != null)
                ErrorCard(message: _error!, onRetry: _load)
              else ...<Widget>[
                Center(
                  child: AvatarPicker(
                    photoUrl: _photoUrl,
                    name: _displayName,
                    size: 84,
                    onTap: _pickPhoto,
                  ),
                ),
                const SizedBox(height: 8),
                Center(
                  child: OutlinedButton(
                    onPressed: _pickPhoto,
                    style: OutlinedButton.styleFrom(
                      visualDensity: VisualDensity.compact,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 14, vertical: 6),
                      textStyle: const TextStyle(fontSize: 13),
                    ),
                    child: Text(context.tr('patient.changePhoto')),
                  ),
                ),
                if (_photoUrl.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Center(
                    child: TextButton(
                      onPressed: _removePhoto,
                      style: TextButton.styleFrom(
                          foregroundColor: theme.colorScheme.error,
                          visualDensity: VisualDensity.compact,
                          padding: const EdgeInsets.symmetric(
                              horizontal: 12, vertical: 4),
                          textStyle: const TextStyle(fontSize: 13)),
                      child: Text(context.tr('patient.removePhoto')),
                    ),
                  ),
                ],
                const SizedBox(height: 12),
                if (_isPatient) ...<Widget>[
                  Text(
                    _displayName,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.titleLarge,
                  ),
                  const SizedBox(height: 12),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        children: <Widget>[
                          _fact(context.tr('patient.age'),
                              jInt(_patient, 'age')?.toString() ?? ''),
                          _fact(context.tr('patient.gender'), jStr(_patient, 'gender')),
                          _fact(context.tr('patient.condition'), jStr(_patient, 'condition')),
                          _fact(context.tr('patient.diagnosis'), jStr(_patient, 'diagnosis')),
                          _fact(
                              context.tr('patient.phone'),
                              jStr(_me, 'phone').isNotEmpty
                                  ? jStr(_me, 'phone')
                                  : widget.user.phone),
                          _fact(
                              context.tr('patient.email'),
                              jStr(_me, 'email').isNotEmpty
                                  ? jStr(_me, 'email')
                                  : widget.user.email),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Text(
                            context.tr('queries'),
                            textAlign: TextAlign.center,
                            style: theme.textTheme.titleMedium,
                          ),
                          const SizedBox(height: 12),
                          const ContactIconRow(),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            onPressed: () {
                              Navigator.of(context)
                                  .push(appRoute(const QueriesScreen()));
                            },
                            icon: const Icon(Icons.help_outline),
                            label: Text(context.tr('queries')),
                          ),
                        ],
                      ),
                    ),
                  ),
                ] else ...<Widget>[
                  if (_formError != null) ...<Widget>[
                    Text(
                      _formError!,
                      textAlign: TextAlign.center,
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                    const SizedBox(height: 12),
                  ],
                  _field(
                    label: context.tr('name'),
                    controller: _name,
                    hint: context.tr('enterYourName'),
                    icon: Icons.person_outline,
                    maxLength: 80,
                    error: _nameError,
                    capitalization: TextCapitalization.words,
                  ),
                  _field(
                    label: context.tr('email'),
                    controller: _email,
                    hint: context.tr('enterEmail'),
                    icon: Icons.mail_outline,
                    keyboardType: TextInputType.emailAddress,
                    maxLength: 120,
                    onChanged: (String value) {
                      final String lower = value.toLowerCase();
                      if (lower != value) {
                        _email.value = TextEditingValue(
                          text: lower,
                          selection:
                              TextSelection.collapsed(offset: lower.length),
                        );
                      }
                    },
                  ),
                  _field(
                    label: context.tr('qualification'),
                    controller: _qualification,
                    hint: context.tr('enterQualification'),
                    icon: Icons.school_outlined,
                    capitalization: TextCapitalization.words,
                  ),
                  _field(
                    label: context.tr('clinic'),
                    controller: _clinic,
                    hint: context.tr('enterClinic'),
                    icon: Icons.local_hospital_outlined,
                    capitalization: TextCapitalization.words,
                  ),
                  _field(
                    label: context.tr('timings'),
                    controller: _timings,
                    hint: context.tr('enterTimings'),
                    icon: Icons.schedule_outlined,
                  ),
                  _field(
                    label: context.tr('bio'),
                    controller: _bio,
                    hint: context.tr('writeShortBio'),
                    icon: Icons.notes_outlined,
                    minLines: 3,
                    maxLines: 5,
                    capitalization: TextCapitalization.sentences,
                  ),
                  FilledButton(
                    onPressed: _saving ? null : _saveProfile,
                    child: Text(_saving
                        ? context.tr('savingDots')
                        : context.tr('saveProfile')),
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
