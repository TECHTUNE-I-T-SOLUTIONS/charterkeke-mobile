import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Image,
  Switch,
  Alert,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  Modal,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import ConfirmationDialog from '@/components/ui/ConfirmationDialog';
import { ProfileSkeleton } from '@/components/ProfileSkeleton';
import { apiService } from '@/services/api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cacheService } from '@/services/cache';
import { STORAGE_KEYS } from '@/utils/constants';
import { BRAND, COLORS } from '@/utils/colors';
import { useUpdateChecker } from '@/hooks/useUpdateChecker';
import { UpdateCheckerModal } from '@/components/UpdateCheckerModal';
import { getTourStorageKey } from '@/utils/appTour';
import { getAppVersionLabel } from '@/utils/appInfo';

interface ProfileData {
  id?: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  role?: string;
  status?: string;
  profile_complete?: boolean;
  created_at?: string;
  updated_at?: string;
  emergency_contact?: string;
  emergency_phone?: string;
  profile_picture_url?: string;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { logout } = useAuth();
  const { theme, mode, toggleTheme } = useTheme();

  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLogout, setShowLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => () => { mountedRef.current = false; }, []);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState(true);
  const renderedOnce = useRef(false);
  const [hasCached, setHasCached] = useState(false);
  const [referralCode, setReferralCode] = useState<string>('');
  const [rideStats, setRideStats] = useState({
    acceptedRides: 0,
    completedRides: 0,
    reviewsGiven: 0,
    averageRatingGiven: 0,
  });

  // Update checker
  const { isChecking, updateInfo, checkForUpdates, dismissUpdate } = useUpdateChecker();
  const [showUpdateModal, setShowUpdateModal] = useState(false);

  const isLight = theme.mode === 'light';

  useFocusEffect(
    React.useCallback(() => {
      if (!renderedOnce.current) {
        renderedOnce.current = true;
        loadProfileWithCache();
        const fetchReferralCode = async () => {
          try {
            const res = await apiService.getReferralCode();
            const codeStr = (res?.referralCode?.referral_code || res?.referral_code || '');
            setReferralCode(String(codeStr).trim());
          } catch (err) {
            console.error('[Profile] Error fetching referral code:', err);
            setReferralCode('');
          }
        };
        fetchReferralCode();
      }
    }, [])
  );

  const loadProfileWithCache = async () => {
    const cached = await cacheService.get<ProfileData>(STORAGE_KEYS.RIDER_PROFILE);
    if (cached) {
      setProfileData(cached);
      setHasCached(true);
      setLoading(false);
    }

    await loadProfile(!cached);
  };

  const loadProfile = async (showLoader: boolean = true) => {
    try {
      if (showLoader) setLoading(true);
      const res = await apiService.get('/user/profile');
      const nextProfile = (res as any)?.user || res;
      setProfileData(nextProfile);
      await cacheService.set(STORAGE_KEYS.RIDER_PROFILE, nextProfile);
      await loadRideStats((nextProfile as any)?.id || (res as any)?.user?.id || '');
    } catch (error) {
      console.error(error);
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const loadRideStats = async (userId: string) => {
    try {
      if (!userId) return;
      const [rideHistoryRes, reviewsRes] = await Promise.all([
        apiService.get('/user/ride-history?limit=200').catch(() => ({ rides: [] })),
        apiService.get(`/ride-reviews?reviewer_id=${userId}`).catch(() => ({ reviews: [] })),
      ]);

      const rides = (rideHistoryRes as any)?.rides || [];
      const acceptedRides = rides.filter((ride: any) =>
        ['accepted', 'started', 'in_progress', 'completed'].includes(String(ride.status || '').toLowerCase())
      ).length;
      const completedRides = rides.filter(
        (ride: any) => String(ride.status || '').toLowerCase() === 'completed'
      ).length;
      const reviews = (reviewsRes as any)?.reviews || (Array.isArray(reviewsRes) ? reviewsRes : []);
      const reviewRatings = reviews
        .map((review: any) => Number(review.rating))
        .filter((rating: number) => Number.isFinite(rating) && rating > 0);

      setRideStats({
        acceptedRides,
        completedRides,
        reviewsGiven: reviews.length,
        averageRatingGiven: reviewRatings.length
          ? reviewRatings.reduce((sum: number, rating: number) => sum + rating, 0) / reviewRatings.length
          : 0,
      });
    } catch (error) {
      console.error('[Profile] Failed to load ride stats:', error);
    }
  };

  const accountAge = useMemo(() => {
    if (!profileData?.created_at) return 'N/A';
    const created = new Date(profileData.created_at);
    if (Number.isNaN(created.getTime())) return 'N/A';
    const now = new Date();
    const diffMs = now.getTime() - created.getTime();
    const days = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
    const months = Math.floor(days / 30);
    const years = Math.floor(days / 365);
    if (years > 0) return `${years}y`;
    if (months > 0) return `${months}m`;
    return `${days}d`;
  }, [profileData?.created_at]);

  const handleLogout = async () => {
    if (loggingOut) return;

    setShowLogout(false);
    setLoggingOut(true);

    // Leave for the login screen FIRST, while the session is still intact. Clearing
    // the session first is what used to drop the app on "Unmatched Route": the rider
    // stack's auth guard fired mid-teardown and redirected to a route that no longer
    // exists. One frame of the overlay is enough for the spinner to paint.
    await new Promise<void>((resolve) => setTimeout(() => resolve(), 120));

    try {
      router.replace('/auth/login-new');
    } catch (navigationError) {
      console.warn('❌ [RIDER-PROFILE] Could not navigate to login before logout:', navigationError);
    }

    try {
      // Push unregister, server session close, cache wipe and WS teardown run in the
      // background now — the user is already on the login screen watching this.
      await logout();
    } catch (e) {
      // logout() clears local state even when the server call fails, so the user is
      // signed out either way; only a hard failure reaches here.
      console.warn('❌ [RIDER-PROFILE] Logout finished with an error:', e);
    } finally {
      if (mountedRef.current) setLoggingOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    try {
      setDeletingAccount(true);
      setShowDeleteAccount(false);
      await apiService.delete('/user/account');
      await logout();
      router.replace('/auth/welcome');
    } catch (error) {
      Alert.alert('Deletion failed', 'We could not delete your account. Please try again.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleCheckUpdates = async () => {
    const result = await checkForUpdates(true);
    if (result?.hasUpdate) {
      setShowUpdateModal(true);
    } else if (result) {
      Alert.alert('Up to Date', 'You have the latest version of Charter Keke!');
    }
  };

  const handleReplayTour = async () => {
    await AsyncStorage.removeItem(getTourStorageKey('rider')).catch(() => {});
    await AsyncStorage.removeItem('@charter_keke_tour_rider_booking_seen').catch(() => {});
    router.push('/rider/booking');
  };

  const handlePickAndUploadAvatar = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission required', 'Please allow photo library access to upload your profile picture.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const fileName = asset.fileName || asset.uri.split('/').pop() || 'avatar.jpg';
      const fileType = asset.mimeType || 'image/jpeg';

      const formData = new FormData();
      formData.append('profilePicture', {
        uri: asset.uri,
        type: fileType,
        name: fileName,
      } as any);

      setUploadingAvatar(true);
      const response: any = await apiService.post('/user/profile/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const newUrl = response?.user?.profile_picture_url;
      if (newUrl) {
        setProfileData((prev) => (prev ? { ...prev, profile_picture_url: newUrl } : prev));
      }

      Alert.alert('Success', 'Profile picture updated successfully.');
    } catch (error) {
      console.error('Avatar upload failed:', error);
      Alert.alert('Upload Failed', 'Unable to update profile picture. Please try again.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
        <ProfileSkeleton isDark={!isLight} />
      </SafeAreaView>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>Profile</Text>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {/* Profile Header */}
          <View style={styles.profileSection}>
            <View style={styles.avatarContainer}>
              <Image
                source={{
                  uri:
                    profileData?.profile_picture_url ||
                    `https://ui-avatars.com/api/?name=${profileData?.first_name || 'Rider'}&background=FF9101&color=000`,
                }}
                style={styles.avatar}
              />
              <TouchableOpacity
                style={[styles.editBadge, { borderColor: theme.colors.card }]}
                onPress={handlePickAndUploadAvatar}
                disabled={uploadingAvatar}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <MaterialCommunityIcons name="pencil" size={13} color="#000" />
              </TouchableOpacity>
            </View>
            {uploadingAvatar ? (
              <Text style={[styles.uploadingText, { color: theme.colors.textSecondary }]}>Uploading...</Text>
            ) : null}
            <Text style={[styles.name, { color: theme.colors.textPrimary }]}>
              {profileData?.first_name} {profileData?.last_name}
            </Text>
            <Text style={[styles.email, { color: theme.colors.textSecondary }]}>{profileData?.email}</Text>
          </View>

          {/* Stats */}
          <View
            style={[
              styles.statsContainer,
              { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
            ]}
          >
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: theme.colors.textPrimary }]}>{rideStats.acceptedRides}</Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>Accepted</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: theme.colors.textPrimary }]}>{rideStats.completedRides}</Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>Completed</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: theme.colors.textPrimary }]}>
                {rideStats.reviewsGiven ? rideStats.averageRatingGiven.toFixed(1) : 'N/A'}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>Given</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
            <View style={styles.stat}>
              <Text style={[styles.statNum, { color: theme.colors.textPrimary }]}>{accountAge}</Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>Age</Text>
            </View>
          </View>

          {/* Compact Menu Sections Organized by Importance */}
          <View style={styles.menuContainer}>
            {/* HIERARCHY 1: APP PREFERENCES */}
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary }]}>PREFERENCES</Text>

            {/* Dark Mode Theme Toggle */}
            <View
              style={[
                styles.menuItem,
                { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
              ]}
            >
              <View style={styles.menuLeft}>
                <View style={[styles.iconBox, { backgroundColor: theme.colors.inputBackground }]}>
                  <MaterialCommunityIcons
                    name={isLight ? 'weather-sunny' : 'weather-night'}
                    size={18}
                    color={theme.colors.textPrimary}
                  />
                </View>
                <Text style={[styles.menuText, { color: theme.colors.textPrimary }]}>Dark Mode</Text>
              </View>
              <Switch
                value={!isLight}
                onValueChange={() => toggleTheme()}
                trackColor={{ true: BRAND.primary, false: theme.colors.border }}
                thumbColor="#FFF"
              />
            </View>

            {/* Notifications Toggle */}
            <View
              style={[
                styles.menuItem,
                { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
              ]}
            >
              <View style={styles.menuLeft}>
                <View style={[styles.iconBox, { backgroundColor: theme.colors.inputBackground }]}>
                  <MaterialCommunityIcons name="bell-outline" size={18} color={theme.colors.textPrimary} />
                </View>
                <Text style={[styles.menuText, { color: theme.colors.textPrimary }]}>Notifications</Text>
              </View>
              <Switch
                value={notifEnabled}
                onValueChange={setNotifEnabled}
                trackColor={{ true: BRAND.primary, false: theme.colors.border }}
                thumbColor="#FFF"
              />
            </View>

            {/* HIERARCHY 2: ACCOUNT & PERSONAL DETAILS */}
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary, marginTop: 18 }]}>
              ACCOUNT & DETAILS
            </Text>
            <MenuItem
              icon="account-outline"
              label="Edit Profile"
              onPress={() => router.push('/rider/edit-profile')}
              theme={theme}
            />
            <MenuItemWithSub
              icon="account-multiple-plus"
              label="Referrals"
              subLabel={referralCode}
              onPress={() => router.push('/rider/referrals')}
              theme={theme}
            />
            <MenuItem
              icon="message-outline"
              label="Messages"
              onPress={() => router.push('/rider/messages')}
              theme={theme}
            />
            <MenuItem
              icon="star-outline"
              label="My Reviews"
              onPress={() => router.push('/rider/my-reviews')}
              theme={theme}
            />

            {/* HIERARCHY 3: SAFETY, LEGAL & SUPPORT */}
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary, marginTop: 18 }]}>
              SAFETY, LEGAL & SUPPORT
            </Text>
            <MenuItem
              icon="shield-check-outline"
              label="Privacy & Security"
              onPress={() => router.push('/rider/privacy-settings')}
              theme={theme}
            />
            <MenuItem
              icon="file-document-outline"
              label="Terms of Use"
              onPress={() => router.push('/rider/terms')}
              theme={theme}
            />
            <MenuItem
              icon="help-circle-outline"
              label="FAQ"
              onPress={() => router.push('/rider/faq')}
              theme={theme}
            />
            <MenuItem
              icon="information-outline"
              label="About Charter Keke"
              onPress={() => router.push('/rider/about')}
              theme={theme}
            />
            <MenuItem
              icon="map-marker-question-outline"
              label="Take App Tour"
              onPress={handleReplayTour}
              theme={theme}
            />
            <MenuItem
              icon="cloud-download-outline"
              label="Check for Updates"
              onPress={handleCheckUpdates}
              theme={theme}
              loading={isChecking}
            />

            {/* HIERARCHY 4: ACCOUNT MANAGEMENT */}
            <Text style={[styles.sectionLabel, { color: theme.colors.textSecondary, marginTop: 18 }]}>
              ACCOUNT MANAGEMENT
            </Text>
            <TouchableOpacity
              style={[styles.logoutBtn, { borderColor: COLORS.light.destructive }]}
              onPress={() => setShowLogout(true)}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="logout" size={18} color={COLORS.light.destructive} />
              <Text style={{ color: COLORS.light.destructive, fontWeight: '700', fontSize: 13 }}>Log Out</Text>
            </TouchableOpacity>

            <MenuItem
              icon="delete-outline"
              label="Delete Account"
              onPress={() => setShowDeleteAccount(true)}
              theme={theme}
              danger
              loading={deletingAccount}
            />

            <Text style={[styles.versionText, { color: theme.colors.textSecondary }]}>
              {getAppVersionLabel()}
            </Text>
          </View>
        </ScrollView>
      </SafeAreaView>

      <ConfirmationDialog
        visible={showLogout}
        title="Log Out"
        message="Are you sure you want to log out?"
        onCancel={() => setShowLogout(false)}
        onConfirm={handleLogout}
        cancelText="Cancel"
        confirmText="Log Out"
        isDark={!isLight}
        type="danger"
      />

      <ConfirmationDialog
        visible={showDeleteAccount}
        title="Delete Account Permanently"
        message="This permanently deletes your Charter Keke account, removes your login access, and logs you out."
        onCancel={() => setShowDeleteAccount(false)}
        onConfirm={handleDeleteAccount}
        cancelText="Keep Account"
        confirmText={deletingAccount ? 'Deleting...' : 'Delete Account'}
        isDark={!isLight}
        type="danger"
      />

      <UpdateCheckerModal
        visible={showUpdateModal}
        updateInfo={updateInfo}
        isChecking={isChecking}
        onDismiss={async (version) => {
          await dismissUpdate(version);
          setShowUpdateModal(false);
        }}
        onDownload={async (url) => {
          setShowUpdateModal(false);
        }}
      />

      <Modal
        visible={loggingOut}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => undefined}
      >
        <View style={styles.logoutOverlay}>
          <View style={[styles.logoutOverlayCard, { backgroundColor: theme.colors.surface }]}>
            <ActivityIndicator size="large" color={BRAND.primary} />
            <Text style={[styles.logoutOverlayTitle, { color: theme.colors.textPrimary }]}>
              Signing you out…
            </Text>
            <Text style={[styles.logoutOverlaySubtitle, { color: theme.colors.textSecondary }]}>
              Taking you to the login screen
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const MenuItem = ({ icon, label, onPress, theme, loading, danger }: any) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={loading}
    activeOpacity={0.7}
    style={[styles.menuItem, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}
  >
    <View style={styles.menuLeft}>
      <View style={[styles.iconBox, { backgroundColor: theme.colors.inputBackground }]}>
        {loading ? (
          <ActivityIndicator size="small" color={danger ? COLORS.light.destructive : theme.colors.textPrimary} />
        ) : (
          <MaterialCommunityIcons
            name={icon}
            size={18}
            color={danger ? COLORS.light.destructive : theme.colors.textPrimary}
          />
        )}
      </View>
      <Text style={[styles.menuText, { color: danger ? COLORS.light.destructive : theme.colors.textPrimary }]}>
        {label}
      </Text>
    </View>
    <MaterialCommunityIcons
      name="chevron-right"
      size={18}
      color={danger ? COLORS.light.destructive : theme.colors.textSecondary}
    />
  </TouchableOpacity>
);

