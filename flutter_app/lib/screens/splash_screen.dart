import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../i18n.dart';

import '../widgets/app_motion.dart';
import '../widgets/common_widgets.dart';
import 'welcome_screen.dart';

/// Splash: full-name asal logo rises in, ECG trace pulses under it,
/// then the app moves to Welcome. No buttons, no version text, and it
/// follows the phone theme from the first frame.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..forward();
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer(const Duration(milliseconds: 1600), () {
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        appPageRoute<void>(const WelcomeScreen()),
      );
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    // Responsive logo: never wider than the screen (minus the 28px
    // side padding) or too tall for short screens; max 300 as before,
    // so small phones get no overflow/cutting.
    final Size screen = MediaQuery.sizeOf(context);
    final double logoWidth =
        math.min(300.0, math.min(screen.width - 56, screen.height * 0.45));
    final double ecgWidth = math.min(210.0, screen.width - 56);
    final Animation<double> fade =
        CurvedAnimation(parent: _controller, curve: Curves.easeOut);
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 28),
            child: FadeTransition(
              opacity: fade,
              child: ScaleTransition(
                scale: Tween<double>(begin: 0.94, end: 1).animate(fade),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: <Widget>[
                    AppLogoFull(width: logoWidth),
                    const SizedBox(height: 22),
                    EcgLine(
                      width: ecgWidth,
                      height: 34,
                      color: theme.colorScheme.primary,
                    ),
                    const SizedBox(height: 14),
                    Text(
                      context.tr('patientRecordsMadeEasy'),
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 34),
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.6,
                        color: theme.colorScheme.primary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
