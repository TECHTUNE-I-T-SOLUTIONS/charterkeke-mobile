import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { COLORS } from '@/utils/colors';
import { apiService } from '@/services/api';
import { normalizeNotificationPayload, resolveNotificationRoute } from '@/services/notificationService';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { useNotifications } from '@/hooks/useLocationCache';
import { SPACING, RADIUS, TYPE } from '@/constants/design';

interface Notification {
  id: string;
  title?: string;
  message: string;
  type?: string;
  is_read?: boolean | null;
  read?: boolean | null;
  created_at: string;
  action_url?: string;
  deep_link?: string;
  metadata?: any;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { user, isLoading: authLoading } = useAuth();
  const [markingAsRead, setMarkingAsRead] = useState<string | null>(null);

  // Use React Query caching hook for notifications (auto-refreshes every 30s)
  const { 
    data: notificationsData = [] as Notification[], 
    isLoading: loading, 
    isFetching: refreshing, 
    error,
    refetch 
  } = useNotifications();

  const isDark = theme?.mode === 'dark';
  const colors = isDark ? COLORS.dark : COLORS.light;

  // Use notifications data directly from React Query - no need to sync to local state
  // React Query already handles caching and memoization
  const notifications = Array.isArray(notificationsData) ? notificationsData : [];

  const onRefresh = async () => {
    await refetch();
  };

  const handleMarkAsRead = async (notificationId: string) => {
    try {
      setMarkingAsRead(notificationId);
      console.log('📝 [NOTIFICATIONS] Marking notification as read:', notificationId);
      
      await apiService.patch('/user/notifications', { notificationId });
      
      console.log('✅ [NOTIFICATIONS] Notification marked as read');
      // Refetch to sync with server state
      await refetch();
    } catch (error) {
      console.error('❌ [NOTIFICATIONS] Failed to mark as read:', error);
      Alert.alert('Error', 'Failed to mark notification as read');
    } finally {
      setMarkingAsRead(null);
    }
  };

  const handleNotificationPress = async (notification: Notification) => {
    if (!(notification.is_read || notification.read)) {
      await handleMarkAsRead(notification.id);
    }
    const payload = normalizeNotificationPayload(notification);
    const route = resolveNotificationRoute(payload, 'rider');
    if (route) {
      router.push(route as any);
    }
  };

