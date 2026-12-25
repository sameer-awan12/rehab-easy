import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../i18n.dart';

import '../services/api_client.dart';
import '../services/google_auth.dart';
import '../services/phone_normalize.dart';
import '../services/session_store.dart';
import '../widgets/common_widgets.dart';
import 'home_shell.dart';
import 'otp_screen.dart';
import 'sign_up_screen.dart';

/// Login, same as web: SLATE curved header, bold "Login", small gray
/// labels, rounded icon inputs, PIN eye, Forgot PIN on the right,
/// full-width teal pill, "or" divider, one Sign in with Google
/// button, footer "Not registered yet? Register now" (underlined).
/// Fits one mobile screen; scrolls only on very small heights.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final TextEditingController _phoneController = TextEditingController();
  final TextEditingController _pinController = TextEditingController();
  final ApiClient _api = ApiClient();
  final SessionStore _store = SessionStore();
  String? _phoneError;
  String? _pinError;
  bool _busy = false;
  bool _googleBusy = false;
  int _shake = 0;

  @override
  void dispose() {
    _phoneController.dispose();
    _pinController.dispose();
    super.dispose();
  }

  /// Maps server messages to the exact web errors; account-state
  /// messages (pending / blocked / locked) stay specific.
  void _applyServerError(String message) {
    final String lower = message.toLowerCase();
    setState(() {
      _shake++;
      _phoneError = null;
      _pinError = null;
      // PIN first: the server wrong-PIN text is "Please enter the
      // correct PIN. N tries left." — it belongs under the PIN
      // field verbatim, never under the phone field.
      if (lower.contains('correct pin') ||
          lower.contains('pin incorrect') ||
          lower.contains('wrong pin') ||
          lower.contains('pin must')) {
        _pinError = message;
      } else if (lower.contains('phone')) {
        _phoneError = AppI18n.t('errNoPhoneMatch');
      } else if (lower.contains('waiting') ||
          lower.contains('blocked') ||
          lower.contains('locked') ||
          lower.contains('not approved') ||
          lower.contains('expired')) {
        // Account-state errors stay specific, under the PIN field
        // (the last field the user filled).
        _pinError = message;
      } else {
        _pinError = AppI18n.t('errCorrectPin');
      }
    });
  }

  Future<void> _signIn() async {
    if (_busy || _googleBusy) return;
    // 03… / +92… / 92… all go to the server as +92… (web normPhone);
    // letters or a too-short number get the exact phone error.
    final String? phone = normalizePhone(_phoneController.text);
    final String pin = _pinController.text.trim();
    setState(() {
      _phoneError = phone == null ? AppI18n.t('errNoPhoneMatch') : null;
      _pinError = pin.length < 4 ? AppI18n.t('errCorrectPin') : null;
      if (_phoneError != null || _pinError != null) _shake++;
    });
    if (_phoneError != null || _pinError != null || phone == null) return;
    setState(() => _busy = true);
    try {
      await _api.loginStart(phone: phone, pin: pin);
      if (!mounted) return;
      Navigator.of(context)
          .push(appRoute(OtpScreen(mode: OtpMode.login, phone: phone)));
    } on ApiException catch (e) {
      if (!mounted) return;
      _applyServerError(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _googleSignIn() async {
    if (_busy || _googleBusy) return;
    // Own busy flag: the Google button itself shows the spinner and
    // disables, instead of the Login button spinning for it.
    setState(() => _googleBusy = true);
    try {
      final String? idToken = await GoogleAuth.signInIdToken();
      if (idToken == null) return; // user cancelled the chooser
      final AuthResult result = await _api.googleLogin(idToken);
      await _store.saveAuth(result);
      if (!mounted) return;
      Navigator.of(context).pushAndRemoveUntil(
        appRoute(HomeShell(user: result.user)),
        (Route<dynamic> route) => false,
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      showPendingMessage(context, e.message);
    } catch (_) {
      if (!mounted) return;
      showPendingMessage(
        context,
        AppI18n.t('googleFailed'),
      );
    } finally {
      if (mounted) setState(() => _googleBusy = false);
    }
  }

  Future<void> _forgotPin() async {
    if (_busy || _googleBusy) return;
    final TextEditingController emailController = TextEditingController();
    final bool? go = await showDialog<bool>(
      context: context,
      builder: (BuildContext context) => AlertDialog(
        title: Text(context.tr('forgotPinBtn'),
            textAlign: TextAlign.center),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            FieldLabel(context.tr('accountEmail')),
            const SizedBox(height: 8),
            TextField(
              controller: emailController,
              keyboardType: TextInputType.emailAddress,
              decoration: appInputDecoration(
                context,
                hintText: 'you@example.com',
                icon: Icons.mail_outline,
              ),
            ),
          ],
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(context.tr('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(context.tr('sendCode')),
          ),
        ],
      ),
    );
    if (go != true || !mounted) return;
    final String? phone = normalizePhone(_phoneController.text);
    if (phone == null) {
      setState(() {
        _phoneError = AppI18n.t('errNoPhoneMatch');
        _shake++;
      });
      return;
    }
    setState(() => _busy = true);
    try {
      await _api.requestPinReset(
        phone: phone,
        email: emailController.text.trim(),
      );
      if (!mounted) return;
      Navigator.of(context).push(
        appRoute(OtpScreen(mode: OtpMode.forgotPin, phone: phone)),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      showPendingMessage(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    // Exact web front page (Boss-approved screenshot): dark curved
    // header, left "Login", progress dots, Phone with +92 flag box,
    // PIN key/eye, teal pill, Forgot PIN right below, Register now,
    // or divider, Google pill, mint Contact banner. One screen fit.
    return Scaffold(
      body: DottedBackground(
        child: SafeArea(
          top: false,
          child: LayoutBuilder(
            builder: (BuildContext context, BoxConstraints constraints) {
              // One-page fit: below 760 logical px height (small phones,
              // keyboard open) only air shrinks — same header, circular
              // R, Login left, dots, +92, PIN eye, teal pill, Forgot
              // right, Register now, or, Google, mint banner. Compact
              // estimate ~600 logical px incl. status bar, so a 640px
              // phone fits without scrolling; taller phones keep the
              // exact screenshot spacing. Scroll remains as the safety
              // net for large text scale / error lines — no cutting.
              final bool compact = constraints.maxHeight < 760;
              return SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: constraints.maxHeight),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      SlateHeader(
                        title: context.tr('login'),
                        subtitle: context.tr('tagline'),
                        compact: true,
                        dense: compact,
                      ),
                      Padding(
                        padding: EdgeInsets.fromLTRB(
                          24,
                          compact ? 10 : 18,
                          24,
                          compact ? 10 : 18,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            Text(
                              context.tr('login'),
                              style: TextStyle(
                                color: theme.colorScheme.onSurface,
                                fontSize: compact ? 27 : 31,
                                fontWeight: FontWeight.w800,
                                height: 1.1,
                              ),
                            ),
                            SizedBox(height: compact ? 8 : 16),
                            const ProgressDots(total: 2, current: 0),
                            SizedBox(height: compact ? 12 : 22),
                            FieldLabel(context.tr('phone')),
                            SizedBox(height: compact ? 5 : 7),
                            ShakeWidget(
                              trigger: _shake,
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Container(
                                    height: compact ? 44 : 50,
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 14),
                                    decoration: BoxDecoration(
                                      color: theme.colorScheme.surface,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(
                                          color: theme.colorScheme.outline),
                                    ),
                                    child: const Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: <Widget>[
                                        PakistanFlag(width: 24, height: 16),
                                        SizedBox(width: 7),
                                        Text('+92',
                                            style: TextStyle(
                                                fontSize: 15,
                                                fontWeight: FontWeight.w600)),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: TextField(
                                      controller: _phoneController,
                                      keyboardType: TextInputType.phone,
                                      inputFormatters: <TextInputFormatter>[
                                        FilteringTextInputFormatter.allow(
                                            RegExp(r'[0-9+\s\-()]')),
                                      ],
                                      decoration: appInputDecoration(
                                        context,
                                        errorText: _phoneError,
                                        dense: compact,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            SizedBox(height: compact ? 10 : 14),
                            FieldLabel(context.tr('pin')),
                            SizedBox(height: compact ? 5 : 7),
                            ShakeWidget(
                              trigger: _shake,
                              child: PinField(
                                controller: _pinController,
                                errorText: _pinError,
                                onSubmitted: (_) => _signIn(),
                                dense: compact,
                              ),
                            ),
                            SizedBox(height: compact ? 12 : 18),
                            BusyCheckButton(
                              label: context.tr('login'),
                              busy: _busy,
                              onPressed: _googleBusy ? null : _signIn,
                              height: compact ? 46 : 54,
                            ),
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton(
                                onPressed:
                                    (_busy || _googleBusy) ? null : _forgotPin,
                                style: TextButton.styleFrom(
                                  padding: EdgeInsets.symmetric(
                                    vertical: compact ? 2 : 6,
                                  ),
                                  minimumSize: Size.zero,
                                  tapTargetSize:
                                      MaterialTapTargetSize.shrinkWrap,
                                ),
                                child: Text(
                                  context.tr('forgotPinBtn'),
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w700),
                                ),
                              ),
                            ),
                            SizedBox(height: compact ? 6 : 14),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: <Widget>[
                                Text(
                                  context.tr('notRegisteredYet') + ' ',
                                  style: theme.textTheme.bodyMedium,
                                ),
                                GestureDetector(
                                  onTap: (_busy || _googleBusy)
                                      ? null
                                      : () => Navigator.of(context).push(
                                          appRoute(const SignUpScreen())),
                                  child: Text(
                                    context.tr('registerNow'),
                                    style: TextStyle(
                                      color: theme.colorScheme.primary,
                                      fontWeight: FontWeight.w700,
                                      decoration: TextDecoration.underline,
                                      decorationColor:
                                          theme.colorScheme.primary,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: compact ? 8 : 14),
                            const OrDivider(),
                            SizedBox(height: compact ? 8 : 14),
                            GoogleSignInButton(
                              onPressed: _busy ? null : _googleSignIn,
                              busy: _googleBusy,
                              height: compact ? 46 : 54,
                            ),
                            SizedBox(height: compact ? 8 : 14),
                            ContactBanner(height: compact ? 44 : 48),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}
