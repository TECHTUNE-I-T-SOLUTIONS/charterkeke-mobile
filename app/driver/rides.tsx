
import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  FlatList,
  Dimensions,
  StyleSheet,
  StatusBar,
  PanResponder,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/context/ThemeContext';
import { useAlert } from '@/context/AlertContext';
import { useAuth } from '@/context/AuthContext';
import { useLocation } from '@/context/LocationContext';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import { WidgetStorage, WIDGET_STORAGE_KEYS } from '@/services/widgetStorage';
import { formatCurrency } from '@/utils/formatting';
import { BRAND, COLORS } from '@/utils/colors';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import DriverRideAcceptedModal from '@/components/DriverRideAcceptedModal';

const { width } = Dimensions.get('window');
const DRIVER_RIDE_TABS = ['all', 'available', 'active', 'history'] as const;
type DriverRideTab = typeof DRIVER_RIDE_TABS[number];

// One place for how each ride status is presented, so the All tab doesn't paint
// pending/cancelled rides with the same blue as accepted ones.
const STATUS_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  pending: { bg: '#F59E0B20', color: '#F59E0B', label: 'Pending' },
  dispatched: { bg: '#F59E0B20', color: '#F59E0B', label: 'Request' },
  accepted: { bg: '#3B82F620', color: '#3B82F6', label: 'Accepted' },
  in_progress: { bg: '#8B5CF620', color: '#8B5CF6', label: 'In Progress' },
  completed: { bg: '#10B98120', color: '#10B981', label: 'Completed' },
  cancelled: { bg: '#EF444420', color: '#EF4444', label: 'Cancelled' },
};

const getStatusStyle = (status?: string) =>
  STATUS_STYLES[String(status || '').toLowerCase()] || {
    bg: '#3B82F620',
    color: '#3B82F6',
    label: status ? String(status) : 'Unknown',
  };

interface RideItem {
  id: string;
  users?: { first_name?: string; rating?: number; };
  pickup_zone?: string;
  destination_zone?: string;
  driver_earnings?: number;
  fare_amount?: number;
  distance_km?: number;
  duration_minutes?: number;
  status?: string;
  created_at?: string;
  completed_at?: string;
  pickup_time?: string;
}

