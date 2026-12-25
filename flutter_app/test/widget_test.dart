import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rehab_easy/main.dart';
import 'package:rehab_easy/models/admin_models.dart';
import 'package:rehab_easy/models/app_user.dart';
import 'package:rehab_easy/models/user_role.dart';
import 'package:rehab_easy/screens/admin_home_screen.dart';
import 'package:rehab_easy/screens/notifications_screen.dart';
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
}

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
