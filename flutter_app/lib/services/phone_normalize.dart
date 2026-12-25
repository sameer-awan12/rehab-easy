/// Phone normalisation, same idea as web `normPhone` (auth.js):
/// 03…, +92…, 92…, 0092… and a bare 3… number all become the one
/// server format +92…. Letters (or a stray +) are rejected with
/// null so the caller can show the exact field error instead of
/// sending a raw, unmatchable number to the server.
String? normalizePhone(String raw) {
  final String p = raw.trim().replaceAll(RegExp(r'[\s\-()]'), '');
  if (p.isEmpty) return null;
  // Digits only, with at most one leading +.
  if (!RegExp(r'^\+?\d+$').hasMatch(p)) return null;
  final String digits;
  if (p.startsWith('+')) {
    digits = p.substring(1);
  } else if (p.startsWith('00')) {
    digits = p.substring(2);
  } else if (p.startsWith('0')) {
    // Local format 03… -> +92 3…
    digits = '92${p.substring(1)}';
  } else if (p.startsWith('92')) {
    digits = p;
  } else {
    // Bare national number 3… -> +92 3…
    digits = '92$p';
  }
  // E.164 bounds; anything shorter/longer cannot be a real number.
  if (digits.length < 11 || digits.length > 15) return null;
  return '+$digits';
}
