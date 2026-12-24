import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:video_player/video_player.dart';

import '../i18n.dart';
import '../services/api_client.dart';
import '../services/session_store.dart';
import '../widgets/common_widgets.dart';

/// Shared pieces for the Doctor / Patient record screens, mirroring the
/// web app (doctor.js / patient.js): same labels, same dialogs, same
/// status pills, same photo size guard. Clinical Teal + Slate theme
/// colours come from Theme.of(context), never hard-coded indigo.

typedef JsonMap = Map<String, dynamic>;

String jStr(JsonMap? map, String key) {
  final Object? value = map?[key];
  return value == null ? '' : '$value';
}

int? jInt(JsonMap? map, String key) {
  final Object? value = map?[key];
  if (value is num) return value.toInt();
  return int.tryParse('${value ?? ''}');
}

List<JsonMap> jList(Object? value) {
  if (value is! List) return <JsonMap>[];
  return value
      .whereType<Map<dynamic, dynamic>>()
      .map((Map<dynamic, dynamic> e) => e.cast<String, dynamic>())
      .toList();
}

/// Session token, or the same session-ended message the web app shows.
Future<String> tokenOrThrow() async {
  final String? token = await SessionStore().token();
  if (token == null || token.isEmpty) {
    throw ApiException(AppI18n.t('sessionEnded'));
  }
  return token;
}

void showToast(BuildContext context, String message) {
  showPendingMessage(context, message);
}

List<String> get _monthsShort => <String>[
  AppI18n.t('monthJan'), AppI18n.t('monthFeb'), AppI18n.t('monthMar'), AppI18n.t('monthApr'), AppI18n.t('monthMay'), AppI18n.t('monthJun'),
  AppI18n.t('monthJul'), AppI18n.t('monthAug'), AppI18n.t('monthSep'), AppI18n.t('monthOct'), AppI18n.t('monthNov'), AppI18n.t('monthDec'),
];
List<String> get _monthsLong => <String>[
  AppI18n.t('monthJanuary'), AppI18n.t('monthFebruary'), AppI18n.t('monthMarch'), AppI18n.t('monthApril'), AppI18n.t('monthMayLong'), AppI18n.t('monthJune'),
  AppI18n.t('monthJuly'), AppI18n.t('monthAugust'), AppI18n.t('monthSeptember'), AppI18n.t('monthOctober'), AppI18n.t('monthNovember'), AppI18n.t('monthDecember'),
];
List<String> get _weekdaysLong => <String>[
  AppI18n.t('weekdayMonday'), AppI18n.t('weekdayTuesday'), AppI18n.t('weekdayWednesday'), AppI18n.t('weekdayThursday'), AppI18n.t('weekdayFriday'), AppI18n.t('weekdaySaturday'),
  AppI18n.t('weekdaySunday'),
];

DateTime? parseDateOnly(String value) {
  if (value.isEmpty) return null;
  return DateTime.tryParse(
      value.length <= 10 ? '${value}T00:00:00' : value);
}

String isoDate(DateTime date) {
  final String month = date.month.toString().padLeft(2, '0');
  final String day = date.day.toString().padLeft(2, '0');
  return '${date.year}-$month-$day';
}

/// Web doctor format (en-GB): 24 Dec 2026.
String fmtDateShort(String value) {
  final DateTime? date = parseDateOnly(value);
  if (date == null) return value;
  return '${date.day} ${_monthsShort[date.month - 1]} ${date.year}';
}

/// Web patient format: 24 December 2026.
String fmtDateLong(String value) {
  final DateTime? date = parseDateOnly(value);
  if (date == null) return value;
  return '${date.day} ${_monthsLong[date.month - 1]} ${date.year}';
}

/// Web doctor home subtitle: Thursday, 24 December 2026.
String todayLong() {
  final DateTime now = DateTime.now();
  return '${_weekdaysLong[now.weekday - 1]}, ${now.day} '
      '${_monthsLong[now.month - 1]} ${now.year}';
}

