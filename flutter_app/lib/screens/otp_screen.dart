import 'package:flutter/material.dart';
import '../i18n.dart';
import 'package:flutter/services.dart';

import '../services/api_client.dart';
import '../services/session_store.dart';
import '../widgets/common_widgets.dart';
import 'home_shell.dart';
import 'login_screen.dart';

enum OtpMode { login, signup, forgotPin }

/// OTP screen, same as web: 6 boxes (paste fills all, backspace
/// steps back), auto-verify on the 6th digit
/// for login, shake + exact error "Please enter the correct code."
/// on a wrong code, spinner-to-check on success, progress dots
/// (step 2 of 2) for signup. Signup and Forgot PIN then ask for the
/// new PIN (server verifies code + PIN together).
class OtpScreen extends StatefulWidget {
  const OtpScreen({super.key, required this.mode, required this.phone});

  final OtpMode mode;
  final String phone;

  @override
  State<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends State<OtpScreen> {
  static const int _codeLength = 6;
  final ApiClient _api = ApiClient();
  final SessionStore _store = SessionStore();
  final List<TextEditingController> _controllers =
      List<TextEditingController>.generate(
          _codeLength, (_) => TextEditingController());
  final List<FocusNode> _focusNodes =
      List<FocusNode>.generate(_codeLength, (_) => FocusNode());
  final TextEditingController _pinController = TextEditingController();
  String? _codeErrorText;
  String? _pinErrorText;
  bool _busy = false;
  bool _done = false;
  bool _codeDone = false;
  int _shake = 0;

  @override
  void initState() {
    super.initState();
    for (int i = 0; i < _codeLength; i++) {
      final int index = i;
      _focusNodes[index].onKeyEvent =
          (FocusNode node, KeyEvent event) => _onKey(index, node, event);
    }
  }

  @override
  void dispose() {
    for (final TextEditingController c in _controllers) {
      c.dispose();
    }
    for (final FocusNode n in _focusNodes) {
      n.dispose();
    }
    _pinController.dispose();
    super.dispose();
  }

  String get _code =>
      _controllers.map((TextEditingController c) => c.text).join();

  void _setBox(int index, String digit) {
    _controllers[index].value = TextEditingValue(
      text: digit,
      selection: TextSelection.collapsed(offset: digit.length),
    );
  }

  void _maybeComplete() {
    if (_code.length == _codeLength && !_busy) {
      if (widget.mode == OtpMode.login) {
        _verifyLogin();
      } else {
        setState(() => _codeDone = true);
      }
    } else if (_codeDone) {
      setState(() => _codeDone = false);
    }
  }

  void _onChanged(int index, String value) {
    setState(() => _codeErrorText = null);
    // Paste (or autofill) can drop the whole code into one box:
    // spread its digits across this and the following boxes, then
    // auto-verify exactly like typing the last digit.
    final String digits = value.replaceAll(RegExp(r'\D'), '');
    if (digits.length > 1) {
      int at = index;
      for (int i = 0; i < digits.length && at < _codeLength; i++, at++) {
        _setBox(at, digits[i]);
      }
      _focusNodes[at < _codeLength ? at : _codeLength - 1].requestFocus();
      _maybeComplete();
      return;
    }
    if (digits.length == 1) _setBox(index, digits);
    if (value.isNotEmpty && index < _codeLength - 1) {
      _focusNodes[index + 1].requestFocus();
    }
    _maybeComplete();
  }

  /// Backspace in an empty box steps back to the previous box (its
  /// digit selected, so typing replaces it / backspace deletes it).
  KeyEventResult _onKey(int index, FocusNode node, KeyEvent event) {
    if (event is KeyDownEvent &&
        event.logicalKey == LogicalKeyboardKey.backspace &&
        _controllers[index].text.isEmpty &&
        index > 0) {
      _focusNodes[index - 1].requestFocus();
      _controllers[index - 1].selection = TextSelection(
        baseOffset: 0,
        extentOffset: _controllers[index - 1].text.length,
      );
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  /// Exact web code error; expiry/lock messages stay specific.
  String _codeError(String message) {
    final String lower = message.toLowerCase();
    if (lower.contains('expired') || lower.contains('locked')) {
      return message;
    }
    return AppI18n.t('errCorrectCode');
  }

  Future<void> _verifyLogin() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _codeErrorText = null;
    });
    try {
      final AuthResult result =
          await _api.loginVerify(phone: widget.phone, code: _code);
      await _store.saveAuth(result);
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
        _codeErrorText = _codeError(e.message);
        _shake++;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _finishWithPin() async {
    if (_busy) return;
    final String pin = _pinController.text.trim();
    if (_code.length != _codeLength) {
      setState(() {
        _codeErrorText = AppI18n.t('errCorrectCode');
        _shake++;
      });
      return;
    }
    if (pin.length < 4 || pin.length > 8) {
      setState(() => _pinErrorText = AppI18n.t('pinMustBe'));
      return;
    }
    setState(() {
      _busy = true;
      _codeErrorText = null;
      _pinErrorText = null;
    });
    try {
      final String message;
      if (widget.mode == OtpMode.signup) {
        message = await _api.completeSignup(
            phone: widget.phone, code: _code, pin: pin);
      } else {
        await _api.resetPin(phone: widget.phone, code: _code, pin: pin);
        message = AppI18n.t('pinChangedLoginAgain');
      }
      if (!mounted) return;
      setState(() => _done = true);
      await Future<void>.delayed(const Duration(milliseconds: 450));
      if (!mounted) return;
      showPendingMessage(context, message);
      Navigator.of(context).pushAndRemoveUntil(
        appRoute(const LoginScreen()),
        (Route<dynamic> route) => false,
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        // Route by field: PIN errors under the PIN field, code
        // errors under the code boxes.
        if (e.message.toLowerCase().contains('pin')) {
          _pinErrorText = e.message;
        } else {
          _codeErrorText = _codeError(e.message);
        }
        _shake++;
      });
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final bool needsPin = widget.mode != OtpMode.login;
    return Scaffold(
      body: Column(
        children: <Widget>[
          SlateHeader(
              title: context.tr('verifyCode'),
              compact: true,
              showBack: true),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding:
                    const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
              if (widget.mode == OtpMode.signup) ...<Widget>[
                const ProgressDots(total: 2, current: 1),
                const SizedBox(height: 18),
              ],
              Text(context.tr('enterSixDigitCode'),
                  style: TextStyle(
                      color: theme.colorScheme.onSurface,
                      fontSize: 26,
                      fontWeight: FontWeight.w800,
                      height: 1.1)),
              const SizedBox(height: 6),
              Text(
                context.tr('codeSentEmailValid'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 24),
              ShakeWidget(
                trigger: _shake,
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: <Widget>[
                    for (int i = 0; i < _codeLength; i++)
                      Flexible(
                        child: SizedBox(
                          width: 48,
                          child: TextField(
                            controller: _controllers[i],
                            focusNode: _focusNodes[i],
                            keyboardType: TextInputType.number,
                            textAlign: TextAlign.center,
                            // No maxLength: a pasted 6-digit code must
                            // arrive whole; _onChanged spreads it.
                            autofocus: i == 0,
                            autofillHints: const <String>[
                              AutofillHints.oneTimeCode,
                            ],
                            style: const TextStyle(
                                fontSize: 20, fontWeight: FontWeight.w700),
                            inputFormatters: <TextInputFormatter>[
                              FilteringTextInputFormatter.digitsOnly,
                            ],
                            decoration: const InputDecoration(
                              counterText: '',
                              contentPadding:
                                  EdgeInsets.symmetric(vertical: 14),
                            ),
                            onChanged: (String value) =>
                                _onChanged(i, value),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              if (needsPin && _codeDone) ...<Widget>[
                const SizedBox(height: 20),
                FieldLabel(
                    widget.mode == OtpMode.signup
                        ? context.tr('createPin')
                        : context.tr('newPin')),
                const SizedBox(height: 8),
                PinField(
                  controller: _pinController,
                  hintText: context.tr('digits4to8'),
                  errorText: _pinErrorText,
                  onSubmitted: (_) => _finishWithPin(),
                ),
              ],
              if (_codeErrorText != null) ...<Widget>[
                const SizedBox(height: 12),
                Text(
                  _codeErrorText!,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ],
              const SizedBox(height: 20),
              if (_busy || _done)
                Center(child: SuccessCheck(done: _done, size: 52))
              else
                FilledButton(
                  onPressed: widget.mode == OtpMode.login
                      ? _verifyLogin
                      : _finishWithPin,
                  child: Text(context.tr('verify')),
                ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
