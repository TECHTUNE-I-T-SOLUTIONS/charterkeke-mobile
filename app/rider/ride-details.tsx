import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Image,
  Linking,
  ActivityIndicator,
  StyleSheet,
  StatusBar,
  Dimensions,
  Pressable,
  Alert,
  Modal,
  Animated,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useAlert } from '@/context/AlertContext';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { MapboxMap, MapboxMarker } from '@/components/MapboxMap';
import { RideMapFullscreenModal } from '@/components/RideMapFullscreenModal';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import { useLocation } from '@/context/LocationContext';
import { BRAND } from '@/utils/colors';
import { verticalScale, scale } from 'react-native-size-matters';
import { fetchMapboxRoute } from '@/utils/mapboxDirections';
import { geocodeMapboxLocation } from '@/utils/mapboxGeocoding';
import { exportRideReceipt, saveCapturedRideReceiptImage, shareReceiptFile, shareRideReceipt, RideReceiptFormat, openFileLocation } from '@/utils/rideReceipt';
import { RideReceiptExportModal } from '@/components/RideReceiptExportModal';
import { RideReceiptTemplate } from '@/components/RideReceiptTemplate';
import { captureRef } from 'react-native-view-shot';
import CancelRideModal from '@/components/CancelRideModal';
import {
  CANCELLATION_PENALTY_PERCENT,
  CancelStatus,
  cancelRide,
  cancelStatusOf,
  describeCancellationResult,
  evaluateCancellation,
  fetchCancellationStatus,
} from '@/services/rideCancellationService';

// ─── Cancellation policy ──────────────────────────────────────────────────────
// All rules live in services/rideCancellationService so every screen agrees with
// the server: free before a driver accepts, 5 minutes free after accepting, then
// a 30% fee recorded against the rider's next booking.

interface RideData {
  id: string;
  pickup_zone: string;
  destination_zone: string;
  pickup_description?: string;
  destination_description?: string;
  fare_amount: number | null;
  status: string;
  created_at: string;
  accepted_at?: string;
  completed_at?: string;
  rating?: number;
  distance_km?: number;
  duration_minutes?: number;
  eta_minutes?: number;
  platform_fee?: number | null;
  payment_method?: string;
  driver_id?: string;
  assigned_driver_id?: string;
  drivers?: {
    id: string;
    user_id: string;
    vehicle_type?: string;
    plate_number?: string;
    vehicle_picture_url?: string;
    average_rating?: number;
    users?: {
      first_name: string;
      last_name: string;
      phone_number?: string;
      profile_picture_url?: string;
    };
  };
}

interface DriverDetails {
  first_name: string;
  last_name: string;
  phone_number?: string;
  avatar_url?: string;
  vehicle_type?: string;
  plate_number?: string;
  vehicle_picture_url?: string;
  average_rating?: number;
}

function parseCoordinates(description: string) {
  if (!description) return null;
  const latMatch = description.match(/Lat:\s*([-\d.]+)/);
  const lngMatch = description.match(/Lng:\s*([-\d.]+)/);
  if (latMatch && lngMatch) return { latitude: parseFloat(latMatch[1]), longitude: parseFloat(lngMatch[1]) };
  return null;
}

function formatCurrency(value?: number | null) {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return '0';
  return amount.toLocaleString();
}

function mapDriverDetails(driver?: RideData['drivers'] | null): DriverDetails | null {
  if (!driver?.users) return null;

  return {
    first_name: driver.users.first_name,
    last_name: driver.users.last_name,
    phone_number: driver.users.phone_number,
    avatar_url: driver.users.profile_picture_url,
    vehicle_type: driver.vehicle_type,
    plate_number: driver.plate_number,
    vehicle_picture_url: driver.vehicle_picture_url,
    average_rating: driver.average_rating,
  };
}

