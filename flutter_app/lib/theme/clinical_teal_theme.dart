import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Clinical Teal + Slate theme for Rehab Easy.
///
/// Light: bg #F6FAFA, card #FFFFFF, accent #0F766E, soft #E6F4F1,
///        text #17202A, secondary #64748B, border #DCE8E6.
/// Dark:  bg #0E1317, card #171E24, elevated #1E272F, accent #2DD4BF,
///        soft #123B38, text #F2F5F7, secondary #A7B3BC, border #2A363F.
///
/// Default is [ThemeMode.system] (follows the phone); the user can pick
/// System / Light / Dark in Settings and it is saved (see
/// [ThemePreference]).
class ClinicalTealColors {
  const ClinicalTealColors._();

  // Light palette.
  static const Color lightBackground = Color(0xFFF6FAFA);
  static const Color lightCard = Color(0xFFFFFFFF);
  static const Color lightAccent = Color(0xFF0F766E);
  static const Color lightSoft = Color(0xFFE8F2F1);
  static const Color lightText = Color(0xFF1E293B);
  static const Color lightSecondary = Color(0xFF64748B);
  static const Color lightBorder = Color(0xFFDCE8E6);

  // Dark palette.
  static const Color darkBackground = Color(0xFF0E1317);
  static const Color darkCard = Color(0xFF171E24);
  static const Color darkElevated = Color(0xFF1E272F);
  static const Color darkAccent = Color(0xFF2DD4BF);
  static const Color darkSoft = Color(0xFF123B38);
  static const Color darkText = Color(0xFFF2F5F7);
  static const Color darkSecondary = Color(0xFFA7B3BC);
  static const Color darkBorder = Color(0xFF2A363F);

  // SLATE curved header (web opening/Login band): teal-charcoal.
  static const Color slateTop = Color(0xFF0F2E2B);
  static const Color slateBottom = Color(0xFF0F2E2B);
}

/// Saved theme choice (System / Light / Dark). Settings changes
/// [mode]; main.dart listens and applies it to the whole app at once.
/// Stored in secure storage; SessionStore is not touched.
class ThemePreference {
  const ThemePreference._();

  static const String _key = 'app_theme_mode';
  static final ValueNotifier<ThemeMode> mode =
      ValueNotifier<ThemeMode>(ThemeMode.system);

  static Future<void> load() async {
    try {
      final String? saved =
          await const FlutterSecureStorage().read(key: _key);
      mode.value = _fromName(saved);
    } catch (_) {
      mode.value = ThemeMode.system;
    }
  }

  static Future<void> save(ThemeMode value) async {
    mode.value = value;
    try {
      await const FlutterSecureStorage().write(key: _key, value: value.name);
    } catch (_) {
      // Choice still applies for this session if storage fails.
    }
  }

  static ThemeMode _fromName(String? name) {
    switch (name) {
      case 'light':
        return ThemeMode.light;
      case 'dark':
        return ThemeMode.dark;
      default:
        return ThemeMode.system;
    }
  }
}

class ClinicalTealTheme {
  const ClinicalTealTheme._();

  static ThemeData light() {
    const ColorScheme scheme = ColorScheme.light(
      primary: ClinicalTealColors.lightAccent,
      onPrimary: Color(0xFFFFFFFF),
      primaryContainer: ClinicalTealColors.lightSoft,
      onPrimaryContainer: ClinicalTealColors.lightText,
      secondary: ClinicalTealColors.lightAccent,
      onSecondary: Color(0xFFFFFFFF),
      surface: ClinicalTealColors.lightCard,
      onSurface: ClinicalTealColors.lightText,
      onSurfaceVariant: ClinicalTealColors.lightSecondary,
      outline: ClinicalTealColors.lightBorder,
      outlineVariant: ClinicalTealColors.lightBorder,
    );
    return _base(
      scheme: scheme,
      background: ClinicalTealColors.lightBackground,
      card: ClinicalTealColors.lightCard,
      text: ClinicalTealColors.lightText,
      secondary: ClinicalTealColors.lightSecondary,
      border: ClinicalTealColors.lightBorder,
    );
  }

  static ThemeData dark() {
    const ColorScheme scheme = ColorScheme.dark(
      primary: ClinicalTealColors.darkAccent,
      onPrimary: Color(0xFF04211D),
      primaryContainer: ClinicalTealColors.darkSoft,
      onPrimaryContainer: ClinicalTealColors.darkText,
      secondary: ClinicalTealColors.darkAccent,
      onSecondary: Color(0xFF04211D),
      surface: ClinicalTealColors.darkCard,
      onSurface: ClinicalTealColors.darkText,
      onSurfaceVariant: ClinicalTealColors.darkSecondary,
      outline: ClinicalTealColors.darkBorder,
      outlineVariant: ClinicalTealColors.darkBorder,
    );
    return _base(
      scheme: scheme,
      background: ClinicalTealColors.darkBackground,
      card: ClinicalTealColors.darkCard,
      text: ClinicalTealColors.darkText,
      secondary: ClinicalTealColors.darkSecondary,
      border: ClinicalTealColors.darkBorder,
    );
  }

  static ThemeData _base({
    required ColorScheme scheme,
    required Color background,
    required Color card,
    required Color text,
    required Color secondary,
    required Color border,
  }) {
    final BorderRadius radius = BorderRadius.circular(16);
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: background,
      appBarTheme: AppBarTheme(
        backgroundColor: background,
        foregroundColor: text,
        elevation: 0,
        centerTitle: true,
        titleTextStyle: TextStyle(
          color: text,
          fontSize: 18,
          fontWeight: FontWeight.w700,
        ),
      ),
      cardTheme: CardThemeData(
        color: card,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: radius,
          side: BorderSide(color: border),
        ),
        margin: EdgeInsets.zero,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: card,
        labelStyle: TextStyle(color: secondary),
        hintStyle: TextStyle(color: secondary),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: radius,
          borderSide: BorderSide(color: border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: radius,
          borderSide: BorderSide(color: border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: radius,
          borderSide: BorderSide(color: scheme.primary, width: 1.6),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: scheme.primary,
          foregroundColor: scheme.onPrimary,
          minimumSize: const Size.fromHeight(46),
          textStyle: const TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w700,
          ),
          shape: const StadiumBorder(),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: text,
          backgroundColor: card,
          minimumSize: const Size.fromHeight(46),
          side: BorderSide(color: border),
          textStyle: const TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
          ),
          shape: const StadiumBorder(),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(foregroundColor: scheme.primary),
      ),
      dividerTheme: DividerThemeData(color: border, thickness: 1),
      textTheme: TextTheme(
        headlineSmall: TextStyle(
          color: text,
          fontSize: 24,
          fontWeight: FontWeight.w800,
        ),
        titleLarge: TextStyle(
          color: text,
          fontSize: 20,
          fontWeight: FontWeight.w700,
        ),
        titleMedium: TextStyle(
          color: text,
          fontSize: 16,
          fontWeight: FontWeight.w700,
        ),
        bodyLarge: TextStyle(color: text, fontSize: 16),
        bodyMedium: TextStyle(color: text, fontSize: 14),
        bodySmall: TextStyle(color: secondary, fontSize: 13),
        labelLarge: TextStyle(
          color: text,
          fontSize: 14,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}