  const getNotificationIcon = (type?: string) => {
    switch (type?.toLowerCase()) {
      case 'ride':
        return 'car';
      case 'payment':
        return 'credit-card';
      case 'warning':
        return 'alert-circle';
      case 'info':
        return 'information';
      case 'cancelled':
        return 'close-circle';
      default:
        return 'bell';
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

  const handleMarkAllAsRead = async () => {
    try {
      const unreadIds = notifications.filter(n => !(n.is_read || n.read)).map(n => n.id);
      if (unreadIds.length === 0) return;
      
      await apiService.patch('/user/notifications/mark-all-read');
      await refetch();
    } catch (error) {
      console.error('Failed to mark all as read:', error);
      Alert.alert('Error', 'Failed to mark all notifications as read');
    }
  };

  const unreadCount = Array.isArray(notifications) 
    ? notifications.filter(n => !(n.is_read || n.read)).length 
    : 0;

  if (authLoading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ListScreenSkeleton itemCount={5} />
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 }}>
          <MaterialCommunityIcons name="lock" size={48} color={colors.textSecondary} />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text, marginTop: 12 }}>
            Not Authenticated
          </Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
            Please log in to view your notifications.
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/auth/login')}
            style={{
              marginTop: 20,
              paddingHorizontal: 16,
              paddingVertical: 10,
              backgroundColor: colors.primary,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: isDark ? '#000000' : '#FFFFFF', fontWeight: '600' }}>Go to Login</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <ListScreenSkeleton itemCount={5} />
      </SafeAreaView>
    );
  }

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 }}>
          <MaterialCommunityIcons name="alert-circle" size={48} color="#EF4444" />
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text, marginTop: 12 }}>
            Error Loading Notifications
          </Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
            {error instanceof Error ? error.message : 'Failed to load notifications'}
          </Text>
          <TouchableOpacity
            onPress={() => refetch()}
            style={{
              marginTop: 20,
              paddingHorizontal: 16,
              paddingVertical: 10,
              backgroundColor: colors.primary,
              borderRadius: 8,
            }}
          >
            <Text style={{ color: isDark ? '#000000' : '#FFFFFF', fontWeight: '600' }}>Try Again</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Fixed Header */}
      <View style={{ paddingHorizontal: 18, paddingVertical: 12, backgroundColor: colors.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={[TYPE.title, { color: colors.text }]}>
            Notifications
          </Text>
          {unreadCount > 0 && (
            <TouchableOpacity
              onPress={handleMarkAllAsRead}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: RADIUS.button,
                backgroundColor: colors.primary,
              }}
            >
              <Text style={{ color: '#000', fontSize: 12, fontWeight: '600' }}>
                Mark all read
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={[TYPE.body, { color: colors.textSecondary, marginTop: 4 }]}>
          {notifications.length} total {unreadCount > 0 ? `• ${unreadCount} new` : ''}
        </Text>
      </View>

      {/* Scrollable Notifications List */}
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: 100 }}
      >
        {/* Notifications List */}
        <View style={{ paddingHorizontal: 18, marginTop: 8 }}>
          {notifications.length === 0 ? (
            <View
              style={{
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 48,
              }}
            >
              <MaterialCommunityIcons
                name="bell-off"
                size={48}
                color={colors.textSecondary}
              />
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: '600',
                  color: colors.text,
                  marginTop: 16,
                }}
              >
                No notifications yet
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  color: colors.textSecondary,
                  marginTop: 8,
                  textAlign: 'center',
                }}
              >
                You'll receive notifications about your rides and account activity here
              </Text>
            </View>
          ) : (
            <View style={{ marginBottom: 20 }}>
              {Object.entries(groupNotificationsByDate(notifications)).map(([date, dateNotifications]) => (
                <View key={date} style={{ marginBottom: 20 }}>
                  <Text style={[TYPE.caption, { color: colors.textSecondary, fontWeight: '700', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }]}>
                    {date}
                  </Text>
                  <View style={{ gap: 8 }}>
                    {dateNotifications.map((notification) => (
                      <TouchableOpacity
                        key={notification.id}
                        activeOpacity={0.75}
                        onPress={() => handleNotificationPress(notification)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderRadius: RADIUS.card,
                          backgroundColor: (notification.is_read || notification.read) ? colors.card : `${colors.primary}15`,
                          borderWidth: 0.3,
                          borderColor: (notification.is_read || notification.read) ? colors.border : colors.primary,
                        }}
                      >
                        {/* Icon */}
                        <View
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 16,
                            backgroundColor: colors.primary,
                            justifyContent: 'center',
                            alignItems: 'center',
                            marginRight: 12,
                          }}
                        >
                          <MaterialCommunityIcons
                            name={getNotificationIcon(notification.type) as any}
                            size={16}
                            color="#000"
                          />
                        </View>

                        {/* Content */}
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '600',
                              color: colors.text,
                              marginBottom: 2,
                            }}
                          >
                            {notification.title}
                          </Text>
                          <Text
                            style={{
                              fontSize: 11,
                              color: colors.textSecondary,
                              marginBottom: 4,
                              lineHeight: 16,
                            }}
                          >
                            {notification.message}
                          </Text>
                          <Text
                            style={{
                              fontSize: 10,
                              color: colors.textSecondary,
                            }}
                          >
                            {formatDate(notification.created_at)}
                          </Text>
                        </View>

                        {/* Actions */}
                        <View style={{ alignItems: 'center' }}>
                          {!notification.is_read && (
                            <View
                              style={{
                                width: 6,
                                height: 6,
                                borderRadius: 3,
                                backgroundColor: colors.primary,
                              }}
                            />
                          )}
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