String initialsOf(String name) {
  final List<String> parts =
      name.trim().split(RegExp(r'\s+')).where((String p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  final String first = parts.first[0];
  final String second = parts.length > 1 ? parts[1][0] : '';
  return (first + second).toUpperCase();
}

/// Photo URLs are https or data:image (server rule M5). Anything else
/// is dropped, same as the web app.
ImageProvider? avatarImage(String url) {
  if (url.startsWith('https://')) return NetworkImage(url);
  if (url.startsWith('data:image/')) {
    final int comma = url.indexOf(',');
    if (comma < 0) return null;
    try {
      return MemoryImage(base64Decode(url.substring(comma + 1)));
    } catch (_) {
      return null;
    }
  }
  return null;
}

bool isSafeMediaUrl(String url) => url.startsWith('https://');

/// Uploaded media (free D1 route): storage_url is the authenticated
/// read path `/api/media/<id>`, never a bare network URL. The bytes
/// must be fetched with the session token via
/// [ApiClient.fetchMediaBytes].
bool isUploadedMedia(JsonMap item) {
  final int id = jInt(item, 'id') ?? 0;
  return id > 0 && jStr(item, 'storage_url').startsWith('/api/media/');
}

/// A media row the grid/viewer can actually show: legacy https media
/// or an uploaded file read back through the authenticated route.
bool isDisplayableMedia(JsonMap item) =>
    isSafeMediaUrl(jStr(item, 'storage_url')) || isUploadedMedia(item);

/// Round avatar: photo when present, initials on a teal tile otherwise
/// (web: gradient tile + initials; here Clinical Teal).
class PatientAvatar extends StatelessWidget {
  const PatientAvatar({
    super.key,
    required this.photoUrl,
    required this.name,
    this.size = 56,
  });

  final String photoUrl;
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    final ImageProvider? image = avatarImage(photoUrl);
    return CircleAvatar(
      radius: size / 2,
      backgroundColor: scheme.primary,
      foregroundColor: scheme.onPrimary,
      backgroundImage: image,
      child: image == null
          ? Text(
              initialsOf(name),
              style: TextStyle(
                fontSize: size * 0.34,
                fontWeight: FontWeight.w700,
                color: scheme.onPrimary,
              ),
            )
          : null,
    );
  }
}

/// Avatar with the web camera badge (Change photo). Tap picks a photo.
class AvatarPicker extends StatelessWidget {
  const AvatarPicker({
    super.key,
    required this.photoUrl,
    required this.name,
    required this.onTap,
    this.size = 96,
  });

  final String photoUrl;
  final String name;
  final VoidCallback onTap;
  final double size;

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return Semantics(
      button: true,
      label: AppI18n.t('changePhotoLower'),
      child: InkWell(
        onTap: onTap,
        customBorder: const CircleBorder(),
        child: Stack(
          clipBehavior: Clip.none,
          children: <Widget>[
            PatientAvatar(photoUrl: photoUrl, name: name, size: size),
            Positioned(
              right: -2,
              bottom: -2,
              child: Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(
                  color: scheme.primary,
                  shape: BoxShape.circle,
                  border: Border.all(color: scheme.surface, width: 2),
                ),
                child: Icon(Icons.photo_camera_outlined,
                    size: 16, color: scheme.onPrimary),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Week status pill, web colours: Completed green, Current blue,
/// Upcoming amber, Not added yet grey.
class StatusPill extends StatelessWidget {
  const StatusPill({super.key, required this.status, this.patientLabel = false});

  final String status;

  /// Patient view says "Current week" (web patient.js).
  final bool patientLabel;

  String get label {
    switch (status) {
      case 'completed':
        return AppI18n.t('completed');
      case 'current':
        return patientLabel ? AppI18n.t('patient.currentWeek') : AppI18n.t('current');
      case 'upcoming':
        return AppI18n.t('patient.upcomingWeek');
      default:
        return AppI18n.t('patient.notAddedYet');
    }
  }

  @override
  Widget build(BuildContext context) {
    final bool dark = Theme.of(context).brightness == Brightness.dark;
    final (Color, Color) colors = switch (status) {
      'completed' => dark
          ? (const Color(0xFF14532D), const Color(0xFFBBF7D0))
          : (const Color(0xFFDCFCE7), const Color(0xFF166534)),
      'current' => dark
          ? (const Color(0xFF1E3A8A), const Color(0xFFBFDBFE))
          : (const Color(0xFFDBEAFE), const Color(0xFF1D4ED8)),
      'upcoming' => dark
          ? (const Color(0xFF78350F), const Color(0xFFFDE68A))
          : (const Color(0xFFFEF3C7), const Color(0xFF92400E)),
      _ => dark
          ? (const Color(0xFF374151), const Color(0xFFD1D5DB))
          : (const Color(0xFFE5E7EB), const Color(0xFF4B5563)),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: colors.$1,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: colors.$2,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// The fixed record order: 1 Documentation, 2 History,
/// 3 Assessment Plan, then Treatment Plan Weeks.
class SectionMeta {
  const SectionMeta(this.kind, this.number, this.title, this.icon);
  final String kind;
  final int number;

  /// English title; display code should use [localizedTitle].
  final String title;
  final IconData icon;

  /// Section title in the current app language (16 languages).
  String get localizedTitle {
    switch (kind) {
      case 'history':
        return AppI18n.t('history');
      case 'assessment':
        return AppI18n.t('assessmentPlan');
      default:
        return AppI18n.t('documentation');
    }
  }
}

const List<SectionMeta> sectionOrder = <SectionMeta>[
  SectionMeta('documentation', 1, 'Documentation', Icons.folder_outlined),
  SectionMeta('history', 2, 'History', Icons.history_outlined),
  SectionMeta('assessment', 3, 'Assessment Plan', Icons.assignment_outlined),
];

SectionMeta sectionMeta(String kind) => sectionOrder.firstWhere(
      (SectionMeta s) => s.kind == kind,
      orElse: () => sectionOrder.first,
    );

String sectionPreview(String text) {
  final String trimmed = text.trim();
  if (trimmed.isEmpty) return AppI18n.t('patient.nothingWritten');
  return trimmed.length > 140 ? '${trimmed.substring(0, 140)}…' : trimmed;
}

/// Count-up number (web TODAY card animation), ~800ms ease-out.
class CountUpText extends StatelessWidget {
  const CountUpText({super.key, required this.value, this.style});

  final int value;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<int>(
      tween: IntTween(begin: 0, end: value),
      duration: const Duration(milliseconds: 800),
      curve: Curves.easeOut,
      builder: (BuildContext context, int shown, Widget? child) =>
          Text('$shown', style: style),
    );
  }
}

/// Pulsing skeleton placeholder while real data loads (no fake data).
class RecordSkeletonCard extends StatefulWidget {
  const RecordSkeletonCard({super.key, this.height = 96});

  final double height;

  @override
  State<RecordSkeletonCard> createState() => _RecordSkeletonCardState();
}

class _RecordSkeletonCardState extends State<RecordSkeletonCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    return FadeTransition(
      opacity: Tween<double>(begin: 0.45, end: 1).animate(_controller),
      child: Container(
        height: widget.height,
        decoration: BoxDecoration(
          color: scheme.primaryContainer,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: scheme.outline),
        ),
      ),
    );
  }
}

class RecordSkeletonList extends StatelessWidget {
  const RecordSkeletonList({super.key, this.count = 3});

  final int count;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: <Widget>[
        for (int i = 0; i < count; i++) ...<Widget>[
          const RecordSkeletonCard(),
          const SizedBox(height: 14),
        ],
      ],
    );
  }
}

/// Server error card with the web "Try again" button.
class ErrorCard extends StatelessWidget {
  const ErrorCard({super.key, required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              message,
              textAlign: TextAlign.center,
              style: TextStyle(color: theme.colorScheme.error),
            ),
            const SizedBox(height: 14),
            FilledButton(onPressed: onRetry, child: Text(context.tr('tryAgain'))),
          ],
        ),
      ),
    );
  }
}

