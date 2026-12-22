import { Platform, Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { apiService } from '@services/api';
import { navigate } from '@services/navigationService';
import { WidgetStorage, WIDGET_STORAGE_KEYS } from '@services/widgetStorage';

const IS_EXPO_GO = Constants.appOwnership === 'expo';

let Notifications: any = null;
let TaskManager: any = null;

try {
  Notifications = require('expo-notifications');
  TaskManager = require('expo-task-manager');
  console.log('[NOTIFICATIONS] Module loaded', IS_EXPO_GO ? '(Expo Go - local OK)' : '(standalone)');
} catch (error: any) {
  console.warn('⚠️ [NOTIFICATIONS] Failed to import notification modules:', error?.message || error);
}

const IS_DEV = process.env.EXPO_PUBLIC_DEVELOPMENT_MODE === 'true';
const PENDING_PUSH_KEY = 'pending_push_subscription';

// Callbacks for navigation and unread count management
let onIncrementUnread: (() => void) | null = null;

export const setNotificationCallbacks = (incrementUnread: () => void) => {
  onIncrementUnread = incrementUnread;
};

/**
 * Development logging helper
 */
const devLog = (message: string, data?: any) => {
  if (IS_DEV) {
    console.log(`[DEV] ${message}`, data || '');
  }
};

const parseMaybeJson = (value: any) => {
  if (!value || typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const RECENT_NOTIFICATION_LIMIT = 3;

/**
 * Android notification channels.
 * Android 8+ (API 26+) REQUIRES a channel for a heads-up banner + sound to show.
 * Without this, remote pushes land silently in the tray. These IDs are referenced
 * by the backend Expo push payload via `channelId`.
 */
export const ANDROID_CHANNELS = {
  default: 'default',
  rideRequests: 'ride-requests',
  rideUpdates: 'ride-updates',
  liveTracking: 'live-tracking',
  chat: 'chat',
} as const;

/**
 * Map a notification `type` to the correct Android channel id.
 * Used by the app for local notifications; the backend sends the same ids.
 */
export const channelIdForType = (type?: string): string => {
  switch (String(type || '').toLowerCase()) {
    case 'ride_request':
      return ANDROID_CHANNELS.rideRequests;
    case 'ride_accepted':
    case 'ride_update':
    case 'driver_arrived':
    case 'trip_started':
    case 'ride_completed':
    case 'ride_cancelled':
      return ANDROID_CHANNELS.rideUpdates;
    case 'live_tracking':
      return ANDROID_CHANNELS.liveTracking;
    case 'message':
    case 'chat_message':
    case 'support_message':
      return ANDROID_CHANNELS.chat;
    default:
      return ANDROID_CHANNELS.default;
  }
};

/**
 * Create all Android notification channels. Safe to call repeatedly (idempotent).
 */
export const setupAndroidChannels = async () => {
  if (!Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Notifications module unavailable');
    return;
  }
  if (IS_EXPO_GO) console.log('[NOTIFICATIONS] Expo Go: setting up local channels');

  if (Platform.OS !== 'android') return;
  try {
    const customSound = null;
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.default, {
      name: 'General',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#1a1a1a',
      sound: null,
    });

    // High-urgency channel for drivers receiving new ride requests.
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.rideRequests, {
      name: 'Ride Requests',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 250, 400],
      lightColor: '#00C853',
      sound: null,
      bypassDnd: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
    });

    // Ride lifecycle updates for riders (accepted / arrived / started / completed).
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.rideUpdates, {
      name: 'Ride Updates',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#1a1a1a',
      sound: null,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });

    // Live tracking updates - MAX importance for heads-up banner
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.liveTracking, {
      name: 'Live Tracking',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 200, 100, 200],
      lightColor: '#34D399',
      sound: null,
      bypassDnd: false,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
      enableVibrate: true,
      showBadge: true,
    });

    await Notifications.setNotificationChannelAsync(ANDROID_CHANNELS.chat, {
      name: 'Messages',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 150, 200],
      sound: null,
    });

    console.log('✅ [NOTIFICATIONS] Android notification channels configured');
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Failed to configure Android channels:', error);
  }
};

/**
 * Resolve the EAS projectId from every source Expo may expose it on.
 * A missing projectId is a common cause of getExpoPushTokenAsync failing in
 * standalone builds, so we centralize the lookup.
 */
