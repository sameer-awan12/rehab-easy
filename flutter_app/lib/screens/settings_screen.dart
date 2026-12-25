import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../models/user_role.dart';
import '../services/api_client.dart';
import '../services/google_auth.dart';
import '../services/session_store.dart';
import '../theme/clinical_teal_theme.dart';
import '../widgets/common_widgets.dart';
import 'admin_home_screen.dart';
import 'queries_screen.dart';
import 'welcome_screen.dart';

/// Settings, wired like web: Theme System/Light/Dark (applies at
/// once + saved), Language (16 web languages, saved and applied
/// app-wide at once via lib/i18n.dart), Cloud Backup
/// last date + Backup Now (doctor), Change PIN (email code flow),
/// Link Google, Queries (same form as Profile), slide-to-log-out
/// with server logout, Admin Panel
/// last and only for Admin, contact icons only (number/email never
/// shown as text), Contact banner.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.user});

  final AppUser user;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final ApiClient _api = ApiClient();
  final SessionStore _store = SessionStore();
  String _languageCode = AppI18n.code;
  String? _lastBackup;
  bool _backupBusy = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadLanguage();
    if (widget.user.role == UserRole.doctor) _loadBackup();
  }

  Future<void> _loadLanguage() async {
    // AppI18n.load() already read the saved choice at startup; this
    // keeps the picker checkmark in sync with the live language.
    if (mounted) setState(() => _languageCode = AppI18n.code);
  }

  Future<void> _loadBackup() async {
    final String? token = await _store.token();
    if (token == null) return;
    try {
      final Map<String, dynamic> data =
          await _api.call('listbackups', token: token);
      final List<dynamic> backups =
          data['backups'] as List<dynamic>? ?? <dynamic>[];
      if (!mounted) return;
      setState(() {
        _lastBackup = backups.isEmpty
            ? AppI18n.t('noBackupYet')
            : _formatDate(
                (backups.first as Map<String, dynamic>)['created_at']);
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _lastBackup = e.message);
    }
  }

  String _formatDate(Object? raw) {
    final int? ms = raw is num ? raw.toInt() : int.tryParse('$raw');
    if (ms == null) return AppI18n.t('noBackupYet');
    final DateTime date = DateTime.fromMillisecondsSinceEpoch(ms).toLocal();
    String two(int value) => value.toString().padLeft(2, '0');
    return '${two(date.day)}/${two(date.month)}/${date.year} '
        '${two(date.hour)}:${two(date.minute)}';
  }

  Future<void> _backupNow() async {
    final String? token = await _store.token();
    if (token == null) return;
    setState(() => _backupBusy = true);
    try {
      await _api.call('backupnow', token: token);
      if (!mounted) return;
      showPendingMessage(context, AppI18n.t('backupDone'));
      await _loadBackup();
    } on ApiException catch (e) {
      if (mounted) showPendingMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _backupBusy = false);
    }
  }

  /// Best-effort server sync of language/theme (web does this too);
  /// the on-device choice already applied either way.
  Future<void> _syncSettings({String? language, String? mode}) async {
    final String? token = await _store.token();
    if (token == null) return;
    try {
      await _api.call(
        'updatesettings',
        token: token,
        body: <String, dynamic>{
          if (language != null) 'language': language,
          if (mode != null) 'mode': mode,
        },
      );
    } catch (_) {
      // Offline: local choice is saved and stays.
    }
  }

  Future<void> _pickTheme() async {
    final ThemeMode current = ThemePreference.mode.value;
    final ThemeMode? picked = await showDialog<ThemeMode>(
      context: context,
      builder: (BuildContext context) => SimpleDialog(
        title: Text(context.tr('theme'), textAlign: TextAlign.center),
        children: <Widget>[
          for (final (ThemeMode mode, String label, IconData icon)
              in <(ThemeMode, String, IconData)>[
            (ThemeMode.system, context.tr('themeSystem'),
                Icons.brightness_auto_outlined),
            (ThemeMode.light, context.tr('themeLight'), Icons.light_mode_outlined),
            (ThemeMode.dark, context.tr('themeDark'), Icons.dark_mode_outlined),
          ])
            ListTile(
              leading: Icon(icon),
              title: Text(label),
              trailing: mode == current
                  ? Icon(Icons.check_rounded,
                      color: Theme.of(context).colorScheme.primary)
                  : null,
              onTap: () => Navigator.pop(context, mode),
            ),
        ],
      ),
    );
    if (picked == null) return;
    await ThemePreference.save(picked);
    if (picked != ThemeMode.system) {
      await _syncSettings(mode: picked.name);
    }
    if (mounted) setState(() {});
  }

  Future<void> _pickLanguage() async {
    final AppLanguage? picked = await showModalBottomSheet<AppLanguage>(
      context: context,
      showDragHandle: true,
      builder: (BuildContext context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              context.tr('chooseLanguage'),
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: <Widget>[
                  for (final AppLanguage language in kAppLanguages)
                    ListTile(
                      title: Text(language.name),
                      trailing: language.code == _languageCode
                          ? Icon(Icons.check_rounded,
                              color: Theme.of(context).colorScheme.primary)
                          : null,
                      onTap: () => Navigator.pop(context, language),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
    if (picked == null) return;
    // Applies app-wide at once (every context.tr screen rebuilds,
    // RTL for Urdu/Arabic/Persian) and persists for next launch.
    await AppI18n.setLanguage(picked.code);
    if (mounted) setState(() => _languageCode = picked.code);
    await _syncSettings(language: picked.code);
    if (!mounted) return;
    showPendingMessage(context, AppI18n.t('langSaved'));
  }

  Future<void> _changePin() async {
    final String? storedToken = await _store.token();
    if (storedToken == null) {
      showPendingMessage(context, AppI18n.t('sessionEnded'));
      return;
    }
    String token = storedToken;
    String codeNote = AppI18n.t('codeSentEmailValid');
    // Step 1 of 3 (web): verify the current PIN first. The server
    // deletes the old session and returns a fresh token, saved here
    // so the OTP step stays signed in. A wrong PIN keeps this dialog
    // open with the server error under the Current PIN field.
    final TextEditingController currentController = TextEditingController();
    String? currentError;
    bool verifying = false;
    final bool? verifyGo = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (BuildContext dialogContext) => StatefulBuilder(
        builder: (BuildContext context, StateSetter setDialogState) =>
            AlertDialog(
          title: Text(context.tr('changePin'), textAlign: TextAlign.center),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                context.tr('stepOf', {'a': 1, 'b': 3}),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 14),
              FieldLabel(context.tr('currentPin')),
              const SizedBox(height: 7),
              PinField(
                controller: currentController,
                hintText: '••••',
                errorText: currentError,
              ),
            ],
          ),
          actions: <Widget>[
            TextButton(
              onPressed:
                  verifying ? null : () => Navigator.pop(context, false),
              child: Text(context.tr('cancel')),
            ),
            FilledButton(
              onPressed: verifying
                  ? null
                  : () async {
                      final String currentPin =
                          currentController.text.trim();
                      if (!RegExp(r'^\d{4,8}$').hasMatch(currentPin)) {
                        setDialogState(
                          () => currentError = AppI18n.t('pinMustBe'),
                        );
                        return;
                      }
                      setDialogState(() {
                        verifying = true;
                        currentError = null;
                      });
                      try {
                        token = await _api.unlockWithPin(
                          token,
                          pin: currentPin,
                        );
                        await _store.saveToken(token);
                        final Map<String, dynamic> issued = await _api.call(
                          'requestchangepincode',
                          token: token,
                        );
                        if (issued['emailed'] != true) {
                          codeNote = (issued['note'] as String?) ??
                              AppI18n.t('codeCouldNotSendResend');
                        }
                        if (context.mounted) {
                          Navigator.pop(context, true);
                        }
                      } on ApiException catch (e) {
                        if (context.mounted) {
                          setDialogState(() {
                            verifying = false;
                            currentError =
                                AppI18n.normalizePinError(e.message);
                          });
                        }
                      }
                    },
              child: Text(context.tr('verifyAndContinue')),
            ),
          ],
        ),
      ),
    );
    if (verifyGo != true || !mounted) return;
    // Steps 2-3: code + new PIN in one dialog (web steps). Errors
    // stay in the dialog, routed to the field they belong to: code
    // errors under Code, PIN errors under New/Confirm PIN.
    final TextEditingController codeController = TextEditingController();
    final TextEditingController pinController = TextEditingController();
    final TextEditingController confirmController = TextEditingController();
    String? codeError;
    String? pinError;
    String? confirmError;
    bool saving = false;
    final String? resultMessage = await showDialog<String>(
      context: context,
      barrierDismissible: false,
      builder: (BuildContext dialogContext) => StatefulBuilder(
        builder: (BuildContext context, StateSetter setDialogState) =>
            AlertDialog(
          title: Text(context.tr('changePin'), textAlign: TextAlign.center),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  context.tr('stepOf', {'a': 2, 'b': 3}),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 8),
                Text(
                  codeNote,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                TextButton(
                  onPressed: saving
                      ? null
                      : () async {
                          try {
                            final Map<String, dynamic> issued =
                                await _api.call(
                              'requestchangepincode',
                              token: token,
                            );
                            setDialogState(() {
                              codeError = null;
                              codeNote = issued['emailed'] == true
                                  ? AppI18n.t('newCodeSent')
                                  : ((issued['note'] as String?) ??
                                      AppI18n.t('codeCouldNotSendAdmin'));
                            });
                          } on ApiException catch (e) {
                            setDialogState(() => codeError = e.message);
                          }
                        },
                  child: Text(context.tr('resendCode')),
                ),
                const SizedBox(height: 14),
                FieldLabel(context.tr('code')),
                const SizedBox(height: 7),
                TextField(
                  controller: codeController,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: appInputDecoration(
                    context,
                    hintText: context.tr('sixDigitCode'),
                    icon: Icons.pin_outlined,
                    errorText: codeError,
                  ),
                ),
                const SizedBox(height: 12),
                FieldLabel(context.tr('newPin')),
                const SizedBox(height: 7),
                PinField(
                  controller: pinController,
                  hintText: context.tr('digits4to8'),
                  errorText: pinError,
                ),
                const SizedBox(height: 12),
                FieldLabel(context.tr('confirmNewPin')),
                const SizedBox(height: 7),
                PinField(
                  controller: confirmController,
                  hintText: context.tr('repeatNewPin'),
                  errorText: confirmError,
                ),
              ],
            ),
          ),
          actions: <Widget>[
            TextButton(
              onPressed:
                  saving ? null : () => Navigator.pop(context),
              child: Text(context.tr('cancel')),
            ),
            FilledButton(
              onPressed: saving
                  ? null
                  : () async {
                      final String code = codeController.text.trim();
                      final String pin = pinController.text.trim();
                      setDialogState(() {
                        codeError = code.length == 6
                            ? null
                            : AppI18n.t('errCorrectCode');
                        pinError = RegExp(r'^\d{4,8}$').hasMatch(pin)
                            ? null
                            : AppI18n.t('pinMustBe');
                        confirmError =
                            pin == confirmController.text.trim()
                                ? null
                                : AppI18n.t('pinsDoNotMatch');
                      });
                      if (codeError != null ||
                          pinError != null ||
                          confirmError != null) {
                        return;
                      }
                      setDialogState(() => saving = true);
                      try {
                        final Map<String, dynamic> data = await _api.call(
                          'changepin',
                          token: token,
                          body: <String, dynamic>{
                            'code': code,
                            'pin': pin,
                          },
                        );
                        if (context.mounted) {
                          Navigator.pop(
                            context,
                            (data['message'] as String?) ??
                                AppI18n.t('pinChangedLoginAgain'),
                          );
                        }
                      } on ApiException catch (e) {
                        if (!context.mounted) return;
                        setDialogState(() {
                          saving = false;
                          if (e.message.toLowerCase().contains('pin')) {
                            pinError = e.message;
                          } else {
                            codeError = e.message;
                          }
                        });
                      }
                    },
              child: Text(context.tr('changePin')),
            ),
          ],
        ),
      ),
    );
    if (resultMessage == null || !mounted) return;
    // Server ends all sessions after a PIN change: log in again.
    await _store.clearSession();
    if (!mounted) return;
    showPendingMessage(context, resultMessage);
    Navigator.of(context).pushAndRemoveUntil(
      appRoute(const WelcomeScreen()),
      (Route<dynamic> route) => false,
    );
  }

  Future<void> _linkGoogle() async {
    final String? token = await _store.token();
    if (token == null) {
      showPendingMessage(context, AppI18n.t('sessionEnded'));
      return;
    }
    setState(() => _busy = true);
    try {
      final String? idToken = await GoogleAuth.signInIdToken();
      if (idToken == null) return; // user cancelled the chooser
      final String message = await _api.linkGoogle(token, idToken);
      if (mounted) showPendingMessage(context, message);
    } on ApiException catch (e) {
      if (mounted) showPendingMessage(context, e.message);
    } catch (_) {
      if (mounted) {
        showPendingMessage(
          context,
          AppI18n.t('googleFailed'),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _logout() async {
    final bool? confirmed = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      builder: (BuildContext context) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(24, 4, 24, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                context.tr('logout'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 8),
              Text(
                context.tr('logoutSlide'),
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 20),
              _SlideToLogout(
                onComplete: () => Navigator.pop(context, true),
              ),
              const SizedBox(height: 10),
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: Text(context.tr('cancel')),
              ),
            ],
          ),
        ),
      ),
    );
    if (confirmed != true || !mounted) return;
    final String? token = await _store.token();
    if (token != null) {
      try {
        await _api.logout(token);
      } catch (_) {
        // Local session still clears below.
      }
    }
    await _store.clearSession();
    if (!mounted) return;
    Navigator.of(context).pushAndRemoveUntil(
      appRoute(const WelcomeScreen()),
      (Route<dynamic> route) => false,
    );
  }

  String get _themeLabel {
    switch (ThemePreference.mode.value) {
      case ThemeMode.light:
        return AppI18n.t('themeLight');
      case ThemeMode.dark:
        return AppI18n.t('themeDark');
      case ThemeMode.system:
        return AppI18n.t('themeSystem');
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final AppUser user = widget.user;
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('settings'))),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          children: <Widget>[
            const Center(child: AppLogo(size: 56)),
            const SizedBox(height: 12),
            Text(
              '${user.name} · ${user.role.label}',
              textAlign: TextAlign.center,
              style: theme.textTheme.titleLarge,
            ),
            const SizedBox(height: 20),
            Card(
              child: Column(
                children: <Widget>[
                  ListTile(
                    leading: const Icon(Icons.brightness_6_outlined),
                    title: Text(context.tr('theme')),
                    subtitle: Text(_themeLabel),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _pickTheme,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.language_outlined),
                    title: Text(context.tr('language')),
                    subtitle: Text(languageNameForCode(_languageCode)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _pickLanguage,
                  ),
                  if (user.role == UserRole.doctor) ...<Widget>[
                    const Divider(height: 1),
                    ListTile(
                      leading: const Icon(Icons.backup_outlined),
                      title: Text(context.tr('backup')),
                      subtitle: Text(
                        _lastBackup == null
                            ? context.tr('lastBackupLoading')
                            : context.tr('lastBackup') +
                                ': $_lastBackup',
                      ),
                      trailing: TextButton(
                        onPressed: _backupBusy ? null : _backupNow,
                        child: Text(_backupBusy
                            ? context.tr('backingUp')
                            : context.tr('backupNow')),
                      ),
                    ),
                  ],
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.lock_outline),
                    title: Text(context.tr('changePin')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _busy ? null : _changePin,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const GoogleGLogo(size: 22),
                    title: Text(context.tr('linkGoogle')),
                    subtitle: Text(context.tr('linkGoogleSub')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _busy ? null : _linkGoogle,
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.help_outline),
                    title: Text(context.tr('queries')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () {
                      Navigator.of(context)
                          .push(appRoute(const QueriesScreen()));
                    },
                  ),
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.logout_outlined),
                    title: Text(context.tr('logout')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: _logout,
                  ),
                  if (user.role == UserRole.admin) ...<Widget>[
                    const Divider(height: 1),
                    ListTile(
                      leading:
                          const Icon(Icons.admin_panel_settings_outlined),
                      title: Text(context.tr('adminPanel')),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () {
                        Navigator.of(context)
                            .push(appRoute(AdminHomeScreen(user: user)));
                      },
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 20),
            Text(
              context.tr('contactUs'),
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 12),
            const ContactIconRow(),
            const SizedBox(height: 28),
            const ContactBanner(),
          ],
        ),
      ),
    );
  }
}