/// Web confirm dialog: Cancel / danger action.
Future<bool> confirmDialog(
  BuildContext context, {
  required String title,
  required String message,
  required String okLabel,
}) async {
  final bool? result = await showDialog<bool>(
    context: context,
    builder: (BuildContext dialogContext) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: Text(context.tr('cancel')),
        ),
        FilledButton(
          style: FilledButton.styleFrom(
            backgroundColor: Theme.of(dialogContext).colorScheme.error,
            foregroundColor: Theme.of(dialogContext).colorScheme.onError,
            minimumSize: const Size(0, 44),
          ),
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: Text(okLabel),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// Web OTP dialog: Enter OTP label, 6-digit code placeholder,
/// Cancel / Confirm. The code is emailed only and is never shown
/// on screen; [message] carries the server's honest note when the
/// email could not be sent.
Future<String?> otpDialog(
  BuildContext context, {
  required String title,
  required String message,
}) {
  final TextEditingController controller = TextEditingController();
  String? error;
  return showDialog<String>(
    context: context,
    builder: (BuildContext dialogContext) => StatefulBuilder(
      builder: (BuildContext context, StateSetter setState) => AlertDialog(
        title: Text(title),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(message),
            const SizedBox(height: 14),
            FieldLabel(context.tr('enterOtp')),
            const SizedBox(height: 8),
            TextField(
              controller: controller,
              autofocus: true,
              keyboardType: TextInputType.number,
              maxLength: 6,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 20, letterSpacing: 4),
              decoration: InputDecoration(
                hintText: context.tr('sixDigitCode'),
                counterText: '',
              ),
              onChanged: (String value) {
                final String digits =
                    value.replaceAll(RegExp(r'\D'), '');
                if (digits != value) {
                  controller.value = TextEditingValue(
                    text: digits,
                    selection:
                        TextSelection.collapsed(offset: digits.length),
                  );
                }
              },
            ),
            if (error != null) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                error!,
                style: TextStyle(
                    color: Theme.of(context).colorScheme.error, fontSize: 13),
              ),
            ],
          ],
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(context.tr('cancel')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
            onPressed: () {
              if (controller.text.length != 6) {
                setState(() => error = AppI18n.t('codeRequired'));
                return;
              }
              Navigator.of(dialogContext).pop(controller.text);
            },
            child: Text(context.tr('confirm')),
          ),
        ],
      ),
    ),
  );
  // The controller is intentionally not disposed here: the dialog's
  // exit animation still builds the TextField after the future
  // completes, and disposing then would throw.
}

