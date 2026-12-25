import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../i18n.dart';

import '../models/user_role.dart';
import '../services/api_client.dart';
import '../services/phone_normalize.dart';
import '../widgets/common_widgets.dart';
import 'login_screen.dart';
import 'otp_screen.dart';

/// Sign up, same as web: SLATE curved header, progress dots
/// (step 1 of 2, OTP is step 2), role choice, compact icon inputs.
/// Only Doctor and Patient can self-register; the first Admin
/// (owner) option appears only while no Admin exists. Fits one
/// mobile screen; scrolls only on very small heights.
class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  final TextEditingController _nameController = TextEditingController();
  final TextEditingController _phoneController = TextEditingController();
  final TextEditingController _emailController = TextEditingController();
  UserRole _role = UserRole.doctor;
  String? _formError;
  bool _busy = false;
  bool _adminAvailable = false;

  @override
  void initState() {
    super.initState();
    ApiClient().adminExists().then((bool exists) {
      if (mounted) setState(() => _adminAvailable = !exists);
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _continue() async {
    // Same normalisation as login/web: 03… / +92… / 92… -> +92…;
    // letters make the phone invalid instead of going raw.
    final String? phone = normalizePhone(_phoneController.text);
    final bool valid = _nameController.text.trim().isNotEmpty &&
        phone != null &&
        _emailController.text.trim().contains('@');
    if (!valid || phone == null) {
      setState(() => _formError =
          AppI18n.t('signupFillError'));
      return;
    }
    setState(() {
      _formError = null;
      _busy = true;
    });
    try {
      await ApiClient().requestSignupCode(
        role: _role.name,
        name: _nameController.text.trim(),
        phone: phone,
        email: _emailController.text.trim(),
      );
      if (!mounted) return;
      Navigator.of(context).push(
        appRoute(OtpScreen(
          mode: OtpMode.signup,
          phone: phone,
        )),
      );
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _formError = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Widget _roleCard(UserRole role, IconData icon, String subtitle) {
    final ThemeData theme = Theme.of(context);
    final bool selected = _role == role;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() => _role = role),
        borderRadius: BorderRadius.circular(16),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          curve: Curves.easeOut,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
          decoration: BoxDecoration(
            color: selected
                ? theme.colorScheme.primaryContainer
                : theme.colorScheme.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(
              color: selected
                  ? theme.colorScheme.primary
                  : theme.colorScheme.outline,
              width: selected ? 1.6 : 1,
            ),
          ),
          child: Column(
            children: <Widget>[
              Icon(
                icon,
                size: 26,
                color: selected
                    ? theme.colorScheme.primary
                    : theme.colorScheme.onSurfaceVariant,
              ),
              const SizedBox(height: 6),
              Text(
                role.label,
                textAlign: TextAlign.center,
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        top: false,
        child: LayoutBuilder(
          builder: (BuildContext context, BoxConstraints constraints) {
            return SingleChildScrollView(
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    SlateHeader(
                      title: context.tr('signup'),
                      subtitle: context.tr('tagline'),
                      compact: true,
                      showBack: true,
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(24, 18, 24, 18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Text(context.tr('signup'),
                              style: TextStyle(
                                  color: theme.colorScheme.onSurface,
                                  fontSize: 31,
                                  fontWeight: FontWeight.w800,
                                  height: 1.1)),
                          const SizedBox(height: 16),
                          const ProgressDots(total: 2, current: 0),
                          const SizedBox(height: 18),
                          const SizedBox(height: 14),
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              _roleCard(
                                UserRole.doctor,
                                Icons.medical_services_outlined,
                                context.tr('manageOwnPatients'),
                              ),
                              const SizedBox(width: 12),
                              _roleCard(
                                UserRole.patient,
                                Icons.person_outline,
                                context.tr('seeOwnRecord'),
                              ),
                            ],
                          ),
                          if (_adminAvailable) ...<Widget>[
                            const SizedBox(height: 10),
                            Row(
                              children: <Widget>[
                                _roleCard(
                                  UserRole.admin,
                                  Icons.admin_panel_settings_outlined,
                                  context.tr('ownerAccount'),
                                ),
                              ],
                            ),
                          ],
                          const SizedBox(height: 16),
                          FieldLabel(context.tr('fullName')),
                          const SizedBox(height: 7),
                          TextField(
                            controller: _nameController,
                            textCapitalization: TextCapitalization.words,
                            decoration: appInputDecoration(
                              context,
                              hintText: context.tr('yourFullName'),
                              icon: Icons.person_outline,
                            ),
                          ),
                          const SizedBox(height: 12),
                          FieldLabel(context.tr('phone')),
                          const SizedBox(height: 7),
                          TextField(
                            controller: _phoneController,
                            keyboardType: TextInputType.phone,
                            inputFormatters: <TextInputFormatter>[
                              FilteringTextInputFormatter.allow(
                                  RegExp(r'[0-9+\s\-()]')),
                            ],
                            decoration: appInputDecoration(
                              context,
                              hintText: '+92',
                            ),
                          ),
                          const SizedBox(height: 12),
                          FieldLabel(context.tr('email')),
                          const SizedBox(height: 7),
                          TextField(
                            controller: _emailController,
                            keyboardType: TextInputType.emailAddress,
                            decoration: appInputDecoration(
                              context,
                              hintText: 'you@example.com',
                              icon: Icons.mail_outline,
                            ),
                          ),
                          if (_formError != null) ...<Widget>[
                            const SizedBox(height: 10),
                            Text(
                              _formError!,
                              textAlign: TextAlign.center,
                              style:
                                  TextStyle(color: theme.colorScheme.error),
                            ),
                          ],
                          const SizedBox(height: 16),
                          BusyCheckButton(
                            label: context.tr('continueBtn'),
                            busy: _busy,
                            onPressed: _continue,
                          ),
                          const SizedBox(height: 8),
                          Text(
                            context.tr('emailCodeNote'),
                            textAlign: TextAlign.center,
                            style: theme.textTheme.bodySmall,
                          ),
                          const SizedBox(height: 12),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: <Widget>[
                              Text(
                                context.tr('alreadyRegistered') + ' ',
                                style: theme.textTheme.bodyMedium,
                              ),
                              GestureDetector(
                                onTap: () => Navigator.of(context)
                                    .push(appRoute(const LoginScreen())),
                                child: Text(
                                  context.tr('login'),
                                  style: TextStyle(
                                    color: theme.colorScheme.primary,
                                    fontWeight: FontWeight.w700,
                                    decoration: TextDecoration.underline,
                                    decorationColor: theme.colorScheme.primary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 18),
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
    );
  }
}
