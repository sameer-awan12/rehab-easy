import '../i18n.dart';

/// The three Rehab Easy roles. Admin accounts are created by the owner,
/// never through public sign-up.
enum UserRole { admin, doctor, patient }

extension UserRoleLabel on UserRole {
  String get label {
    switch (this) {
      case UserRole.admin:
        return AppI18n.t('admin');
      case UserRole.doctor:
        return AppI18n.t('doctor');
      case UserRole.patient:
        return AppI18n.t('patient');
    }
  }
}