export default function RideDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { theme } = useTheme();
  const { showError, showSuccess } = useAlert();
  const { currentLocation, watchLocation } = useLocation();
  const insets = useSafeAreaInsets();
  const isLight = theme.mode === 'light';
  
  const rideDataParam = Array.isArray(params.rideData) ? params.rideData[0] : params.rideData || '';
  const rideIdParam = Array.isArray(params.rideId) ? params.rideId[0] : params.rideId || '';
  const [rideDetails, setRideDetails] = useState<RideData | null>(null);
  const [driverDetails, setDriverDetails] = useState<DriverDetails | null>(null);
  const [pickupCoords, setPickupCoords] = useState<any>(null);
  const [destCoords, setDestCoords] = useState<any>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][] | undefined>(undefined);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeDistanceKm, setRouteDistanceKm] = useState(0);
  const [routeDurationMin, setRouteDurationMin] = useState(0);
  const [showFullMap, setShowFullMap] = useState(false);
  const [liveRiderLocation, setLiveRiderLocation] = useState<[number, number] | null>(null);
  const [liveDriverLocation, setLiveDriverLocation] = useState<[number, number] | null>(null);
  const [liveDriverEtaMin, setLiveDriverEtaMin] = useState(0);
  const [receiptModalMode, setReceiptModalMode] = useState<'share' | 'download' | null>(null);
  const receiptRef = useRef<View>(null);
  const etaRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const driverArrivalCheckTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [showDriverNoShowModal, setShowDriverNoShowModal] = useState(false);
  const [driverAcceptedAt, setDriverAcceptedAt] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;

  // Fade in animation on mount
  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, []);

  // Update current time every second for countdown
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  // Cancellation gate — same rules as the server, recomputed every second so the
  // countdown and the button label stay accurate.
  const cancellationDecision = useMemo(
    () =>
      evaluateCancellation(
        rideDetails
          ? { ...rideDetails, accepted_at: driverAcceptedAt || rideDetails.accepted_at }
          : null,
        now
      ),
    [rideDetails, driverAcceptedAt, now]
  );

  const cancelStatus: CancelStatus = cancelStatusOf(cancellationDecision);
  const cancellationCountdown =
    cancellationDecision.secondsRemainingInFreeWindow > 0
      ? cancellationDecision.secondsRemainingInFreeWindow
      : null;
  const cancellationPenaltyPercent = cancellationDecision.feePercent;
  const cancellationFeeAmount = cancellationDecision.feeAmount;

  // Reconcile with the server clock once the ride is loaded (cheap, cached 15s).
  const [pendingPenalty, setPendingPenalty] = useState(0);
  useEffect(() => {
    const rideId = rideDetails?.id || rideIdParam;
    if (!rideId) return;
    let alive = true;
    fetchCancellationStatus(String(rideId)).then((result) => {
      if (alive && result) setPendingPenalty(result.pendingCancellationPenalty);
    });
    return () => {
      alive = false;
    };
  }, [rideDetails?.id, rideIdParam]);

  const handleCancelRide = () => {
    if (!rideDetails) return;
    setShowCancelModal(true);
  };

  const handleCancelConfirm = async (waiveFee: boolean) => {
    setShowCancelModal(false);
    await confirmCancel(waiveFee);
  };

  const confirmCancel = async (_isFree: boolean) => {
    if (!rideDetails) return;
    setCancelling(true);
    try {
      const result = await cancelRide(rideDetails.id, { reason: 'User cancelled' });

      if (result.cancellationFee > 0) {
        Alert.alert(
          'Ride Cancelled — Fee Applied',
          `${describeCancellationResult(result)}${
            result.pendingCancellationPenalty > 0
              ? `\n\nTotal pending on your next ride: ₦${result.pendingCancellationPenalty.toLocaleString()}`
              : ''
          }`,
          [{ text: 'OK', onPress: () => router.replace('/rider/rides-history') }]
        );
      } else {
        showSuccess('Ride Cancelled', describeCancellationResult(result));
        router.replace('/rider/rides-history');
      }
    } catch (err: any) {
      showError(
        'Cancellation Failed',
        err?.response?.data?.error || err?.message || 'Please try again.'
      );
    } finally {
      setCancelling(false);
    }
  };

  const parseMapCoordinate = (value: any): [number, number] | null => {
    if (Array.isArray(value) && value.length === 2 && Number.isFinite(Number(value[0])) && Number.isFinite(Number(value[1]))) {
      return [Number(value[0]), Number(value[1])];
    }
    if (value && Number.isFinite(Number(value.longitude)) && Number.isFinite(Number(value.latitude))) {
      return [Number(value.longitude), Number(value.latitude)];
    }
    return null;
  };

  const startDriverArrivalCheck = (rideId: string) => {
    // Clear any existing timer
    if (driverArrivalCheckTimer.current) {
      clearInterval(driverArrivalCheckTimer.current);
    }

    let elapsedMinutes = 0;
    const CHECK_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

    driverArrivalCheckTimer.current = setInterval(() => {
      elapsedMinutes += 5;

      // Check if ride status has changed to "arrived" or "in_progress"
      const currentStatus = String(rideDetails?.status || '').toLowerCase();
      if (currentStatus === 'arrived' || currentStatus === 'in_progress' || currentStatus === 'completed' || currentStatus === 'cancelled') {
        if (driverArrivalCheckTimer.current) {
          clearInterval(driverArrivalCheckTimer.current);
          driverArrivalCheckTimer.current = null;
        }
        return;
      }

      // At 15 minutes, show the modal
      if (elapsedMinutes >= 15) {
        if (driverArrivalCheckTimer.current) {
          clearInterval(driverArrivalCheckTimer.current);
          driverArrivalCheckTimer.current = null;
        }
        setShowDriverNoShowModal(true);
      }
    }, CHECK_INTERVAL_MS);
  };

  const handleDriverNoShowResponse = async (driverCommunicated: boolean) => {
    const rideId = rideDetails?.id || rideIdParam;
    if (!rideId) return;

    setShowDriverNoShowModal(false);

    if (!driverCommunicated) {
      // Driver didn't communicate - revert ride to dispatched and penalize driver
      try {
        await apiService.post(`/rides/${rideId}/revert-to-dispatched`, {
          reason: 'Driver failed to arrive within 15 minutes without communication',
        });
        showSuccess('Ride Re-dispatched', 'Your ride has been sent to other drivers. The previous driver has been penalized.');
        router.replace('/rider/rides-history');
      } catch (error) {
        showError('Error', 'Failed to re-dispatch ride. Please contact support.');
      }
    } else {
      // Driver communicated - rider cancels without penalty
      try {
        await apiService.post(`/rides/${rideId}/cancel`, {
          reason: 'Driver communicated but rider cancelled',
          waiver: true, // Waive cancellation fee
        });
        showSuccess('Ride Cancelled', 'Your ride has been cancelled without any fee.');
        router.replace('/rider/rides-history');
      } catch (error) {
        showError('Error', 'Failed to cancel ride. Please contact support.');
      }
    }
  };

  useEffect(() => {
    if (rideDataParam) {
      try {
        const parsed = JSON.parse(rideDataParam);
        setRideDetails(parsed);
        setPickupCoords(parseCoordinates(parsed.pickup_description || ''));
        setDestCoords(parseCoordinates(parsed.destination_description || ''));

        setDriverDetails(mapDriverDetails(parsed.drivers));
      } catch (e) { console.error(e); }
    }
  }, [rideDataParam]);

  useEffect(() => {
    let cancelled = false;

    const loadRideById = async () => {
      if (rideDataParam || !rideIdParam) return;

      try {
        const response = await apiService.getRide(String(rideIdParam));
        const ride = (response as any)?.ride || response;
        if (cancelled || !ride) return;

        setRideDetails(ride);
        setPickupCoords(parseCoordinates(ride.pickup_description || ''));
        setDestCoords(parseCoordinates(ride.destination_description || ''));

        // Set driver accepted time for cancellation tracking
        if (ride.accepted_at) {
          setDriverAcceptedAt(ride.accepted_at);
        }

        const joinedDriverDetails = mapDriverDetails(ride.drivers);
        if (joinedDriverDetails) {
          setDriverDetails(joinedDriverDetails);
          return;
        }

        const driverId = ride.driver_id || ride.assigned_driver_id || ride.drivers?.id;
        if (driverId) {
          const driverResponse = await apiService.get(`/drivers/${driverId}`).catch(() => null);
          if (!cancelled && driverResponse) {
            setDriverDetails(mapDriverDetails(driverResponse as any));
            setRideDetails((current) =>
              current ? { ...current, drivers: driverResponse as any } : current
            );
          }
        }
      } catch (error) {
        if (!cancelled) {
          showError('Ride unavailable', 'We could not load this ride yet. Please try again.');
        }
      }
    };

    loadRideById();

    return () => {
      cancelled = true;
    };
  }, [rideDataParam, rideIdParam, showError]);

  const targetRideId = rideDetails?.id || rideIdParam;

  // Occasional driver location polling (30s) when ride is active
  useEffect(() => {
    if (!targetRideId) return;
    const currentStatus = String(rideDetails?.status || '').toLowerCase();
    if (currentStatus !== 'accepted' && currentStatus !== 'in_progress') return;

    let mounted = true;
    const pollDriverLoc = async () => {
      try {
        const res: any = await apiService.get(`/rides/${targetRideId}/driver-location`);
        const loc = res?.location || res?.driverLocation;
        if (mounted && loc && typeof loc.latitude === 'number' && typeof loc.longitude === 'number') {
          setLiveDriverLocation([Number(loc.longitude), Number(loc.latitude)]);
        }
      } catch {
        /* best-effort */
      }
    };

    pollDriverLoc();
    const timer = setInterval(pollDriverLoc, 30000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, [targetRideId, rideDetails?.status]);

  useEffect(() => {
    let cancelled = false;

    const loadRoute = async () => {
      if (!rideDetails) {
        return;
      }

      setRouteLoading(true);

      try {
        const resolvedPickup = pickupCoords
          ? { coordinate: [pickupCoords.longitude, pickupCoords.latitude] as [number, number] }
          : rideDetails.pickup_zone
            ? await geocodeMapboxLocation(rideDetails.pickup_zone)
            : null;
        const resolvedDestination = destCoords
          ? { coordinate: [destCoords.longitude, destCoords.latitude] as [number, number] }
          : rideDetails.destination_zone
            ? await geocodeMapboxLocation(rideDetails.destination_zone)
            : null;

        if (cancelled || !resolvedPickup || !resolvedDestination) {
          return;
        }

        const route = await fetchMapboxRoute(resolvedPickup.coordinate, resolvedDestination.coordinate, {
          profile: 'driving-traffic',
        });

        if (cancelled) {
          return;
        }

        if (route) {
          setRouteCoordinates(route.coordinates);
          setRouteDistanceKm(parseFloat(route.distanceKm.toFixed(2)));
          setRouteDurationMin(Math.max(1, Math.round(route.durationMin)));
          return;
        }

        setRouteCoordinates([resolvedPickup.coordinate, resolvedDestination.coordinate]);
      } catch (error) {
        console.log('Failed to load Mapbox route for rider ride details:', error);
        if (pickupCoords && destCoords) {
          setRouteCoordinates([
            [pickupCoords.longitude, pickupCoords.latitude],
            [destCoords.longitude, destCoords.latitude],
          ]);
        }
      } finally {
        if (!cancelled) {
          setRouteLoading(false);
        }
      }
    };

    loadRoute();

    return () => {
      cancelled = true;
    };
  }, [rideDetails, pickupCoords, destCoords]);

  // Postgres Realtime: live ride status updates
  useEffect(() => {
    const rideId = rideDetails?.id || rideIdParam;
    if (!rideId) return;
    const terminal = ['completed', 'cancelled'];
    if (terminal.includes(String(rideDetails?.status || '').toLowerCase())) return;

    let active = true;
    try {
      supabaseService.subscribeToRideUpdates(rideId, (updatedRide: any) => {
        if (!active) return;
        const newStatus = String(updatedRide?.status || '').toLowerCase();
        setRideDetails((prev: any) => {
          if (!prev) return prev;
          const statusChanged = prev.status !== updatedRide.status;
          const next = { ...prev, ...updatedRide };
          if (statusChanged) {
            if (newStatus === 'accepted') {
              Alert.alert('Driver Found! 🎉', 'A driver has accepted your ride and is on the way.');
              // Start 15-minute arrival check timer
              setDriverAcceptedAt(new Date().toISOString());
              startDriverArrivalCheck(rideId);
            }
            else if (newStatus === 'in_progress') {
              Alert.alert('Ride Started 🚗', 'Your ride has started. Enjoy your trip!');
              // Clear arrival check timer since ride started
              if (driverArrivalCheckTimer.current) {
                clearInterval(driverArrivalCheckTimer.current);
                driverArrivalCheckTimer.current = null;
              }
            }
            else if (newStatus === 'completed') Alert.alert('Ride Completed ✅', 'Your ride is complete!', [
              { text: 'Rate Now', onPress: () => router.replace(`/rider/rating?rideId=${rideId}`) },
              { text: 'Later', style: 'cancel' },
            ]);
            else if (newStatus === 'cancelled') {
              // Clear arrival check timer
              if (driverArrivalCheckTimer.current) {
                clearInterval(driverArrivalCheckTimer.current);
                driverArrivalCheckTimer.current = null;
              }
              Alert.alert('Ride Cancelled', 'This ride was cancelled.', [
                { text: 'Book Again', onPress: () => router.replace('/rider/booking') },
              ]);
            }
          }
          return next;
        });
      });
    } catch (error) {
      console.warn('[RIDE-DETAILS] Failed to subscribe to ride updates:', error);
      // Don't crash the app if subscription fails
    }

    return () => {
      active = false;
      supabaseService.unsubscribeRideUpdates(rideId).catch(() => {});
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideDetails?.id, rideIdParam]);

  useEffect(() => {
    const rideId = rideDetails?.id || rideIdParam;
    const status = String(rideDetails?.status || '').toLowerCase();
    const shouldTrack = !!rideId && (status === 'accepted' || status === 'in_progress');
    if (!shouldTrack) return;

    let mounted = true;
    let unwatch: undefined | (() => void);

    const startLiveTracking = async () => {
      try {
        await supabaseService.subscribeToRideLocationUpdates(String(rideId), (payload) => {
          if (!mounted || !payload) return;
          const coordinate: [number, number] | null =
            Number.isFinite(Number(payload.longitude)) && Number.isFinite(Number(payload.latitude))
              ? [Number(payload.longitude), Number(payload.latitude)]
              : null;
          if (!coordinate) return;

          if (payload.role === 'driver') {
            setLiveDriverLocation(coordinate);
          }
          if (payload.role === 'rider') {
            setLiveRiderLocation(coordinate);
          }
        });

        if (currentLocation) {
          const initial: [number, number] = [currentLocation.longitude, currentLocation.latitude];
          setLiveRiderLocation(initial);
          await supabaseService.broadcastRideLocation(String(rideId), {
            role: 'rider',
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
            accuracy: (currentLocation as any).accuracy,
            timestamp: Date.now(),
          });
        }

        unwatch = await watchLocation((location) => {
          if (!mounted) return;
          setLiveRiderLocation([location.longitude, location.latitude]);
          supabaseService.broadcastRideLocation(String(rideId), {
            role: 'rider',
            latitude: location.latitude,
            longitude: location.longitude,
            accuracy: (location as any).accuracy,
            timestamp: Date.now(),
          }).catch((error) => console.log('Failed to broadcast rider ride location:', error));
        });
      } catch (error) {
        console.warn('[RIDE-DETAILS] Failed to start live tracking:', error);
        // Don't crash the app if subscription fails
      }
    };

    startLiveTracking().catch((error) => console.log('Failed to start rider live tracking:', error));

    return () => {
      mounted = false;
      if (unwatch) unwatch();
      supabaseService.unsubscribeRideLocation(String(rideId)).catch(() => undefined);
    };
  }, [rideDetails?.id, rideDetails?.status, rideIdParam]);

  useEffect(() => {
    const status = String(rideDetails?.status || '').toLowerCase();
    const shouldRefreshEta = !!rideDetails?.id && !!pickupCoords && (status === 'accepted' || status === 'in_progress');
    if (!shouldRefreshEta) {
      setLiveDriverEtaMin(0);
      if (etaRefreshTimer.current) clearTimeout(etaRefreshTimer.current);
      return;
    }

    const driverOrigin = liveDriverLocation;
    const target = status === 'in_progress' && destCoords
      ? [destCoords.longitude, destCoords.latitude] as [number, number]
      : [pickupCoords.longitude, pickupCoords.latitude] as [number, number];

    if (!driverOrigin) {
      return;
    }

    if (etaRefreshTimer.current) clearTimeout(etaRefreshTimer.current);
    etaRefreshTimer.current = setTimeout(async () => {
      try {
        const route = await fetchMapboxRoute(
          [driverOrigin[0], driverOrigin[1]],
          [target[0], target[1]],
          { profile: 'driving-traffic' }
        );
        const eta = route ? Math.max(1, Math.round(route.durationMin)) : 0;
        if (eta > 0) {
          setLiveDriverEtaMin(eta);
        }
      } catch (error) {
        console.log('Failed to refresh rider live ETA:', error);
      }
    }, 600);

    return () => {
      if (etaRefreshTimer.current) clearTimeout(etaRefreshTimer.current);
    };
  }, [rideDetails?.id, rideDetails?.status, pickupCoords?.latitude, pickupCoords?.longitude, destCoords?.latitude, destCoords?.longitude, liveDriverLocation?.[0], liveDriverLocation?.[1]]);

  const routeFitCoordinates = routeCoordinates || (pickupCoords && destCoords
    ? [
        [pickupCoords.longitude, pickupCoords.latitude] as [number, number],
        [destCoords.longitude, destCoords.latitude] as [number, number],
      ]
    : undefined);

  const rideAny = rideDetails as any;
  const riderCurrentLocation =
    liveRiderLocation ||
    parseMapCoordinate(rideAny?.rider_current_location) ||
    parseMapCoordinate(rideAny?.rider_location) ||
    parseMapCoordinate(rideAny?.current_location) ||
    null;
  const driverCurrentLocation =
    liveDriverLocation ||
    parseMapCoordinate(rideAny?.driver_current_location) ||
    parseMapCoordinate(rideAny?.driver_location) ||
    null;

  const activeRideStatus = String(rideDetails?.status || '').toLowerCase();
  const shouldShowEta = activeRideStatus === 'pending' || activeRideStatus === 'dispatched' || activeRideStatus === 'accepted';
  const shouldUseLiveRoute = activeRideStatus === 'accepted' || activeRideStatus === 'in_progress';
  const storedDistanceKm = Number(rideDetails?.distance_km || 0);
  const storedEtaMin = Number(rideDetails?.eta_minutes || rideDetails?.duration_minutes || 0);
  const displayDistanceKm = shouldUseLiveRoute ? (routeDistanceKm || storedDistanceKm || 0) : (storedDistanceKm || routeDistanceKm || 0);
  const displayEtaMin = shouldUseLiveRoute ? (liveDriverEtaMin || routeDurationMin || storedEtaMin || 0) : (storedEtaMin || routeDurationMin || 0);
  const displayDurationMin = rideDetails?.duration_minutes || routeDurationMin || 0;

  const handleCallDriver = async () => {
    const phoneNumber = driverDetails?.phone_number || rideDetails?.drivers?.users?.phone_number;
    console.log('📞 Attempting to call driver. Phone number:', phoneNumber);
    
    if (!phoneNumber) {
      showError('Unavailable', 'Driver phone number is not available.');
      return;
    }
    
    // Clean phone number - remove spaces, dashes, and parentheses
    const cleanedNumber = phoneNumber.replace(/[\s\-\(\)]/g, '');
    console.log('📞 Cleaned phone number:', cleanedNumber);
    
    const url = `tel:${cleanedNumber}`;
    console.log('📞 Attempting to open URL:', url);
    
    try {
      const supported = await Linking.canOpenURL(url);
      console.log('📞 URL supported:', supported);
      
      if (supported) {
        await Linking.openURL(url);
      } else {
        console.error('📞 Phone dialer not supported');
        showError('Error', 'Unable to open phone dialer on this device.');
      }
    } catch (err) {
      console.error('📞 Error calling driver:', err);
      showError('Error', `An error occurred while trying to call: ${err}`);
    }
  };

  const handleGoToRatingScreen = () => {
    if (!rideDetails?.id) {
      showError('Error', 'Ride details are unavailable.');
      return;
    }

    const resolvedDriverId =
      rideDetails.driver_id ||
      rideDetails.assigned_driver_id ||
      rideDetails.drivers?.id ||
      '';

    router.push({
      pathname: '/rider/rating',
      params: {
        rideId: rideDetails.id,
        driverId: resolvedDriverId,
        rideData: JSON.stringify({
          ...rideDetails,
          driver_id: resolvedDriverId,
        }),
      },
    } as any);
  };

  const openReceiptModal = (action: 'share' | 'download') => {
    if (!rideDetails) return;
    setReceiptModalMode(action);
  };

  const handleReceiptFormat = async (format: RideReceiptFormat) => {
    if (!rideDetails || !receiptModalMode) return;
    const action = receiptModalMode;
    setReceiptModalMode(null);

    try {
      if (format === 'pdf') {
        const uri = action === 'share'
          ? await shareRideReceipt(rideDetails, 'rider', 'pdf')
          : await exportRideReceipt(rideDetails, 'rider', 'pdf');
        if (action === 'download') {
          Alert.alert(
            'Receipt saved',
            'Your PDF ride receipt has been saved on this device.',
            [
              { text: 'OK', style: 'default' },
              { text: 'Open File', onPress: () => openFileLocation(uri) },
            ]
          );
        }
        console.log('[RideReceipt] Generated:', uri);
        return;
      }

      if (!receiptRef.current) throw new Error('Receipt template is not ready yet.');
      const capturedUri = await captureRef(receiptRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });
      const finalUri = await saveCapturedRideReceiptImage(capturedUri, rideDetails);

      if (action === 'share') {
        await shareReceiptFile(finalUri, 'image');
      } else {
        Alert.alert(
          'Receipt image saved',
          'Your PNG ride receipt has been saved on this device.',
          [
            { text: 'OK', style: 'default' },
            { text: 'Open File', onPress: () => openFileLocation(finalUri) },
          ]
        );
      }
      console.log('[RideReceipt] Generated PNG:', finalUri);
    } catch (error: any) {
      showError('Receipt unavailable', error?.message || 'Could not generate this ride receipt.');
    }
  };

  if (!rideDetails) return <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]}><ActivityIndicator size="large" color={BRAND.primary} style={{marginTop: 50}} /></SafeAreaView>;

  return (
    <>
      <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
        <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
        
        {/* Map Header */}
        <View style={styles.mapContainer}>
          <MapboxMap
            style={styles.map}
            latitude={pickupCoords?.latitude || 6.5244}
            longitude={pickupCoords?.longitude || 3.3792}
            mapStyle={isLight ? 'light' : 'dark'}
            showCompass
            showScaleBar
            fitCoordinates={routeFitCoordinates}
            routeCoordinates={routeCoordinates}
            zoom={12}
          >
            {pickupCoords && (
              <MapboxMarker
                id="pickup"
                coordinate={[pickupCoords.longitude, pickupCoords.latitude]}
                title="Pickup"
                color={BRAND.primary}
              />
            )}
            {destCoords && (
              <MapboxMarker
                id="destination"
                coordinate={[destCoords.longitude, destCoords.latitude]}
                title="Destination"
                color={isLight ? 'black' : 'white'}
              />
            )}
            {riderCurrentLocation ? (
              <MapboxMarker id="rider-current" coordinate={riderCurrentLocation} title="Your live location" color="#2563EB" />
            ) : null}
            {driverCurrentLocation ? (
              <MapboxMarker id="driver-current" coordinate={driverCurrentLocation} title="Driver live location" color="#10B981" />
            ) : null}
          </MapboxMap>
          
          {/* Fade overlay at bottom of map - gradient fade */}
          <LinearGradient
            colors={['transparent', 'rgba(12, 9, 8, 0.6)', '#0C0908']}
            style={styles.mapFadeOverlay}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
          />
          
          <TouchableOpacity onPress={() => setShowFullMap(true)} style={styles.fullMapBtn}>
            <MaterialCommunityIcons name="fullscreen" size={16} color="#FAF6F1" />
            <Text style={styles.fullMapBtnText}>Full Map</Text>
          </TouchableOpacity>
          
          <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, { backgroundColor: 'rgba(23, 17, 13, 0.8)', top: insets.top + verticalScale(12), left: scale(16) }]}>
            <MaterialCommunityIcons name="arrow-left" size={22} color="#FAF6F1" />
          </TouchableOpacity>
          
          {/* Share Icon */}
          <TouchableOpacity onPress={() => setShowShareModal(true)} style={[styles.shareBtn, { backgroundColor: '#FF9100', top: insets.top + verticalScale(12), right: scale(16) }]}>
            <MaterialCommunityIcons name="share-variant" size={20} color="#190E02" />
          </TouchableOpacity>
        </View>

        <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
          <ScrollView 
            style={[styles.content, { backgroundColor: theme.colors.background }]}
            contentContainerStyle={{ paddingBottom: 100 }}
            showsVerticalScrollIndicator={false}
          >
          {/* Header Row */}
          <View style={styles.headerRow}>
            <View>
              <Text style={styles.rideDetailsTitle}>Ride details</Text>
              <View style={styles.dateRow}>
                <MaterialCommunityIcons name="calendar" size={12} color="#A79B90" />
                <Text style={styles.rideDetailsDate}>
                  {new Date(rideDetails.created_at).toLocaleDateString([], {day: 'numeric', month: 'short', year: 'numeric'})}, {new Date(rideDetails.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                </Text>
              </View>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: rideDetails.status === 'completed' ? '#1DBF84' : rideDetails.status === 'cancelled' ? '#FF5C58' : rideDetails.status === 'in_progress' ? '#FF9100' : '#A79B90' }]}>
              <MaterialCommunityIcons 
                name={rideDetails.status === 'completed' ? 'check-circle' : rideDetails.status === 'cancelled' ? 'close-circle' : rideDetails.status === 'in_progress' ? 'clock' : 'clock-outline'} 
                size={12} 
                color="#fff" 
              />
              <Text style={styles.statusBadgeText}>{rideDetails.status.charAt(0).toUpperCase() + rideDetails.status.slice(1)}</Text>
            </View>
          </View>
          
          {/* Route Card */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.routeCard}>
              <View style={styles.routeTimeline}>
                <View style={[styles.routeDot, { backgroundColor: '#FF9100' }]} />
                <View style={styles.routeLine} />
                <View style={[styles.routeSquare, { borderColor: theme.colors.textSecondary, backgroundColor: 'transparent' }]} />
              </View>
              <View style={styles.routeAddresses}>
                <View style={styles.routeAddressBlock}>
                  <Text style={[styles.routeLabel, { color: theme.colors.textSecondary }]}>Pickup · {new Date(rideDetails.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</Text>
                  <Text style={[styles.routeText, { color: theme.colors.textPrimary }]} numberOfLines={2}>{rideDetails.pickup_zone?.replace(/\\n/g, ' ')}</Text>
                </View>
                <View style={{ height: 12 }} />
                <View style={styles.routeAddressBlock}>
                  <Text style={[styles.routeLabel, { color: theme.colors.textSecondary }]}>Dropoff</Text>
                  <Text style={[styles.routeText, { color: theme.colors.textPrimary }]} numberOfLines={2}>{rideDetails.destination_zone?.replace(/\\n/g, ' ')}</Text>
                </View>
              </View>
            </View>
          </View>
          
          {/* Stats Card */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.statsCard}>
              <View style={styles.statsRowV2}>
                <View style={styles.statItemV2}>
                  <View style={[styles.statIconTile, { backgroundColor: 'rgba(255, 145, 0, 0.15)' }]}>
                    <MaterialCommunityIcons name="map-marker-path" size={18} color="#FF9100" />
                  </View>
                  <Text style={[styles.statValueV2, { color: theme.colors.textPrimary }]}>{routeLoading ? '...' : (displayDistanceKm > 0 ? `${displayDistanceKm.toFixed(1)} km` : '-')}</Text>
                  <Text style={[styles.statLabelV2, { color: theme.colors.textSecondary }]}>Distance</Text>
                </View>
                <View style={styles.statsCardDivider} />
                <View style={styles.statItemV2}>
                  <View style={[styles.statIconTile, { backgroundColor: 'rgba(255, 145, 0, 0.15)' }]}>
                    <MaterialCommunityIcons name="clock-outline" size={18} color="#FF9100" />
                  </View>
                  <Text style={[styles.statValueV2, { color: theme.colors.textPrimary }]}>
                    {routeLoading ? '...' : shouldShowEta ? (displayEtaMin > 0 ? `${Math.round(displayEtaMin)} min` : '-') : (displayDurationMin > 0 ? `${Math.round(displayDurationMin)} min` : '-')}
                  </Text>
                  <Text style={[styles.statLabelV2, { color: theme.colors.textSecondary }]}>{shouldShowEta ? 'ETA' : 'Duration'}</Text>
                </View>
              </View>
            </View>
          </View>
          
          {/* Driver Card */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              {(driverDetails || rideDetails.drivers) ? (
                <View style={styles.driverRow}>
                  <View style={styles.driverImageContainer}>
                    <Image 
                      source={{ uri: driverDetails?.avatar_url || rideDetails.drivers?.users?.profile_picture_url || `https://ui-avatars.com/api/?name=${driverDetails?.first_name || rideDetails.drivers?.users?.first_name}&background=FF9101&color=fff` }} 
                      style={styles.avatar} 
                    />
                    <View style={styles.verifiedBadge}>
                      <MaterialCommunityIcons name="check-decagram" size={12} color={BRAND.primary} />
                    </View>
                  </View>
                  <View style={{ flex: 1, paddingHorizontal: 10 }}>
                    <Text style={[styles.driverName, { color: theme.colors.textPrimary }]}>
                      {driverDetails ? `${driverDetails.first_name} ${driverDetails.last_name}` : `${rideDetails.drivers?.users?.first_name} ${rideDetails.drivers?.users?.last_name}`}
                    </Text>
                    {(driverDetails?.plate_number || rideDetails.drivers?.plate_number) && (
                      <Text style={[styles.carInfo, { color: theme.colors.textSecondary }]}>
                        {driverDetails?.vehicle_type || rideDetails.drivers?.vehicle_type || 'Keke'} • {driverDetails?.plate_number || rideDetails.drivers?.plate_number}
                      </Text>
                    )}
                  </View>
                  {(driverDetails?.phone_number || rideDetails.drivers?.users?.phone_number) && (
                    <View style={styles.actionButtons}>
                      <TouchableOpacity onPress={handleCallDriver} style={styles.iconBtn}>
                        <MaterialCommunityIcons name="phone" size={18} color={theme.colors.textPrimary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => router.push(`/rider/chat?rideId=${rideDetails.id}`)}
                        style={styles.iconBtn}
                      >
                        <MaterialCommunityIcons name="message" size={18} color={theme.colors.textPrimary} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ) : (
                <View style={styles.driverNotAssigned}>
                  <Text style={[styles.driverNotAssignedText, { color: theme.colors.textPrimary }]}>Driver not assigned yet</Text>
                  <Text style={[styles.driverNotAssignedNote, { color: theme.colors.textSecondary }]}>No driver accepted this ride</Text>
                </View>
              )}
            </View>
          
          {/* Payment Card */}
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.amountRow}>
              <View>
                <Text style={[styles.amountLabel, { color: theme.colors.textSecondary }]}>Total amount</Text>
                <View style={[styles.paymentMethodBadge, { backgroundColor: theme.colors.inputBackground }]}>
                   <MaterialCommunityIcons name={rideDetails.payment_method === 'cash' ? 'cash' : 'wallet'} size={12} color={theme.colors.textSecondary} />
                   <Text style={[styles.paymentMethodText, { color: theme.colors.textSecondary }]}>{rideDetails.payment_method || 'Wallet'}</Text>
                </View>
              </View>
              <Text style={[styles.amountValue, { color: theme.colors.textPrimary }]}>
                ₦{formatCurrency(rideDetails.fare_amount)}
              </Text>
            </View>
          </View>

          {/* Cancellation Button - Only show if ride is cancellable */}
          {cancelStatus !== 'not_allowed' && (
            <TouchableOpacity
              onPress={handleCancelRide}
              disabled={cancelling}
              style={{
                paddingVertical: 14,
                borderRadius: 12,
                backgroundColor: theme.colors.surface,
                alignItems: 'center',
                borderWidth: 1.5,
                borderColor: cancelStatus === 'free' ? theme.colors.border : '#ef4444',
                flexDirection: 'row',
                justifyContent: 'center',
                gap: 8,
                marginTop: 12,
              }}
            >
              {cancelling ? (
                <ActivityIndicator size="small" color="#ef4444" />
              ) : (
                <MaterialCommunityIcons
                  name="close-circle-outline"
                  size={18}
                  color={cancelStatus === 'free' ? theme.colors.textPrimary : '#ef4444'}
                />
              )}
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: '700',
                  color: cancelStatus === 'free' ? theme.colors.textPrimary : '#ef4444',
                }}
              >
                {cancelling
                  ? 'Cancelling…'
                  : cancelStatus === 'free'
                  ? 'Cancel Ride (Free)'
                  : `Cancel Ride — ${cancellationPenaltyPercent}% fee`}
              </Text>
            </TouchableOpacity>
          )}

          {/* Cancellation Notice */}
          {cancelStatus !== 'not_allowed' && (
            <View
              style={{
                marginTop: 10,
                borderRadius: 12,
                backgroundColor: cancelStatus === 'free' ? '#f0fdf4' : '#fef2f2',
                borderWidth: 1,
                borderColor: cancelStatus === 'free' ? '#bbf7d0' : '#fecaca',
                padding: 12,
                flexDirection: 'row',
                gap: 10,
                alignItems: 'flex-start',
              }}
            >
              <MaterialCommunityIcons
                name={cancelStatus === 'free' ? 'clock-outline' : 'alert-circle'}
                size={18}
                color={cancelStatus === 'free' ? '#16a34a' : '#ef4444'}
              />
              <Text style={{ color: cancelStatus === 'free' ? '#15803d' : '#b91c1c', fontSize: 12, flex: 1, lineHeight: 17 }}>
                {cancellationDecision.code === 'free_before_accept'
                  ? 'Free cancellation available while waiting for driver'
                  : cancelStatus === 'free' && cancellationCountdown !== null
                    ? `Free cancellation window: ${Math.floor(cancellationCountdown / 60)}:${(cancellationCountdown % 60).toString().padStart(2, '0')} remaining`
                    : cancelStatus === 'penalty'
                      ? `Free cancellation window closed. Cancelling now adds a ₦${cancellationFeeAmount.toLocaleString()} (${cancellationPenaltyPercent}%) fee to your next ride`
                      : 'Free cancellation window active'}
              </Text>
            </View>
          )}

          {/* Pending cancellation fine carried into the next booking */}
          {pendingPenalty > 0 && (
            <View
              style={{
                marginTop: 10,
                borderRadius: 12,
                backgroundColor: '#fef2f2',
                borderWidth: 1,
                borderColor: '#fecaca',
                padding: 12,
                flexDirection: 'row',
                gap: 10,
                alignItems: 'flex-start',
              }}
            >
              <MaterialCommunityIcons name="cash-remove" size={18} color="#b91c1c" />
              <Text style={{ color: '#b91c1c', fontSize: 12, flex: 1, lineHeight: 17 }}>
                ₦{pendingPenalty.toLocaleString()} in cancellation fees will be added to your next ride fare.
              </Text>
            </View>
          )}

          {/* Rating */}
          {rideDetails.status === 'completed' && (
            <View style={[styles.completedRatingCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              <Text style={[styles.sectionTitle, { color: theme.colors.textSecondary, marginBottom: 8 }]}>RATE YOUR EXPERIENCE</Text>
              {Number(rideDetails.rating || 0) > 0 ? (
                <>
                  <View style={styles.starRow}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <MaterialCommunityIcons
                        key={star}
                        name={star <= Number(rideDetails.rating || 0) ? 'star' : 'star-outline'}
                        size={32}
                        color="#F59E0B"
                      />
                    ))}
                  </View>
                  <Text style={[styles.ratingSubmittedText, { color: theme.colors.textSecondary }]}>
                    You already submitted {Number(rideDetails.rating || 0)} star{Number(rideDetails.rating || 0) > 1 ? 's' : ''} for this ride.
                  </Text>
                  <TouchableOpacity onPress={handleGoToRatingScreen} style={[styles.rateBtn, styles.rateBtnDisabled]}>
                    <Text style={styles.rateBtnText}>Rating Submitted</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={[styles.ratingPendingText, { color: theme.colors.textSecondary }]}>
                    You have not rated this ride yet. Tap below to continue to the rating screen.
                  </Text>
                  <TouchableOpacity onPress={handleGoToRatingScreen} style={styles.rateBtn}>
                    <Text style={styles.rateBtnText}>Go To Rating Screen</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          )}

          {/* Sticky Action Bar for Active Rides */}
          {rideDetails.status !== 'completed' && rideDetails.status !== 'cancelled' && cancelStatus !== 'not_allowed' && (
            <View style={styles.stickyActionBar}>
              <TouchableOpacity
                onPress={handleCancelRide}
                disabled={cancelling}
                style={[styles.actionBarButton, { backgroundColor: cancelStatus === 'free' ? theme.colors.surface : '#FF5C58', borderColor: cancelStatus === 'free' ? theme.colors.border : '#FF5C58' }]}
              >
                {cancelling ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <MaterialCommunityIcons name="close-circle-outline" size={18} color={cancelStatus === 'free' ? theme.colors.textPrimary : '#fff'} />
                    <Text style={[styles.actionBarButtonText, { color: cancelStatus === 'free' ? theme.colors.textPrimary : '#fff' }]}>
                      {cancelling
                        ? 'Cancelling…'
                        : cancelStatus === 'free'
                        ? 'Cancel Ride (Free)'
                        : `Cancel Ride — ${cancellationPenaltyPercent}% fee`}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

        </ScrollView>
        </Animated.View>
      </SafeAreaView>

      {/* Share Modal - Using React Native Modal for full-screen overlay */}
      <Modal
        visible={showShareModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowShareModal(false)}
      >
        <TouchableOpacity 
          style={styles.shareModalOverlayContent}
          activeOpacity={1}
          onPress={() => setShowShareModal(false)}
        >
          <SafeAreaView edges={['bottom']} style={styles.shareModalSafeArea}>
            <TouchableOpacity 
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              style={styles.shareModalContainer}
            >
              <View style={[styles.shareModalContent, { backgroundColor: theme.colors.surface }]}>
                <TouchableOpacity 
                  activeOpacity={1}
                  onPress={() => setShowShareModal(false)}
                >
                  <View style={styles.dragHandle} />
                </TouchableOpacity>
                
                {/* Header */}
                <View style={styles.shareModalHeader}>
                  <Text style={[styles.shareModalTitle, { color: theme.colors.textPrimary }]}>Share ride</Text>
                  <TouchableOpacity onPress={() => setShowShareModal(false)} style={styles.shareModalCloseBtn}>
                    <MaterialCommunityIcons name="close" size={20} color={theme.colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                {/* Route Card */}
                <View style={[styles.shareModalRouteCard, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}>
                  <View style={styles.shareModalRouteItem}>
                    <View style={[styles.shareModalRouteDot, { backgroundColor: '#FF9100' }]} />
                    <View style={styles.shareModalRouteTextContainer}>
                      <Text style={[styles.shareModalRouteLabel, { color: theme.colors.textSecondary }]}>Pickup</Text>
                      <Text style={[styles.shareModalRouteText, { color: theme.colors.textPrimary }]} numberOfLines={2}>
                        {rideDetails.pickup_zone?.replace(/\\n/g, ' ')}
                      </Text>
                    </View>
                  </View>
                  
                  <View style={styles.shareModalRouteDivider}>
                    <View style={[styles.shareModalRouteLine, { backgroundColor: theme.colors.border }]} />
                    <MaterialCommunityIcons name="arrow-down" size={16} color={theme.colors.textSecondary} />
                  </View>
                  
                  <View style={styles.shareModalRouteItem}>
                    <View style={[styles.shareModalRouteDot, { backgroundColor: 'transparent', borderColor: theme.colors.textSecondary, borderWidth: 2 }]} />
                    <View style={styles.shareModalRouteTextContainer}>
                      <Text style={[styles.shareModalRouteLabel, { color: theme.colors.textSecondary }]}>Destination</Text>
                      <Text style={[styles.shareModalRouteText, { color: theme.colors.textPrimary }]} numberOfLines={2}>
                        {rideDetails.destination_zone?.replace(/\\n/g, ' ')}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.shareModalPriceDivider, { backgroundColor: theme.colors.border }]} />

                  <View style={styles.shareModalPriceRow}>
                    <Text style={[styles.shareModalPriceLabel, { color: theme.colors.textSecondary }]}>Total fare</Text>
                    <Text style={[styles.shareModalPriceText, { color: '#FF9100' }]}>
                      ₦{formatCurrency(rideDetails.fare_amount)}
                    </Text>
                  </View>
                </View>

                {/* Action Buttons */}
                <TouchableOpacity 
                  style={[styles.shareActionBtn, styles.shareActionBtnPrimary]}
                  onPress={() => {
                    setShowShareModal(false);
                    openReceiptModal('share');
                  }}
                >
                  <MaterialCommunityIcons name="share-variant" size={20} color="#190E02" />
                  <Text style={styles.shareActionBtnText}>Share ride details</Text>
                </TouchableOpacity>
                
                <TouchableOpacity 
                  style={[styles.shareActionBtn, styles.shareActionBtnSecondary, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}
                  onPress={() => {
                    setShowShareModal(false);
                    openReceiptModal('download');
                  }}
                >
                  <MaterialCommunityIcons name="download" size={20} color={theme.colors.textPrimary} />
                  <Text style={[styles.shareActionBtnText, { color: theme.colors.textPrimary }]}>Download receipt</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </SafeAreaView>
        </TouchableOpacity>
      </Modal>
      
      {/* Driver No-Show Modal */}
      <Modal
        visible={showDriverNoShowModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDriverNoShowModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <MaterialCommunityIcons name="clock-alert" size={48} color={BRAND.primary} />
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>Driver Not Arrived</Text>
            <Text style={[styles.modalText, { color: theme.colors.textSecondary }]}>
              It has been 15 minutes since your driver accepted the ride. Did the driver communicate with you about any delays?
            </Text>
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonSecondary, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}
                onPress={() => handleDriverNoShowResponse(true)}
              >
                <Text style={[styles.modalButtonText, { color: theme.colors.textPrimary }]}>Yes, Driver Communicated</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.modalButtonPrimary, { backgroundColor: BRAND.primary }]}
                onPress={() => handleDriverNoShowResponse(false)}
              >
                <Text style={styles.modalButtonText}>No, No Communication</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Cancel Ride Modal */}
      <CancelRideModal
        visible={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onConfirm={handleCancelConfirm}
        isLoading={cancelling}
        isFreeCancellation={cancelStatus === 'free'}
        fareAmount={rideDetails?.fare_amount || 0}
        cancellationPenaltyPercent={CANCELLATION_PENALTY_PERCENT / 100}
        hasDriverAccepted={String(rideDetails?.status || '').toLowerCase() === 'accepted'}
        secondsRemainingInFreeWindow={cancellationCountdown}
        feeAmount={cancellationFeeAmount}
      />

      <RideMapFullscreenModal
        visible={showFullMap}
        title="Ride Map"
        routeCoordinates={routeCoordinates}
        focusCoordinates={routeFitCoordinates}
        pickup={pickupCoords ? [pickupCoords.longitude, pickupCoords.latitude] : [3.3792, 6.5244]}
        dropoff={destCoords ? [destCoords.longitude, destCoords.latitude] : [3.4292, 6.5844]}
        riderLocation={riderCurrentLocation}
        driverLocation={driverCurrentLocation}
        speedText={routeLoading ? 'Loading route...' : `${displayDistanceKm || 0} km • ${shouldShowEta ? displayEtaMin || 0 : displayDurationMin || 0} min`}
        onClose={() => setShowFullMap(false)}
      />
      <RideReceiptExportModal
        visible={!!receiptModalMode}
        mode={receiptModalMode || 'share'}
        onClose={() => setReceiptModalMode(null)}
        onSelect={handleReceiptFormat}
        colors={{
          surface: theme.colors.surface,
          background: theme.colors.background,
          border: theme.colors.border,
          textPrimary: theme.colors.textPrimary,
          textSecondary: theme.colors.textSecondary,
        }}
      />
      <View pointerEvents="none" style={styles.hiddenReceipt}>
        <View ref={receiptRef} collapsable={false}>
          <RideReceiptTemplate ride={rideDetails} audience="rider" />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%' },
  mapContainer: { height: 270, width: '100%', position: 'relative' },
  map: { ...StyleSheet.absoluteFillObject },
  mapFadeOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80,
  },
  headerOverlay: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 18, position: 'absolute', top: 0, left: 0, right: 0 },
  backBtn: { width: 40, height: 40, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(23, 17, 13, 0.8)', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, elevation: 4, position: 'absolute', top: scale(16), left: scale(16), zIndex: 10 },
  shareBtn: { width: 40, height: 40, borderRadius: 14, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FF9100', shadowColor: '#FF9100', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, elevation: 4, position: 'absolute', zIndex: 10 },
  statusTag: { paddingHorizontal: scale(14), paddingVertical: verticalScale(8), borderRadius: scale(20), flexDirection: 'row', alignItems: 'center', gap: scale(6), shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.15, elevation: 4, position: 'absolute', zIndex: 10 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 11, fontWeight: '800', color: '#fff' },
  fullMapBtn: { position: 'absolute', right: scale(16), bottom: scale(16), zIndex: 20, backgroundColor: 'rgba(23, 17, 13, 0.8)', borderRadius: scale(14), paddingHorizontal: scale(12), paddingVertical: scale(8), flexDirection: 'row', alignItems: 'center', gap: scale(6), elevation: 4 },
  fullMapBtnText: { fontSize: 11, fontWeight: '700', color: '#FAF6F1' },
  content: { flex: 1, width: '100%', padding: 16, marginTop: -20, marginBottom: 80, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11, width: '100%' },
  card: { width: '100%', padding: 14, borderRadius: 20, borderWidth: 1, marginBottom: 11, shadowColor: '#000', shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.03, elevation: 2 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  statusBadgeText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  rideDetailsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  rideDetailsTitle: { fontSize: 20, fontWeight: '700', color: '#FAF6F1' },
  rideDetailsDate: { fontSize: 11.5, fontWeight: '500', color: '#A79B90' },
  statusRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  statusLabel: { fontSize: 11, fontWeight: '600' },
  locationRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 },
  locationIconContainer: { width: 28, height: 28, borderRadius: 11, backgroundColor: 'rgba(255, 145, 0, 0.15)', justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  locationLabel: { fontSize: 12.5, fontWeight: '500', marginBottom: 2, color: '#A79B90' },
  locationText: { fontSize: 12.5, fontWeight: '500', marginBottom: 2, lineHeight: 18, color: '#FAF6F1' },
  locationTime: { fontSize: 11 },
  metricsRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  metricItem: { flex: 1 },
  metricLabel: { fontSize: 11, fontWeight: '600', color: '#A79B90' },
  metricValue: { fontSize: 14, fontWeight: '700', color: '#FAF6F1' },
  driverStatusRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  driverStatusLabel: { fontSize: 11, fontWeight: '600' },
  driverStatusText: { fontSize: 12, fontWeight: '600' },
  driverStatusNote: { fontSize: 10, marginBottom: 12 },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', width: '100%' },
  amountLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4, color: '#A79B90' },
  amountValue: { fontSize: 18, fontWeight: '800', color: '#FF9100' },
  paymentMethodBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#211913' },
  paymentMethodText: { fontSize: 10, fontWeight: '600', textTransform: 'uppercase', color: '#A79B90' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  routeCard: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 11, width: '100%' },
  routeTimeline: { alignItems: 'center', marginRight: 12, paddingTop: 4 },
  routeDot: { width: 10, height: 10, borderRadius: 5 },
  routeLine: { width: 2, flex: 1, marginVertical: 4, backgroundColor: 'rgba(255,255,255,0.1)' },
  routeSquare: { width: 10, height: 10, borderWidth: 2, borderRadius: 2 },
  routeAddresses: { flex: 1 },
  routeAddressBlock: { marginBottom: 8 },
  routeLabel: { fontSize: 12.5, fontWeight: '500', marginBottom: 2, color: '#A79B90' },
  routeText: { fontSize: 12.5, fontWeight: '500', lineHeight: 18, color: '#FAF6F1' },
  statsCard: { flexDirection: 'row', marginBottom: 11, width: '100%' },
  statsCardDivider: { width: 1, marginHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.06)' },
  statItem: { flex: 1, paddingHorizontal: 12 },
  statItemV2: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  statIconTile: { width: 42, height: 42, borderRadius: 11, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  statLabel: { fontSize: 11, fontWeight: '600', color: '#A79B90' },
  statLabelV2: { fontSize: 11, fontWeight: '600', color: '#A79B90' },
  statValue: { fontSize: 14, fontWeight: '700', color: '#FAF6F1' },
  statValueV2: { fontSize: 14, fontWeight: '700', color: '#FAF6F1' },
  statsRowV2: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  driverNotAssigned: { alignItems: 'center', paddingVertical: 8 },
  driverNotAssignedText: { fontSize: 14, fontWeight: '600', marginBottom: 4, color: '#FAF6F1' },
  driverNotAssignedNote: { fontSize: 11, color: '#A79B90' },
  iconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FF9100', justifyContent: 'center', alignItems: 'center' },
  driverRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  driverImageContainer: { position: 'relative' },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  verifiedBadge: { position: 'absolute', bottom: 0, right: 0, width: 16, height: 16, borderRadius: 8, backgroundColor: '#0C0908', justifyContent: 'center', alignItems: 'center' },
  driverName: { fontSize: 14, fontWeight: '700', color: '#FAF6F1' },
  carInfo: { fontSize: 11, color: '#A79B90', marginTop: 2 },
  actionButtons: { flexDirection: 'row', gap: 8 },
  // Share modal styles
  shareModalOverlayContent: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  shareModalSafeArea: { width: '100%', justifyContent: 'flex-end' },
  shareModalContainer: { width: '100%' },
  shareModalContent: { width: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 34 },
  shareModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  shareModalTitle: { fontSize: 22, fontWeight: '700' },
  shareModalCloseBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.05)' },
  
  // Route card
  shareModalRouteCard: { borderRadius: 16, padding: 16, marginBottom: 20, borderWidth: 1 },
  shareModalRouteItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  shareModalRouteDot: { width: 12, height: 12, borderRadius: 6, marginTop: 3 },
  shareModalRouteTextContainer: { flex: 1 },
  shareModalRouteLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 },
  shareModalRouteText: { fontSize: 14, lineHeight: 20 },
  shareModalRouteDivider: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 12, paddingLeft: 5 },
  shareModalRouteLine: { width: 2, height: 20 },
  shareModalPriceDivider: { height: 1, marginVertical: 12 },
  shareModalPriceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  shareModalPriceLabel: { fontSize: 13, fontWeight: '500' },
  shareModalPriceText: { fontSize: 18, fontWeight: '700' },
  
  // Action buttons
  shareActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 14, marginBottom: 12 },
  shareActionBtnPrimary: { backgroundColor: '#FF9100' },
  shareActionBtnSecondary: { borderWidth: 1 },
  shareActionBtnText: { fontSize: 15, fontWeight: '600', color: '#190E02' },
  shareActionBtnTextSecondary: {},
  
  dragHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', alignSelf: 'center', marginBottom: 20 },
  stickyActionBar: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: 16, paddingBottom: 80, backgroundColor: '#0C0908' },
  actionBarButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 14, borderWidth: 1.5 },
  actionBarButtonText: { fontSize: 14, fontWeight: '700' },
  // Legacy styles
  completedRatingCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: scale(20),
    paddingBottom: scale(16),
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.03,
    elevation: 2,
  },
  sectionTitle: { fontSize: 10, fontWeight: '700', marginBottom: 12, letterSpacing: 0.5 },
  starRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginVertical: 6 },
  ratingSubmittedText: { textAlign: 'center', fontSize: 12, marginBottom: 6 },
  ratingPendingText: { textAlign: 'center', fontSize: 12, marginBottom: 10 },
  rateBtn: { backgroundColor: BRAND.primary, padding: 14, borderRadius: 14, alignItems: 'center', marginTop: 10 },
  rateBtnDisabled: { opacity: 0.75 },
  rateBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { width: '100%', maxWidth: 400, borderRadius: 20, padding: 24, borderWidth: 1, alignItems: 'center' },
  modalTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  modalText: { fontSize: 13, lineHeight: 18, marginBottom: 20, textAlign: 'center' },
  modalButtons: { flexDirection: 'row', gap: 10, width: '100%' },
  modalButton: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  modalButtonPrimary: {},
  modalButtonSecondary: { borderWidth: 1 },
  modalButtonText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  hiddenReceipt: { position: 'absolute', left: -1200, top: 0, opacity: 1 },
});
