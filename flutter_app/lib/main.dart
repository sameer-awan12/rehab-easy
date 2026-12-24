import 'package:flutter/material.dart';

import 'i18n.dart';
import 'screens/splash_screen.dart';
import 'theme/clinical_teal_theme.dart';
import 'widgets/app_motion.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await ThemePreference.load();
  await AppI18n.load();
  runApp(const RehabEasyApp());
}

/// Rehab Easy mobile app (Android + iOS, one Flutter codebase).
/// The website is a separate surface; this app is separate from it.
/// Theme follows the phone by default (System); the saved System /
/// Light / Dark choice from Settings applies app-wide. Every page
/// change uses the same soft web-style transition. Language follows
/// the saved Settings choice (16 languages, lib/i18n.dart): changing
/// it rebuilds every screen that read context.tr(...) in place, and
/// Urdu/Arabic/Persian switch the whole app to RTL (existing rule).
class RehabEasyApp extends StatelessWidget {
  const RehabEasyApp({super.key});

  @override
  Widget build(BuildContext context) {
    const PageTransitionsTheme transitions = PageTransitionsTheme(
      builders: <TargetPlatform, PageTransitionsBuilder>{
        TargetPlatform.android: AppPageTransitionsBuilder(),
        TargetPlatform.iOS: AppPageTransitionsBuilder(),
      },
    );
    return ValueListenableBuilder<ThemeMode>(
      valueListenable: ThemePreference.mode,
      builder: (BuildContext context, ThemeMode mode, Widget? child) {
        return MaterialApp(
      title: 'Rehab Easy',
      debugShowCheckedModeBanner: false,
      theme: ClinicalTealTheme.light()
          .copyWith(pageTransitionsTheme: transitions),
      darkTheme:
          ClinicalTealTheme.dark().copyWith(pageTransitionsTheme: transitions),
      themeMode: mode,
          builder: (BuildContext context, Widget? child) {
            return ValueListenableBuilder<String>(
              valueListenable: AppI18n.language,
              builder: (BuildContext context, String code, Widget? inner) {
                return AppI18nScope(
                  code: code,
                  child: Directionality(
                    textDirection: AppI18n.direction,
                    child: inner ?? const SizedBox.shrink(),
                  ),
                );
              },
              child: child,
            );
          },
          home: const SplashScreen(),
        );
      },
    );
  }
}