export default function RidesListScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { showError, showSuccess } = useAlert();
  const { user } = useAuth();
  const { currentLocation } = useLocation();
  const [rides, setRides] = useState<RideItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<DriverRideTab>('all');
  const [acceptingRideId, setAcceptingRideId] = useState<string | null>(null);
  const [decliningRideId, setDecliningRideId] = useState<string | null>(null);
  const [dismissedRideIds, setDismissedRideIds] = useState<string[]>([]);
  const [showAcceptedModal, setShowAcceptedModal] = useState(false);
  const [acceptedRideId, setAcceptedRideId] = useState<string | null>(null);
  const [driverStatus, setDriverStatus] = useState<'online' | 'offline' | 'busy' | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [hasActiveRide, setHasActiveRide] = useState(false);

  const isLight = theme.mode === 'light';
  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 36 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 70) return;
          const currentIndex = DRIVER_RIDE_TABS.indexOf(activeTab);
          const nextIndex = gesture.dx < 0 ? currentIndex + 1 : currentIndex - 1;
          if (nextIndex >= 0 && nextIndex < DRIVER_RIDE_TABS.length) {
            setActiveTab(DRIVER_RIDE_TABS[nextIndex]);
          }
        },
      }),
    [activeTab]
  );

  useFocusEffect(
    React.useCallback(() => {
      fetchStatusThenRides();
    }, [activeTab])
  );

  const fetchDriverStatus = async (force: boolean = false): Promise<'online' | 'offline' | 'busy'> => {
    try {
      setLoadingStatus(true);
      if (!user?.id) return 'offline';
      
      const driverData = await supabaseService.getDriverStatus(user.id);
      const status: 'online' | 'offline' | 'busy' = driverData?.availability_status || 'offline';
      setDriverStatus(status);
      setDriverId(driverData?.id || null);
      return status;
    } catch (error) {
      console.error('Failed to fetch driver status:', error);
      setDriverStatus('offline');
      return 'offline';
    } finally {
      setLoadingStatus(false);
    }
  };

  const fetchStatusThenRides = async () => {
    const status = await fetchDriverStatus(false);
    await loadRides(status);
  };

  const loadRides = async (currentStatus?: 'online' | 'offline' | 'busy') => {
    await fetchRides(true, undefined, currentStatus);
  };

  const fetchRides = async (showLoader: boolean = true, cacheKey?: string, statusArg?: 'online' | 'offline' | 'busy') => {
    // Ensure driver status is fetched before loading rides for the "All" tab
    const resolvedStatus = statusArg ?? driverStatus;
    if (!resolvedStatus && !statusArg) {
      const status = await fetchDriverStatus(true);
      return fetchRides(showLoader, cacheKey, status);
    }

    try {
      if (showLoader) setLoading(true);
      let data;
      
      if (activeTab === "active") {
        // Use Supabase directly for fast load without server roundtrip
        if (driverId) {
          data = await supabaseService.getDriverActiveRides(driverId);
          // Check if driver has any active rides
          setHasActiveRide(Array.isArray(data) && data.length > 0);
        } else {
          const response = (await apiService.getActiveRides().catch(() => ({ rides: [] }))) as any;
          data = response?.rides || [];
          setHasActiveRide(Array.isArray(data) && data.length > 0);
        }
      } else if (activeTab === "available") {
        // Don't fetch available rides if driver is offline
        if (resolvedStatus !== 'online') {
          setRides([]);
          return;
        }
        // Check if driver has active rides before showing available rides
        if (driverId) {
          const activeRides = await supabaseService.getDriverActiveRides(driverId);
          setHasActiveRide(Array.isArray(activeRides) && activeRides.length > 0);
        }
        // Use Supabase directly for faster loading (location optional - no PostGIS filter needed)
        data = await supabaseService.getAvailableRides(
          currentLocation?.latitude ?? 0,
          currentLocation?.longitude ?? 0,
          10
        );
      } else if (activeTab === 'all') {
        // "All" is meant to be exhaustive, so it is built from three sources:
        //  - every ride ever attached to this driver, in ANY status, no page cap
        //    (the old code used page 1 of a 20-row history and dropped cancelled
        //    rides entirely, which is why older trips went missing);
        //  - the unaccepted rides currently broadcast to drivers;
        //  - a server fallback for drivers whose Supabase driver row is missing.
        const activeFallback = driverId
          ? Promise.resolve([] as any[])
          : apiService
              .getActiveRides()
              .then((res: any) => res?.rides ?? [])
              .catch(() => [] as any[]);

        const [mine, avail, fallback] = await Promise.all([
          driverId
            ? supabaseService.getDriverAllRides(driverId, 200).catch(() => [] as any[])
            : Promise.resolve([] as any[]),
          supabaseService
            // A wider window than the Available tab: "All" should surface every open request.
            .getAvailableRides(currentLocation?.latitude ?? 0, currentLocation?.longitude ?? 0, 10, 50)
            .catch(() => [] as any[]),
          activeFallback,
        ]);

        const merged = [
          ...(Array.isArray(fallback) ? fallback : []),
          ...(Array.isArray(mine) ? mine : []),
          ...(Array.isArray(avail) ? avail : []),
        ];

        // Dedupe by id, then newest activity first so brand-new requests sit on top
        // instead of being pushed under the historical rides.
        const seen = new Set<string>();
        data = merged
          .filter((r: any) => {
            if (!r?.id || seen.has(String(r.id))) return false;
            seen.add(String(r.id));
            return true;
          })
          .sort((a: any, b: any) => {
            const aTime = new Date(a.completed_at || a.created_at || a.pickup_time || 0).getTime() || 0;
            const bTime = new Date(b.completed_at || b.created_at || b.pickup_time || 0).getTime() || 0;
            return bTime - aTime;
          });

        setHasActiveRide(
          data.some((r: any) => ['accepted', 'in_progress'].includes(String(r.status || '').toLowerCase()))
        );
      } else {
        // Use Supabase directly for history (faster than API)
        if (!driverId) {
          console.warn('[DRIVER_RIDES] No driver ID for history');
          setRides([]);
          return;
        }
        data = await supabaseService.getDriverRideHistory(driverId, 1, 20);
      }
      
      const nextRides = (Array.isArray(data) ? data : []).filter((r: any) => !dismissedRideIds.includes(r.id));
      setRides(nextRides);
      
      // Update widget storage for available rides (non-blocking)
      if (activeTab === 'available' && nextRides.length > 0) {
        WidgetStorage.setItem(WIDGET_STORAGE_KEYS.driver, {
          primaryAction: 'View Available Rides',
          screen: '/driver/available-rides',
          availableRides: nextRides.slice(0, 5).map((ride) => ({
            id: ride.id,
            pickup: ride.pickup_zone,
            dropoff: ride.destination_zone,
            fare: ride.driver_earnings || ride.fare_amount || 0,
            status: ride.status,
          })),
        }).catch(() => undefined);
      }
    } catch (error) {
      console.error('[DRIVER_RIDES] Fetch rides error:', error);
      // Don't clear rides on error - keep what we have
      if (showLoader) setLoading(false);
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    const status = await fetchDriverStatus();
    await fetchRides(false, undefined, status);
    setRefreshing(false);
  };

  // Realtime subscription to auto-update driver rides when changes occur in Supabase
  useEffect(() => {
    const supabase = supabaseService.getClient();
    const channel = supabase
      .channel(`driver-rides-list-${activeTab}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rides',
        },
        () => {
          fetchRides(false, `driver_rides_${activeTab}`);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeTab]);

  const handleAcceptRide = async (ride: RideItem) => {
    if (acceptingRideId) return;

    try {
      if (driverId) {
        const summary = await supabaseService.getDriverSettlementSummary(driverId);
        if (summary?.blocked || Number(summary?.overdueTotal || 0) > 0) {
          showError('Outstanding overdue', 'Please pay your overdue amount before accepting rides.');
          return;
        }
      }
      setAcceptingRideId(ride.id);

      // The server route owns the accept transition: it assigns the driver, marks the
      // driver busy and — critically — fires the rider's SMS, email and push through the
      // notification service. It can only do that while the ride is still pending and
      // unassigned, so it MUST run before any direct database write. Accepting through
      // Supabase first made the ride already-assigned by the time the route ran, so the
      // route short-circuited and the rider was never notified.
      let acceptedOnServer = false;
      try {
        await apiService.acceptRide(ride.id);
        acceptedOnServer = true;
      } catch (serverError: any) {
        const serverMessage = String(serverError?.message || '').toLowerCase();
        const rideAlreadyTaken =
          serverMessage.includes('no longer available') ||
          serverMessage.includes('already accepted') ||
          serverMessage.includes('already taken');
        if (rideAlreadyTaken) throw serverError;

        // Server unreachable (offline/timeout): fall back to the direct write so the
        // driver is not blocked, and log loudly — notifications are the server's job.
        console.warn(
          '[DRIVER_RIDES] accept-ride API failed, falling back to direct Supabase accept:',
          serverError?.message
        );
        await supabaseService.acceptRide(ride.id, user?.id || '');

        // The row is assigned now, so the server route can treat a second call as a
        // retry and still run the rider/driver SMS, email and push bundle for it.
        // Fire-and-forget: the driver has already been accepted either way.
        apiService
          .acceptRide(ride.id)
          .then(() => {
            console.log('[DRIVER_RIDES] Server dispatched rider/driver notifications after offline accept');
          })
          .catch((notifyError: any) => {
            console.warn(
              '[DRIVER_RIDES] Server still unreachable; ride accepted but notifications were not sent:',
              notifyError?.message
            );
          });
      }

      if (acceptedOnServer) {
        console.log('[DRIVER_RIDES] Ride accepted via API; rider notifications dispatched by server');
      }

      setAcceptedRideId(ride.id);
      setShowAcceptedModal(true);
      setHasActiveRide(true); // Update state after accepting
      setActiveTab('active');
      await fetchRides(false, `driver_rides_active`);
    } catch (error: any) {
      const isAlreadyAccepted = String(error?.message || '').toLowerCase().includes('no longer available') ||
                                String(error?.message || '').toLowerCase().includes('already accepted');
      const hasActiveRideError = String(error?.message || '').toLowerCase().includes('already have an active ride') ||
                                 error?.code === 'has_active_ride';
      
      if (isAlreadyAccepted && driverId) {
        try {
          const active = await supabaseService.getDriverActiveRides(driverId);
          const found = (active || []).find((r: any) => r.id === ride.id);
          if (found) {
            setAcceptedRideId(ride.id);
            setShowAcceptedModal(true);
            setHasActiveRide(true);
            setActiveTab('active');
            await fetchRides(false, `driver_rides_active`);
            return;
          }
        } catch {}
      }
      
      if (hasActiveRideError) {
        setHasActiveRide(true);
        showError('Cannot Accept Ride', 'You already have an active ride. Please complete your current ride before accepting a new one.');
        await fetchRides(false, `driver_rides_${activeTab}`);
        return;
      }
      
      showError('Could not accept ride', error?.message || 'This ride may already have been accepted by another driver.');
    } finally {
      setAcceptingRideId(null);
    }
  };

  const handleDeclineRide = async (ride: RideItem) => {
    if (decliningRideId || acceptingRideId) return;

    try {
      setDecliningRideId(ride.id);
      await apiService.rejectRide(ride.id, 'declined_by_driver').catch(() => {});
      setDismissedRideIds((prev) => [...prev, ride.id]);
      setRides((prev) => prev.filter((r) => r.id !== ride.id));
      showSuccess('Ride Declined', 'The ride has been removed from your list.');
    } catch {
      setRides((prev) => prev.filter((r) => r.id !== ride.id));
    } finally {
      setDecliningRideId(null);
    }
  };

  const handleViewRideDetails = () => {
    setShowAcceptedModal(false);
    if (acceptedRideId) {
      router.push({
        pathname: '/driver/ride-details',
        params: { rideId: acceptedRideId }
      } as any);
      setAcceptedRideId(null);
    }
  };

  const renderRideCard = ({ item }: { item: RideItem }) => {
    const fare = item.driver_earnings || item.fare_amount || 0;
    const isAvailable = activeTab === 'available';
    const status = String(item.status || '').toLowerCase();
    const statusStyle = getStatusStyle(status);
    // Unaccepted rides also show up on the All tab, so they stay actionable there.
    const isPendingRequest = status === 'pending' || status === 'dispatched';
    const showAcceptActions = isAvailable || isPendingRequest;
    const isAccepting = acceptingRideId === item.id;
    const isDeclining = decliningRideId === item.id;
    const isOffline = driverStatus !== 'online';
    const canAccept = !hasActiveRide && !isOffline;

    return (
      <TouchableOpacity 
        activeOpacity={0.9}
        onPress={() => router.push({ pathname: '/driver/ride-details', params: { rideId: item.id, rideData: JSON.stringify(item) } } as any)}
        style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
      >
        <View style={styles.cardHeader}>
          <View style={styles.riderInfo}>
            <View style={[styles.avatar, { backgroundColor: theme.colors.inputBackground }]}>
               <Text style={{fontSize: 16}}></Text>
            </View>
            <View>
               <Text style={[styles.riderName, { color: theme.colors.textPrimary }]}>{item.users?.first_name || 'Rider'}</Text>
               <View style={styles.ratingRow}>
                 <MaterialCommunityIcons name="star" size={12} color="#F59E0B" />
                 <Text style={[styles.ratingText, { color: theme.colors.textSecondary }]}>{item.users?.rating?.toFixed(1) || '5.0'}</Text>
               </View>
            </View>
          </View>
          <View style={styles.fareContainer}>
             <Text style={[styles.fareText, { color: BRAND.primary }]}>{formatCurrency(fare)}</Text>
             {!(isAvailable && isPendingRequest) && (
               <View style={[styles.statusBadge, { backgroundColor: statusStyle.bg }]}>
                  <Text style={[styles.statusText, { color: statusStyle.color }]}>{statusStyle.label}</Text>
               </View>
             )}
          </View>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

        <View style={styles.routeContainer}>
            <View style={styles.timeline}>
               <View style={[styles.dot, { backgroundColor: BRAND.primary }]} />
               <View style={[styles.line, { borderStyle: 'dashed', borderLeftWidth: 1, borderColor: theme.colors.border }]} />
               <View style={[styles.square, { borderColor: theme.colors.textPrimary }]} />
            </View>
            <View style={styles.addresses}>
               <Text numberOfLines={1} style={[styles.addressText, { color: theme.colors.textPrimary }]}>{item.pickup_zone}</Text>
               <View style={{ height: 8 }} />
               <Text numberOfLines={1} style={[styles.addressText, { color: theme.colors.textPrimary }]}>{item.destination_zone}</Text>
            </View>
        </View>

        <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

        <View style={[styles.cardFooter, { borderTopColor: theme.colors.border }]}>
          <View style={styles.footerMeta}>
            <View style={styles.footerMetaItem}>
              <MaterialCommunityIcons name="map-marker-distance" size={14} color={theme.colors.textSecondary} />
              <Text style={[styles.footerMetaText, { color: theme.colors.textSecondary, marginLeft: 4 }]}>
                {item.distance_km?.toFixed(1) || '-'} km
              </Text>
            </View>
            <View style={styles.footerMetaItem}>
              <MaterialCommunityIcons name="clock-outline" size={14} color={theme.colors.textSecondary} />
              <Text style={[styles.footerMetaText, { color: theme.colors.textSecondary, marginLeft: 4 }]}>
                {item.duration_minutes || (item.distance_km ? Math.max(1, Math.round(Number(item.distance_km) * 2.5)) : '-')} min
              </Text>
            </View>
          </View>
          <View style={styles.footerDate}>
            <MaterialCommunityIcons name="calendar-outline" size={14} color={theme.colors.textSecondary} />
            <MaterialCommunityIcons name="clock-outline" size={14} color={theme.colors.textSecondary} style={{ marginLeft: 4 }} />
            <Text style={[styles.footerDateText, { color: theme.colors.textSecondary, marginLeft: 4 }]}>
              {(() => {
                const dateToUse = item.completed_at || item.created_at || item.pickup_time;
                if (!dateToUse) return 'N/A';
                try {
                  const date = new Date(dateToUse);
                  if (isNaN(date.getTime())) return 'Invalid date';
                  return `${date.toLocaleDateString()} • ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
                } catch {
                  return 'Invalid date';
                }
              })()}
            </Text>
          </View>
        </View>

        {showAcceptActions && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              disabled={isAccepting || isDeclining}
              onPress={() => handleDeclineRide(item)}
              style={[styles.actionBtn, { borderColor: theme.colors.border, opacity: (isAccepting || isDeclining) ? 0.55 : 1 }]}
            >
              {isDeclining ? (
                <View style={styles.acceptingRow}>
                  <ActivityIndicator size="small" color={theme.colors.textSecondary} />
                  <Text style={[styles.actionText, { color: theme.colors.textSecondary }]}>Declining...</Text>
                </View>
              ) : (
                <Text style={[styles.actionText, { color: theme.colors.textSecondary }]}>Decline</Text>
              )}
            </TouchableOpacity>
            {isOffline ? (
              <TouchableOpacity
                disabled={isAccepting}
                onPress={() => router.push('/driver/home')}
                style={[styles.actionBtn, { backgroundColor: BRAND.primary, borderColor: BRAND.primary }]}
              >
                <Text style={[styles.actionText, { color: '#000', fontWeight: '700' }]}>Go online to accept</Text>
              </TouchableOpacity>
            ) : canAccept ? (
              <TouchableOpacity
                disabled={isAccepting}
                onPress={() => handleAcceptRide(item)}
                style={[styles.actionBtn, { backgroundColor: BRAND.primary, borderColor: BRAND.primary, opacity: isAccepting ? 0.78 : 1 }]}
              >
                 {isAccepting ? (
                   <View style={styles.acceptingRow}>
                     <ActivityIndicator size="small" color="#000" />
                     <Text style={[styles.actionText, { color: '#000', fontWeight: '700' }]}>Accepting...</Text>
                   </View>
                 ) : (
                   <Text style={[styles.actionText, { color: '#000', fontWeight: '700' }]}>Accept Ride</Text>
                 )}
              </TouchableOpacity>
            ) : (
              <View style={[styles.actionBtn, { backgroundColor: theme.colors.border, borderColor: theme.colors.border }]}>
                <View style={styles.cannotAcceptRow}>
                  <MaterialCommunityIcons name="alert-circle" size={16} color={theme.colors.textSecondary} />
                  <Text style={[styles.actionText, { color: theme.colors.textSecondary, fontSize: 12 }]}>
                    Complete current ride first
                  </Text>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Accepting overlay */}
        {isAccepting && (
          <View style={[styles.acceptingOverlay, { backgroundColor: theme.colors.card + 'CC' }]}>
            <ActivityIndicator size="large" color={BRAND.primary} />
            <Text style={[styles.acceptingOverlayText, { color: theme.colors.textPrimary }]}>
              Accepting ride...
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>Rides</Text>
        </View>

        <View style={styles.tabsContainer}>
          {DRIVER_RIDE_TABS.map(tab => (
            <TouchableOpacity
              key={tab}
              onPress={() => setActiveTab(tab)}
              style={[
                styles.tab,
                activeTab === tab ? { backgroundColor: BRAND.primary } : { backgroundColor: theme.colors.card, borderWidth: 1, borderColor: theme.colors.border }
              ]}
            >
              <Text style={[styles.tabText, { color: activeTab === tab ? '#000' : theme.colors.textSecondary }]}>
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.swipeArea} {...swipeResponder.panHandlers}>
          {loading ? (
            <View style={styles.center}><ListScreenSkeleton itemCount={4} /></View>
          ) : (
            <FlatList
              data={rides}
              renderItem={renderRideCard}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContent}
              refreshing={refreshing}
              onRefresh={handleRefresh}
              ListEmptyComponent={
                <View style={styles.emptyState}>
                   <MaterialCommunityIcons
                     name={activeTab === 'available' && driverStatus === 'offline' ? 'account-off-outline' : 'clipboard-text-outline'}
                     size={48}
                     color={theme.colors.textTertiary}
                   />
                   <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                     {activeTab === 'available' && driverStatus === 'offline'
                       ? 'You are offline. Go online to see available rides.'
                       : 'No rides found'}
                   </Text>
                   {activeTab === 'available' && driverStatus === 'offline' && (
                     <TouchableOpacity
                       style={[styles.goOnlineBtn, { backgroundColor: BRAND.primary }]}
                       onPress={() => router.push('/driver/home')}
                     >
                       <Text style={[styles.goOnlineBtnText, { color: '#000' }]}>Go Online</Text>
                     </TouchableOpacity>
                   )}
                </View>
              }
            />
          )}
        </View>

        {/* Ride Accepted Modal */}
        <DriverRideAcceptedModal
          visible={showAcceptedModal}
          onClose={() => {
            setShowAcceptedModal(false);
            setAcceptedRideId(null);
          }}
          onViewDetails={handleViewRideDetails}
          rideId={acceptedRideId || undefined}
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { padding: 20 },
  headerTitle: { fontSize: 28, fontWeight: '800' },
  tabsContainer: { flexDirection: 'row', paddingHorizontal: 20, gap: 10, marginBottom: 16 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tabText: { fontWeight: '600', fontSize: 13 },
  swipeArea: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  listContent: { paddingHorizontal: 20, paddingBottom: 100, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, padding: 16 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  riderInfo: { flexDirection: 'row', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  avatarImage: { width: 40, height: 40, borderRadius: 20 },
  riderName: { fontWeight: '700', fontSize: 14 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  ratingText: { fontSize: 12 },
  fareContainer: { alignItems: 'flex-end' },
  fareText: { fontSize: 16, fontWeight: '700' },
  statusBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginTop: 4 },
  statusText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  routeContainer: { flexDirection: 'row', marginBottom: 12 },
  timeline: { alignItems: 'center', marginRight: 12, paddingTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { width: 1, flex: 1, marginVertical: 4, borderLeftWidth: 1, borderStyle: 'dashed' },
  square: { width: 8, height: 8, borderWidth: 1 },
  addresses: { flex: 1 },
  addressText: { fontSize: 14, fontWeight: '500' },
  divider: { height: 1, marginVertical: 12 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1 },
  footerMeta: { flexDirection: 'row', gap: 12 },
  footerMetaItem: { flexDirection: 'row', alignItems: 'center' },
  footerMetaText: { fontSize: 11 },
  footerDate: { flexDirection: 'row', alignItems: 'center' },
  footerDateText: { fontSize: 11 },
  metaRow: { flexDirection: 'row', borderRadius: 8, padding: 8, justifyContent: 'space-between' },
  metaItem: { alignItems: 'center', flex: 1 },
  metaLabel: { fontSize: 10 },
  metaValue: { fontSize: 13, fontWeight: '600' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, marginTop: 8 },
  dateText: { fontSize: 11 },
  actionRow: { flexDirection: 'row', gap: 12, marginTop: 16 },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  acceptingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  cannotAcceptRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionText: { fontSize: 14, fontWeight: '600' },
  emptyState: { alignItems: 'center', padding: 40 },
  emptyText: { marginTop: 12 },
  acceptingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  acceptingOverlayText: {
    fontSize: 14,
    fontWeight: '600',
  },
  goOnlineBtn: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  goOnlineBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
