import 'user_role.dart';

/// A signed-in Rehab Easy account, as returned by the server.
/// PIN hashes and Google subject ids never leave the server.
class AppUser {
  const AppUser({
    required this.id,
    required this.role,
    required this.name,
    required this.phone,
    required this.email,
    required this.status,
  });

  final int id;
  final UserRole role;
  final String name;
  final String phone;
  final String email;
  final String status;

  factory AppUser.fromJson(Map<String, dynamic> json) {
    return AppUser(
      id: (json['id'] as num?)?.toInt() ?? 0,
      role: UserRole.values.firstWhere(
        (UserRole r) => r.name == json['role'],
        orElse: () => UserRole.patient,
      ),
      name: (json['name'] as String?) ?? '',
      phone: (json['phone'] as String?) ?? '',
      email: (json['email'] as String?) ?? '',
      status: (json['status'] as String?) ?? '',
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
        'id': id,
        'role': role.name,
        'name': name,
        'phone': phone,
        'email': email,
        'status': status,
      };
}
