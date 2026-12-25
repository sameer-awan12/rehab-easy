import 'dart:math' as math;
import 'dart:ui';

import 'package:flutter/material.dart';
import '../i18n.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

export 'app_motion.dart' hide CountUpText;

/// Real contact targets. The number/email are never shown as text in
/// the UI; only icons open them directly, same as the web.
const String _contactPhone = '+923394126983';
const String _contactEmail = 'rehabeasyapp@gmail.com';
const String _bannerUrl = 'https://sameerawan.online';

Future<void> _openLink(
  BuildContext context,
  Uri uri,
  String failureMessage,
) async {
  bool opened = false;
  try {
    opened = await launchUrl(uri, mode: LaunchMode.externalApplication);
  } catch (_) {
    opened = false;
  }
  if (!opened && context.mounted) {
    showPendingMessage(context, failureMessage);
  }
}

/// Asal R logo asset (assets/logo_r.png, copied from the owner's file).
/// Rounded tile so the logo's black background reads as a deliberate
/// app tile in both light and dark theme.
class AppLogo extends StatelessWidget {
  const AppLogo({super.key, this.size = 64});

  final double size;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return ClipRRect(
      borderRadius: BorderRadius.circular(size * 0.24),
      child: Image.asset(
        Theme.of(context).brightness == Brightness.dark
            ? 'assets/logo_r.png'
            : 'assets/logo_r_light.png',
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder:
            (BuildContext context, Object error, StackTrace? stackTrace) {
          return Container(
            width: size,
            height: size,
            color: scheme.primaryContainer,
            alignment: Alignment.center,
            child: Text(
              'R',
              style: TextStyle(
                color: scheme.primary,
                fontSize: size * 0.52,
                fontWeight: FontWeight.w900,
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Full-name logo asset (assets/logo_full.png) for wide places such as
/// the splash. The source art is centred on black, so cover-cropping
/// the wide frame trims the empty black bands.
class AppLogoFull extends StatelessWidget {
  const AppLogoFull({super.key, this.width = 280});

  final double width;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: SizedBox(
        width: width,
        height: width * 0.42,
        child: Image.asset(
          'assets/logo_full.png',
          fit: BoxFit.cover,
          alignment: Alignment.center,
          errorBuilder:
              (BuildContext context, Object error, StackTrace? stackTrace) {
            return Center(
              child: Text(
                'Rehab Easy',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
            );
          },
        ),
      ),
    );
  }
}

/// Full-width "Sign in with Google" button, one button only, same as web.
/// While [busy] the button is visibly disabled (null onPressed) with a
/// spinner in place of the G, so a tap never looks like nothing happened.
class GoogleSignInButton extends StatelessWidget {
  const GoogleSignInButton({
    super.key,
    required this.onPressed,
    this.busy = false,
    this.height = 46,
  });

  final VoidCallback? onPressed;
  final bool busy;
  final double height;

  @override
  Widget build(BuildContext context) {
    return OutlinedButton(
      onPressed: busy ? null : onPressed,
      style: OutlinedButton.styleFrom(
        minimumSize: Size.fromHeight(height),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: <Widget>[
          if (busy)
            const SizedBox(
              width: 20,
              height: 20,
              child: CircularProgressIndicator(strokeWidth: 2.4),
            )
          else
            const GoogleGLogo(size: 20),
          const SizedBox(width: 12),
          Text(
            context.tr('signInWithGoogle'),
            style: Theme.of(context).textTheme.labelLarge,
          ),
        ],
      ),
    );
  }
}


/// Asal multicolor Google "G" logo, vector se banaya gaya taake har
/// size par saaf dikhe. Text wala G nahi hai.
class GoogleGLogo extends StatelessWidget {
  const GoogleGLogo({super.key, this.size = 20});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(painter: _GoogleGPainter()),
    );
  }
}

class _GoogleGPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final double s = size.width;
    final Rect rect = Rect.fromLTWH(s * 0.08, s * 0.08, s * 0.84, s * 0.84);
    final Paint paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = s * 0.20
      ..strokeCap = StrokeCap.butt;
    // Red top, yellow left, green bottom, blue right (Google colours).
    paint.color = const Color(0xFFEA4335);
    canvas.drawArc(rect, -1.95, 1.55, false, paint);
    paint.color = const Color(0xFFFBBC05);
    canvas.drawArc(rect, 2.35, 1.45, false, paint);
    paint.color = const Color(0xFF34A853);
    canvas.drawArc(rect, 0.95, 1.45, false, paint);
    paint.color = const Color(0xFF4285F4);
    canvas.drawArc(rect, -0.45, 1.05, false, paint);
    // Blue cross bar of the G.
    final Paint bar = Paint()..color = const Color(0xFF4285F4);
    canvas.drawRect(
      Rect.fromLTWH(s * 0.50, s * 0.42, s * 0.50, s * 0.18),
      bar,
    );
  }

  @override
  bool shouldRepaint(_GoogleGPainter oldDelegate) => false;
}

/// Pakistan flag as a drawn image (emoji nahi): white stripe, green
/// field, white crescent aur star.
class PakistanFlag extends StatelessWidget {
  const PakistanFlag({super.key, this.width = 24, this.height = 16});

  final double width;
  final double height;

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(3),
      child: SizedBox(
        width: width,
        height: height,
        child: CustomPaint(painter: _PakistanFlagPainter()),
      ),
    );
  }
}

