import 'package:flutter/services.dart';
import 'package:google_sign_in/google_sign_in.dart';

import '../i18n.dart';
import 'api_client.dart';

/// One shared "Sign in with Google" path for Login and Settings
/// (Link Google), so both buttons behave exactly the same.
///
/// How it works:
/// - The app only obtains a Google ID token on the device. The SERVER
///   verifies it (signature, audience, issuer, expiry) and only lets a
///   previously linked existing Admin/Doctor/Patient account in. No new
///   role is ever auto-created and the client secret is never used.
/// - [ApiClient.googleWebClientId] is passed as serverClientId, so the
///   ID token audience is the Web client the server verifies.
/// - Android additionally needs an Android OAuth client registered in
///   Google Cloud for package `com.rehabeasy.rehab_easy` + the signing
///   SHA-1, otherwise Google returns DEVELOPER_ERROR (error 10).
/// - iOS additionally needs an iOS OAuth client for bundle ID
///   `com.rehabeasy.rehabEasy`. Its client ID is a public identifier and
///   is supplied at build time:
///     --dart-define=GOOGLE_IOS_CLIENT_ID=<ios client id>
///   CI also writes it into Info.plist (GIDClientID + reversed-client-ID
///   URL scheme), which the iOS Google SDK requires.
class GoogleAuth {
  GoogleAuth._();

  /// Public iOS OAuth client ID, injected by CI. Empty until the iOS
  /// OAuth client is created in Google Cloud; on Android it is unused.
  static const String iosClientId =
      String.fromEnvironment('GOOGLE_IOS_CLIENT_ID');

  static GoogleSignIn _client() {
    return GoogleSignIn(
      scopes: const <String>['email'],
      serverClientId: ApiClient.googleWebClientId,
      clientId: iosClientId.isEmpty ? null : iosClientId,
    );
  }

  /// Opens the Google account chooser and returns the ID token, or null
  /// when the user cancels. Throws [ApiException] with a specific
  /// English message when Google cannot open or returns no token.
  static Future<String?> signInIdToken() async {
    final GoogleSignIn google = _client();
    try {
      // Always show the account chooser: the Boss may have a personal
      // Google account on the phone and must be able to pick the Rehab
      // Easy account instead of being silently signed in as someone else.
      try {
        await google.signOut();
      } catch (_) {
        // No previous Google session; the chooser still opens below.
      }
      final GoogleSignInAccount? account = await google.signIn();
      if (account == null) return null; // user cancelled
      final GoogleSignInAuthentication auth = await account.authentication;
      final String? idToken = auth.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw ApiException(AppI18n.t('googleCouldNotVerified'));
      }
      return idToken;
    } on ApiException {
      rethrow;
    } on PlatformException catch (e) {
      if (e.code == 'sign_in_canceled' || e.code == 'canceled') return null;
      throw ApiException(AppI18n.t('googleFailed'),
      );
    } catch (_) {
      throw ApiException(AppI18n.t('googleFailed'),
      );
    }
  }
}