/// Slide-to-confirm logout track (web motion).
class _SlideToLogout extends StatefulWidget {
  const _SlideToLogout({required this.onComplete});

  final VoidCallback onComplete;

  @override
  State<_SlideToLogout> createState() => _SlideToLogoutState();
}

class _SlideToLogoutState extends State<_SlideToLogout> {
  double _drag = 0;
  bool _done = false;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final double maxDrag = constraints.maxWidth - 56;
        return Container(
          height: 56,
          decoration: BoxDecoration(
            color: scheme.primaryContainer,
            borderRadius: BorderRadius.circular(99),
          ),
          child: Stack(
            alignment: Alignment.center,
            children: <Widget>[
              Text(
                _done ? context.tr('loggingOut') : context.tr('slideToLogOut'),
                style: TextStyle(
                  color: scheme.primary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              Positioned(
                left: 4 + _drag.clamp(0, maxDrag),
                child: GestureDetector(
                  onHorizontalDragUpdate: (DragUpdateDetails details) {
                    if (_done) return;
                    setState(() {
                      _drag = (_drag + details.delta.dx).clamp(0, maxDrag);
                    });
                  },
                  onHorizontalDragEnd: (_) {
                    if (_done) return;
                    if (_drag > maxDrag * 0.75) {
                      setState(() => _done = true);
                      widget.onComplete();
                    } else {
                      setState(() => _drag = 0);
                    }
                  },
                  child: Container(
                    width: 48,
                    height: 48,
                    decoration: BoxDecoration(
                      color: scheme.primary,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      _done ? Icons.check_rounded : Icons.logout_outlined,
                      color: scheme.onPrimary,
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