class _PakistanFlagPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final double w = size.width;
    final double h = size.height;
    canvas.drawRect(
      Rect.fromLTWH(0, 0, w, h),
      Paint()..color = const Color(0xFF01411C),
    );
    canvas.drawRect(
      Rect.fromLTWH(0, 0, w * 0.25, h),
      Paint()..color = Colors.white,
    );
    final Offset centre = Offset(w * 0.64, h * 0.52);
    canvas.drawCircle(centre, h * 0.30, Paint()..color = Colors.white);
    canvas.drawCircle(
      centre + Offset(h * 0.11, -h * 0.07),
      h * 0.26,
      Paint()..color = const Color(0xFF01411C),
    );
    // Five-point star.
    final Path star = Path();
    final Offset sc = Offset(w * 0.76, h * 0.30);
    final double outer = h * 0.13;
    final double inner = h * 0.055;
    for (int i = 0; i < 10; i++) {
      final double radius = i.isEven ? outer : inner;
      final double angle = -1.5708 + i * 0.6283;
      final Offset point = Offset(
        sc.dx + radius * math.cos(angle),
        sc.dy + radius * math.sin(angle),
      );
      if (i == 0) {
        star.moveTo(point.dx, point.dy);
      } else {
        star.lineTo(point.dx, point.dy);
      }
    }
    star.close();
    canvas.drawPath(star, Paint()..color = Colors.white);
  }


  @override
  bool shouldRepaint(_PakistanFlagPainter oldDelegate) => false;
}

/// Left-aligned form label above an input.
class FieldLabel extends StatelessWidget {
  const FieldLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Text(
        text,
        style: TextStyle(
          color: Theme.of(context).colorScheme.onSurfaceVariant,
          fontSize: 13,
          fontWeight: FontWeight.w600,
          letterSpacing: 0.2,
        ),
      ),
    );
  }
}

/// "or" divider between the primary button and Google, same as web.
class OrDivider extends StatelessWidget {
  const OrDivider({super.key});

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Row(
      children: <Widget>[
        const Expanded(child: Divider()),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Text(context.tr('orDivider'), style: theme.textTheme.bodySmall),
        ),
        const Expanded(child: Divider()),
      ],
    );
  }
}

/// Empty state shown instead of any fake/seed data.
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(icon, size: 40, color: theme.colorScheme.primary),
            const SizedBox(height: 12),
            Text(
              title,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              message,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodySmall,
            ),
            if (actionLabel != null && onAction != null) ...<Widget>[
              const SizedBox(height: 16),
              FilledButton(onPressed: onAction, child: Text(actionLabel!)),
            ],
          ],
        ),
      ),
    );
  }
}

/// Shows a plain message; used when an external app cannot open so the
/// UI never pretends a tap succeeded.
void showPendingMessage(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(message), behavior: SnackBarBehavior.floating),
  );
}

class BottomNavItem {
  const BottomNavItem({required this.icon, required this.label});

  final IconData icon;
  final String label;
}

