import 'package:flutter/material.dart';
import '../i18n.dart';

import '../services/api_client.dart';
import '../services/session_store.dart';
import '../widgets/app_motion.dart';
import '../widgets/common_widgets.dart';
import 'home_shell.dart';
import 'login_screen.dart';

/// Trusted-device Welcome screen (web front page).
///
/// SLATE curved header on top. When this device was verified before,
/// the user sees "Salam, <name>" and only a PIN field — no full phone
/// number and no OTP every time. A new/changed device goes through
/// Login + OTP instead. No Queries and no Language on the front page
/// (Boss's order); the Contact banner sits at the bottom.
class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key, this.userName});

  final String? userName;

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  final TextEditingController _pinController = TextEditingController();
  String? _pinError;
  String? _trustedName;
  String? _deviceToken;
  String? _sessionToken;
  bool _busy = false;
  bool _done = false;
  bool _loaded = false;
  int _shake = 0;

  @override
  void initState() {
    super.initState();
    _loadTrusted();
  }

  Future<void> _loadTrusted() async {
    final SessionStore store = SessionStore();
    final String? deviceToken = await store.deviceToken();
    final String? sessionToken = await store.token();
    final user = await store.user();
    final DateTime? lastActive = await store.lastActive();
    if (!mounted) return;
    // Reopen within 1 hour: direct open, no PIN. After 1 hour the
    // PIN-only Welcome below shows. Explicit logout deletes the
    // session token, so direct open can never follow a logout.
    if (sessionToken != null &&
        user != null &&
        lastActive != null &&
        DateTime.now().difference(lastActive) <
            const Duration(hours: 1)) {
      Navigator.of(context).pushAndRemoveUntil(
        appRoute(HomeShell(user: user)),
        (Route<dynamic> route) => false,
      );
      return;
    }
    setState(() {
      _deviceToken = deviceToken;
      _sessionToken = sessionToken;
      _trustedName = user?.name;
      _loaded = true;
    });
    if (deviceToken != null) {
      try {
        final Map<String, dynamic> who =
            await ApiClient().trustedWho(deviceToken);
        if (!mounted) return;
        setState(() => _trustedName = who['name'] as String?);
      } catch (_) {
        // Offline or old backend: keep the locally remembered name.
      }
    }
  }

  @override
  void dispose() {
    _pinController.dispose();
    super.dispose();
  }

  Future<void> _unlock() async {
    // Never act before the saved login has loaded, and never run
    // twice: an early/double tap used to look like an automatic
    // logout by pushing the full Login screen.
    if (!_loaded || _busy) return;
    if (_pinController.text.trim().length < 4) {
      setState(() {
        _pinError = AppI18n.t('errCorrectPin');
        _shake++;
      });
      return;
    }
    if (_deviceToken == null && _sessionToken == null) {
      Navigator.of(context).push(appRoute(const LoginScreen()));
      return;
    }
    setState(() {
      _pinError = null;
      _busy = true;
    });
    try {
      final AuthResult result;
      if (_deviceToken != null) {
        result = await ApiClient().trustedLogin(
          deviceToken: _deviceToken!,
          pin: _pinController.text.trim(),
        );
      } else {
        // Logged in before trusted-device existed: the saved session
        // still unlocks with PIN only on reopen (no phone, no OTP).
        final String freshToken = await ApiClient().unlockWithPin(
          _sessionToken!,
          pin: _pinController.text.trim(),
        );
        final user = await SessionStore().user();
        if (user == null) {
          throw ApiException(AppI18n.t('sessionEnded'));
        }
        result = AuthResult(token: freshToken, user: user);
      }
      await SessionStore().saveAuth(result);
      if (!mounted) return;
      setState(() => _done = true);
      await Future<void>.delayed(const Duration(milliseconds: 450));
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
        appRoute(HomeShell(user: result.user)),
        (Route<dynamic> route) => false,
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        // Wrong PIN is normalised to the exact error under the PIN
        // field ("Please enter the correct PIN." + tries left when
        // the server sent a count), never raw server text; lock /
        // pending / session-ended states keep their server text.
        _pinError = AppI18n.normalizePinError(e.message);
        _shake++;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final String? name = _trustedName ?? widget.userName;
    // No trusted device and no saved session: front page is exactly
    // the web Login screen. A saved login stays until proper logout;
    // reopening the app asks only for the PIN above.
    if (_loaded && _deviceToken == null && _sessionToken == null) {
      return const LoginScreen();
    }
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      body: DottedBackground(
        child: Column(
          children: <Widget>[
            SlateCurvedHeader(
              title: context.tr('welcome'),
              subtitle: context.tr('tagline'),
            ),
            Expanded(
              child: SafeArea(
                top: false,
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(24, 18, 24, 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Text(
                        name == null
                            ? context.tr('patient.greeting')
                            : context.tr('greeting', {'name': name}),
                        style: TextStyle(
                          color: theme.colorScheme.onSurface,
                          fontSize: 31,
                          fontWeight: FontWeight.w800,
                          height: 1.1,
                        ),
                      ),
                      const SizedBox(height: 16),
                      const ProgressDots(total: 2, current: 0),
                      const SizedBox(height: 22),
                      FieldLabel(context.tr('pin')),
                      const SizedBox(height: 7),
                      ShakeWidget(
                        trigger: _shake,
                        child: PinField(
                          controller: _pinController,
                          errorText: _pinError,
                          onSubmitted: (_) => _unlock(),
                        ),
                      ),
                      const SizedBox(height: 18),
                      BusyCheckButton(
                        label: context.tr('login'),
                        busy: _busy || !_loaded,
                        success: _done,
                        onPressed: _loaded ? _unlock : null,
                      ),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          onPressed: () async {
                            await SessionStore().forgetDevice();
                            if (!context.mounted) return;
                            Navigator.of(context).push(
                              appPageRoute<void>(const LoginScreen()),
                            );
                          },
                          child: Text(context.tr('useAnotherAccount'),
                              style: const TextStyle(
                                  fontWeight: FontWeight.w700)),
                        ),
                      ),
                      const SizedBox(height: 14),
                      const ContactBanner(),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