export const getExpoProjectId = (): string | undefined => {
  return (
    process.env.EXPO_PUBLIC_PROJECT_ID ||
    (Constants as any)?.expoConfig?.extra?.eas?.projectId ||
    (Constants as any)?.easConfig?.projectId ||
    (Constants as any)?.expoConfig?.updates?.url?.match?.(/\/([0-9a-f-]{36})$/i)?.[1] ||
    undefined
  );
};

const toWidgetNotificationItem = (notificationOrData: any = {}) => {
  const payload = normalizeNotificationPayload(notificationOrData);
  return {
    id: String(payload?.notificationId || payload?.id || Date.now()),
    title: String(payload?.title || payload?.notification_title || 'Notification'),
    body: String(payload?.body || payload?.message || payload?.notification_body || ''),
    route: String(payload?.deeplink || payload?.deep_link || payload?.action_url || payload?.actionUrl || payload?.link || payload?.url || ''),
    type: String(payload?.type || payload?.notification_type || ''),
    createdAt: new Date().toISOString(),
  };
};

const syncNotificationWidget = async (notificationOrData: any = {}) => {
  try {
    const current = await WidgetStorage.getItem<any[]>(WIDGET_STORAGE_KEYS.notifications);
    const nextItem = toWidgetNotificationItem(notificationOrData);
    const next = [nextItem, ...(Array.isArray(current) ? current : [])]
      .filter((item, index, array) => index === array.findIndex((candidate) => candidate.id === item.id))
      .slice(0, RECENT_NOTIFICATION_LIMIT);

    await WidgetStorage.setItem(WIDGET_STORAGE_KEYS.notifications, next);
    await WidgetStorage.refresh();
  } catch (error) {
    console.log('Failed to sync notification widget:', error);
  }
};

export const normalizeNotificationPayload = (notificationOrData: any = {}) => {
  const metadata = parseMaybeJson(notificationOrData.metadata) || {};
  const data = parseMaybeJson(notificationOrData.data) || {};
  return {
    ...metadata,
    ...data,
    ...notificationOrData,
    metadata,
    data,
  };
};

const isAllowedNotificationPath = (path: string) =>
  path.startsWith('/rider/') || path.startsWith('/driver/') || /^\/legal\/[a-z0-9-]+/i.test(path);

