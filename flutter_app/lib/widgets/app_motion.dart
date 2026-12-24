import 'dart:ui' as ui;
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../i18n.dart';


/// Shared motion + header pieces so every screen moves like the web app:
/// slate curved header, ECG line, page transitions, count-up numbers,
/// wrong-PIN/OTP shake, and spinner-to-check buttons.

/// Page transition used everywhere: soft fade + rise + tiny scale,
/// 280 ms in / 220 ms out, calm like the web.
PageRoute<T> appPageRoute<T>(Widget page) {
  return PageRouteBuilder<T>(
    transitionDuration: const Duration(milliseconds: 280),
    reverseTransitionDuration: const Duration(milliseconds: 220),
    pageBuilder: (BuildContext context, Animation<double> animation,
            Animation<double> secondaryAnimation) =>
        page,
    transitionsBuilder: (BuildContext context, Animation<double> animation,
        Animation<double> secondaryAnimation, Widget child) {
      return _transition(animation, child);
    },
  );
}

Widget _transition(Animation<double> animation, Widget child) {
  final Animation<double> curved =
      CurvedAnimation(parent: animation, curve: Curves.easeOutCubic);
  return FadeTransition(
    opacity: curved,
    child: SlideTransition(
      position: Tween<Offset>(
        begin: const Offset(0, 0.04),
        end: Offset.zero,
      ).animate(curved),
      child: ScaleTransition(
        scale: Tween<double>(begin: 0.985, end: 1).animate(curved),
        child: child,
      ),
    ),
  );
}

/// Same transition for routes created by the framework itself.
class AppPageTransitionsBuilder extends PageTransitionsBuilder {
  const AppPageTransitionsBuilder();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    return _transition(animation, child);
  }
}

/// Slate curved header: deep slate gradient, curved bottom edge, teal
/// ECG trace along the curve, real R logo, centered white title.
/// Used on Welcome / Login / Sign Up / OTP so the family looks like web.
class SlateCurvedHeader extends StatelessWidget {
  const SlateCurvedHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.showBack = false,
    this.logoSize = 44,
    this.dense = false,
  });

  /// Kept for call-site compatibility; the web header itself shows only
  /// logo + wordmark + tagline, the screen title sits below it.
  final String title;
  final String? subtitle;
  final bool showBack;
  final double logoSize;

  /// Shorter paddings/gaps for small-height phones (Login one-page
  /// fit). Same colours, curve, circular R and text; only air shrinks.
  final bool dense;

  @override
  Widget build(BuildContext context) {
    return ClipPath(
      clipper: const _HeaderCurveClipper(),
      child: Container(
        width: double.infinity,
        color: const Color(0xFF0F2E2B),
        child: Stack(
          children: <Widget>[
            // Big teal circle cropped at the top-right, exactly like web.
            Positioned(
              right: -70,
              top: -95,
              child: Container(
                width: 210,
                height: 210,
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  color: Color(0xFF16423E),
                ),
              ),
            ),
            SafeArea(
              bottom: false,
              child: Padding(
                padding: EdgeInsets.fromLTRB(24, dense ? 10 : 18, 24, dense ? 22 : 42),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        if (showBack)
                          IconButton(
                            onPressed: () =>
                                Navigator.of(context).maybePop(),
                            icon: const Icon(Icons.arrow_back,
                                color: Colors.white),
                            tooltip: context.tr('back'),
                            padding: EdgeInsets.zero,
                            constraints: const BoxConstraints(
                                minWidth: 36, minHeight: 44),
                          ),
                        Container(
                          width: 44,
                          height: 44,
                          decoration: const BoxDecoration(
                            color: Colors.white,
                            shape: BoxShape.circle,
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: Image.asset(
                            'assets/logo_r_light.png',
                            fit: BoxFit.cover,
                            errorBuilder: (BuildContext context, Object error,
                                    StackTrace? stackTrace) =>
                                const Center(
                              child: Text('R',
                                  style: TextStyle(
                                      color: Color(0xFF0F766E),
                                      fontWeight: FontWeight.w900)),
                            ),
                          ),
                        ),
                      ],
                    ),
                    SizedBox(height: dense ? 8 : 14),
                    const Text(
                      'REHAB EASY',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 5.5,
                      ),
                    ),
                    SizedBox(height: dense ? 3 : 5),
                    Text(
                      subtitle ?? context.tr('tagline'),
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.62),
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HeaderCurveClipper extends CustomClipper<Path> {
  const _HeaderCurveClipper();

  @override
  Path getClip(Size size) {
    // Web: border-radius 0 0 46% 12px — small curve bottom-left,
    // huge sweep rising to the bottom-right.
    final Path path = Path()
      ..lineTo(0, size.height - 14)
      ..quadraticBezierTo(0, size.height, 14, size.height)
      ..cubicTo(
        size.width * 0.45,
        size.height,
        size.width * 0.72,
        size.height - 6,
        size.width,
        size.height - 52,
      )
      ..lineTo(size.width, 0)
      ..close();
    return path;
  }

  @override
  bool shouldReclip(_HeaderCurveClipper oldClipper) => false;
}

/// Animated ECG trace: a bright pulse travels along a faint line.
class EcgLine extends StatefulWidget {
  const EcgLine({
    super.key,
    this.width = 180,
    this.height = 28,
    this.color = const Color(0xFF2DD4BF),
  });

  final double width;
  final double height;
  final Color color;

  @override
  State<EcgLine> createState() => _EcgLineState();
}

class _EcgLineState extends State<EcgLine>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1700),
  )..repeat();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: widget.width,
      height: widget.height,
      child: AnimatedBuilder(
        animation: _controller,
        builder: (BuildContext context, Widget? child) {
          return CustomPaint(
            painter: _EcgPainter(
              progress: _controller.value,
              color: widget.color,
            ),
          );
        },
      ),
    );
  }
}

