import {
  coordinateFromRide,
  evaluateProximity,
  formatDistance,
  usableFix,
} from '@/utils/proximity';
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Animated,
  Easing,
  Dimensions,
  TextInput,
  Alert,
  Modal,
  Linking,
} from 'react-native';
import { parseUtcDate } from '@/utils/formatting';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRide } from '@/context/RideContext';
import { useLocation } from '@/context/LocationContext';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { COLORS } from '@/utils/colors';
import { ProximityAlertModal } from '@/components/ProximityAlertModal';
import {
  handoverSecondsRemaining,
  formatHandoverCountdown,
  requestHandover,
  withdrawHandover,
  fetchHandoverStatus,
} from '@/services/rideHandoverService';

const { width, height } = Dimensions.get('window');
const scale = (size: number) => (width / 375) * size;
const verticalScale = (size: number) => (height / 812) * size;

// Map a persisted ride status to the local 4-step UI state.
const uiStatusFromRide = (status?: string): 'accepted' | 'arrived' | 'started' | 'completed' => {
  switch (String(status || '').toLowerCase()) {
    case 'in_progress':
      return 'started';
    case 'completed':
      return 'completed';
    default:
      return 'accepted';
  }
};

export default function DriverActiveRideScreen() {
  const router = useRouter();
  const { currentRide } = useRide();
  const { watchLocation, currentLocation } = useLocation();
  const { rideId: rideIdParam } = useLocalSearchParams<{ rideId: string }>();
  const [isDark] = useState(false);
  const [ride, setRide] = useState<any>(currentRide || null);
  const [rideStatus, setRideStatus] = useState<'accepted' | 'arrived' | 'started' | 'completed'>('accepted');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [handoverVisible, setHandoverVisible] = useState(false);
  const [handoverReason, setHandoverReason] = useState('');
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverSeconds, setHandoverSeconds] = useState(0);
  const [odometer, setOdometer] = useState('0.0');
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [proximityAlert, setProximityAlert] = useState<{ visible: boolean; distanceKm: number; type: 'pickup' | 'dropoff' }>({ visible: false, distanceKm: 0, type: 'pickup' });

  const colors = isDark ? COLORS.dark : COLORS.light;

  const rideId = String(ride?.id || rideIdParam || currentRide?.id || '');
  const progressAnimation = React.useRef(new Animated.Value(0)).current;

  // Load real ride data (params/currentRide -> active-rides).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        let resolved: any = currentRide || null;
        if (rideIdParam) {
          const list = await apiService.getActiveRides();
          const rides = list?.rides || [];
          resolved = rides.find((r: any) => String(r.id) === String(rideIdParam)) || resolved;
        } else if (!resolved) {
          const list = await apiService.getActiveRides();
          resolved = list?.rides?.[0] || null;
        }
        if (!cancelled && resolved) {
          setRide(resolved);
          setRideStatus(uiStatusFromRide(resolved.status));
        }
      } catch (err) {
        console.error('Failed to load driver active ride:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rideIdParam]);

  // Broadcast the driver's REAL location to the rider over Supabase Realtime
  // while the ride is active (accepted -> in_progress). This is what powers the
  // live driver marker on the rider's map.
  useEffect(() => {
    if (!rideId) return;
    if (rideStatus === 'completed') return;

    let unwatch: (() => void) | null = null;
    let active = true;

    (async () => {
      try {
        unwatch = await watchLocation((location) => {
          if (!active) return;
          supabaseService
            .broadcastRideLocation(rideId, {
              latitude: location.latitude,
              longitude: location.longitude,
              accuracy: (location as any).accuracy ?? null,
              timestamp: (location as any).timestamp || 0,
              role: 'driver',
            })
            .catch(() => {});
        });
      } catch (err) {
        console.log('Failed to start driver location broadcast:', err);
      }
    })();

    return () => {
      active = false;
      if (unwatch) unwatch();
    };
  }, [rideId, rideStatus, watchLocation]);

  // Stop broadcasting once the ride is done.
  useEffect(() => {
    if (rideStatus === 'completed' && rideId) {
      supabaseService.unsubscribeRideLocation(rideId).catch(() => {});
    }
  }, [rideStatus, rideId]);

  useEffect(() => {
    Animated.timing(progressAnimation, {
      toValue: rideStatus === 'completed' ? 100 : rideStatus === 'started' ? 75 : rideStatus === 'arrived' ? 50 : 25,
      duration: 800,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start();
  }, [rideStatus]);

  const riderUser = ride?.rider?.users || ride?.riders?.users || ride?.rider || null;
  const rider = {
    id: ride?.rider_id || '',
    name: riderUser
      ? `${riderUser.first_name || ''} ${riderUser.last_name || ''}`.trim() || 'Rider'
      : 'Rider',
    rating: ride?.rider?.average_rating ?? riderUser?.rating ?? 5,
    phone: riderUser?.phone_number || '',
    profileImage:
      riderUser?.profile_picture_url ||
      `https://avatar.vercel.sh/${ride?.rider_id || 'rider'}?size=200`,
  };

  const estimatedFare = Number(ride?.fare_amount || 0);

  // "I've Arrived" — notification-only, does NOT change ride status server-side.
  const handleArrived = useCallback(async () => {
    if (!rideId) return;

    // Location guard: driver must be at the pickup point (500 m, GPS-aware).
    // Validated parsing — `Number(null)` is 0, which used to put the pickup in
    // the Gulf of Guinea and reject every driver.
    const fix = usableFix(currentLocation);
    const pickup =
      coordinateFromRide(ride, 'pickup') ||
      coordinateFromRide(
        currentRide?.pickupLocation
          ? { pickup_location: currentRide.pickupLocation }
          : null,
        'pickup'
      );

    if (fix && pickup) {
      const proximity = evaluateProximity({
        from: fix.point,
        to: pickup,
        accuracyM: fix.accuracyM,
      });
      if (!proximity.withinTolerance) {
        Alert.alert(
          'Not at Pickup Location',
          `You are currently ${formatDistance(proximity.distanceM)} away from the passenger's pickup location. Please get within 500 m of the pickup point before notifying the rider.`,
          [{ text: 'OK' }]
        );
        return;
      }
    }

    setActionLoading(true);
    try {
      await apiService.notifyArrival(rideId);
      setRideStatus('arrived');
    } catch (err: any) {
      console.error('Notify arrival error:', err);
      Alert.alert('Error', err?.message || 'Failed to notify rider of arrival');
    } finally {
      setActionLoading(false);
    }
  }, [rideId, currentLocation?.latitude, currentLocation?.longitude, ride?.pickup_latitude, ride?.pickupLat, currentRide?.pickupLocation]);

  // Drivers cannot cancel an accepted ride. Inside the same free window the
  // rider has, they can ask for a handover instead; after that, support.
  const handleNeedHelp = useCallback(() => {
    setShowCancelConfirm(false);
    Alert.alert(
      'Need to be reassigned?',
      'You cannot cancel a ride you have accepted — the rider is depending on you. ' +
        'If you genuinely cannot complete this trip (breakdown, emergency, unsafe pickup), ' +
        'contact support and they will reassign the ride without it counting against you.',
      [
        { text: 'Keep Ride', style: 'cancel' },
        {
          text: 'Contact Support',
          onPress: () => router.push('/driver/help-and-support' as any),
        },
      ]
    );
  }, [router]);

  const [showDriverTardinessModal, setShowDriverTardinessModal] = useState(false);

  // Driver tardiness check (15-20 min window)
  useEffect(() => {
    if (rideStatus !== 'accepted' || !ride?.accepted_at) return;

    const acceptedAt = parseUtcDate(ride.accepted_at);
    if (!acceptedAt) return;

    const checkDriverTardiness = () => {
      const elapsedMinutes = (Date.now() - acceptedAt) / (60 * 1000);
      if (elapsedMinutes >= 15 && rideStatus === 'accepted') {
        setShowDriverTardinessModal(true);
      }
    };

    checkDriverTardiness();
    const timer = setInterval(checkDriverTardiness, 60000); // Check every minute
    return () => clearInterval(timer);
  }, [rideStatus, ride?.accepted_at]);

  const handleDriverHandover = async (action: 'call' | 'defer' | 'dismiss') => {
    if (action === 'dismiss') {
      setShowDriverTardinessModal(false);
      try {
        await apiService.post('/driver/confirm-on-way', { rideId });
        Alert.alert('Rider Notified 🛺', 'The rider has been notified that you are on your way to their pickup location!');
      } catch {
        /* best-effort notification */
      }
      return;
    }

    if (action === 'call') {
      const phone = ride?.users?.phone_number || (ride?.rider as any)?.phone;
      if (phone) {
        Linking.openURL(`tel:${phone}`).catch(() => {
          Alert.alert('Phone Call', `Rider Phone: ${phone}`);
        });
      } else {
        Alert.alert('Contact Rider', 'Rider phone number is not available.');
      }
      return;
    }

    if (action === 'defer') {
      setShowDriverTardinessModal(false);
      setActionLoading(true);
      try {
        const result = await requestHandover(rideId, 'Driver delayed / handed over ride');
        if (result.success) {
          Alert.alert('Ride Handed Over', result.message || 'Ride has been reassigned to nearby drivers.');
          router.replace('/driver/rides');
        } else {
          Alert.alert('Handover Failed', result.message || 'Failed to hand over ride.');
        }
      } catch (err: any) {
        Alert.alert('Error', err?.message || 'Could not hand over ride.');
      } finally {
        setActionLoading(false);
      }
    }
  };

  // Tick the handover window down from the ride's acceptance time.
  useEffect(() => {
    if (rideStatus !== 'accepted') {
      setHandoverSeconds(0);
      return;
    }
    const acceptedAt = ride?.accepted_at || ride?.acceptedAt || null;
    const tick = () => setHandoverSeconds(handoverSecondsRemaining(acceptedAt));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [rideStatus, ride?.accepted_at, ride?.acceptedAt]);

  // Does this ride already have an open handover request?
  useEffect(() => {
    let active = true;
    if (!rideId || rideStatus !== 'accepted') return;
    fetchHandoverStatus(rideId).then((status) => {
      if (active) setHandoverOpen(status.hasOpenRequest);
    });
    return () => {
      active = false;
    };
  }, [rideId, rideStatus]);

  const handleSubmitHandover = useCallback(async () => {
    if (!rideId) return;
    setHandoverLoading(true);
    try {
      const result = await requestHandover(rideId, handoverReason.trim());
      if (!result.success) {
        Alert.alert('Handover not available', result.message);
        return;
      }
      setHandoverOpen(true);
      setHandoverVisible(false);
      setHandoverReason('');
      Alert.alert(
        'Handover requested',
        'Nearby drivers have been notified. Stay with the rider until another driver takes the ride — you are still responsible for it until then.'
      );
    } finally {
      setHandoverLoading(false);
    }
  }, [rideId, handoverReason]);

  const handleWithdrawHandover = useCallback(async () => {
    if (!rideId) return;
    setHandoverLoading(true);
    try {
      const result = await withdrawHandover(rideId);
      if (result.success) {
        setHandoverOpen(false);
        Alert.alert('Request withdrawn', 'You are keeping this ride.');
      } else {
        Alert.alert('Could not withdraw', result.message);
      }
    } finally {
      setHandoverLoading(false);
    }
  }, [rideId]);

  // "Start Ride" — transitions the ride to in_progress (fires Trip Started push).
  const handleStartRide = useCallback(async () => {
    if (!rideId) return;
    setActionLoading(true);
    try {
      await apiService.updateRideStatus(rideId, 'in_progress');
      setRideStatus('started');
    } catch (err: any) {
      console.error('Start ride error:', err);
      Alert.alert('Error', err?.message || 'Failed to start ride');
    } finally {
      setActionLoading(false);
    }
  }, [rideId]);

  // "Complete Ride" — transitions to completed (fires Ride Completed push).
  // NOTE: calls updateRideStatus directly so it hits /driver/update-ride-status
  // (RideContext.completeRide uses a generic PUT that bypasses the push route).
  const handleCompleteRide = useCallback(async () => {
    if (!odometer) {
      Alert.alert('Error', 'Please enter the distance traveled');
      return;
    }
    if (!rideId) return;
    setActionLoading(true);
    try {
      await apiService.updateRideStatus(rideId, 'completed');
      setRideStatus('completed');
      await supabaseService.unsubscribeRideLocation(rideId).catch(() => {});
      router.replace('/driver/home');
    } catch (err: any) {
      console.error('Complete ride error:', err);
      Alert.alert('Error', err?.message || 'Failed to complete ride');
    } finally {
      setActionLoading(false);
    }
  }, [odometer, rideId]);

  const isLoading = loading || actionLoading;

  const progressWidth = progressAnimation.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const StatusStep = ({ label, icon, isActive, isCompleted }: { label: string; icon: string; isActive: boolean; isCompleted: boolean }) => (
    <View style={{ alignItems: 'center', flex: 1 }}>
      <Animated.View
        style={{
          width: scale(44),
          height: scale(44),
          borderRadius: scale(22),
          backgroundColor: isCompleted ? colors.primary : isActive ? colors.primary : colors.border,
          justifyContent: 'center',
          alignItems: 'center',
          marginBottom: scale(8),
          opacity: isActive ? 1 : 0.6,
        }}
      >
        <Text style={{ fontSize: scale(20) }}>{icon}</Text>
      </Animated.View>
      <Text
        style={{
          fontSize: scale(10),
          color: isActive ? colors.primary : colors.secondary,
          textAlign: 'center',
          fontWeight: isActive ? '600' : '400',
        }}
      >
        {label}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      {isLoading ? (
        <ListScreenSkeleton itemCount={4} />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>
        {/* Elegant Header */}
        <LinearGradient
          colors={isDark ? ['rgba(30, 30, 30, 0.8)', 'rgba(20, 20, 20, 0.6)'] : ['rgba(240, 240, 240, 0.8)', 'rgba(255, 255, 255, 0.6)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{
            paddingHorizontal: scale(20),
            paddingVertical: scale(16),
            borderBottomWidth: 1,
            borderBottomColor: colors.border,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Text style={{ fontSize: scale(28), fontWeight: 'bold', color: colors.text }}>
                Active Ride
              </Text>
              <Text style={{ fontSize: scale(12), color: colors.textSecondary, marginTop: 4 }}>
                Trip in progress
              </Text>
            </View>
            <TouchableOpacity
              style={{
                width: scale(44),
                height: scale(44),
                borderRadius: scale(8),
                backgroundColor: colors.primary,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <MaterialCommunityIcons name="bell" size={scale(20)} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </LinearGradient>

        {/* Map Placeholder with Modern Design */}
        <View
          style={{
            height: verticalScale(250),
            backgroundColor: colors.border,
            marginHorizontal: scale(20),
            marginTop: scale(16),
            borderRadius: scale(12),
            overflow: 'hidden',
            justifyContent: 'center',
            alignItems: 'center',
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <MaterialCommunityIcons name="map" size={scale(48)} color={colors.secondary} opacity={0.3} />
          <Text style={{ fontSize: scale(14), color: colors.secondary, marginTop: 8, fontWeight: '500' }}>
            📍 Map View
          </Text>
          <Text style={{ fontSize: scale(12), color: colors.secondary, marginTop: 4 }}>
            Live tracking enabled
          </Text>
        </View>

        {/* Progress Indicator */}
        <View style={{ paddingHorizontal: scale(20), marginTop: scale(20), marginBottom: scale(16) }}>
          <View style={{ marginBottom: scale(12) }}>
            <Text style={{ fontSize: scale(12), color: colors.secondary, fontWeight: '500' }}>
              Trip Progress
            </Text>
          </View>
          <Animated.View
            style={{
              height: scale(4),
              backgroundColor: colors.border,
              borderRadius: scale(2),
              overflow: 'hidden',
            }}
          >
            <Animated.View
              style={{
                height: '100%',
                backgroundColor: colors.primary,
                width: progressWidth,
              }}
            />
          </Animated.View>
        </View>

        {/* Status Steps */}
        <View
          style={{
            paddingHorizontal: scale(20),
            marginVertical: scale(20),
            flexDirection: 'row',
            justifyContent: 'space-around',
          }}
        >
          <StatusStep label="Accepted" icon="✓" isActive={rideStatus === 'accepted'} isCompleted={['arrived', 'started', 'completed'].includes(rideStatus)} />
          <StatusStep label="Arrived" icon="📍" isActive={rideStatus === 'arrived'} isCompleted={['started', 'completed'].includes(rideStatus)} />
          <StatusStep label="Started" icon="▶" isActive={rideStatus === 'started'} isCompleted={rideStatus === 'completed'} />
          <StatusStep label="Completed" icon="✓" isActive={rideStatus === 'completed'} isCompleted={false} />
        </View>

        {/* Rider Info Card */}
        <Card isDark={isDark}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: scale(12) }}>
            <Image
              source={{ uri: rider.profileImage }}
              style={{
                width: scale(56),
                height: scale(56),
                borderRadius: scale(28),
                marginRight: scale(12),
              }}
            />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: scale(16), fontWeight: 'bold', color: colors.foreground }}>
                {rider.name}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: scale(4) }}>
                <Text style={{ color: colors.primary, marginRight: 4, fontSize: scale(14) }}>★</Text>
                <Text style={{ fontSize: scale(13), color: colors.foreground }}>
                  {rider.rating} Rating
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={{
                width: scale(44),
                height: scale(44),
                borderRadius: scale(8),
                backgroundColor: colors.primary,
                justifyContent: 'center',
                alignItems: 'center',
              }}
            >
              <MaterialCommunityIcons name="phone" size={scale(18)} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        </Card>

        {/* Route Details */}
        <Card isDark={isDark}>
          <View style={{ marginBottom: scale(12) }}>
            <Text style={{ fontSize: scale(12), color: colors.secondary, marginBottom: 4, fontWeight: '500' }}>
              From
            </Text>
            <Text style={{ fontSize: scale(14), fontWeight: '600', color: colors.foreground }}>
              📍 {ride?.pickup_zone || (currentRide?.pickupLocation as any)?.address || 'Pickup Location'}
            </Text>
          </View>

          <View style={{ height: 1, backgroundColor: colors.border, marginVertical: scale(12) }} />

          <View>
            <Text style={{ fontSize: scale(12), color: colors.secondary, marginBottom: 4, fontWeight: '500' }}>
              To
            </Text>
            <Text style={{ fontSize: scale(14), fontWeight: '600', color: colors.foreground }}>
              📍 {ride?.destination_zone || (currentRide as any)?.dropoffLocation?.address || 'Dropoff Location'}
            </Text>
          </View>
        </Card>

        {/* Distance & Fare (if ride ongoing) */}
        {rideStatus === 'started' && (
          <Card isDark={isDark}>
            <View style={{ marginBottom: scale(16) }}>
              <Text style={{ fontSize: scale(14), fontWeight: '600', color: colors.foreground, marginBottom: scale(12) }}>
                Ride Summary
              </Text>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: scale(12) }}>
                <Text style={{ color: colors.secondary }}>Distance Traveled</Text>
                <Text style={{ fontWeight: '600', color: colors.foreground }}>
                  {odometer} km
                </Text>
              </View>

              <View
                style={{
                  flexDirection: 'row',
                  paddingHorizontal: scale(12),
                  paddingVertical: scale(10),
                  borderRadius: scale(6),
                  backgroundColor: colors.background,
                  marginBottom: scale(12),
                  alignItems: 'center',
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ fontSize: scale(12), color: colors.secondary, flex: 1 }}>
                  Update distance:
                </Text>
                <TextInput
                  value={odometer}
                  onChangeText={setOdometer}
                  placeholder="0.0"
                  keyboardType="decimal-pad"
                  style={{
                    width: scale(60),
                    paddingHorizontal: scale(8),
                    paddingVertical: scale(6),
                    borderRadius: scale(4),
                    borderWidth: 1,
                    borderColor: colors.border,
                    color: colors.foreground,
                  }}
                />
              </View>

              <View
                style={{
                  paddingHorizontal: scale(12),
                  paddingVertical: scale(12),
                  backgroundColor: colors.primary + '15',
                  borderRadius: scale(8),
                  borderWidth: 1,
                  borderColor: colors.primary,
                }}
              >
                <Text style={{ fontSize: scale(12), color: colors.secondary, marginBottom: 4 }}>
                  Estimated Earnings
                </Text>
                <Text style={{ fontSize: scale(18), fontWeight: 'bold', color: colors.primary }}>
                  ₦{(estimatedFare * 0.8).toFixed(0)}
                </Text>
              </View>
            </View>
          </Card>
        )}

        {/* Action Buttons */}
        <View style={{ paddingHorizontal: scale(20), gap: scale(12), marginTop: scale(20) }}>
          {rideStatus === 'accepted' && (
            <>
              <Button
                title={actionLoading ? 'Notifying rider…' : "I've Arrived"}
                onPress={handleArrived}
                isDark={isDark}
                size="large"
                disabled={actionLoading || !rideId}
              />
              {handoverOpen ? (
                <TouchableOpacity
                  onPress={handleWithdrawHandover}
                  disabled={handoverLoading}
                  style={{
                    paddingVertical: scale(12),
                    borderRadius: scale(8),
                    borderWidth: 2,
                    borderColor: '#f59e0b',
                    backgroundColor: 'rgba(245, 158, 11, 0.08)',
                  }}
                >
                  <Text
                    style={{
                      textAlign: 'center',
                      fontWeight: '600',
                      color: '#b45309',
                      fontSize: scale(14),
                    }}
                  >
                    {handoverLoading
                      ? 'Withdrawing…'
                      : 'Handover requested — waiting for a driver (tap to withdraw)'}
                  </Text>
                </TouchableOpacity>
              ) : handoverSeconds > 0 ? (
                <TouchableOpacity
                  onPress={() => setHandoverVisible(true)}
                  style={{
                    paddingVertical: scale(12),
                    borderRadius: scale(8),
                    borderWidth: 2,
                    borderColor: colors.border,
                  }}
                >
                  <Text
                    style={{
                      textAlign: 'center',
                      fontWeight: '600',
                      color: colors.textSecondary,
                      fontSize: scale(14),
                    }}
                  >
                    Hand Over Ride ({formatHandoverCountdown(handoverSeconds)})
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  onPress={handleNeedHelp}
                  style={{
                    paddingVertical: scale(12),
                    borderRadius: scale(8),
                    borderWidth: 2,
                    borderColor: colors.border,
                  }}
                >
                  <Text
                    style={{
                      textAlign: 'center',
                      fontWeight: '600',
                      color: colors.textSecondary,
                      fontSize: scale(14),
                    }}
                  >
                    Can't complete this ride?
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {rideStatus === 'arrived' && (
            <Button
              title={actionLoading ? 'Starting…' : 'Start Ride'}
              onPress={handleStartRide}
              isDark={isDark}
              size="large"
              disabled={actionLoading || !rideId}
            />
          )}

          {rideStatus === 'started' && (
            <Button
              title={isLoading ? 'Completing...' : 'Complete Ride'}
              onPress={handleCompleteRide}
              isDark={isDark}
              size="large"
              disabled={!odometer || isLoading}
            />
          )}
        </View>
        </ScrollView>
      )}

      {/* Handover request */}
      <Modal
        visible={handoverVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setHandoverVisible(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'flex-end',
            paddingHorizontal: scale(20),
            paddingBottom: scale(20),
          }}
        >
          <Card isDark={isDark}>
            <Text
              style={{
                fontSize: scale(18),
                fontWeight: 'bold',
                color: colors.text,
                marginBottom: scale(8),
              }}
            >
              Hand this ride over?
            </Text>
            <Text
              style={{
                fontSize: scale(13),
                color: colors.textSecondary,
                marginBottom: scale(14),
              }}
            >
              Nearby drivers will be notified and the first one to accept takes the ride. You stay
              responsible for it until then. Available for {formatHandoverCountdown(handoverSeconds)}{' '}
              more.
            </Text>
            <TextInput
              value={handoverReason}
              onChangeText={setHandoverReason}
              placeholder="Why can't you complete this ride? (optional)"
              placeholderTextColor={colors.textSecondary}
              multiline
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: scale(8),
                padding: scale(12),
                minHeight: scale(70),
                color: colors.text,
                fontSize: scale(14),
                marginBottom: scale(16),
                textAlignVertical: 'top',
              }}
            />
            <View style={{ flexDirection: 'row', gap: scale(12) }}>
              <TouchableOpacity
                onPress={() => setHandoverVisible(false)}
                style={{
                  flex: 1,
                  paddingVertical: scale(12),
                  borderRadius: scale(8),
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text
                  style={{
                    textAlign: 'center',
                    fontWeight: '600',
                    color: colors.foreground,
                    fontSize: scale(14),
                  }}
                >
                  Keep Ride
                </Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Button
                  title={handoverLoading ? 'Requesting…' : 'Request Handover'}
                  onPress={handleSubmitHandover}
                  isDark={isDark}
                  disabled={handoverLoading}
                />
              </View>
            </View>
          </Card>
        </View>
      </Modal>

      {/* Driver Tardiness / Deferral Modal */}
      <Modal
        visible={showDriverTardinessModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDriverTardinessModal(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.6)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: scale(20),
          }}
        >
          <Card isDark={isDark} style={{ width: '100%', maxWidth: 360 }}>
            <View style={{ alignItems: 'center', marginBottom: scale(14) }}>
              <MaterialCommunityIcons name="clock-alert-outline" size={scale(48)} color={colors.primary} />
            </View>

            <Text style={{ fontSize: scale(18), fontWeight: 'bold', color: colors.text, textAlign: 'center', marginBottom: scale(8) }}>
              Running Late for Pickup? 🛺
            </Text>

            <Text style={{ fontSize: scale(13), color: colors.textSecondary, textAlign: 'center', lineHeight: 18, marginBottom: scale(20) }}>
              It has been over 15 minutes since you accepted this ride. If you cannot make it, you can assign it to a new driver or contact the rider.
            </Text>

            <View style={{ gap: scale(10) }}>
              <TouchableOpacity
                onPress={() => handleDriverHandover('call')}
                style={{
                  paddingVertical: scale(12),
                  borderRadius: scale(10),
                  backgroundColor: colors.primary,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: scale(14), fontWeight: '700', color: '#000' }}>
                  Call Rider
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleDriverHandover('defer')}
                style={{
                  paddingVertical: scale(12),
                  borderRadius: scale(10),
                  borderWidth: 1,
                  borderColor: '#ef4444',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: scale(14), fontWeight: '700', color: '#ef4444' }}>
                  Assign to New Driver
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => handleDriverHandover('dismiss')}
                style={{
                  paddingVertical: scale(10),
                  alignItems: 'center',
                  marginTop: scale(4),
                }}
              >
                <Text style={{ fontSize: scale(13), fontWeight: '600', color: colors.textSecondary }}>
                  On My Way / Keep Ride
                </Text>
              </TouchableOpacity>
            </View>
          </Card>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