const cleanRoute = (route?: any) => {
  if (typeof route !== 'string' || !route.trim()) return null;
  const trimmed = route.trim();
  if (/^charterkeke:\/\//i.test(trimmed)) {
    return cleanRoute(trimmed.replace(/^charterkeke:\/\//i, '/'));
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const match = trimmed.match(/^https?:\/\/[^/]+(\/[^#]*)?/i);
    const path = match?.[1] || null;
    if (!path) return null;
    return isAllowedNotificationPath(path) ? path : null;
  }
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (path.startsWith('/admin/') || path.startsWith('/auth/') || path.startsWith('/api/')) return null;
  return isAllowedNotificationPath(path) ? path : null;
};

const recordCampaignOpen = async (data: any) => {
  const payload = normalizeNotificationPayload(data);
  const campaignId = payload?.campaignId || payload?.campaign_id;

  if (!campaignId) {
    return;
  }

  try {
    await apiService.post('/mobile-push/open', {
      campaignId,
      notificationId: payload?.notificationId || payload?.notification_id || null,
      recipientUserId: payload?.recipientUserId || payload?.recipient_user_id || payload?.userId || null,
    });
  } catch (error) {
    console.log('Failed to record mobile push open:', error);
  }
};

export const resolveNotificationRoute = (data: any, userRole?: 'driver' | 'rider' | string) => {
  const payload = normalizeNotificationPayload(data);
  const explicitRoute = cleanRoute(
    payload?.deeplink ||
      payload?.deep_link ||
      payload?.action_url ||
      payload?.actionUrl ||
      payload?.link ||
      payload?.url
  );

  if (explicitRoute) {
    return explicitRoute;
  }

  const rideId = payload?.rideId || payload?.ride_id || payload?.ride?.id;
  const ticketId = payload?.ticketId || payload?.ticket_id || payload?.support_ticket_id;
  const chatId = payload?.chatId || payload?.chat_id;
  const role = userRole || payload?.userRole || payload?.user_role || payload?.role;
  const type = String(payload?.type || payload?.notification_type || '').toLowerCase();
  const relatedTable = String(payload?.related_table || payload?.table || '').toLowerCase();

  if (relatedTable === 'messages' || chatId) {
    return `/${role === 'driver' ? 'driver' : 'rider'}/chat${rideId ? `?rideId=${rideId}` : chatId ? `?chatId=${chatId}` : ''}`;
  }

  switch (type) {
    case 'ride':
      return role === 'driver'
        ? rideId ? `/driver/ride-details?rideId=${rideId}` : '/driver/rides'
        : rideId ? `/rider/ride-details?rideId=${rideId}` : '/rider/rides-history';
    case 'ride_request':
      return rideId ? `/driver/available-rides?focusRide=${rideId}` : '/driver/rides';
    case 'ride_accepted':
    case 'ride_update':
    case 'driver_arrived':
    case 'trip_started':
      return role === 'driver'
        ? rideId ? `/driver/ride-details?rideId=${rideId}` : '/driver/rides'
        : rideId ? `/rider/active-ride?rideId=${rideId}` : '/rider/rides-history';
    case 'ride_completed':
    case 'ride_cancelled':
      return role === 'driver'
        ? rideId ? `/driver/ride-details?rideId=${rideId}` : '/driver/rides'
        : rideId ? `/rider/ride-details?rideId=${rideId}` : '/rider/rides-history';
    case 'support_message':
    case 'support_reply':
    case 'support_ticket':
    case 'ticket_updated':
    case 'ticket_reply':
      return ticketId ? `/${role === 'driver' ? 'driver' : 'rider'}/help-and-support?ticketId=${ticketId}` : `/${role === 'driver' ? 'driver' : 'rider'}/help-and-support`;
    case 'message':
    case 'chat_message':
      return `/${role === 'driver' ? 'driver' : 'rider'}/chat${rideId ? `?rideId=${rideId}` : chatId ? `?chatId=${chatId}` : ''}`;
    case 'remittance_due':
    case 'remittance_reminder':
    case 'remittance_countdown':
    case 'payment_received':
    case 'payment':
      return '/driver/wallet';
    case 'welcome':
      return role === 'driver' ? '/driver/home' : '/rider/booking';
    default:
      return null;
  }
};

/**
 * Configure notification behavior and handlers
 */
export const configureNotifications = async () => {
  if (!Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Notifications module unavailable');
    return;
  }
  if (IS_EXPO_GO) {
    console.log('[NOTIFICATIONS] Expo Go detected — configuring local notifications only (push tokens limited)');
  }

  try {
    // Android channels MUST exist before any notification is shown (API 26+).
    await setupAndroidChannels();

    await Notifications.setNotificationCategoryAsync('ride_request_action', [
      {
        identifier: 'RIDE_ACCEPT_ACTION',
        buttonTitle: 'Accept',
        options: { opensAppToForeground: false },
      },
      {
        identifier: 'RIDE_REJECT_ACTION',
        buttonTitle: 'Reject',
        options: { opensAppToForeground: false, isDestructive: true },
      },
    ]);

    await Notifications.setNotificationCategoryAsync('ride_update_action', [
      {
        identifier: 'OPEN_RIDE',
        buttonTitle: 'Open Ride',
        options: { opensAppToForeground: true },
      },
      {
        identifier: 'VIEW_CHAT',
        buttonTitle: 'Chat',
        options: { opensAppToForeground: true },
      },
    ]);

    await Notifications.setNotificationCategoryAsync('support_action', [
      {
        identifier: 'OPEN_SUPPORT',
        buttonTitle: 'Open Support',
        options: { opensAppToForeground: true },
      },
    ]);

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true,
        shouldSetBadge: true,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });

    // Check permissions on app startup without blocking UI or throwing unhandled errors
    console.log('🔔 [NOTIFICATIONS] Checking notification permissions on app startup...');
    try {
      const perms = await Notifications.getPermissionsAsync?.();
      if (perms?.status === 'granted') {
        // Only fetch push token asynchronously if permission was already granted
        void requestNotificationPermissions().catch(() => null);
      }
    } catch (permErr) {
      console.warn('⚠️ [NOTIFICATIONS] Initial permission check notice:', permErr);
    }

    // Handle notification when app is in foreground
    Notifications.addNotificationReceivedListener((notification: any) => {
      console.log('📬 [NOTIFICATIONS] Received while app open:', notification.request.content.title);
      // Increment unread count when notification is received
      if (onIncrementUnread) {
        onIncrementUnread();
      }
      void syncNotificationWidget(notification.request.content);
    });

    // Handle notification when user taps it
    Notifications.addNotificationResponseReceivedListener((response: any) => {
      console.log('👆 [NOTIFICATIONS] User tapped notification:', response.notification.request.content.title);
      handleNotificationResponse(response);
    });

    console.log('✅ [NOTIFICATIONS] Notification handlers configured');
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error configuring notifications:', error);
  }
};

/**
 * Request notification permissions and get push token
 * Handles Firebase FCM errors gracefully by separating permission request from token retrieval
 */
export const requestNotificationPermissions = async () => {
  if (!Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Notifications module unavailable');
    return null;
  }

  try {
    devLog('Requesting notification permissions...');
    console.log('🔔 [NOTIFICATIONS] Requesting permissions...');

    // Step 1: Check and request permissions (independent of token retrieval)
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.warn('⚠️ [NOTIFICATIONS] Permission denied by user');
      devLog('Permission denied by user');
      return null;
    }

    console.log('✅ [NOTIFICATIONS] Permissions granted');

    // Step 2: Try to get a native device push token first on real builds.
    // Expo Go may still require Expo push tokens, so we fall back gracefully.
    try {
      const projectId = getExpoProjectId();
      if (!projectId) {
        console.warn('⚠️ [NOTIFICATIONS] No EAS projectId resolved — push token may fail. Check app.json extra.eas.projectId');
      }
      const tokenValue = (await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
      )).data;
      devLog('Got push token:', tokenValue.slice(0, 30) + '...');

      console.log('✅ [NOTIFICATIONS] Push token obtained:', tokenValue.slice(0, 20) + '...');
      return tokenValue;
    } catch (tokenError: any) {
      // Handle specific Firebase/FCM errors
      const errorMessage = tokenError?.message || String(tokenError);
      const errorCode = tokenError?.code || '';

      // Check for MISSING_INSTANCEID_SERVICE error (Firebase not initialized on device)
      if (errorMessage.includes('MISSING_INSTANCEID_SERVICE') ||
          errorMessage.includes('java.io.IOException')) {
        console.warn('⚠️ [NOTIFICATIONS] Firebase/Google Play Services unavailable on this device');
        console.warn('📱 This is normal on emulators without Google Play Services installed');
        console.log('💡 [NOTIFICATIONS] On real devices, ensure Google Play Services is installed');
        devLog('Firebase unavailable, permissions still granted');

        return `placeholder_${Date.now()}_${Platform.OS}`;
      }

      // For other token errors, still allow subscription with placeholder
      console.warn('⚠️ [NOTIFICATIONS] Could not obtain push token:', errorMessage);
      console.warn('💡 [NOTIFICATIONS] Will retry token retrieval later');
      devLog('Token retrieval failed, using placeholder');

      return `placeholder_${Date.now()}_${Platform.OS}`;
    }
  } catch (error: any) {
    const errorMessage = error?.message || String(error);
    console.error('❌ [NOTIFICATIONS] Error requesting permissions:', error);

    // Don't fail completely - permission might still be granted
    if (errorMessage.includes('MISSING_INSTANCEID_SERVICE')) {
      console.warn('⚠️ [NOTIFICATIONS] Permissions granted but token unavailable (Firebase issue)');
      return `placeholder_${Date.now()}_${Platform.OS}`;
    }

    devLog('Permission request error:', error);
    return null;
  }
};

/**
 * Check if user has already seen the welcome notification
 */
export const hasSeenWelcomeNotification = async (): Promise<boolean> => {
  try {
    const seen = await AsyncStorage.getItem('welcomeNotificationSeen');
    return seen === 'true';
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error checking welcome status:', error);
    return false;
  }
};

/**
 * Update welcome notification seen state
 */
export const markWelcomeNotificationSeen = async (seen: boolean = true) => {
  try {
    if (seen) {
      await AsyncStorage.setItem('welcomeNotificationSeen', 'true');
    } else {
      await AsyncStorage.removeItem('welcomeNotificationSeen');
    }
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error updating welcome state:', error);
  }
};

/**
 * Send welcome notification on first app launch
 */
export const sendWelcomeNotification = async () => {
  if (!Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Notifications module unavailable');
    await markWelcomeNotificationSeen();
    return;
  }

  try {
    console.log('🎉 [NOTIFICATIONS] Sending welcome notification...');

    // Send the welcome notification
    await Notifications.scheduleNotificationAsync({
      content: {
        title: '🎉 Welcome to Charter Keke!',
        body: 'Get 10% off your second ride when you book a ride successfully for the first time',
        data: {
          type: 'welcome',
          code: 'KEKE10',
          discount: '10',
          action: 'open_booking',
        },
        badge: 1,
        sound: 'default',
      },
      trigger: {
        type: 'time' as any,
        seconds: 2,
        channelId: ANDROID_CHANNELS.default,
      },
    });

    await markWelcomeNotificationSeen();

    console.log('✅ [NOTIFICATIONS] Welcome notification sent');
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error sending welcome notification:', error);
  }
};

/**
 * Subscribe to push notifications from backend
 * Handles cases where token is temporarily unavailable (Firebase not initialized)
 */
export const subscribeToPushNotifications = async (userId: string) => {
  try {
    console.log('📡 [NOTIFICATIONS] Subscribing to push for user:', userId);

    // Get push token (may be placeholder if Firebase unavailable)
    const pushToken = await requestNotificationPermissions();
    if (!pushToken) {
      console.warn('⚠️ [NOTIFICATIONS] No push token or permissions available');
      // Still try to sync permission status to backend
      try {
        await apiService.post('/notifications/subscribe', {
          pushToken: null,
          push_token: null,
          platform: Platform.OS,
          status: 'permission_denied',
          action: 'subscribe',
          source: IS_DEV ? 'expo-go-or-dev-client' : 'production-build',
        });
      } catch (err) {
        // Ignore if backend call fails
      }
      return;
    }

    const isPlaceholder = pushToken.startsWith('placeholder_');
    
    if (isPlaceholder) {
      console.log('⏳ [NOTIFICATIONS] Using temporary placeholder token (Firebase not ready)');
    }

    // Save subscription to device storage
    const subscription = {
      userId,
      pushToken,
      subscribedAt: new Date().toISOString(),
      platform: Platform.OS,
      isPlaceholder,
    };

    await AsyncStorage.setItem('pushSubscription', JSON.stringify(subscription));
    await AsyncStorage.setItem('expo_push_token', pushToken);

    if (!userId) {
      await AsyncStorage.setItem(PENDING_PUSH_KEY, JSON.stringify(subscription));
      console.log('⏳ [NOTIFICATIONS] Stored pending push subscription until user ID is available');
    }

    try {
      const subscriptionPayload: any = {
        pushToken,
        push_token: pushToken,
        platform: Platform.OS,
        userId,
        action: 'subscribe',
        source: IS_DEV ? 'expo-go-or-dev-client' : 'production-build',
      };

      // Include status indicators for backend to understand token state
      if (isPlaceholder) {
        subscriptionPayload.status = 'permission_granted_token_pending';
        subscriptionPayload.reason = 'Firebase/Google Play Services not available';
      } else {
        subscriptionPayload.status = 'token_ready';
      }

      const backendResponse = await apiService.post('/notifications/subscribe', subscriptionPayload);
      console.log('✅ [NOTIFICATIONS] Push subscription synced to backend');
      // console.log('📡 [NOTIFICATIONS] Subscribe response:', JSON.stringify(backendResponse));
      await AsyncStorage.removeItem(PENDING_PUSH_KEY);
    } catch (backendError) {
      console.error('❌ [NOTIFICATIONS] Failed syncing push subscription to backend:', backendError);
      // Don't fail - permission is still granted
    }

    console.log('✅ [NOTIFICATIONS] Subscribed to push notifications');

    // If using placeholder, schedule a retry for getting real token
    if (isPlaceholder) {
      scheduleTokenRetry(userId);
    }

    // Send welcome notification on first app run
    const hasSeen = await hasSeenWelcomeNotification();
    if (!hasSeen && !isPlaceholder) {
      console.log('🎯 [NOTIFICATIONS] First time user - sending welcome notification');
      await sendWelcomeNotification();
    }

    return subscription;
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Subscription error:', error);
    // Don't throw - allow app to continue even if subscription fails
  }
};

/**
 * Schedule automatic retry for getting real push token
 * Retries up to 5 times with exponential backoff
 */
const scheduleTokenRetry = async (userId: string, attempt: number = 1) => {
  if (!Notifications) return;

  const MAX_RETRIES = 5;

  if (attempt > MAX_RETRIES) {
    console.warn('⚠️ [NOTIFICATIONS] Max retry attempts reached for push token');
    return;
  }

  // Exponential backoff: 10s, 20s, 40s, 80s, 160s
  const delaySeconds = Math.min(10 * Math.pow(2, attempt - 1), 300);

  setTimeout(async () => {
    try {
      console.log(`🔄 [NOTIFICATIONS] Retry attempt ${attempt}/${MAX_RETRIES} to get real push token`);

      const projectId = getExpoProjectId();
      const realToken = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);

      if (realToken?.data && !realToken.data.startsWith('placeholder')) {
        console.log('✅ [NOTIFICATIONS] Successfully obtained real push token on retry');

        // Update local storage with real token
        const subscriptionStr = await AsyncStorage.getItem('pushSubscription');
        if (subscriptionStr) {
          const subscription = JSON.parse(subscriptionStr);
          subscription.pushToken = realToken.data;
          subscription.isPlaceholder = false;
          await AsyncStorage.setItem('pushSubscription', JSON.stringify(subscription));
        }
          await AsyncStorage.setItem('expo_push_token', realToken.data);

        // Sync real token to backend
        try {
        const backendResponse = await apiService.post('/notifications/subscribe', {
          pushToken: realToken.data,
          push_token: realToken.data,
          platform: Platform.OS,
          status: 'token_ready',
          action: 'subscribe',
          source: IS_DEV ? 'expo-go-or-dev-client' : 'production-build',
        });
        console.log('📡 [NOTIFICATIONS] Retry response:', JSON.stringify(backendResponse));
        console.log('✅ [NOTIFICATIONS] Real token synced to backend');
        } catch (err) {
          console.error('❌ [NOTIFICATIONS] Failed to sync real token to backend:', err);
        }

        return; // Success, no more retries needed
      }
    } catch (error: any) {
      const errorMessage = error?.message || String(error);
      if (errorMessage.includes('MISSING_INSTANCEID_SERVICE')) {
        console.log(`⏳ [NOTIFICATIONS] Firebase still unavailable (retry ${attempt}/${MAX_RETRIES})`);
      } else {
        console.error(`❌ [NOTIFICATIONS] Retry attempt ${attempt} failed:`, error);
      }

      // Schedule next retry
      if (attempt < MAX_RETRIES) {
        scheduleTokenRetry(userId, attempt + 1);
      }
    }
  }, delaySeconds * 1000);
};