/// Liquid-glass bottom navigation: floating frosted bar, and the active
/// tab is visibly bigger (30 icon, bold label, teal gradient pill that
/// springs to the new tab), same as the web.
class AppBottomNav extends StatelessWidget {
  const AppBottomNav({
    super.key,
    required this.items,
    required this.currentIndex,
    required this.onTap,
  });

  final List<BottomNavItem> items;
  final int currentIndex;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    final ColorScheme scheme = theme.colorScheme;
    final bool dark = theme.brightness == Brightness.dark;
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 6, 14, 10),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(28),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
            child: Container(
              decoration: BoxDecoration(
                color: scheme.surface.withValues(alpha: dark ? 0.72 : 0.78),
                borderRadius: BorderRadius.circular(28),
                border: Border.all(
                  color: Colors.white.withValues(alpha: dark ? 0.14 : 0.55),
                ),
                boxShadow: <BoxShadow>[
                  BoxShadow(
                    color: Colors.black.withValues(alpha: dark ? 0.35 : 0.10),
                    blurRadius: 24,
                    offset: const Offset(0, 8),
                  ),
                ],
              ),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
              child: Row(
                children: <Widget>[
                  for (int i = 0; i < items.length; i++)
                    Expanded(
                      child: InkWell(
                        onTap: () => onTap(i),
                        borderRadius: BorderRadius.circular(22),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 300),
                          curve: Curves.easeOutBack,
                          padding: EdgeInsets.symmetric(
                            vertical: i == currentIndex ? 9 : 6,
                          ),
                          decoration: BoxDecoration(
                            gradient: i == currentIndex
                                ? LinearGradient(
                                    colors: <Color>[
                                      scheme.primary,
                                      scheme.primary
                                          .withValues(alpha: 0.82),
                                    ],
                                  )
                                : null,
                            color: i == currentIndex
                                ? null
                                : Colors.transparent,
                            borderRadius: BorderRadius.circular(22),
                          ),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              AnimatedScale(
                                scale: i == currentIndex ? 1.18 : 1,
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeOutBack,
                                child: Icon(
                                  items[i].icon,
                                  size: i == currentIndex ? 30 : 22,
                                  color: i == currentIndex
                                      ? scheme.onPrimary
                                      : scheme.onSurfaceVariant,
                                ),
                              ),
                              const SizedBox(height: 2),
                              // Long translations shrink to fit instead
                              // of being cut with an ellipsis.
                              FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Text(
                                  items[i].label,
                                  maxLines: 1,
                                  softWrap: false,
                                  style: TextStyle(
                                    fontSize: i == currentIndex ? 13 : 11,
                                    fontWeight: i == currentIndex
                                        ? FontWeight.w800
                                        : FontWeight.w500,
                                    color: i == currentIndex
                                        ? scheme.onPrimary
                                        : scheme.onSurfaceVariant,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Contact icons only (WhatsApp / Call / Email). Tapping opens the real
/// app directly; the number and email text are never displayed.
class ContactIconRow extends StatelessWidget {
  const ContactIconRow({super.key, this.compact = false});

  final bool compact;

  @override
  Widget build(BuildContext context) {
    final double size = compact ? 40 : 48;
    Widget button({
      required IconData icon,
      required String tooltip,
      required VoidCallback onPressed,
    }) {
      return SizedBox(
        width: size,
        height: size,
        child: IconButton.filledTonal(
          onPressed: onPressed,
          icon: Icon(icon, size: compact ? 20 : 23),
          tooltip: tooltip,
        ),
      );
    }

    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: <Widget>[
        button(
          icon: Icons.chat_outlined,
          tooltip: context.tr('whatsapp'),
          onPressed: () => _openLink(
            context,
            Uri.parse('https://wa.me/923394126983'),
            AppI18n.t('whatsappOpenFailed'),
          ),
        ),
        const SizedBox(width: 16),
        button(
          icon: Icons.call_outlined,
          tooltip: context.tr('call'),
          onPressed: () => _openLink(
            context,
            Uri(scheme: 'tel', path: _contactPhone),
            AppI18n.t('callOpenFailed'),
          ),
        ),
        const SizedBox(width: 16),
        button(
          icon: Icons.mail_outline,
          tooltip: context.tr('email'),
          onPressed: () => _openLink(
            context,
            Uri(scheme: 'mailto', path: _contactEmail),
            AppI18n.t('emailOpenFailed'),
          ),
        ),
      ],
    );
  }
}

/// Front page + Settings banner, same as web: only "Contact us" is
/// underlined (the full stop is not) and it opens the real page.
class ContactBanner extends StatelessWidget {
  const ContactBanner({super.key, this.height = 48});

  final double height;

  @override
  Widget build(BuildContext context) {
    final bool dark = Theme.of(context).brightness == Brightness.dark;
    final Color fg = dark ? const Color(0xFFF1F5F9) : const Color(0xFF1E293B);
    return Container(
      // Min-height only: long translations wrap onto a second line
      // instead of being cut off with an ellipsis.
      constraints: BoxConstraints(minHeight: height),
      alignment: Alignment.center,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: dark ? const Color(0xFF123B38) : const Color(0xFFCCFBF1),
        borderRadius: BorderRadius.circular(99),
      ),
      child: RichText(
        textAlign: TextAlign.center,
        maxLines: 2,
        softWrap: true,
        text: TextSpan(
          style: TextStyle(color: fg, fontSize: 13.5, fontWeight: FontWeight.w700),
          children: <InlineSpan>[
            TextSpan(text: context.tr('wantAppLike') + ' '),
            WidgetSpan(
              alignment: PlaceholderAlignment.baseline,
              baseline: TextBaseline.alphabetic,
              child: GestureDetector(
                onTap: () => _openLink(
                  context,
                  Uri.parse(_bannerUrl),
                  AppI18n.t('contactPageFailed'),
                ),
                child: Text(
                  context.tr('contactUsLower'),
                  style: TextStyle(
                    color: fg,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w700,
                    decoration: TextDecoration.underline,
                    decorationColor: fg,
                  ),
                ),
              ),
            ),
            const TextSpan(text: '.'),
          ],
        ),
      ),
    );
  }
}

/// Rounded icon input decoration, same on every auth screen like web:
/// left icon in teal, soft border, teal focus ring, specific error text.
InputDecoration appInputDecoration(
  BuildContext context, {
  String? hintText,
  IconData? icon,
  String? errorText,
  bool dense = false,
}) {
  final ThemeData theme = Theme.of(context);
  final BorderRadius radius = BorderRadius.circular(16);
  return InputDecoration(
    hintText: hintText,
    errorText: errorText,
    counterText: '',
    prefixIcon: icon == null
        ? null
        : Icon(icon, size: 21, color: theme.colorScheme.primary),
    filled: true,
    fillColor: theme.colorScheme.surface,
    contentPadding: EdgeInsets.symmetric(horizontal: 16, vertical: dense ? 11 : 15),
    border: OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: theme.colorScheme.outline),
    ),
    enabledBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: theme.colorScheme.outline),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: theme.colorScheme.primary, width: 1.6),
    ),
    errorBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: theme.colorScheme.error),
    ),
    focusedErrorBorder: OutlineInputBorder(
      borderRadius: radius,
      borderSide: BorderSide(color: theme.colorScheme.error, width: 1.6),
    ),
  );
}