class _EcgPainter extends CustomPainter {
  const _EcgPainter({required this.progress, required this.color});

  final double progress;
  final Color color;

  Path _trace(Size size) {
    final double mid = size.height / 2;
    final List<Offset> points = <Offset>[
      Offset(0, mid),
      Offset(size.width * 0.30, mid),
      Offset(size.width * 0.38, mid - size.height * 0.18),
      Offset(size.width * 0.46, mid + size.height * 0.30),
      Offset(size.width * 0.54, mid - size.height * 0.95),
      Offset(size.width * 0.62, mid + size.height * 0.42),
      Offset(size.width * 0.68, mid),
      Offset(size.width, mid),
    ];
    final Path path = Path()..moveTo(points.first.dx, points.first.dy);
    for (final Offset point in points.skip(1)) {
      path.lineTo(point.dx, point.dy);
    }
    return path;
  }

  @override
  void paint(Canvas canvas, Size size) {
    final Path trace = _trace(size);
    canvas.drawPath(
      trace,
      Paint()
        ..color = color.withValues(alpha: 0.25)
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
    final ui.PathMetric metric = trace.computeMetrics().first;
    final double head = metric.length * progress;
    final double tail = math.max(0, head - metric.length * 0.32);
    canvas.drawPath(
      metric.extractPath(tail, head),
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.4
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round,
    );
    final ui.Tangent? tangent = metric.getTangentForOffset(head);
    if (tangent != null) {
      canvas.drawCircle(
        tangent.position,
        3.2,
        Paint()..color = color,
      );
    }
  }

  @override
  bool shouldRepaint(_EcgPainter oldDelegate) =>
      oldDelegate.progress != progress || oldDelegate.color != color;
}

/// Shakes its child once whenever [trigger] changes. Used for a wrong
/// PIN / wrong OTP code, exactly like the web.
class ShakeWidget extends StatefulWidget {
  const ShakeWidget({super.key, required this.trigger, required this.child});

  final int trigger;
  final Widget child;

  @override
  State<ShakeWidget> createState() => _ShakeWidgetState();
}

class _ShakeWidgetState extends State<ShakeWidget>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 420),
  );

  @override
  void didUpdateWidget(ShakeWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.trigger != oldWidget.trigger) {
      _controller.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (BuildContext context, Widget? child) {
        final double t = _controller.value;
        final double dx = math.sin(t * math.pi * 4) * 10 * (1 - t);
        return Transform.translate(offset: Offset(dx, 0), child: child);
      },
      child: widget.child,
    );
  }
}

/// Number that counts up from 0 to [value] when it appears or changes.
/// Real loaded counts only; never fake numbers.
class CountUpText extends StatelessWidget {
  const CountUpText({
    super.key,
    required this.value,
    this.style,
    this.textAlign = TextAlign.center,
  });

  final int value;
  final TextStyle? style;
  final TextAlign textAlign;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: value.toDouble()),
      duration: const Duration(milliseconds: 750),
      curve: Curves.easeOutCubic,
      builder: (BuildContext context, double current, Widget? child) {
        return Text(
          '${current.round()}',
          textAlign: textAlign,
          style: style,
        );
      },
    );
  }
}