/// Photo pick failure with a user-ready message (web wording).
class PhotoPickException implements Exception {
  const PhotoPickException(this.message);
  final String message;
  @override
  String toString() => message;
}

class PickedPhoto {
  const PickedPhoto({
    required this.dataUrl,
    required this.bytes,
    required this.fileName,
    required this.mimeType,
    required this.sizeBytes,
  });

  /// Avatar/patient-photo path only. Media uploads send [bytes]
  /// through `uploadmedia` and leave this empty.
  final String dataUrl;
  final List<int> bytes;
  final String fileName;
  final String mimeType;
  final int sizeBytes;
}

/// Web photo guard: compress to max 640px JPEG 0.82; refuse a data URL
/// over ~1.5MB chars with a specific message (D1 row cap, technical
/// only — not a user upload limit).
const int maxPhotoDataUrlChars = 1500000;
String get photoTooLargeMessage => AppI18n.t('photoTooLarge');

String mimeForName(String name) {
  final String lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

Future<PickedPhoto?> _photoFromFile(XFile file) async {
  final List<int> bytes = await file.readAsBytes();
  final String mime = mimeForName(file.name);
  final String dataUrl = 'data:$mime;base64,${base64Encode(bytes)}';
  if (dataUrl.length > maxPhotoDataUrlChars) {
    throw PhotoPickException(photoTooLargeMessage);
  }
  return PickedPhoto(
    dataUrl: dataUrl,
    bytes: bytes,
    fileName: file.name,
    mimeType: mime,
    sizeBytes: bytes.length,
  );
}

/// Real image type from the file bytes, matching the server sniff
/// (JPG/PNG/WebP only). The claimed mime must equal the sniffed mime
/// or the server rejects the upload, so the file name is never trusted.
String? sniffImageMime(List<int> bytes) {
  if (bytes.length >= 3 &&
      bytes[0] == 0xFF &&
      bytes[1] == 0xD8 &&
      bytes[2] == 0xFF) {
    return 'image/jpeg';
  }
  if (bytes.length >= 8 &&
      bytes[0] == 0x89 &&
      bytes[1] == 0x50 &&
      bytes[2] == 0x4E &&
      bytes[3] == 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 12 &&
      bytes[0] == 0x52 && // R
      bytes[1] == 0x49 && // I
      bytes[2] == 0x46 && // F
      bytes[3] == 0x46 && // F
      bytes[8] == 0x57 && // W
      bytes[9] == 0x45 && // E
      bytes[10] == 0x42 && // B
      bytes[11] == 0x50) {
    // P
    return 'image/webp';
  }
  return null;
}

/// Video mime from the extension; empty when unknown so the server
/// sniff decides instead of a wrong claim rejecting the file.
String videoMimeForName(String name) {
  final String lower = name.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  return '';
}

/// Read a picked picture for `uploadmedia`: raw bytes, sniffed mime,
/// honest size/type errors (server re-checks both).
Future<PickedPhoto> _mediaPhotoFromFile(XFile file) async {
  final List<int> bytes = await file.readAsBytes();
  if (bytes.length > ApiClient.mediaMaxImageBytes) {
    throw PhotoPickException(AppI18n.t('pictureTooLarge2mb'));
  }
  final String? mime = sniffImageMime(bytes);
  if (mime == null) {
    throw PhotoPickException(AppI18n.t('onlyJpgPngWebp'));
  }
  return PickedPhoto(
    dataUrl: '',
    bytes: bytes,
    fileName: file.name,
    mimeType: mime,
    sizeBytes: bytes.length,
  );
}

/// Pick one photo (gallery or camera), compressed like the web app.
/// Returns null when the user cancels.
Future<PickedPhoto?> pickPhoto({ImageSource source = ImageSource.gallery}) async {
  final XFile? file = await ImagePicker().pickImage(
    source: source,
    maxWidth: 640,
    maxHeight: 640,
    imageQuality: 82,
  );
  if (file == null) return null;
  return _photoFromFile(file);
}

/// Gallery / Camera chooser for an avatar or patient photo.
Future<PickedPhoto?> pickPhotoWithChooser(BuildContext context) async {
  final ImageSource? source = await showModalBottomSheet<ImageSource>(
    context: context,
    builder: (BuildContext sheetContext) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          ListTile(
            leading: const Icon(Icons.photo_library_outlined),
            title: Text(AppI18n.t('chooseGallery')),
            onTap: () =>
                Navigator.of(sheetContext).pop(ImageSource.gallery),
          ),
          ListTile(
            leading: const Icon(Icons.photo_camera_outlined),
            title: Text(AppI18n.t('takePhoto')),
            onTap: () => Navigator.of(sheetContext).pop(ImageSource.camera),
          ),
        ],
      ),
    ),
  );
  if (source == null) return null;
  return pickPhoto(source: source);
}

