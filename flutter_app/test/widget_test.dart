import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rehab_easy/main.dart';
import 'package:rehab_easy/models/admin_models.dart';
import 'package:rehab_easy/models/app_user.dart';
import 'package:rehab_easy/models/user_role.dart';
import 'package:rehab_easy/screens/admin_home_screen.dart';
import 'package:rehab_easy/screens/notifications_screen.dart';
import 'package:rehab_easy/screens/otp_screen.dart';
import 'package:rehab_easy/screens/settings_screen.dart';
import 'package:rehab_easy/screens/splash_screen.dart';
import 'package:rehab_easy/services/phone_normalize.dart';
import 'package:rehab_easy/services/admin_api.dart';
import 'package:rehab_easy/services/session_store.dart';
import 'package:rehab_easy/widgets/common_widgets.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  // No trusted device / saved session in tests: secure storage empty.
  TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
      .setMockMethodCallHandler(
    const MethodChannel('plugins.it_nomads.com/flutter_secure_storage'),
    (MethodCall call) async => null,
  );

  testWidgets(
      'Splash opens the Login front form (no Unlock, no Queries)',
      (WidgetTester tester) async {
    await tester.pumpWidget(const RehabEasyApp());
    // Splash first.
    expect(find.text('Patient records, made easy'), findsOneWidget);

    // Splash timer (1.6s) -> Welcome; with no trusted device saved,
    // the front form is Login (heading + button), PIN field included.
    await tester.pump(const Duration(seconds: 2));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Login'), findsWidgets);
    expect(find.text('Phone'), findsOneWidget);
    expect(find.text('PIN'), findsOneWidget);
    // Stale labels that must never come back on the front form.
    expect(find.text('Unlock'), findsNothing);
    expect(find.text('Queries'), findsNothing);
  });

  testWidgets('Notifications shows an honest empty state',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: NotificationsScreen(items: <AppNotification>[]),
      ),
    );
    expect(find.text('Notifications'), findsOneWidget);
    expect(find.text('No notifications'), findsOneWidget);
  });

  testWidgets('Notifications lists derived items with a badge count',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: NotificationsBell(count: 2, onPressed: () {}),
        ),
      ),
    );
    expect(find.text('2'), findsOneWidget);

    await tester.pumpWidget(
      const MaterialApp(
        home: NotificationsScreen(
          items: <AppNotification>[
            AppNotification(
              icon: Icons.hourglass_empty_outlined,
              title: 'Doctor waiting for approval',
              message: 'Dr Example',
            ),
          ],
        ),
      ),
    );
    expect(find.text('Doctor waiting for approval'), findsOneWidget);
    expect(find.text('Dr Example'), findsOneWidget);
  });

  testWidgets('Design fixes: dots left, real G logo, flag image',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              ProgressDots(total: 2, current: 0),
              GoogleGLogo(size: 20),
              PakistanFlag(width: 24, height: 16),
            ],
          ),
        ),
      ),
    );
    expect(find.byType(GoogleGLogo), findsOneWidget);
    expect(find.byType(PakistanFlag), findsOneWidget);
    final double dotsLeft =
        tester.getTopLeft(find.byType(ProgressDots)).dx;
    final double firstDotLeft = tester
        .getTopLeft(find.byType(AnimatedContainer).first)
        .dx;
    expect(firstDotLeft, dotsLeft);
  });

  testWidgets('Admin Patients tab opens on Patients (initialTab 1)',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: AdminHomeScreen(
          user: const AppUser(
            id: 1,
            role: UserRole.admin,
            name: 'Sameer',
            phone: '',
            email: '',
            status: 'active',
          ),
          api: _FakeAdminApi(),
          store: _FakeSessionStore(),
          initialTab: 1,
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    final TabController controller =
        DefaultTabController.of(tester.element(find.byType(TabBar)));
    expect(controller.index, 1);
  });
  test('Phone normalize: 03 / +92 / 92 / bare all become +92', () {
    expect(normalizePhone('0333 1234567'), '+923331234567');
    expect(normalizePhone('+92 333 1234567'), '+923331234567');
    expect(normalizePhone('923331234567'), '+923331234567');
    expect(normalizePhone('00923331234567'), '+923331234567');
    expect(normalizePhone('3331234567'), '+923331234567');
    expect(normalizePhone('03abc1234567'), isNull);
    expect(normalizePhone('123'), isNull);
    expect(normalizePhone(''), isNull);
  });

  testWidgets('OTP paste fills all boxes; backspace steps back',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: OtpScreen(mode: OtpMode.signup, phone: '+923331234567'),
      ),
    );
    await tester.pump();
    final Finder boxes = find.byType(TextField);
    // Paste the whole code into the first box.
    await tester.enterText(boxes.first, '123456');
    await tester.pump();
    for (int i = 0; i < 6; i++) {
      final TextField field = tester.widget<TextField>(boxes.at(i));
      expect(field.controller!.text, '${i + 1}');
    }
    // Signup mode: PIN field appears once the code is complete.
    expect(find.byType(PinField), findsOneWidget);
    // Clear box 3, backspace there moves focus to box 2.
    await tester.tap(boxes.at(2));
    await tester.enterText(boxes.at(2), '');
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.backspace);
    await tester.pump();
    final TextField second = tester.widget<TextField>(boxes.at(1));
    expect(second.focusNode!.hasFocus, isTrue);
  });

  testWidgets('Settings has a Queries tile opening the Queries form',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: SettingsScreen(
          user: AppUser(
            id: 2,
            role: UserRole.patient,
            name: 'Test Patient',
            phone: '+923331234567',
            email: 'patient@example.com',
            status: 'active',
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.scrollUntilVisible(find.text('Queries'), 120);
    expect(find.text('Queries'), findsOneWidget);
    await tester.tap(find.text('Queries'));
    await tester.pumpAndSettle();
    expect(find.text('Reason of Contact'), findsOneWidget);
  });

  testWidgets('Splash logo fits a 320dp-wide phone',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(const MaterialApp(home: SplashScreen()));
    await tester.pump();
    expect(tester.takeException(), isNull);
    final Size logo = tester.getSize(find.byType(AppLogoFull));
    expect(logo.width, lessThanOrEqualTo(264));
    // Let the splash timer fire so no timer is left pending.
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('Contact banner wraps, nav label shrinks (no cutting)',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: SizedBox(width: 320, child: ContactBanner()),
          bottomNavigationBar: AppBottomNav(
            items: <BottomNavItem>[
              BottomNavItem(icon: Icons.home_outlined, label: 'Startseite'),
              BottomNavItem(
                  icon: Icons.settings_outlined, label: 'Einstellungen'),
            ],
            currentIndex: 1,
            onTap: _ignoreTap,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(tester.takeException(), isNull);
    final RichText banner = tester.widget<RichText>(
      find.descendant(
          of: find.byType(ContactBanner), matching: find.byType(RichText)),
    );
    expect(banner.maxLines, 2);
    expect(banner.overflow, isNot(TextOverflow.ellipsis));
  });
}

void _ignoreTap(int index) {}

class _FakeAdminApi extends AdminApi {
  @override
  Future<List<AdminDoctor>> listDoctors(String token) async =>
      <AdminDoctor>[];
  @override
  Future<List<AdminPatient>> listPatients(String token) async =>
      <AdminPatient>[];
  @override
  Future<List<AdminQuery>> listQueries(String token) async =>
      <AdminQuery>[];
  @override
  Future<List<LoginActivityEntry>> loginActivity(String token, {String search = '', String filter = '', int limit = 200}) async =>
      <LoginActivityEntry>[];
}

class _FakeSessionStore extends SessionStore {
  @override
  Future<String?> token() async => 'test-token';
}
