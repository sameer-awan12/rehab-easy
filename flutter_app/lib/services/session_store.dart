import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../models/app_user.dart';
import 'api_client.dart';

/// Session + trusted-device storage in platform secure storage
/// (iOS Keychain / Android Keystore). Tokens are never kept in plain
/// preferences, files, or logs.
class SessionStore {
  SessionStore({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  static const String _tokenKey = 'session_token';
  static const String _deviceTokenKey = 'trusted_device_token';
  static const String _userKey = 'signed_in_user';
  static const String _lastActiveKey = 'last_active_at';

  Future<void> saveAuth(AuthResult result) async {
    await _storage.write(key: _tokenKey, value: result.token);
    if (result.deviceToken != null) {
      await _storage.write(key: _deviceTokenKey, value: result.deviceToken);
    }
    await _storage.write(
        key: _userKey, value: jsonEncode(result.user.toJson()));
    await touch();
  }

  /// Boss's reopen rule: reopen within 1 hour = direct open, no PIN;
  /// after 1 hour = PIN only. Stamped on login/unlock and when the
  /// app is backgrounded/closed.
  Future<void> touch() => _storage.write(
      key: _lastActiveKey,
      value: DateTime.now().millisecondsSinceEpoch.toString());

  Future<DateTime?> lastActive() async {
    final String? raw = await _storage.read(key: _lastActiveKey);
    final int? ms = raw == null ? null : int.tryParse(raw);
    return ms == null ? null : DateTime.fromMillisecondsSinceEpoch(ms);
  }

  Future<String?> token() => _storage.read(key: _tokenKey);

  /// Replace the session token (Change PIN step 1 returns a fresh one).
  Future<void> saveToken(String token) =>
      _storage.write(key: _tokenKey, value: token);

  Future<String?> deviceToken() => _storage.read(key: _deviceTokenKey);

  Future<AppUser?> user() async {
    final String? raw = await _storage.read(key: _userKey);
    if (raw == null) return null;
    try {
      return AppUser.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  /// Logout ends the session but keeps the trusted device, so the
  /// Welcome screen still shows the name and asks only for the PIN.
  Future<void> clearSession() async {
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _lastActiveKey);
  }

  /// "Use another account": forget this device completely. The next
  /// login repeats phone + PIN + OTP.
  Future<void> forgetDevice() async {
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _deviceTokenKey);
    await _storage.delete(key: _userKey);
    await _storage.delete(key: _lastActiveKey);
  }
}
