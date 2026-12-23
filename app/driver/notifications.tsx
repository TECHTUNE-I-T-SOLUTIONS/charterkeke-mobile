import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
  StyleSheet,
  StatusBar,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { apiService } from '@/services/api';
import { cacheService } from '@/services/cache';
import { normalizeNotificationPayload, resolveNotificationRoute } from '@/services/notificationService';
import { COLORS, BRAND } from '@/utils/colors';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';

interface Notification {
  id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  created_at: string;
  read_at?: string;
  deep_link?: string;
  action_url?: string;
  metadata?: any;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { theme, mode } = useTheme();
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hasCached, setHasCached] = useState(false);

  const isLight = mode === 'light';

  useFocusEffect(
    React.useCallback(() => {
      loadNotifications();
    }, [])
  );

  const loadNotifications = async () => {
    const cached = await cacheService.get<Notification[]>('driver_notifications');
    if (cached) {
      setNotifications(cached);
      setHasCached(true);
      setLoading(false);
    }

    await fetchNotifications(!cached);
  };

  const fetchNotifications = async (showLoader: boolean = true) => {
    try {
      if (showLoader) setLoading(true);
      const response = await apiService.get('/driver/notifications');
      const data = (response as any)?.notifications || response || [];
      const nextNotifications = Array.isArray(data) ? data : [];
      setNotifications(nextNotifications);
      await cacheService.set('driver_notifications', nextNotifications);
    } catch (error) {
      console.error('Error fetching notifications:', error);
      setNotifications([]);
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await fetchNotifications(!hasCached);
    setRefreshing(false);
  };

  const handleMarkAsRead = async (notification: Notification) => {
    try {
      if (!notification.read) {
        await apiService.patch('/driver/notifications', { notificationId: notification.id, markAsRead: true });
        setNotifications((current) => current.map(n => 
          n.id === notification.id 
            ? { ...n, read: true, read_at: new Date().toISOString() }
            : n
        ));
      }
    } catch (error) {
      console.error('Error marking as read:', error);
    }
  };

  const handleNotificationPress = async (notification: Notification) => {
    await handleMarkAsRead(notification);
    const payload = normalizeNotificationPayload(notification);
    const route = resolveNotificationRoute(payload, 'driver');
    if (route) {
      router.push(route as any);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 60) {
      return `${diffMins}m ago`;
    } else if (diffHours < 24) {
      return `${diffHours}h ago`;
    } else if (diffDays < 7) {
      return `${diffDays}d ago`;
    } else {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  };

  const groupNotificationsByDate = (notifications: Notification[]) => {
    const groups: { [key: string]: Notification[] } = {};
    notifications.forEach(notification => {
      const date = new Date(notification.created_at);
      const key = date.toLocaleDateString('en-US', { 
        month: 'short', 
        day: 'numeric',
        year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined 
      });
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(notification);
    });
    return groups;
  };

  const getNotificationIcon = (type: string) => {
    const t = type?.toLowerCase();
    switch (t) {
      case 'ride': return 'car-sports';
      case 'payment': return 'wallet';
      case 'document': return 'file-document-outline';
      case 'alert': return 'alert-circle-outline';
      case 'promotion': return 'gift-outline';
      default: return 'bell-outline';
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const unreadIds = notifications.filter(n => !n.read).map(n => n.id);
      if (unreadIds.length === 0) return;
      
      await apiService.patch('/driver/notifications/mark-all-read');
      setNotifications((current) => current.map(n => ({ ...n, read: true, read_at: new Date().toISOString() })));
    } catch (error) {
      console.error('Failed to mark all as read:', error);
    }
  };

  const renderNotificationItem = React.useCallback(({ item }: { item: Notification }) => {
    const icon = getNotificationIcon(item.type);
    
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => handleNotificationPress(item)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderRadius: 12,
          backgroundColor: item.read ? theme.colors.surface : `${BRAND.primary}15`,
          borderWidth: 1,
          borderColor: item.read ? theme.colors.border : BRAND.primary,
        }}
      >
        {/* Icon */}
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            backgroundColor: BRAND.primary,
            justifyContent: 'center',
            alignItems: 'center',
            marginRight: 12,
          }}
        >
          <MaterialCommunityIcons name={icon as any} size={16} color="#000" />
        </View>

        {/* Content */}
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 13,
              fontWeight: '600',
              color: theme.colors.textPrimary,
              marginBottom: 2,
            }}
          >
            {item.title}
          </Text>
          <Text
            style={{
              fontSize: 11,
              color: theme.colors.textSecondary,
              marginBottom: 4,
              lineHeight: 16,
            }}
          >
            {item.message}
          </Text>
          <Text
            style={{
              fontSize: 10,
              color: theme.colors.textSecondary,
            }}
          >
            {formatDate(item.created_at)}
          </Text>
        </View>

        {/* Actions */}
        <View style={{ alignItems: 'center' }}>
          {!item.read && (
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: BRAND.primary,
              }}
            />
          )}
        </View>
      </TouchableOpacity>
    );
  }, [theme.colors.surface, theme.colors.border, theme.colors.textPrimary, theme.colors.textSecondary]);

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <SafeAreaView style={{ flex: 1 }}>
        {/* Fixed Header */}
        <View style={[styles.header, { borderBottomColor: theme.colors.border }]}>
          <View style={styles.headerTopRow}>
            <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>Notifications</Text>
            {notifications.filter(n => !n.read).length > 0 && (
              <TouchableOpacity
                onPress={handleMarkAllAsRead}
                style={styles.markAllReadBtn}
              >
                <Text style={styles.markAllReadText}>Mark all read</Text>
              </TouchableOpacity>
            )}
          </View>
          <Text style={[styles.headerCount, { color: theme.colors.textSecondary }]}>
            {notifications.length} total {notifications.filter(n => !n.read).length > 0 ? `• ${notifications.filter(n => !n.read).length} new` : ''}
          </Text>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ListScreenSkeleton itemCount={5} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: 100 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={BRAND.primary} />}
          >
            {notifications.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={[styles.emptyIcon, { backgroundColor: theme.colors.inputBackground }]}>
                  <MaterialCommunityIcons name="bell-off-outline" size={40} color={theme.colors.textTertiary} />
                </View>
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>No notifications yet</Text>
              </View>
            ) : (
              <View style={{ marginBottom: 20 }}>
                {Object.entries(groupNotificationsByDate(notifications)).map(([date, dateNotifications]) => (
                  <View key={date} style={{ marginBottom: 20 }}>
                    <Text style={{ fontSize: 11, color: theme.colors.textSecondary, fontWeight: '700', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      {date}
                    </Text>
                    <View style={{ gap: 8 }}>
                      {dateNotifications.map((notification) => (
                        <React.Fragment key={notification.id}>
                          {renderNotificationItem({ item: notification })}
                        </React.Fragment>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  headerTitle: { fontSize: 24, fontWeight: '700' },
  headerCount: { fontSize: 13 },
  markAllReadBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: '#FF9100',
  },
  markAllReadText: {
    color: '#000',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyState: { alignItems: 'center', paddingVertical: 60 },
  emptyIcon: { width: 80, height: 80, borderRadius: 40, justifyContent: 'center', alignItems: 'center', marginBottom: 16 },
  emptyText: { fontSize: 14, fontWeight: '500' },
});
