import 'package:flutter/material.dart';
import '../i18n.dart';

import '../models/app_user.dart';
import '../models/user_role.dart';
import '../services/session_store.dart';
import '../widgets/common_widgets.dart';
import 'admin_home_screen.dart';
import 'doctor_home_screen.dart';
import 'patient_record_screen.dart';
import 'patients_screen.dart';
import 'profile_screen.dart';
import 'settings_screen.dart';

/// Role-based home shell with the same bottom navigation as the web
/// app: Home / Patients / Profile / Settings (patient: My Record
/// instead of Patients), liquid-glass nav with the active tab larger.
///
/// Home and Patients are separate tabs, like web: doctor Home is the
/// greeting/counts/recent screen, Patients is the full patients list;
/// patient Home/My Record is the own record; Admin Home/Patients open
/// the Admin portal (its own Patients tab lives inside).
class HomeShell extends StatefulWidget {
  const HomeShell({super.key, required this.user});

  final AppUser user;

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell>
    with WidgetsBindingObserver {
  int _index = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    SessionStore().touch();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // Stamp close/background time for the 1-hour direct-open rule.
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      SessionStore().touch();
    }
  }

  Widget get _roleScreen {
    switch (widget.user.role) {
      case UserRole.admin:
        return AdminHomeScreen(user: widget.user);
      case UserRole.doctor:
        return DoctorHomeScreen(user: widget.user);
      case UserRole.patient:
        return PatientRecordScreen(user: widget.user);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool isPatient = widget.user.role == UserRole.patient;
    // Only the selected tab is built, so heavy screens never load twice.
    final List<Widget Function()> tabs = <Widget Function()>[
      () => _roleScreen,
      () => switch (widget.user.role) {
            UserRole.doctor => PatientsScreen(user: widget.user),
            // Admin Patients tab seedha Admin Patients par khulta hai.
            UserRole.admin =>
              AdminHomeScreen(user: widget.user, initialTab: 1),
            UserRole.patient => _roleScreen,
          },
      () => ProfileScreen(user: widget.user),
      () => SettingsScreen(user: widget.user),
    ];
    return Scaffold(
      body: AnimatedSwitcher(
        duration: const Duration(milliseconds: 300),
        switchInCurve: Curves.easeOutCubic,
        switchOutCurve: Curves.easeInCubic,
        transitionBuilder: (Widget child, Animation<double> animation) {
          return FadeTransition(
            opacity: animation,
            child: SlideTransition(
              position: Tween<Offset>(
                begin: const Offset(0, 0.03),
                end: Offset.zero,
              ).animate(animation),
              child: child,
            ),
          );
        },
        child: KeyedSubtree(
          key: ValueKey<int>(_index),
          child: tabs[_index](),
        ),
      ),
      bottomNavigationBar: AppBottomNav(
        items: <BottomNavItem>[
          BottomNavItem(
              icon: Icons.home_outlined, label: context.tr('navHome')),
          BottomNavItem(
            icon: isPatient ? Icons.folder_outlined : Icons.people_outline,
            label: isPatient
                ? context.tr('navMyRecord')
                : context.tr('navPatients'),
          ),
          BottomNavItem(
              icon: Icons.person_outline, label: context.tr('navProfile')),
          BottomNavItem(
            icon: Icons.settings_outlined,
            label: context.tr('navSettings'),
          ),
        ],
        currentIndex: _index,
        onTap: (int index) => setState(() => _index = index),
      ),
    );
  }
}