/// PIN input with lock icon and show/hide eye, digits only, 4-8 long.
/// Same field on Welcome, Login, Sign Up OTP and Forgot PIN.
class PinField extends StatefulWidget {
  const PinField({
    super.key,
    required this.controller,
    this.hintText = '',
    this.errorText,
    this.onSubmitted,
    this.textAlign = TextAlign.left,
    this.dense = false,
  });

  final TextEditingController controller;
  final String hintText;
  final String? errorText;
  final ValueChanged<String>? onSubmitted;
  final TextAlign textAlign;
  final bool dense;

  @override
  State<PinField> createState() => _PinFieldState();
}

class _PinFieldState extends State<PinField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: widget.controller,
      keyboardType: TextInputType.number,
      obscureText: _obscure,
      maxLength: 8,
      textAlign: widget.textAlign,
      inputFormatters: <TextInputFormatter>[
        FilteringTextInputFormatter.digitsOnly,
      ],
      decoration: appInputDecoration(
        context,
        hintText: widget.hintText,
        icon: Icons.key_outlined,
        errorText: widget.errorText,
        dense: widget.dense,
      ).copyWith(
        suffixIcon: IconButton(
          onPressed: () => setState(() => _obscure = !_obscure),
          icon: Icon(
            _obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined,
            size: 21,
          ),
          tooltip: _obscure ? context.tr('showPin') : context.tr('hidePin'),
        ),
      ),
      onSubmitted: widget.onSubmitted,
    );
  }
}