/// Authenticated media bytes, cached per media id so grid rebuilds
/// do not refetch. A failed load is evicted so Try again is real.
final Map<int, Future<Uint8List>> _mediaBytesCache =
    <int, Future<Uint8List>>{};

Future<Uint8List> _loadMediaBytes(int mediaId) {
  final Future<Uint8List>? existing = _mediaBytesCache[mediaId];
  if (existing != null) return existing;
  final Future<Uint8List> future = () async {
    final String token = await tokenOrThrow();
    return ApiClient().fetchMediaBytes(token, mediaId: mediaId);
  }();
  _mediaBytesCache[mediaId] = future;
  unawaited(
    future.then(
      (_) {},
      onError: (Object _) {
        if (_mediaBytesCache[mediaId] == future) {
          _mediaBytesCache.remove(mediaId);
        }
      },
    ),
  );
  return future;
}

/// One media picture: legacy https loads directly; uploaded media is
/// fetched with the session token and shown from memory. Errors are
/// honest, with a real Try again in the viewer ([showRetry]).
class _MediaImage extends StatefulWidget {
  const _MediaImage({
    required this.item,
    required this.fit,
    this.showRetry = false,
  });

  final JsonMap item;
  final BoxFit fit;
  final bool showRetry;

  @override
  State<_MediaImage> createState() => _MediaImageState();
}

class _MediaImageState extends State<_MediaImage> {
  int _attempt = 0;

  Widget _error(String message) {
    final ColorScheme scheme = Theme.of(context).colorScheme;
    if (!widget.showRetry) {
      return Container(
        color: scheme.primaryContainer,
        alignment: Alignment.center,
        child: Icon(Icons.broken_image_outlined, color: scheme.primary),
      );
    }
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          const Icon(Icons.broken_image_outlined, size: 44),
          const SizedBox(height: 10),
          Text(message, textAlign: TextAlign.center),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: () => setState(() => _attempt++),
            child: Text(context.tr('tryAgain')),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (!isUploadedMedia(widget.item)) {
      return Image.network(
        jStr(widget.item, 'storage_url'),
        key: ValueKey<int>(_attempt),
        fit: widget.fit,
        errorBuilder: (BuildContext context, Object error,
                StackTrace? stack) =>
            _error(AppI18n.t('pictureCouldNotLoaded')),
      );
    }
    final int mediaId = jInt(widget.item, 'id') ?? 0;
    return FutureBuilder<Uint8List>(
      key: ValueKey<int>(_attempt),
      future: _loadMediaBytes(mediaId),
      builder: (BuildContext context, AsyncSnapshot<Uint8List> snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return Container(
            color: Theme.of(context).colorScheme.primaryContainer,
            alignment: Alignment.center,
            child: const SizedBox(
              width: 26,
              height: 26,
              child: CircularProgressIndicator(strokeWidth: 2.6),
            ),
          );
        }
        if (snapshot.hasError || snapshot.data == null) {
          final Object? error = snapshot.error;
          return _error(error is ApiException
              ? error.message
              : context.tr('pictureCouldNotLoaded'));
        }
        return Image.memory(
          snapshot.data!,
          fit: widget.fit,
          errorBuilder: (BuildContext context, Object error,
                  StackTrace? stack) =>
              _error(AppI18n.t('pictureCouldNotLoaded')),
        );
      },
    );
  }
}