/**
 * Handle notification action (accept ride, decline, etc)
 */
const handleNotificationResponse = async (response: any) => {
    const { notification } = response;
    const data = notification.request.content.data;
    const actionId = response.actionIdentifier;

  void syncNotificationWidget(notification.request.content);
  void recordCampaignOpen(data);

  if (actionId === 'RIDE_ACCEPT_ACTION' && data.rideId) {
    try {
      await apiService.post('/driver/accept-ride', { rideId: data.rideId });
      console.log('✅ [NOTIFICATIONS] Ride accepted from notification action:', data.rideId);
    } catch (error) {
      console.error('❌ [NOTIFICATIONS] Failed to accept ride from notification action:', error);
      const message = (error as any)?.message || 'Unable to accept ride.';
      Alert.alert('Unable to Accept Ride', message);
    }
    return;
  }

  if (actionId === 'RIDE_REJECT_ACTION' && data.rideId) {
    try {
      await apiService.post('/driver/reject-ride', { rideId: data.rideId });
      console.log('✅ [NOTIFICATIONS] Ride rejected from notification action:', data.rideId);
    } catch (error) {
      console.error('❌ [NOTIFICATIONS] Failed to reject ride from notification action:', error);
    }
    return;
  }

  if (actionId === 'OPEN_RIDE' && data.rideId) {
    const role = String(data.userRole || data.role || '');
    navigate(resolveNotificationRoute({ ...data, type: data.type || 'ride_update' }, role) || `/rider/active-ride?rideId=${data.rideId}`);
    return;
  }

  if (actionId === 'VIEW_CHAT' && data.rideId) {
    navigate(`/${data.userRole === 'driver' ? 'driver' : 'rider'}/chat?rideId=${data.rideId}`);
    return;
  }

  if (actionId === 'OPEN_SUPPORT') {
    const role = String(data.userRole || data.role || '');
    navigate(resolveNotificationRoute({ ...data, type: 'support_ticket' }, role) || `/${role === 'driver' ? 'driver' : 'rider'}/help-and-support`);
    return;
  }

  console.log('🎯 [NOTIFICATIONS] Handling action for type:', data.type);

  const explicitRoute = resolveNotificationRoute(data);
  if (explicitRoute) {
    navigate(explicitRoute);
    return;
  }

  switch (data.type) {
    case 'welcome':
      console.log('🎉 [NOTIFICATIONS] Welcome notification tapped - opening booking');
      navigate('/rider/booking');
      break;

    case 'ride_request':
      console.log('🚗 [NOTIFICATIONS] Ride request:', data.rideId);
      if (data.rideId) {
        navigate(`/driver/available-rides?focusRide=${data.rideId}`);
      }
      break;

    case 'ride_accepted':
      console.log('✅ [NOTIFICATIONS] Ride accepted by driver:', data.driverId);
      if (data.rideId) {
        navigate(`/rider/active-ride?rideId=${data.rideId}`);
      }
      break;

    case 'ride_update':
      console.log('📍 [NOTIFICATIONS] Ride update:', data.status);
      if (data.rideId) {
        if (data.userRole === 'rider') {
          navigate(`/rider/active-ride?rideId=${data.rideId}`);
        } else if (data.userRole === 'driver') {
          navigate(`/driver/active-rides?rideId=${data.rideId}`);
        }
      }
      break;

    case 'ride_completed':
      console.log('✅ [NOTIFICATIONS] Ride completed:', data.rideId);
      if (data.rideId && data.userRole === 'rider') {
        navigate(`/rider/rides-history?completedRideId=${data.rideId}`);
      } else if (data.rideId && data.userRole === 'driver') {
        navigate(`/driver/completed-rides?completedRideId=${data.rideId}`);
      }
      break;

    case 'support_message':
      console.log('💬 [NOTIFICATIONS] Support message received');
      navigate('/help-and-support');
      break;

    default:
      console.log('❓ [NOTIFICATIONS] Unknown notification type:', data.type);
  }
};