/// Full logo alias (splash/welcome) over [AppLogoFull].
class FullLogo extends StatelessWidget {
  const FullLogo({super.key, this.width = 230});

  final double width;

  @override
  Widget build(BuildContext context) => AppLogoFull(width: width);
}

/// Shimmering skeleton placeholder while real data loads (web).
/// Usage: const SkeletonBox(height: 52) / const SkeletonList()
class SkeletonBox extends StatefulWidget {
  const SkeletonBox({
    super.key,
    this.width = double.infinity,
    this.height = 16,
    this.radius = 10,
  });

  final double width;
  final double height;
  final double radius;

  @override
  State<SkeletonBox> createState() => _SkeletonBoxState();
}

class _SkeletonBoxState extends State<SkeletonBox>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1100),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return AnimatedBuilder(
      animation: _controller,
      builder: (BuildContext context, Widget? child) {
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.radius),
            color: Color.lerp(
              scheme.primaryContainer,
              scheme.outline,
              _controller.value * 0.55,
            ),
          ),
        );
      },
    );
  }
}

/// Skeleton rows for list screens while loading.
class SkeletonList extends StatelessWidget {
  const SkeletonList({super.key, this.rows = 4});

  final int rows;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        for (int i = 0; i < rows; i++) ...<Widget>[
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  SkeletonBox(width: 150, height: 16),
                  SizedBox(height: 10),
                  SkeletonBox(width: 220, height: 12),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
        ],
      ],
    );
  }
}

// --------------------------------------------------------------- languages
/// One of the web app's 16 languages (same codes and native names as
/// web i18n RE.LANGUAGES), used by the Settings language picker. The
/// choice is saved on the device and mirrored to the server via
/// `updatesettings`; until translation tables land, app text stays in
/// English and Settings says so honestly.
class AppLanguage {
  const AppLanguage(this.code, this.name);

  final String code;
  final String name;
}

const List<AppLanguage> kAppLanguages = <AppLanguage>[
  AppLanguage('en', 'English'),
  AppLanguage('ur', 'اردو'),
  AppLanguage('roman', 'Roman Urdu'),
  AppLanguage('ar', 'العربية'),
  AppLanguage('hi', 'हिन्दी'),
  AppLanguage('pa', 'ਪੰਜਾਬੀ'),
  AppLanguage('ps', 'پښتو'),
  AppLanguage('sd', 'سنڌي'),
  AppLanguage('bn', 'বাংলা'),
  AppLanguage('tr', 'Türkçe'),
  AppLanguage('fa', 'فارسی'),
  AppLanguage('es', 'Español'),
  AppLanguage('fr', 'Français'),
  AppLanguage('de', 'Deutsch'),
  AppLanguage('zh', '中文'),
  AppLanguage('ru', 'Русский'),
];

String languageNameForCode(String code) {
  for (final AppLanguage language in kAppLanguages) {
    if (language.code == code) return language.name;
  }
  return 'English';
}

/// Mint dotted background behind auth screens, same as web.
class DottedBackground extends StatelessWidget {
  const DottedBackground({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final bool dark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: dark
              ? const <Color>[Color(0xFF0E1317), Color(0xFF121A1F)]
              : const <Color>[Color(0xFFF6FAFA), Color(0xFFEDF4F4)],
        ),
      ),
      child: CustomPaint(
        painter: _DotsPainter(dark: dark),
        child: child,
      ),
    );
  }
}

class _DotsPainter extends CustomPainter {
  const _DotsPainter({required this.dark});
  final bool dark;
  @override
  void paint(Canvas canvas, Size size) {
    final Paint paint = Paint()
      ..color = (dark ? Colors.white : const Color(0xFF0F766E))
          .withValues(alpha: 0.07);
    for (double y = 10; y < size.height; y += 22) {
      for (double x = 10; x < size.width; x += 22) {
        canvas.drawCircle(Offset(x, y), 1.1, paint);
      }
    }
  }
  @override
  bool shouldRepaint(_DotsPainter oldDelegate) => oldDelegate.dark != dark;
}