/// Video viewer: legacy https streams directly; uploaded video bytes
/// are fetched with the session token into a temp file and played
/// in-app (free video_player package). The temp file is removed when
/// the viewer closes. Loading and failure are shown honestly.
class _MediaVideoPlayer extends StatefulWidget {
  const _MediaVideoPlayer({required this.item});

  final JsonMap item;

  @override
  State<_MediaVideoPlayer> createState() => _MediaVideoPlayerState();
}

class _MediaVideoPlayerState extends State<_MediaVideoPlayer> {
  VideoPlayerController? _controller;
  File? _tempFile;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    unawaited(_init());
  }

  String get _extension {
    final String mime = jStr(widget.item, 'mime_type');
    if (mime == 'video/quicktime') return '.mov';
    if (mime == 'video/webm') return '.webm';
    return '.mp4';
  }

  Future<void> _init() async {
    VideoPlayerController? controller;
    try {
      if (isUploadedMedia(widget.item)) {
        final int mediaId = jInt(widget.item, 'id') ?? 0;
        final Uint8List bytes = await _loadMediaBytes(mediaId);
        final Directory dir = await getTemporaryDirectory();
        final File file =
            File('${dir.path}/rehab_easy_media_$mediaId$_extension');
        await file.writeAsBytes(bytes, flush: true);
        _tempFile = file;
        controller = VideoPlayerController.file(file);
      } else {
        controller = VideoPlayerController.networkUrl(
          Uri.parse(jStr(widget.item, 'storage_url')),
        );
      }
      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      controller.addListener(_onUpdate);
      setState(() {
        _controller = controller;
        _loading = false;
        _error = null;
      });
    } catch (e) {
      if (controller != null) {
        unawaited(controller.dispose());
      }
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e is ApiException
            ? e.message
            : context.tr('videoCouldNotPlayed');
      });
    }
  }

  void _onUpdate() {
    if (mounted) setState(() {});
  }

  void _retry() {
    _mediaBytesCache.remove(jInt(widget.item, 'id') ?? 0);
    setState(() {
      _loading = true;
      _error = null;
    });
    unawaited(_init());
  }

  @override
  void dispose() {
    _controller?.removeListener(_onUpdate);
    unawaited(_controller?.dispose() ?? Future<void>.value());
    final File? file = _tempFile;
    if (file != null) {
      unawaited(file.delete().then((_) {}, onError: (Object _) {}));
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return Container(
        height: 220,
        color: Colors.black87,
        alignment: Alignment.center,
        child: const CircularProgressIndicator(color: Colors.white),
      );
    }
    final VideoPlayerController? controller = _controller;
    if (_error != null || controller == null) {
      return Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            const Icon(Icons.videocam_off_outlined, size: 44),
            const SizedBox(height: 10),
            Text(_error ?? AppI18n.t('videoCouldNotPlayed'),
                textAlign: TextAlign.center),
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: _retry,
              child: Text(context.tr('tryAgain')),
            ),
          ],
        ),
      );
    }
    final bool playing = controller.value.isPlaying;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        AspectRatio(
          aspectRatio: controller.value.aspectRatio,
          child: VideoPlayer(controller),
        ),
        VideoProgressIndicator(controller, allowScrubbing: true),
        IconButton(
          onPressed: () {
            if (playing) {
              unawaited(controller.pause());
            } else {
              unawaited(controller.play());
            }
          },
          icon: Icon(playing ? Icons.pause_circle_filled : Icons.play_circle_fill,
              size: 44),
          tooltip: playing ? context.tr('pauseVideo') : context.tr('playVideo'),
        ),
      ],
    );
  }
}

/// Media grid, 3 across (web). Legacy https media and uploaded media
/// (authenticated `/api/media/<id>` read path) both render; anything
/// else is dropped, same as web.
class MediaGrid extends StatelessWidget {
  const MediaGrid({
    super.key,
    required this.items,
    required this.onTap,
    this.showCaption = false,
  });