/**
 * Send a local notification (for testing)
 */
export const sendLocalNotification = async (
  title: string,
  message: string,
  data?: Record<string, any>
) => {
  if (!Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Notifications module unavailable');
    return;
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body: message,
        data: data || {},
        sound: 'default',
        badge: 1,
      },
      trigger: {
        type: 'time' as any,
        seconds: 1,
        channelId: channelIdForType(data?.type),
      },
    });
    console.log('✅ [NOTIFICATIONS] Local notification sent:', title);
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error sending local notification:', error);
  }
};

/**
 * Get stored push subscription
 */
export const getPushSubscription = async () => {
  try {
    const subscription = await AsyncStorage.getItem('pushSubscription');
    return subscription ? JSON.parse(subscription) : null;
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error getting subscription:', error);
    return null;
  }
};

/**
 * Clear push subscription (on logout)
 */
export const clearPushSubscription = async () => {
  try {
    // Get the current push token to remove from database
      const storedSubscription = await AsyncStorage.getItem('pushSubscription');
      const legacyToken = await AsyncStorage.getItem('expo_push_token');
      const pushToken = legacyToken || (storedSubscription ? JSON.parse(storedSubscription)?.pushToken : null);
    
    try {
      if (pushToken) {
        // Remove specific token subscription
        await apiService.delete('/notifications/subscribe', {
          data: { push_token: pushToken },
        });
      } else {
        // Fallback: remove all subscriptions if no token stored
        await apiService.delete('/notifications/subscribe');
      }
    } catch (error) {
      console.error('❌ [NOTIFICATIONS] Failed removing backend subscription:', error);
    }

    await AsyncStorage.removeItem('pushSubscription');
    await AsyncStorage.removeItem('expo_push_token');
    console.log('✅ [NOTIFICATIONS] Subscription cleared');
  } catch (error) {
    console.error('❌ [NOTIFICATIONS] Error clearing subscription:', error);
  }
};