const MenuItemWithSub = ({ icon, label, subLabel, onPress, theme }: any) => {
  const safeLabel = typeof subLabel === 'string' && subLabel.length > 0 ? subLabel : '';

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={[styles.menuItem, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}
    >
      <View style={styles.menuLeft}>
        <View style={[styles.iconBox, { backgroundColor: theme.colors.inputBackground }]}>
          <MaterialCommunityIcons name={icon} size={18} color={theme.colors.textPrimary} />
        </View>
        <View>
          <Text style={[styles.menuText, { color: theme.colors.textPrimary }]}>{label}</Text>
          {safeLabel ? (
            <Text style={{ color: theme.colors.textSecondary, fontSize: 11, marginTop: 1 }}>{safeLabel}</Text>
          ) : null}
        </View>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={18} color={theme.colors.textSecondary} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  headerTitle: { fontSize: 22, fontWeight: '800' },
  content: { paddingBottom: 62 },
  profileSection: { alignItems: 'center', marginTop: 4, marginBottom: 8 },
  avatarContainer: { position: 'relative', marginBottom: 10 },
  avatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: BRAND.primary },
  editBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: BRAND.primary,
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFF',
  },
  uploadingText: { fontSize: 11, marginTop: -4, marginBottom: 4, fontWeight: '500' },
  name: { fontSize: 20, fontWeight: '800', marginBottom: 2 },
  email: { fontSize: 13 },
  statsContainer: {
    flexDirection: 'row',
    marginHorizontal: 20,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    marginBottom: 18,
  },
  stat: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  statLabel: { fontSize: 11 },
  divider: { width: 1, height: '100%' },
  menuContainer: { paddingHorizontal: 20 },
  sectionLabel: { fontSize: 11, fontWeight: '800', marginBottom: 6, marginLeft: 2, letterSpacing: 0.5 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 4,
    borderWidth: 1,
  },
  menuLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: { width: 32, height: 32, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  menuText: { fontSize: 13, fontWeight: '600' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 6,
    gap: 8,
  },
  versionText: { textAlign: 'center', fontSize: 11, fontWeight: '600', marginTop: 14, marginBottom: 8 },
  logoutOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 32,
  },
  logoutOverlayCard: {
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 28,
    borderRadius: 18,
    gap: 10,
    minWidth: 210,
  },
  logoutOverlayTitle: { fontSize: 15, fontWeight: '800' },
  logoutOverlaySubtitle: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