  final List<JsonMap> items;
  final ValueChanged<JsonMap> onTap;
  final bool showCaption;

  @override
  Widget build(BuildContext context) {
    final List<JsonMap> visible = items.where(isDisplayableMedia).toList();
    if (visible.isEmpty) {
      return Text(AppI18n.t('nothingAddedYet'),
          style: Theme.of(context).textTheme.bodySmall);
    }
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      itemCount: visible.length,
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 3,
        crossAxisSpacing: 10,
        mainAxisSpacing: 10,
      ),
      itemBuilder: (BuildContext context, int index) {
        final JsonMap item = visible[index];
        final bool isVideo = jStr(item, 'media_type') == 'video';
        final String name = jStr(item, 'file_name');
        return InkWell(
          onTap: () => onTap(item),
          borderRadius: BorderRadius.circular(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Stack(
                    fit: StackFit.expand,
                    children: <Widget>[
                      if (isVideo)
                        Container(
                          color: Colors.black87,
                          child: const Icon(Icons.videocam_outlined,
                              color: Colors.white54, size: 36),
                        )
                      else
                        _MediaImage(item: item, fit: BoxFit.cover),
                      if (isVideo)
                        const Center(
                          child: Icon(Icons.play_circle_fill,
                              color: Colors.white, size: 40),
                        ),
                    ],
                  ),
                ),
              ),
              if (showCaption && name.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

/// Web media viewer: media, file name, Close, and (doctor only)
/// Delete Media. Uploaded pictures/videos load through the
/// authenticated read path; videos play in-app.
Future<void> showMediaViewer(
  BuildContext context, {
  required JsonMap item,
  Future<void> Function()? onDelete,
}) async {
  final bool isVideo = jStr(item, 'media_type') == 'video';
  final String name = jStr(item, 'file_name');
  await showDialog<void>(
    context: context,
    builder: (BuildContext dialogContext) => AlertDialog(
      contentPadding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: isVideo
                  ? _MediaVideoPlayer(item: item)
                  : ConstrainedBox(
                      constraints: const BoxConstraints(maxHeight: 420),
                      child: _MediaImage(
                        item: item,
                        fit: BoxFit.contain,
                        showRetry: true,
                      ),
                    ),
            ),
            const SizedBox(height: 10),
            Text(name.isEmpty ? context.tr('file') : name,
                style: Theme.of(dialogContext).textTheme.bodySmall),
          ],
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(),
          child: Text(dialogContext.tr('close')),
        ),
        if (onDelete != null)
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(dialogContext).colorScheme.error,
              foregroundColor: Theme.of(dialogContext).colorScheme.onError,
              minimumSize: const Size(0, 44),
            ),
            onPressed: () async {
              Navigator.of(dialogContext).pop();
              await onDelete();
            },
            child: Text(context.tr('deleteMedia')),
          ),
      ],
    ),
  );
}

