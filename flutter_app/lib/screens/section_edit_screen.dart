import 'package:flutter/material.dart';
import '../i18n.dart';

import '../services/api_client.dart';
import '../widgets/common_widgets.dart';
import 'record_common.dart';

/// One record section (Documentation / History / Assessment Plan),
/// same as web sectionEdit: "N. Title", Notes textarea
/// ("Write here…"), Save, then Photos & Videos with
/// "Add photos or videos" and the media grid + viewer.
class SectionEditScreen extends StatefulWidget {
  const SectionEditScreen({
    super.key,
    required this.patientId,
    required this.kind,
  });

  final int patientId;
  final String kind;

  @override
  State<SectionEditScreen> createState() => _SectionEditScreenState();
}

class _SectionEditScreenState extends State<SectionEditScreen> {
  final TextEditingController _text = TextEditingController();
  String _patientName = '';
  List<JsonMap> _media = <JsonMap>[];
  bool _loading = true;
  bool _saving = false;
  String? _error;
  String? _saveError;

  SectionMeta get _meta => sectionMeta(widget.kind);

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _load({bool keepText = false}) async {
    if (!keepText) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final String token = await tokenOrThrow();
      final JsonMap record = await ApiClient()
          .getPatientRecord(token, patientId: widget.patientId);
      final JsonMap patient =
          (record['patient'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
      final JsonMap sections =
          (record['sections'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
      final JsonMap sectionMedia =
          (record['sectionMedia'] as Map<dynamic, dynamic>?)
                  ?.cast<String, dynamic>() ??
              <String, dynamic>{};
      if (!mounted) return;
      setState(() {
        _patientName = jStr(patient, 'name');
        if (!keepText) _text.text = jStr(sections, widget.kind);
        _media = jList(sectionMedia[widget.kind]);
        _loading = false;
        _error = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _loading = false;
      });
    }
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _saveError = null;
    });
    try {
      final String token = await tokenOrThrow();
      await ApiClient().saveSection(
        token,
        patientId: widget.patientId,
        kind: widget.kind,
        text: _text.text,
      );
      if (!mounted) return;
      showToast(context, AppI18n.t('saved'));
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _saveError = e.message;
        _saving = false;
      });
    }
  }

  Future<void> _addMedia() async {
    final bool changed = await addMediaFlow(
      context,
      patientId: widget.patientId,
      targetKind: 'section',
      sectionKind: widget.kind,
    );
    if (changed && mounted) await _load(keepText: true);
  }

  Future<void> _openMedia(JsonMap item) async {
    await showMediaViewer(
      context,
      item: item,
      onDelete: () => deleteMediaFlow(
        context,
        item: item,
        onDone: () => _load(keepText: true),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
          title: Text('${_meta.number}. ${_meta.localizedTitle}')),
      body: SafeArea(
        child: _loading
            ? const Padding(
                padding: EdgeInsets.all(16),
                child: RecordSkeletonList(count: 2),
              )
            : _error != null
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: ErrorCard(message: _error!, onRetry: _load),
                  )
                : RefreshIndicator(
                    onRefresh: () => _load(keepText: true),
                    child: ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                      children: <Widget>[
                        if (_patientName.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: Text(
                              _patientName,
                              style: theme.textTheme.bodySmall,
                            ),
                          ),
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                FieldLabel(context.tr('notes')),
                                const SizedBox(height: 6),
                                TextField(
                                  controller: _text,
                                  minLines: 8,
                                  maxLines: null,
                                  decoration: InputDecoration(
                                    hintText: context.tr('writeHere'),
                                  ),
                                ),
                                if (_saveError != null) ...<Widget>[
                                  const SizedBox(height: 8),
                                  Text(
                                    _saveError!,
                                    style: TextStyle(
                                      color: theme.colorScheme.error,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 16),
                                FilledButton(
                                  onPressed: _saving ? null : _save,
                                  child:
                                      Text(_saving ? context.tr('common.saving') : context.tr('save')),
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(20),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                Row(
                                  children: <Widget>[
                                    Expanded(
                                      child: Text(
                                        context.tr('photosVideos'),
                                        style: theme.textTheme.titleMedium,
                                      ),
                                    ),
                                    OutlinedButton(
                                      style: OutlinedButton.styleFrom(
                                        minimumSize: const Size(0, 40),
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 14,
                                        ),
                                      ),
                                      onPressed: _addMedia,
                                      child: Text(
                                        context.tr('addPhotosOrVideos'),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 12),
                                MediaGrid(items: _media, onTap: _openMedia),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
      ),
    );
  }
}
