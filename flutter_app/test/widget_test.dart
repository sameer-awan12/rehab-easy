import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rehab_easy/main.dart';
import 'package:rehab_easy/screens/notifications_screen.dart';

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
}