/// Primary button with the web spinner-to-check motion: label, then a
/// spinner while busy, then a popping check on success.
class BusyCheckButton extends StatelessWidget {
  const BusyCheckButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.success = false,
    this.height = 46,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  final bool success;
  final double height;

  @override
  Widget build(BuildContext context) {
    final Color onPrimary = Theme.of(context).colorScheme.onPrimary;
    Widget child;
    if (success) {
      child = TweenAnimationBuilder<double>(
        key: const ValueKey<String>('check'),
        tween: Tween<double>(begin: 0.4, end: 1),
        duration: const Duration(milliseconds: 320),
        curve: Curves.elasticOut,
        builder: (BuildContext context, double scale, Widget? inner) {
          return Transform.scale(scale: scale, child: inner);
        },
        child: Icon(Icons.check_circle, color: onPrimary, size: 26),
      );
    } else if (busy) {
      child = SizedBox(
        key: const ValueKey<String>('spinner'),
        width: 22,
        height: 22,
        child: CircularProgressIndicator(
          strokeWidth: 2.6,
          color: onPrimary,
        ),
      );
    } else {
      child = Text(label, key: const ValueKey<String>('label'));
    }
    return FilledButton(
      onPressed: (busy || success) ? null : onPressed,
      style: FilledButton.styleFrom(
        minimumSize: Size.fromHeight(height),
      ),
      child: AnimatedSwitcher(
        duration: const Duration(milliseconds: 220),
        child: child,
      ),
    );
  }
}

/// Short alias used by the screens for the shared page transition.
PageRoute<T> appRoute<T>(Widget page) => appPageRoute<T>(page);

/// Compact slate header used on Login / Sign Up (title only, smaller
/// logo) and the full header elsewhere. Same curved slate + ECG.
class SlateHeader extends StatelessWidget {
  const SlateHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.compact = false,
    this.showBack = false,
    this.dense = false,
  });

  final String title;
  final String? subtitle;
  final bool compact;
  final bool showBack;
  final bool dense;

  @override
  Widget build(BuildContext context) {
    return SlateCurvedHeader(
      title: title,
      subtitle: subtitle,
      showBack: showBack,
      logoSize: compact ? 44 : 52,
      dense: dense,
    );
  }
}

/// Step dots (Sign Up step 1 of 2, OTP step 2 of 2), web style: the
/// current dot stretches into a teal pill.
class ProgressDots extends StatelessWidget {
  const ProgressDots({super.key, required this.total, required this.current});

  final int total;
  final int current;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: <Widget>[
        for (int i = 0; i < total; i++)
          AnimatedContainer(
            duration: const Duration(milliseconds: 300),
            curve: Curves.easeOut,
            margin: const EdgeInsets.symmetric(horizontal: 3),
            width: i == current ? 26 : 9,
            height: 9,
            decoration: BoxDecoration(
              color: i == current ? scheme.primary : scheme.outline,
              borderRadius: BorderRadius.circular(99),
            ),
          ),
      ],
    );
  }
}

/// Spinner-to-check: spins while working, pops into a teal check when
/// [done]. Used on OTP / success moments, same as the web.
class SuccessCheck extends StatelessWidget {
  const SuccessCheck({super.key, required this.done, this.size = 52});

  final bool done;
  final double size;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return SizedBox(
      width: size,
      height: size,
      child: AnimatedSwitcher(
        duration: const Duration(milliseconds: 260),
        child: done
            ? TweenAnimationBuilder<double>(
                key: const ValueKey<String>('done'),
                tween: Tween<double>(begin: 0.4, end: 1),
                duration: const Duration(milliseconds: 380),
                curve: Curves.elasticOut,
                builder:
                    (BuildContext context, double scale, Widget? child) {
                  return Transform.scale(scale: scale, child: child);
                },
                child: Container(
                  width: size,
                  height: size,
                  decoration: BoxDecoration(
                    color: scheme.primary,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(Icons.check,
                      color: scheme.onPrimary, size: size * 0.58),
                ),
              )
            : Padding(
                key: const ValueKey<String>('busy'),
                padding: EdgeInsets.all(size * 0.18),
                child: CircularProgressIndicator(
                  strokeWidth: 3,
                  color: scheme.primary,
                ),
              ),
      ),
    );
  }
}
