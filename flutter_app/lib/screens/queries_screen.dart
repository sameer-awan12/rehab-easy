import 'package:flutter/material.dart';
import '../i18n.dart';

import '../services/api_client.dart';
import '../services/session_store.dart';

import '../widgets/common_widgets.dart';

/// Queries form, same fields as web: Name, Phone Number, Reason of
/// Contact, Subject, Message. Submits for real to the Formspree
/// form "Rehab Easy Queries" (same form the web app uses), which
/// emails the project inbox. Success shows the spinner-to-check
/// screen; failure shows a specific error and sends nothing twice.
class QueriesScreen extends StatefulWidget {
  const QueriesScreen({super.key});

  @override
  State<QueriesScreen> createState() => _QueriesScreenState();
}

class _QueriesScreenState extends State<QueriesScreen> {

  final TextEditingController _nameController = TextEditingController();
  final TextEditingController _phoneController = TextEditingController();
  final TextEditingController _subjectController = TextEditingController();
  final TextEditingController _messageController = TextEditingController();
  String _reason = 'General Question';
  String? _formError;
  bool _busy = false;
  bool _sent = false;

  // Submitted values stay English (Formspree); only labels translate.
  static const List<String> _reasons = <String>[
    'General Question',
    'Doctor Registration',
    'Patient Help',
    'Technical Issue',
    'Other',
  ];

  static String _reasonKey(String reason) {
    switch (reason) {
      case 'Doctor Registration':
        return 'doctorRegistration';
      case 'Patient Help':
        return 'patientHelp';
      case 'Technical Issue':
        return 'technicalIssue';
      case 'Other':
        return 'other';
      default:
        return 'generalQuestion';
    }
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _subjectController.dispose();
    _messageController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_nameController.text.trim().isEmpty) {
      setState(() => _formError = AppI18n.t('enterYourNameError'));
      return;
    }
    if (_phoneController.text.trim().length < 10) {
      setState(() => _formError = AppI18n.t('enterPhoneNumberError'));
      return;
    }
    if (_subjectController.text.trim().isEmpty) {
      setState(() => _formError = AppI18n.t('enterSubjectError'));
      return;
    }
    if (_messageController.text.trim().isEmpty) {
      setState(() => _formError = AppI18n.t('writeMessageError'));
      return;
    }
    setState(() {
      _formError = null;
      _busy = true;
    });
    try {
      final String? token = await SessionStore().token();
      if (token == null) {
        setState(() => _formError = AppI18n.t('querySendFailed'));
        return;
      }
      await ApiClient().submitQuery(
        token: token,
        name: _nameController.text.trim(),
        phone: _phoneController.text.trim(),
        reason: _reason,
        subject: _subjectController.text.trim(),
        message: _messageController.text.trim(),
      );
      if (!mounted) return;
      setState(() => _sent = true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _formError = e.message);
    } catch (_) {
      if (!mounted) return;
      setState(() => _formError = AppI18n.t('querySendFailed'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    if (_sent) {
      return Scaffold(
        appBar: AppBar(title: Text(context.tr('queries'))),
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                const Center(child: SuccessCheck(done: true, size: 76)),
                const SizedBox(height: 20),
                Text(
                  context.tr('querySent'),
                  textAlign: TextAlign.center,
                  style: theme.textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                Text(
                  context.tr('queryThanks'),
                  textAlign: TextAlign.center,
                  style: theme.textTheme.bodySmall,
                ),
                const SizedBox(height: 24),
                FilledButton(
                  onPressed: () => Navigator.of(context).pop(),
                  child: Text(context.tr('done')),
                ),
              ],
            ),
          ),
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('queries'))),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                context.tr('queriesGreeting'),
                textAlign: TextAlign.center,
                style: theme.textTheme.headlineSmall,
              ),
              const SizedBox(height: 20),
              FieldLabel(context.tr('name')),
              const SizedBox(height: 7),
              TextField(
                controller: _nameController,
                textCapitalization: TextCapitalization.words,
                decoration: appInputDecoration(
                  context,
                  hintText: context.tr('yourName'),
                  icon: Icons.person_outline,
                ),
              ),
              const SizedBox(height: 13),
              FieldLabel(context.tr('phoneNumber')),
              const SizedBox(height: 7),
              TextField(
                controller: _phoneController,
                keyboardType: TextInputType.phone,
                decoration: appInputDecoration(
                  context,
                  hintText: '03XX XXXXXXX',
                  icon: Icons.phone_outlined,
                ),
              ),
              const SizedBox(height: 13),
              FieldLabel(context.tr('reasonOfContact')),
              const SizedBox(height: 7),
              DropdownButtonFormField<String>(
                value: _reason,
                decoration: appInputDecoration(
                  context,
                  hintText: context.tr('reasonOfContact'),
                  icon: Icons.help_outline,
                ),
                items: _reasons
                    .map(
                      (String reason) => DropdownMenuItem<String>(
                        value: reason,
                        child: Text(context.tr(_reasonKey(reason))),
                      ),
                    )
                    .toList(),
                onChanged: (String? value) {
                  if (value != null) {
                    setState(() => _reason = value);
                  }
                },
              ),
              const SizedBox(height: 13),
              FieldLabel(context.tr('subject')),
              const SizedBox(height: 7),
              TextField(
                controller: _subjectController,
                decoration: appInputDecoration(
                  context,
                  hintText: context.tr('subject'),
                  icon: Icons.subject_outlined,
                ),
              ),
              const SizedBox(height: 13),
              FieldLabel(context.tr('message')),
              const SizedBox(height: 7),
              TextField(
                controller: _messageController,
                minLines: 4,
                maxLines: 6,
                decoration: appInputDecoration(
                  context,
                  hintText: context.tr('writeYourMessage'),
                  icon: Icons.message_outlined,
                ),
              ),
              if (_formError != null) ...<Widget>[
                const SizedBox(height: 12),
                Text(
                  _formError!,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ],
              const SizedBox(height: 20),
              if (_busy)
                const Center(child: SuccessCheck(done: false, size: 52))
              else
                FilledButton(
                  onPressed: _submit,
                  child: Text(context.tr('sendQuery')),
                ),
              const SizedBox(height: 14),
              Text(
                context.tr('queriesPrivacyNote'),
                textAlign: TextAlign.center,
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 20),
              Text(
                context.tr('contactUs'),
                textAlign: TextAlign.center,
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: 12),
              const ContactIconRow(),
            ],
          ),
        ),
      ),
    );
  }
}