/// "Add photos or videos" flow (web file input, multiple).
///
/// Picked files really upload through `uploadmedia` (free D1 route):
/// pictures compressed under 2 MB, videos very short clips under
/// 5 MB; the server re-checks type, size and the 60 MB per-patient
/// cap. Success is only shown for files the server accepted; every
/// failure shows the server's own specific message. Returns true
/// when the caller should reload (at least one file was accepted).
Future<bool> addMediaFlow(
  BuildContext context, {
  required int patientId,
  required String targetKind,
  String? sectionKind,
  int? weekId,
}) async {
  final String? choice = await showModalBottomSheet<String>(
    context: context,
    builder: (BuildContext sheetContext) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          ListTile(
            leading: const Icon(Icons.photo_library_outlined),
            title: Text(AppI18n.t('addPhotos')),
            onTap: () => Navigator.of(sheetContext).pop('photos'),
          ),
          ListTile(
            leading: const Icon(Icons.photo_camera_outlined),
            title: Text(AppI18n.t('takePhoto')),
            onTap: () => Navigator.of(sheetContext).pop('camera'),
          ),
          ListTile(
            leading: const Icon(Icons.videocam_outlined),
            title: Text(AppI18n.t('addVideo')),
            onTap: () => Navigator.of(sheetContext).pop('video'),
          ),
        ],
      ),
    ),
  );
  if (choice == null || !context.mounted) return false;

  // Upload with a visible busy state; the snackbar is always cleared
  // before the honest result message replaces it.
  Future<void> upload({
    required String mediaType,
    required String fileName,
    required String mimeType,
    required List<int> bytes,
  }) async {
    final ScaffoldMessengerState messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(
        content: Row(
          children: <Widget>[
            SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(
                  strokeWidth: 2.4, color: Colors.white),
            ),
            SizedBox(width: 12),
            Text(context.tr('uploading')),
          ],
        ),
        behavior: SnackBarBehavior.floating,
        duration: Duration(minutes: 2),
      ),
    );
    try {
      final String token = await tokenOrThrow();
      await ApiClient().uploadMedia(
        token,
        patientId: patientId,
        targetKind: targetKind,
        sectionKind: sectionKind,
        weekId: weekId,
        mediaType: mediaType,
        fileName: fileName,
        mimeType: mimeType,
        bytes: bytes,
      );
    } finally {
      if (context.mounted) messenger.hideCurrentSnackBar();
    }
  }

  if (choice == 'video') {
    final XFile? file =
        await ImagePicker().pickVideo(source: ImageSource.gallery);
    if (file == null || !context.mounted) return false;
    try {
      if (await file.length() > ApiClient.mediaMaxVideoBytes) {
        throw ApiException(AppI18n.t('videoTooLarge5mb'),
        );
      }
      final List<int> bytes = await file.readAsBytes();
      if (!context.mounted) return false;
      await upload(
        mediaType: 'video',
        fileName: file.name,
        mimeType: videoMimeForName(file.name),
        bytes: bytes,
      );
    } on ApiException catch (e) {
      if (context.mounted) showToast(context, e.message);
      return false;
    } catch (_) {
      if (context.mounted) {
        showToast(context, AppI18n.t('fileCouldNotRead'));
      }
      return false;
    }
    if (context.mounted) showToast(context, AppI18n.t('added'));
    return true;
  }

  final List<PickedPhoto> photos = <PickedPhoto>[];
  String? firstError;
  try {
    final List<XFile> files;
    if (choice == 'camera') {
      final XFile? file = await ImagePicker().pickImage(
        source: ImageSource.camera,
        maxWidth: 640,
        maxHeight: 640,
        imageQuality: 82,
      );
      files = file == null ? <XFile>[] : <XFile>[file];
    } else {
      files = await ImagePicker().pickMultiImage(
        maxWidth: 640,
        maxHeight: 640,
        imageQuality: 82,
      );
    }
    for (final XFile file in files) {
      try {
        photos.add(await _mediaPhotoFromFile(file));
      } on PhotoPickException catch (e) {
        firstError ??= e.message;
      }
    }
  } catch (_) {
    firstError ??= context.tr('fileCouldNotRead');
  }
  if (!context.mounted) return false;
  if (photos.isEmpty) {
    if (firstError != null) showToast(context, firstError);
    return false;
  }

  int added = 0;
  for (final PickedPhoto photo in photos) {
    try {
      await upload(
        mediaType: 'image',
        fileName: photo.fileName,
        mimeType: photo.mimeType,
        bytes: photo.bytes,
      );
      added++;
    } on ApiException catch (e) {
      firstError ??= e.message;
    }
    if (!context.mounted) return added > 0;
  }
  if (added > 0 && firstError == null) {
    showToast(context, photos.length == 1 ? AppI18n.t('added') : AppI18n.t('allFilesAdded'));
  } else if (added > 0) {
    showToast(
      context,
      AppI18n.t('addedCountWithError',
          {'count': added, 'error': firstError}),
    );
  } else {
    showToast(context, firstError ?? AppI18n.t('fileCouldNotUploaded'));
  }
  return added > 0;
}

/// Delete one media item with the web confirm, then [onDone] reloads.
/// The cached bytes are dropped so the file cannot reappear.
Future<void> deleteMediaFlow(
  BuildContext context, {
  required JsonMap item,
  required Future<void> Function() onDone,
}) async {
  final bool ok = await confirmDialog(
    context,
    title: AppI18n.t('deleteMediaQ'),
    message: AppI18n.t('deleteMediaMsg'),
    okLabel: AppI18n.t('delete'),
  );
  if (!ok || !context.mounted) return;
  try {
    final String token = await tokenOrThrow();
    await ApiClient().deleteMedia(token, mediaId: jInt(item, 'id') ?? 0);
    _mediaBytesCache.remove(jInt(item, 'id') ?? 0);
    if (!context.mounted) return;
    showToast(context, AppI18n.t('mediaDeleted'));
    await onDone();
  } on ApiException catch (e) {
    if (context.mounted) showToast(context, e.message);
  }
}