/**
 * Manually retry getting push token (useful for settings screen or after device returns online)
 */
export const manuallyRetryPushToken = async (userId: string) => {
  if (!Notifications) {
    return { success: false, message: 'Push notifications unavailable' };
  }

  try {
    console.log('🔄 [NOTIFICATIONS] Manual push token retry initiated');

    const projectId = getExpoProjectId();
    const realToken = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );

    if (!realToken?.data) {
      console.warn('⚠️ [NOTIFICATIONS] Token still unavailable');
      return { success: false, message: 'Firebase still initializing. Try again in a moment.' };
    }

    if (realToken.data.startsWith('placeholder')) {
      console.warn('⚠️ [NOTIFICATIONS] Still getting placeholder token');
      return { success: false, message: 'Google Play Services still initializing' };
    }

    console.log('✅ [NOTIFICATIONS] Real token obtained:', realToken.data.slice(0, 20) + '...');

    // Update local storage
    const subscriptionStr = await AsyncStorage.getItem('pushSubscription');
    if (subscriptionStr) {
      const subscription = JSON.parse(subscriptionStr);
      subscription.pushToken = realToken.data;
      subscription.isPlaceholder = false;
      subscription.tokenUpdatedAt = new Date().toISOString();
      await AsyncStorage.setItem('pushSubscription', JSON.stringify(subscription));
    }

    // Sync to backend
    try {
    const backendResponse = await apiService.post('/notifications/subscribe', {
      pushToken: realToken.data,
      push_token: realToken.data,
      platform: Platform.OS,
      status: 'token_ready',
      action: 'subscribe',
      source: IS_DEV ? 'expo-go-or-dev-client' : 'production-build',
    });
    console.log('📡 [NOTIFICATIONS] Manual retry response:', JSON.stringify(backendResponse));
    console.log('✅ [NOTIFICATIONS] Real token synced to backend');
      return { success: true, message: 'Push token updated successfully!', token: realToken.data };
    } catch (err) {
      console.error('❌ [NOTIFICATIONS] Failed to sync real token to backend:', err);
      return { success: false, message: 'Token obtained but sync failed. Will retry automatically.' };
    }
  } catch (error: any) {
    const errorMessage = error?.message || String(error);
    console.error('❌ [NOTIFICATIONS] Manual retry failed:', error);

    if (errorMessage.includes('MISSING_INSTANCEID_SERVICE')) {
      return {
        success: false,
        message: 'Google Play Services not available on this device. Manual token unavailable.'
      };
    }

    return { success: false, message: errorMessage };
  }
};

