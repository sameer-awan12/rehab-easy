import 'package:flutter/material.dart';

import '../i18n.dart';

import '../widgets/common_widgets.dart';

/// One in-app notification, derived only from real account data the
/// app has already loaded from the server (pending doctors, new
/// queries, access end dates, backup state, treatment weeks).
/// Nothing here is invented, and no push notification is claimed:
/// the list is built fresh from current data every time it opens.
class AppNotification {
  const AppNotification({
    required this.icon,
    required this.title,
    required this.message,
    this.onTap,
  });

  final IconData icon;
  final String title;
  final String message;

  /// Runs after the notifications screen closes, so it can open the
  /// related screen (doctor detail, query, patients, backup, ...).
  final VoidCallback? onTap;
}

/// Bell with a real count badge, same look on Admin / Doctor /
/// Patient home headers.
class NotificationsBell extends StatelessWidget {
  const NotificationsBell({
    super.key,
    required this.count,
    required this.onPressed,
  });

  final int count;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return IconButton(
      tooltip: context.tr('notifications'),
      onPressed: onPressed,
      icon: Badge(
        isLabelVisible: count > 0,
        label: Text('$count'),
        child: const Icon(Icons.notifications_none_outlined),
      ),
    );
  }
}

/// Opens the notifications list for [items] (already derived from
/// loaded server data by the calling screen).
Future<void> openNotifications(
  BuildContext context,
  List<AppNotification> items,
) {
  return Navigator.of(context).push<void>(
    appRoute(NotificationsScreen(items: items)),
  );
}

/// Notifications list, single mobile page like the rest of the app.
/// Empty state when there is genuinely nothing to show.
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, required this.items});

  final List<AppNotification> items;

  @override
  Widget build(BuildContext context) {
    final ThemeData theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('notifications'))),
      body: SafeArea(
        child: items.isEmpty
            ? Padding(
                padding: EdgeInsets.all(16),
                child: EmptyState(
                  icon: Icons.notifications_none_outlined,
                  title: AppI18n.t('noNotifications'),
                  message: context.tr('allCaughtUp'),
                ),
              )
            : ListView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                children: <Widget>[
                  for (final AppNotification item in items) ...<Widget>[
                    Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor:
                              theme.colorScheme.primaryContainer,
                          child: Icon(
                            item.icon,
                            color: theme.colorScheme.primary,
                          ),
                        ),
                        title: Text(item.title),
                        subtitle: Text(item.message),
                        trailing: item.onTap == null
                            ? null
                            : const Icon(Icons.chevron_right),
                        onTap: item.onTap == null
                            ? null
                            : () {
                                Navigator.of(context).pop();
                                item.onTap!();
                              },
                      ),
                    ),
                    const SizedBox(height: 10),
                  ],
                ],
              ),
      ),
    );
  }
}
