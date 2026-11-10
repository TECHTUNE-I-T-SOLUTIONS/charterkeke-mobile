
import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StyleSheet,
  StatusBar,
  PanResponder,
  Dimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { useAlert } from '@/context/AlertContext';
import { BRAND } from '@/utils/colors';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { useRideHistory } from '@/hooks/useLocationCache';
import CancelRideModal from '@/components/CancelRideModal';
const scale = (size: number) => (Dimensions.get('window').width / 375) * size;

// Cancellation policy constants
const CANCELLATION_PENALTY_PERCENT = 0.30; // 30% of fare

const RIDER_RIDE_FILTERS = ['all', 'pending', 'dispatched', 'in_progress', 'accepted', 'completed', 'cancelled'] as const;
type RiderRideFilter = typeof RIDER_RIDE_FILTERS[number];

export default function RidesHistoryScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { user, isLoading: authLoading } = useAuth();
  const { showConfirm, showError, showSuccess } = useAlert();
  const [filterStatus, setFilterStatus] = useState<RiderRideFilter>('all');
  const [cancellingRideId, setCancellingRideId] = useState<string | null>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [selectedRide, setSelectedRide] = useState<any>(null);

  const { data: rides = [], isLoading: loading, isRefetching: refreshing, refetch } = useRideHistory();

  const isLight = theme.mode === 'light';
  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > 36 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
        onPanResponderRelease: (_, gesture) => {
          if (Math.abs(gesture.dx) < 70) return;
          const currentIndex = RIDER_RIDE_FILTERS.indexOf(filterStatus);
          const nextIndex = gesture.dx < 0 ? currentIndex + 1 : currentIndex - 1;
          if (nextIndex >= 0 && nextIndex < RIDER_RIDE_FILTERS.length) {
            setFilterStatus(RIDER_RIDE_FILTERS[nextIndex]);
          }
        },
      }),
    [filterStatus]
  );

  useEffect(() => { if (user && !authLoading) refetch(); }, [user, authLoading, refetch]);

  // Realtime subscription for rider's ride list updates
  useEffect(() => {
    if (!user?.id) return;

    const supabase = supabaseService.getClient();
    const channelName = `rider-rides-list-${user.id}`;

    // Always create a new channel to avoid conflicts
    const channel = supabase.channel(channelName);

    try {
      // Add callback before subscribe
      channel.on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'rides',
          filter: `rider_id=eq.${user.id}`,
        },
        () => {
          refetch();
        }
      );

      // Subscribe after callback is added
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('[RIDES_HISTORY] Realtime subscription active');
        } else if (status === 'CHANNEL_ERROR') {
          console.error('[RIDES_HISTORY] Realtime subscription error');
        }
      });
    } catch (error) {
      console.warn('[RIDES_HISTORY] Failed to set up realtime subscription:', error);
      // Don't crash the app if subscription fails
    }

    return () => {
      try {
        supabase.removeChannel(channel);
      } catch (error) {
        console.warn('[RIDES_HISTORY] Failed to remove channel:', error);
      }
    };
  }, [user?.id]); // Only depend on user ID, not refetch

  const filteredRides = useMemo(() => {
    if (filterStatus === 'all') return rides;
    return rides.filter((ride) => ride.status === filterStatus);
  }, [rides, filterStatus]);

  const onRefresh = async () => { await refetch(); };

  const handleCancelRide = (ride: any) => {
    setSelectedRide(ride);
    setShowCancelModal(true);
  };

  const handleCancelConfirm = async (waiveFee: boolean) => {
    if (!selectedRide) return;
    setShowCancelModal(false);
    setCancellingRideId(selectedRide.id);

    try {
      // For pending/dispatched rides, always waive the fee
      const currentStatus = String(selectedRide.status || '').toLowerCase();
      const shouldWaive = currentStatus === 'pending' || currentStatus === 'dispatched' || waiveFee;

      await apiService.post(`/rides/${selectedRide.id}/cancel`, {
        reason: 'User initiated',
        waiver: shouldWaive,
      });
      await refetch();
      showSuccess('Cancelled', 'Ride has been cancelled successfully');
    } catch (e) {
      console.error('[RIDES_HISTORY] Cancel failed:', e);
      showError('Error', 'Failed to cancel ride. Please try again.');
    } finally {
      setCancellingRideId(null);
      setSelectedRide(null);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return '#10B981';
      case 'cancelled': return '#EF4444';
      case 'pending': return '#F59E0B';
      case 'in_progress': return '#3B82F6';
      case 'dispatched' : return '#F509C2'
      default: return BRAND.primary;
    }
  };

  if (authLoading || loading) return <SafeAreaView style={{flex:1, backgroundColor: theme.colors.background}}><ListScreenSkeleton itemCount={6}/></SafeAreaView>;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>Your Rides</Text>
          <Text style={[styles.headerSubtitle, { color: theme.colors.textSecondary }]}>{filteredRides.length} total</Text>
        </View>

        <View style={styles.tabsContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContent}>
            {RIDER_RIDE_FILTERS.map(status => (
              <TouchableOpacity
                key={status}
                onPress={() => setFilterStatus(status)}
                style={[
                  styles.tab,
                  filterStatus === status ? { backgroundColor: BRAND.primary, borderColor: BRAND.primary } : { borderColor: theme.colors.border, backgroundColor: theme.colors.card }
                ]}
              >
                <Text style={[styles.tabText, { color: filterStatus === status ? '#000' : theme.colors.textSecondary }]}>
                  {status.charAt(0).toUpperCase() + status.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View style={styles.swipeArea} {...swipeResponder.panHandlers}>
        <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BRAND.primary} />} contentContainerStyle={styles.listContent}>
          {filteredRides.length === 0 ? (
            <View style={styles.emptyState}>
              <MaterialCommunityIcons name="map-search-outline" size={48} color={theme.colors.textTertiary} />
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>No rides found in this category.</Text>
            </View>
          ) : (
            filteredRides.map(ride => (
              <TouchableOpacity
                key={ride.id}
                activeOpacity={0.9}
                onPress={() => router.push({ pathname: '/rider/ride-details', params: { rideData: JSON.stringify(ride) } } as any)}
                style={[styles.rideCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}
              >
                <View style={styles.cardHeader}>
                  <View style={[styles.statusBadge, { backgroundColor: getStatusColor(ride.status) + '20' }]}>
                    <Text style={[styles.statusText, { color: getStatusColor(ride.status) }]}>{ride.status.toUpperCase()}</Text>
                  </View>
                  <Text style={[styles.fareText, { color: theme.colors.textPrimary }]}>₦{ride.fare_amount ? ride.fare_amount.toLocaleString() : '0'}</Text>
                </View>

                <View style={styles.routeContainer}>
                  <View style={styles.timeline}>
                    <View style={[styles.dot, { backgroundColor: BRAND.primary }]} />
                    <View style={[styles.line, { backgroundColor: theme.colors.border }]} />
                    <View style={[styles.square, { borderColor: theme.colors.textPrimary }]} />
                  </View>
                  <View style={styles.addresses}>
                    <Text numberOfLines={1} style={[styles.addressText, { color: theme.colors.textPrimary }]}>{ride.pickup_zone}</Text>
                    <View style={{ height: 12 }} />
                    <Text numberOfLines={1} style={[styles.addressText, { color: theme.colors.textPrimary }]}>{ride.destination_zone}</Text>
                  </View>
                </View>

                <View style={[styles.cardFooter, { borderTopColor: theme.colors.border }]}>
                  <Text style={[styles.dateText, { color: theme.colors.textSecondary }]}>
                    {new Date(ride.created_at).toLocaleDateString()} • {new Date(ride.created_at).toLocaleTimeString([], { hour: '2-digit', minute:'2-digit' })}
                  </Text>
                  {(ride.status === 'pending' || ride.status === 'dispatched') && (
                    <TouchableOpacity onPress={() => handleCancelRide(ride)} disabled={cancellingRideId === ride.id}>
                      <Text style={{ color: '#EF4444', fontWeight: '600', fontSize: 12 }}>
                        {cancellingRideId === ride.id ? 'Cancelling...' : 'Cancel'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  {ride.status === 'completed' && (
                    <View style={[
                      styles.completedAction,
                      { marginBottom: ride === filteredRides[filteredRides.length - 1] ? 0 : scale(12) }
                    ]}>
                      <TouchableOpacity
                        onPress={() => router.push({
                          pathname: '/rider/rating',
                          params: {
                            rideId: ride.id,
                            driverId: ride.driver_id
                          }
                        } as any)}
                        style={{
                          backgroundColor: BRAND.primary,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 6,
                        }}
                      >
                        <Text style={{ color: '#000', fontWeight: '600', fontSize: 12 }}>
                          Rate Driver
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
        </View>
      </SafeAreaView>

      {/* Cancel Ride Modal */}
      <CancelRideModal
        visible={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onConfirm={handleCancelConfirm}
        isLoading={cancellingRideId !== null}
        isFreeCancellation={true}
        fareAmount={selectedRide?.fare_amount || 0}
        cancellationPenaltyPercent={0.30}
        hasDriverAccepted={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 20, paddingVertical: 16 },
  headerTitle: { fontSize: 24, fontWeight: '800' },
  headerSubtitle: { fontSize: 14 },
  tabsContainer: { paddingBottom: 12 },
  tabsContent: { paddingHorizontal: 20, gap: 8 },
  tab: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 100, borderWidth: 1 },
  tabText: { fontSize: 12, fontWeight: '600' },
  swipeArea: { flex: 1 },
  listContent: { paddingHorizontal: 20, paddingBottom: 68, gap: 16 },
  emptyState: { padding: 40, alignItems: 'center' },
  emptyText: { marginTop: 16 },
  rideCard: { borderRadius: 16, borderWidth: 1, padding: 16 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 4 },
  statusText: { fontSize: 10, fontWeight: '700' },
  fareText: { fontSize: 16, fontWeight: '700' },
  routeContainer: { flexDirection: 'row', marginBottom: 16 },
  timeline: { alignItems: 'center', marginRight: 12, paddingTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  line: { width: 1, flex: 1, marginVertical: 4 },
  square: { width: 8, height: 8, borderWidth: 1 },
  addresses: { flex: 1 },
  addressText: { fontSize: 14, fontWeight: '500' },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: 1 },
  dateText: { fontSize: 12 },
  completedAction: { backgroundColor: BRAND.primary, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6, marginBottom: scale(8) },
});