export const flushPendingPushSubscription = async (userId: string) => {
  try {
    if (!userId) return false;

    const pending = await AsyncStorage.getItem(PENDING_PUSH_KEY);
    const stored = await AsyncStorage.getItem('pushSubscription');
    const raw = pending || stored;
    if (!raw) return false;

    const subscription = JSON.parse(raw);
    if (!subscription?.pushToken) return false;

    const backendResponse = await apiService.post('/notifications/subscribe', {
      pushToken: subscription.pushToken,
      push_token: subscription.pushToken,
      platform: subscription.platform || Platform.OS,
      status: subscription.isPlaceholder ? 'permission_granted_token_pending' : 'token_ready',
      userId,
      action: 'subscribe',
      source: IS_DEV ? 'expo-go-or-dev-client' : 'production-build',
    });
    // console.log('📡 [NOTIFICATIONS] Flush response:', JSON.stringify(backendResponse));

    await AsyncStorage.removeItem(PENDING_PUSH_KEY);
    console.log('✅ [NOTIFICATIONS] Pending push subscription flushed to backend');
    return true;
  } catch (error: any) {
    const status = error?.response?.status ?? error?.status;
    if (status === 401 || status === 403) {
      await AsyncStorage.removeItem(PENDING_PUSH_KEY);
      console.warn('⚠️ [NOTIFICATIONS] Cleared stale pending push subscription after auth failure');
      return false;
    }
    console.error('❌ [NOTIFICATIONS] Failed to flush pending push subscription:', error);
    return false;
  }
};

/**
 * Background notification task (when app is terminated)
 */
const NOTIFICATION_BACKGROUND_TASK = 'NOTIFICATION_BACKGROUND_TASK';

export const registerBackgroundNotificationTask = () => {
  // Skip in Expo Go
  if (IS_EXPO_GO || !TaskManager || !Notifications) {
    console.log('⚠️ [NOTIFICATIONS] Skipping background task registration (Expo Go or TaskManager unavailable)');
    return;
  }

  TaskManager.defineTask(NOTIFICATION_BACKGROUND_TASK, async ({ data, error }: any) => {
    if (error) {
      console.error('❌ [NOTIFICATIONS] Background task error:', error);
      return;
    }

    console.log('📬 [NOTIFICATIONS] Background notification received');
    handleNotificationResponse({
      notification: data as any,
      actionName: 'default',
    } as any);
  });
};
