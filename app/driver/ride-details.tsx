import React, { useRef, useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  StyleSheet,
  StatusBar,
  Dimensions,
  Image,
  Modal,
  TextInput,
  Animated,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { openFileLocation } from '@/utils/rideReceipt';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { MapboxMap, MapboxMarker } from '@/components/MapboxMap';
import { RideMapFullscreenModal } from '@/components/RideMapFullscreenModal';
import { useTheme } from '@/context/ThemeContext';
import { useAlert } from '@/context/AlertContext';
import { useLocation } from '@/context/LocationContext';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { BRAND, COLORS } from '@/utils/colors';
import { verticalScale, scale } from 'react-native-size-matters';
import { fetchMapboxRoute } from '@/utils/mapboxDirections';
import { geocodeMapboxLocation } from '@/utils/mapboxGeocoding';
import { exportRideReceipt, saveCapturedRideReceiptImage, shareReceiptFile, shareRideReceipt, RideReceiptFormat } from '@/utils/rideReceipt';
import { RideReceiptExportModal } from '@/components/RideReceiptExportModal';
import { RideReceiptTemplate } from '@/components/RideReceiptTemplate';
import { captureRef } from 'react-native-view-shot';
import { useDriverLocationTracking } from '@/hooks/useDriverLocationTracking';
import {
  PROXIMITY_TOLERANCE_M,
  coordinateFromRide,
  evaluateProximity,
  formatDistance,
  isValidCoordinate,
  usableFix,
  type LatLng,
} from '@/utils/proximity';
import { ProximityAlertModal } from '@/components/ProximityAlertModal';
import {
  handoverSecondsRemaining,
  formatHandoverCountdown,
  requestHandover,
  withdrawHandover,
  fetchHandoverStatus,
} from '@/services/rideHandoverService';

const { width } = Dimensions.get('window');
const PLATFORM_FEE_PERCENTAGE = 0.15;

export default function RideDetailsScreen() {
  const router = useRouter();
  const { rideId, rideData } = useLocalSearchParams();
  const { theme, mode } = useTheme();
  const { showError, showSuccess } = useAlert();
  const { currentLocation, watchLocation, getCurrentLocation } = useLocation();
  const insets = useSafeAreaInsets();
  const isLight = mode === 'light';
  const [ride, setRide] = useState<any>(null);
  const [updating, setUpdating] = useState(false);
  const [proximityAlert, setProximityAlert] = useState<{ visible: boolean; distanceKm: number; type: 'pickup' | 'dropoff' }>({ visible: false, distanceKm: 0, type: 'pickup' });
  const [actionLabel, setActionLabel] = useState<string | null>(null);
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][] | undefined>(undefined);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeDistanceKm, setRouteDistanceKm] = useState(0);
  const [routeDurationMin, setRouteDurationMin] = useState(0);
  const [showFullMap, setShowFullMap] = useState(false);
  const [liveDriverLocation, setLiveDriverLocation] = useState<[number, number] | null>(null);
  const [liveRiderLocation, setLiveRiderLocation] = useState<[number, number] | null>(null);
  // When the rider's position last arrived. Used so a stale fix can never block
  // a driver who is genuinely at the dropoff.
  const [liveRiderLocationAt, setLiveRiderLocationAt] = useState<number | null>(null);
  const [lastMapTap, setLastMapTap] = useState(0);
  const [hasNotifiedArrival, setHasNotifiedArrival] = useState(false);
  const [receiptModalMode, setReceiptModalMode] = useState<'share' | 'download' | null>(null);
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [verifyingLocation, setVerifyingLocation] = useState(false);
  const [locationVerified, setLocationVerified] = useState(false);
  // Shown inline inside the completion modal. iOS cannot present a second
  // <Modal> on top of one that is already open, so the proximity alert modal
  // silently never appeared there — the button looked dead.
  const [verifyError, setVerifyError] = useState<string | null>(null);
// A soft, non-blocking note (e.g. the rider looks far away). Never stops the
// driver from completing — a stale rider fix used to hard-block them.
const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [handoverVisible, setHandoverVisible] = useState(false);
  const [handoverReason, setHandoverReason] = useState('');
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverSeconds, setHandoverSeconds] = useState(0);
  const receiptRef = useRef<View>(null);
  const etaPersistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPersistedEtaRef = useRef<number | null>(null);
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
  const parseDescriptionCoordinate = (description?: string | null) => {
    if (!description) return null;
    const latMatch = description.match(/Lat:\s*([-\d.]+)/i);
    const lngMatch = description.match(/Lng:\s*([-\d.]+)/i);
    if (!latMatch || !lngMatch) return null;
    const latitude = Number(latMatch[1]);
    const longitude = Number(lngMatch[1]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    return [longitude, latitude] as [number, number];
  };
  // Keys are paired by index and every candidate is validated: `Number(null)`
  // is 0, so the old version happily returned (0, 0) for a missing column and
  // the driver was measured against the Gulf of Guinea.
  const extractCoordinate = (source: any, latKeys: string[], lngKeys: string[]) => {
    if (!source) return null;
    for (let i = 0; i < latKeys.length; i += 1) {
      const lat = source[latKeys[i]];
      const lng = source[lngKeys[i]];
      if (isValidCoordinate(lat, lng)) {
        return [Number(lng), Number(lat)] as [number, number];
      }
    }
    return null;
  };
  const safeRideStatus = String(ride?.status || '').trim().toUpperCase() || 'DETAILS';

  // Enable driver location tracking when ride is active
  const { isTracking } = useDriverLocationTracking({
    rideId: ride?.id,
    enabled: safeRideStatus === 'ACCEPTED' || safeRideStatus === 'IN_PROGRESS',
    intervalMs: 30000, // 30 seconds
  });

  useEffect(() => {
    if (rideData) {
      try {
        const parsedRide = typeof rideData === 'string' ? JSON.parse(rideData) : rideData;
        setRide(parsedRide);
      } catch (error) { setRide(null); }
    }
  }, [rideData]);

  useEffect(() => {
    let cancelled = false;

    const loadRideById = async () => {
      if (rideData || !rideId) return;

      try {
        const response = await apiService.getRide(String(rideId));
        const nextRide = (response as any)?.ride || response;
        if (!cancelled) {
          setRide(nextRide || null);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load driver ride details from notification:', error);
          setRide(null);
        }
      }
    };

    loadRideById();

    return () => {
      cancelled = true;
    };
  }, [rideData, rideId]);

  // Realtime subscription on rides table for auto-refresh
  const activeRideId = ride?.id || rideId;
  useEffect(() => {
    if (!activeRideId) return;

    let active = true;
    supabaseService.subscribeToRideUpdates(String(activeRideId), (updatedRide: any) => {
      if (!active || !updatedRide) return;
      setRide((prev: any) => (prev ? { ...prev, ...updatedRide } : updatedRide));
    });

    return () => {
      active = false;
      supabaseService.unsubscribeRideUpdates(String(activeRideId)).catch(() => { });
    };
  }, [activeRideId]);

  useEffect(() => {
    let cancelled = false;

    const loadRoute = async () => {
      if (!ride) {
        return;
      }

      setRouteLoading(true);

      try {
        const explicitPickup =
          parseDescriptionCoordinate(ride.pickup_description) ||
          extractCoordinate(ride, ['pickup_latitude', 'pickupLat', 'pickup_lat'], ['pickup_longitude', 'pickupLng', 'pickup_lon']);
        const explicitDestination =
          parseDescriptionCoordinate(ride.destination_description) ||
          extractCoordinate(ride, ['dropoff_latitude', 'dropoffLat', 'dropoff_lat'], ['dropoff_longitude', 'dropoffLng', 'dropoff_lon']);
        const pickupQuery = ride.pickup_zone || ride.pickup_description || '';
        const destinationQuery = ride.destination_zone || ride.destination_description || '';

        const [pickupResult, destinationResult] = await Promise.all([
          explicitPickup ? Promise.resolve({ coordinate: explicitPickup }) : pickupQuery ? geocodeMapboxLocation(pickupQuery) : null,
          explicitDestination ? Promise.resolve({ coordinate: explicitDestination }) : destinationQuery ? geocodeMapboxLocation(destinationQuery) : null,
        ]);

        if (cancelled || !pickupResult || !destinationResult) {
          return;
        }

        const route = await fetchMapboxRoute(pickupResult.coordinate, destinationResult.coordinate, {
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

        setRouteCoordinates([pickupResult.coordinate, destinationResult.coordinate]);
        setRouteDistanceKm(Number(ride.distance_km || 0));
        setRouteDurationMin(Number(ride.duration_minutes || 0));
      } catch (error) {
        console.log('Failed to load Mapbox route for driver ride details:', error);
        if (!cancelled) {
          const fallbackPickup =
            parseDescriptionCoordinate(ride.pickup_description) ||
            extractCoordinate(ride, ['pickup_latitude', 'pickupLat', 'pickup_lat'], ['pickup_longitude', 'pickupLng', 'pickup_lon']);
          const fallbackDestination =
            parseDescriptionCoordinate(ride.destination_description) ||
            extractCoordinate(ride, ['dropoff_latitude', 'dropoffLat', 'dropoff_lat'], ['dropoff_longitude', 'dropoffLng', 'dropoff_lon']);
          if (fallbackPickup && fallbackDestination) {
            setRouteCoordinates([fallbackPickup, fallbackDestination]);
          }
          setRouteDistanceKm(Number(ride.distance_km || 0));
          setRouteDurationMin(Number(ride.duration_minutes || 0));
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
  }, [ride]);

  useEffect(() => {
    const targetRideId = String(rideId || ride?.id || '');
    const status = String(ride?.status || '').toLowerCase();
    const shouldTrack = !!targetRideId && (status === 'accepted' || status === 'in_progress');
    if (!shouldTrack) return;

    let mounted = true;
    let unwatch: undefined | (() => void);

    const startLiveTracking = async () => {
      await supabaseService.subscribeToRideLocationUpdates(targetRideId, (payload) => {
        if (!mounted || !payload) return;
        const coordinate: [number, number] | null =
          Number.isFinite(Number(payload.longitude)) && Number.isFinite(Number(payload.latitude))
            ? [Number(payload.longitude), Number(payload.latitude)]
            : null;
        if (!coordinate) return;

        if (payload.role === 'rider') {
          setLiveRiderLocation(coordinate);
          const reportedAt = Number(payload.timestamp);
          setLiveRiderLocationAt(Number.isFinite(reportedAt) && reportedAt > 0 ? reportedAt : Date.now());
        }
        if (payload.role === 'driver') {
          setLiveDriverLocation(coordinate);
        }
      });

      if (currentLocation) {
        const initial: [number, number] = [currentLocation.longitude, currentLocation.latitude];
        setLiveDriverLocation(initial);
        await supabaseService.broadcastRideLocation(targetRideId, {
          role: 'driver',
          latitude: currentLocation.latitude,
          longitude: currentLocation.longitude,
          accuracy: (currentLocation as any).accuracy,
          timestamp: Date.now(),
        });
      }

      unwatch = await watchLocation((location) => {
        if (!mounted) return;
        setLiveDriverLocation([location.longitude, location.latitude]);
        supabaseService.broadcastRideLocation(targetRideId, {
          role: 'driver',
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: (location as any).accuracy,
          timestamp: Date.now(),
        }).catch((error) => console.log('Failed to broadcast driver ride location:', error));
      });
    };

    startLiveTracking().catch((error) => console.log('Failed to start driver live tracking:', error));

    return () => {
      mounted = false;
      if (unwatch) unwatch();
      supabaseService.unsubscribeRideLocation(targetRideId).catch(() => undefined);
    };
  }, [ride?.id, ride?.status, rideId]);

  const handleAcceptRide = async () => {
    if (updating) return;

    const previousRide = ride;
    try {
      setUpdating(true);
      setActionLabel('Accepting ride...');
      const targetRideId = String(rideId || ride?.id || '');
      if (!targetRideId) {
        showError('Ride unavailable', 'We could not identify this ride yet. Please reopen the ride and try again.');
        return;
      }
      setRide((current: any) => current ? { ...current, status: 'accepted' } : current);
      const response = await apiService.acceptRide(targetRideId, displayEtaMin);
      const nextRide = response?.ride || response;
      setRide(nextRide || { ...ride, status: 'accepted' });
      showSuccess('Ride accepted', 'The ride has been assigned to you. You can now start the trip.');
    } catch (error: any) {
      console.error('❌ [RIDE] Accept failed:', error);
      setRide(previousRide);
      showError('Could not accept ride', error?.message || 'This ride may already have been accepted by another driver.');
    } finally {
      setActionLabel(null);
      setUpdating(false);
    }
  };

  // No hard-coded fallback: a made-up Lagos coordinate is worse than no
  // coordinate, because it silently measures the driver against the wrong
  // place. When this is null the gate is skipped and the driver is told why.
  const pickupPoint = coordinateFromRide(ride, 'pickup');
  const pickupCoordinate: [number, number] | null =
    (pickupPoint ? [pickupPoint.longitude, pickupPoint.latitude] : null) ||
    routeCoordinates?.[0] ||
    null;

  /**
   * The driver's current position, preferring a fresh GPS fix over whatever the
   * location context last cached.
   *
   * `currentLocation` comes from a balanced-accuracy watcher and can be minutes
   * old — and when the app was last used by the rider on the same phone it can
   * even be the rider's position. Trusting it as-is is what produced "you are
   * 1.2 km away" for a driver physically parked on the dropoff.
   */
  const resolveDriverFix = async (
    preferFresh = true
  ): Promise<{ point: LatLng; accuracyM: number } | null> => {
    const cached = usableFix(currentLocation);
    const live = usableFix(
      liveDriverLocation
        ? { latitude: liveDriverLocation[1], longitude: liveDriverLocation[0] }
        : null
    );
    const fallback = cached || live;

    // Start-trip can use the watcher's recent fix and stay instant.
    if (fallback && !preferFresh) return fallback;

    try {
      const fresh = await Promise.race([
        getCurrentLocation(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
      ]);
      const fix = usableFix(fresh);
      if (fix) return fix;
    } catch (locationError) {
      console.warn('[RIDE-DETAILS] Fresh GPS fix failed, using last known:', locationError);
    }

    return fallback;
  };

  const handleNotifyArrival = async () => {
    if (updating) return;
    const targetRideId = String(rideId || ride?.id || '');
    if (!targetRideId) {
      showError('Ride unavailable', 'We could not identify this ride yet. Please reopen the ride and try again.');
      return;
    }

    setUpdating(true);
    setActionLabel('Checking location...');

    // Location guard: the driver must be at the pickup point (500 m, GPS-aware).
    // A missing fix no longer hard-blocks — that would strand drivers whose GPS
    // goes briefly silent, which is common on iPhone inside a vehicle.
    const fix = await resolveDriverFix();
    if (fix && pickupPoint) {
      const proximity = evaluateProximity({ from: fix.point, to: pickupPoint, accuracyM: fix.accuracyM });
      if (!proximity.withinTolerance) {
        setUpdating(false);
        setActionLabel(null);
        setProximityAlert({ visible: true, distanceKm: proximity.distanceM / 1000, type: 'pickup' });
        return;
      }
    }

    try {
      setUpdating(true);
      setActionLabel('Notifying rider...');
      // Notification-only — does NOT change ride status (stays "accepted").
      await apiService.notifyArrival(targetRideId);
      setHasNotifiedArrival(true);
      showSuccess('Rider notified', 'We let the rider know you have arrived at the pickup point.');
    } catch (error: any) {
      console.error('❌ [RIDE] Notify arrival failed:', error);
      showError('Could not notify rider', error?.message || 'Failed to send arrival notification');
    } finally {
      setActionLabel(null);
      setUpdating(false);
    }
  };
  const dropoffPoint = coordinateFromRide(ride, 'dropoff');
  const dropoffCoordinate: [number, number] | null =
    (dropoffPoint ? [dropoffPoint.longitude, dropoffPoint.latitude] : null) ||
    routeCoordinates?.[routeCoordinates.length - 1] ||
    null;
  const driverCoordinate =
    liveDriverLocation ||
    extractCoordinate(ride, ['driver_current_latitude', 'driverLatitude', 'driver_latitude'], ['driver_current_longitude', 'driverLongitude', 'driver_longitude']) ||
    null;
  const riderCoordinate =
    liveRiderLocation ||
    extractCoordinate(ride, ['rider_current_latitude', 'riderLatitude', 'rider_latitude'], ['rider_current_longitude', 'riderLongitude', 'rider_longitude']) ||
    null;
 const routeFitCoordinates: [number, number][] = [
 ...(routeCoordinates?.length
 ? routeCoordinates
 : ([pickupCoordinate, dropoffCoordinate].filter(
 (c): c is [number, number] => Array.isArray(c)
 ) as [number, number][])),
 ...(riderCoordinate ? [riderCoordinate] : []),
 ...(driverCoordinate ? [driverCoordinate] : []),
 ];
  const rideStatus = String(ride?.status || '').toLowerCase();
  const shouldShowEta = rideStatus === 'pending' || rideStatus === 'dispatched' || rideStatus === 'accepted';
  const shouldUseLiveRoute = rideStatus === 'accepted' || rideStatus === 'in_progress';
  const storedDistanceKm = Number(ride?.distance_km || 0);
  const storedEtaMin = Number(ride?.eta_minutes || ride?.duration_minutes || 0);
  const displayDistanceKm = shouldUseLiveRoute ? (routeDistanceKm || storedDistanceKm || 0) : (storedDistanceKm || routeDistanceKm || 0);
  const displayEtaMin = shouldUseLiveRoute ? (routeDurationMin || storedEtaMin || 0) : (storedEtaMin || routeDurationMin || 0);
  const displayDurationMin = Number(ride?.duration_minutes || 0) || routeDurationMin || 0;
  const fareAmount = Number(ride?.fare_amount || ride?.fare || 0);
  const platformFee = Number(ride?.platform_fee ?? fareAmount * PLATFORM_FEE_PERCENTAGE);
  const driverEarnings = Number(ride?.driver_earnings ?? fareAmount - platformFee);
  const isAwaitingAcceptance = rideStatus === 'pending' || rideStatus === 'dispatched';
  const isCompleted = rideStatus === 'completed';
  const isCancelled = rideStatus === 'cancelled';
  const nextTripStatus = rideStatus === 'accepted' ? 'in_progress' : 'completed';
  const primaryActionLabel = isAwaitingAcceptance ? 'Accept Ride' : rideStatus === 'accepted' ? 'Start Trip' : rideStatus === 'cancelled' ? '' : 'Complete Trip';

  // --- Ride handover -------------------------------------------------------
  // Drivers cannot cancel an accepted ride. Inside the same free window the
  // rider has, they can ask for it to be handed to another driver instead.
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

  useEffect(() => {
    let active = true;
    if (!activeRideId || rideStatus !== 'accepted') {
      setHandoverOpen(false);
      return;
    }
    fetchHandoverStatus(String(activeRideId)).then((status) => {
      if (active) setHandoverOpen(status.hasOpenRequest);
    });
    return () => {
      active = false;
    };
  }, [activeRideId, rideStatus]);

  const handleSubmitHandover = async () => {
    if (!activeRideId) return;
    setHandoverLoading(true);
    try {
      const result = await requestHandover(String(activeRideId), handoverReason.trim());
      if (!result.success) {
        showError(result.message);
        return;
      }
      setHandoverOpen(true);
      setHandoverVisible(false);
      setHandoverReason('');
      showSuccess(
        'Nearby drivers have been notified. Stay with the rider until another driver takes the ride.'
      );
    } catch (err: any) {
      showError(err?.message || 'Could not request a handover');
    } finally {
      setHandoverLoading(false);
    }
  };

  /**
   * The rider's position, with an honest answer about how old it is.
   *
   * The realtime subscription is the primary source, but it can go quiet (a
   * network blip, the rider's app backgrounded). Before trusting a distance we
   * re-read the ride from the server in case the subscription dropped, and if
   * neither source is recent we say so — the caller then skips the proximity
   * gate instead of blocking the driver on a stale coordinate.
   */
  const resolveRiderPosition = async (): Promise<{
    coordinate: [number, number] | null;
    isFresh: boolean;
  }> => {
    const RIDER_LOCATION_FRESH_MS = 90 * 1000;

    // 1. Live position from the realtime subscription.
    if (liveRiderLocation && liveRiderLocationAt) {
      const age = Date.now() - liveRiderLocationAt;
      if (age <= RIDER_LOCATION_FRESH_MS) {
        return { coordinate: liveRiderLocation, isFresh: true };
      }
    }

    // 2. Re-check from the server — the subscription may have dropped while the
    //    rider kept reporting.
    try {
      const targetRideId = String(activeRideId || '');
      if (targetRideId) {
        const freshRide = await apiService.getRide(targetRideId);
        const coordinate = extractCoordinate(
          freshRide,
          ['rider_current_latitude', 'riderLatitude', 'rider_latitude'],
          ['rider_current_longitude', 'riderLongitude', 'rider_longitude']
        );
        if (coordinate) {
          const updatedAt = freshRide?.rider_location_updated_at || freshRide?.updated_at;
          const updatedMs = updatedAt ? new Date(updatedAt).getTime() : NaN;
          const isFresh = Number.isFinite(updatedMs) && Date.now() - updatedMs <= RIDER_LOCATION_FRESH_MS;
          if (isFresh) {
            setLiveRiderLocation(coordinate);
            setLiveRiderLocationAt(updatedMs);
          }
          return { coordinate, isFresh };
        }
      }
    } catch (error) {
      console.warn('[RIDE-DETAILS] Rider position re-check failed:', error);
    }

    // 3. Nothing recent — hand back whatever we have, flagged as stale.
    const fallback = liveRiderLocation || riderCoordinate || null;
    return { coordinate: fallback, isFresh: false };
  };

  /**
   * Verify the driver is at the dropoff.
   *
   * iOS is the reason this is a function and not an inline handler: on iPhone
   * `currentLocation` is frequently still null when the modal opens (the
   * watcher has not delivered a fix yet, or permission was granted after the
   * screen mounted). The old inline check bailed out immediately and the
   * button looked dead. So: ask the device for a fresh fix first, and only
   * then fall back to whatever the watcher last saw.
   */
  const handleVerifyLocation = async () => {
    if (verifyingLocation || locationVerified) return;
    setVerifyingLocation(true);
    setVerifyError(null);
    setVerifyNotice(null);

    try {
      // 1. Fresh fix from the device, preferring a real GPS reading over the
      // cached watcher value. `resolveDriverFix` rejects stale and wildly
      // inaccurate fixes instead of measuring against them.
      const fix = await resolveDriverFix();

      if (!fix) {
        setVerifyError(
          'We could not read your GPS position. Check that location access is allowed for Charter Keke in Settings, then try again.'
        );
        return;
      }

      if (!dropoffPoint) {
        setVerifyError(
          'The destination coordinates for this ride are missing, so arrival cannot be verified. Contact support.'
        );
        return;
      }

      // 2. Distance to the dropoff, with the device's own accuracy forgiven.
      const proximity = evaluateProximity({
        from: fix.point,
        to: dropoffPoint,
        accuracyM: fix.accuracyM,
      });

      if (!proximity.withinTolerance) {
        setVerifyError(
          `You are ${formatDistance(proximity.distanceM)} from the destination. Get within ${PROXIMITY_TOLERANCE_M} m of the dropoff point and verify again.`
        );
        return;
      }

      // 3. Rider distance is a hint, never a gate. Their last position can be
      // stale, or still be the pickup point — blocking on it is what told a
      // driver standing at the dropoff that they were 1.2 km away.
      const riderPosition = await resolveRiderPosition();
      if (riderPosition.isFresh && riderPosition.coordinate) {
        const riderProximity = evaluateProximity({
          from: fix.point,
          to: {
            latitude: riderPosition.coordinate[1],
            longitude: riderPosition.coordinate[0],
          },
          accuracyM: fix.accuracyM,
        });
        if (!riderProximity.withinTolerance) {
          setVerifyNotice(
            `The rider's last known position is ${formatDistance(riderProximity.distanceM)} away. Confirm with them before completing the trip.`
          );
        }
      }

      setLocationVerified(true);
    } catch (error: any) {
      console.error('[RIDE-DETAILS] Location verification failed:', error);
      setVerifyError('Could not verify your location. Please try again.');
    } finally {
      // Always clear the spinner — the old code left it stuck on the early returns.
      setVerifyingLocation(false);
    }
  };

  const handleWithdrawHandover = async () => {
    if (!activeRideId) return;
    setHandoverLoading(true);
    try {
      const result = await withdrawHandover(String(activeRideId));
      if (result.success) {
        setHandoverOpen(false);
        showSuccess('Request withdrawn — you are keeping this ride.');
      } else {
        showError(result.message);
      }
    } finally {
      setHandoverLoading(false);
    }
  };

  // Move handleUpdate here so it's accessible from modal
  const handleUpdate = async (status: string, bypassModal: boolean = false) => {
    if (updating) return;

    const previousRide = ride;
    try {
      setUpdating(true);
      setActionLabel(status === 'completed' ? 'Completing trip...' : 'Starting trip...');
      const targetRideId = String(rideId || ride?.id || '');
      if (!targetRideId) {
        showError('Ride unavailable', 'We could not identify this ride yet. Please reopen the ride and try again.');
        return;
      }

      // If starting trip, check proximity to pickup location first.
      // 500 m with the device's accuracy forgiven — the old 200 m gate was
      // tighter than consumer GPS can reliably resolve.
      if (status === 'in_progress' && !bypassModal) {
        const fix = await resolveDriverFix(false);

        if (fix && pickupPoint) {
          const proximity = evaluateProximity({
            from: fix.point,
            to: pickupPoint,
            accuracyM: fix.accuracyM,
          });

          if (!proximity.withinTolerance) {
            setProximityAlert({ visible: true, distanceKm: proximity.distanceM / 1000, type: 'pickup' });
            setUpdating(false);
            setActionLabel(null);
            return;
          }
        }
      }

      // If completing, show verification modal first (unless explicitly confirmed from modal)
      if (status === 'completed' && !bypassModal) {
        setShowCompletionModal(true);
        setUpdating(false);
        setActionLabel(null);
        return;
      }

      setRide((current: any) => current ? { ...current, status } : current);
      const response = await apiService.updateRideStatus(targetRideId, status as 'in_progress' | 'completed', displayEtaMin);

      if (response) {
        // Merge response data with previous ride so passenger, route details, and earnings breakdown are never lost!
        const updatedRideData = response?.ride || response;
        setRide((current: any) => ({
          ...(current || previousRide || {}),
          ...(updatedRideData || {}),
          status,
        }));

        if (status === 'completed') {
          showSuccess('Ride completed', 'The trip has been completed successfully.');
          router.back();
        } else {
          showSuccess('Trip started', 'The ride is now in progress.');
        }
      }
    } catch (error: any) {
      console.error('❌ [RIDE] Update failed:', error);
      const currentStatus = String(error?.details?.currentStatus || error?.details?.ride?.status || '').toLowerCase();
      if (
        (status === 'in_progress' && currentStatus === 'in_progress') ||
        (status === 'completed' && currentStatus === 'completed')
      ) {
        const resolvedRide = error?.details?.ride || previousRide;
        setRide((current: any) => ({ ...(current || resolvedRide || {}), ...(resolvedRide || {}), status }));
        showSuccess(
          status === 'completed' ? 'Ride completed' : 'Trip started',
          status === 'completed' ? 'The trip was already completed.' : 'The ride is already in progress.'
        );
        return;
      }
      setRide(previousRide);
      showError('Could not update ride', error?.message || 'Failed to update ride status');
    } finally {
      setActionLabel(null);
      setUpdating(false);
    }
  };

  const persistLiveEta = async (etaMinutes: number) => {
    const targetRideId = String(rideId || ride?.id || '');
    if (!targetRideId || !Number.isFinite(etaMinutes) || etaMinutes <= 0) return;
    if (lastPersistedEtaRef.current !== null && Math.abs(lastPersistedEtaRef.current - etaMinutes) < 1) return;
    lastPersistedEtaRef.current = etaMinutes;
    try {
      await supabaseService.updateRideEta(targetRideId, Math.round(etaMinutes));
    } catch {
      // ETA persist is non-critical, ignore silently
    }
  };
  const handleMapTap = () => {
    const now = Date.now();
    if (now - lastMapTap < 300) {
      setShowFullMap(true);
    }
    setLastMapTap(now);
  };

  useEffect(() => {
    const targetRideId = String(rideId || ride?.id || '');
    if (!targetRideId || rideStatus !== 'accepted' || !currentLocation || !pickupCoordinate) {
      return;
    }

    if (etaPersistTimer.current) clearTimeout(etaPersistTimer.current);
    etaPersistTimer.current = setTimeout(() => {
      fetchMapboxRoute(
        [currentLocation.longitude, currentLocation.latitude],
        pickupCoordinate,
        { profile: 'driving-traffic' }
      )
        .then((route) => {
          const eta = route ? Math.max(1, Math.round(route.durationMin)) : 0;
          if (!eta) return;
          setRouteDurationMin(eta);
          setRide((current: any) => current ? { ...current, eta_minutes: eta } : current);
          return persistLiveEta(eta);
        })
        .catch((error) => console.log('Failed to refresh live ETA from driver distance:', error));
    }, 12000);

    return () => {
      if (etaPersistTimer.current) clearTimeout(etaPersistTimer.current);
    };
  }, [currentLocation?.latitude, currentLocation?.longitude, rideStatus, rideId, ride?.id, pickupCoordinate?.[0], pickupCoordinate?.[1]]);

  const openReceiptModal = (action: 'share' | 'download') => {
    if (!ride) return;
    setReceiptModalMode(action);
  };

  const handleReceiptFormat = async (format: RideReceiptFormat) => {
    if (!ride || !receiptModalMode) return;
    const action = receiptModalMode;
    setReceiptModalMode(null);

    try {
      if (format === 'pdf') {
        const uri = action === 'share'
          ? await shareRideReceipt(ride, 'driver', 'pdf')
          : await exportRideReceipt(ride, 'driver', 'pdf');
        if (action === 'download') {
          Alert.alert(
            'Receipt saved',
            'Your PDF ride sheet has been saved on this device.',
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
      const finalUri = await saveCapturedRideReceiptImage(capturedUri, ride);

      if (action === 'share') {
        await shareReceiptFile(finalUri, 'image');
      } else {
        Alert.alert(
          'Receipt image saved',
          'Your PNG ride sheet has been saved on this device.',
          [
            { text: 'OK', style: 'default' },
            { text: 'Open File', onPress: () => openFileLocation(finalUri) },
          ]
        );
      }
      console.log('[RideReceipt] Generated PNG:', finalUri);
    } catch (error: any) {
      showError('Receipt unavailable', error?.message || 'Could not generate this ride sheet.');
    }
  };

  if (!ride) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <ListScreenSkeleton itemCount={3} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />

      {/* Header Overlay on Map */}
      <View style={styles.mapWrapper}>
        <MapboxMap
          style={StyleSheet.absoluteFill}
          latitude={6.5244}
          longitude={3.3792}
          zoom={12}
          mapStyle={isLight ? 'light' : 'dark'}
          showCompass
          showScaleBar
          fitCoordinates={routeFitCoordinates}
          routeCoordinates={routeCoordinates}
          autoCenter={Boolean(routeFitCoordinates?.length)}
          onPressCoordinate={handleMapTap}
        >
 {pickupCoordinate ? (
 <MapboxMarker
 id="pickup"
 coordinate={pickupCoordinate}
 title="Pickup"
 color={BRAND.primary}
 />
 ) : null}
 {dropoffCoordinate ? (
 <MapboxMarker
 id="dropoff"
 coordinate={dropoffCoordinate}
 title="Dropoff"
 color="black"
 />
 ) : null}
          {riderCoordinate ? (
            <MapboxMarker id="rider-current" coordinate={riderCoordinate} title="Rider current location" color="#2563EB" />
          ) : null}
          {driverCoordinate ? (
            <MapboxMarker id="driver-current" coordinate={driverCoordinate} title="Tricycle current location" color="#10B981" />
          ) : null}
        </MapboxMap>
        
        {/* Fade overlay at bottom of map - gradient fade */}
        <LinearGradient
          colors={['transparent', 'rgba(12, 9, 8, 0.6)', '#0C0908']}
          style={styles.mapFadeOverlay}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
        />
        
        <TouchableOpacity onPress={() => setShowFullMap(true)} style={[styles.fullMapBtn, { right: scale(16) }]}>
          <MaterialCommunityIcons name="fullscreen" size={16} color="#FAF6F1" />
          <Text style={styles.fullMapBtnText}>Full Map</Text>
        </TouchableOpacity>
        
        <SafeAreaView pointerEvents="box-none" style={[styles.headerSafe, { paddingTop: Math.max(0, verticalScale(8)) }]}>
          <View pointerEvents="box-none" style={[styles.headerRow, { paddingHorizontal: scale(16), paddingVertical: verticalScale(8) }]}>
            <TouchableOpacity onPress={() => router.back()} style={[styles.backCircle, { backgroundColor: 'rgba(23, 17, 13, 0.8)' }]}>
              <MaterialCommunityIcons name="arrow-left" size={22} color="#FAF6F1" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setShowShareModal(true)} style={[styles.shareCircle, { backgroundColor: '#FF9100' }]}>
              <MaterialCommunityIcons name="share-variant" size={20} color="#190E02" />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>

      <Animated.View style={{ flex: 1, opacity: fadeAnim }}>
        <ScrollView
          style={[styles.contentContainer, { backgroundColor: theme.colors.background }]}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 0) + scale(100),
          }}
        >
        {/* Header Row */}
        <View style={styles.headerRowContent}>
          <View>
            <Text style={[styles.rideDetailsTitle, { color: theme.colors.textPrimary }]}>Ride details</Text>
            <View style={styles.dateRow}>
              <MaterialCommunityIcons name="calendar" size={12} color={theme.colors.textSecondary} />
              <Text style={[styles.rideDetailsDate, { color: theme.colors.textSecondary }]}>
                {new Date(ride?.created_at).toLocaleDateString([], {day: 'numeric', month: 'short', year: 'numeric'})}, {new Date(ride?.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
              </Text>
            </View>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: rideStatus === 'completed' ? '#1DBF84' : rideStatus === 'cancelled' ? '#FF5C58' : rideStatus === 'in_progress' ? '#FF9100' : '#A79B90' }]}>
            <MaterialCommunityIcons 
              name={rideStatus === 'completed' ? 'check-circle' : rideStatus === 'cancelled' ? 'close-circle' : rideStatus === 'in_progress' ? 'clock' : 'clock-outline'} 
              size={12} 
              color="#fff" 
            />
            <Text style={styles.statusBadgeText}>{safeRideStatus}</Text>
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
                <View style={styles.routeLabelRow}>
                  <View style={[styles.routeLabelIcon, { backgroundColor: 'rgba(255, 145, 0, 0.15)' }]}>
                    <MaterialCommunityIcons name="map-marker" size={12} color="#FF9100" />
                  </View>
                  <Text style={[styles.routeLabel, { color: theme.colors.textSecondary }]}>Pickup</Text>
                  <Text style={[styles.routeTime, { color: theme.colors.textSecondary }]}>{new Date(ride?.created_at).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</Text>
                </View>
                <Text style={[styles.routeText, { color: theme.colors.textPrimary }]} numberOfLines={2}>{ride?.pickup_zone}</Text>
              </View>
              <View style={{ height: 16 }} />
              <View style={styles.routeAddressBlock}>
                <View style={styles.routeLabelRow}>
                  <View style={[styles.routeLabelIcon, { backgroundColor: 'rgba(255, 145, 0, 0.15)' }]}>
                    <MaterialCommunityIcons name="map-marker" size={12} color="#FF9100" />
                  </View>
                  <Text style={[styles.routeLabel, { color: theme.colors.textSecondary }]}>Dropoff</Text>
                </View>
                <Text style={[styles.routeText, { color: theme.colors.textPrimary }]} numberOfLines={2}>{ride?.destination_zone}</Text>
              </View>
            </View>
          </View>
        </View>
        
        {/* Stats Card */}
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={styles.statsCard}>
            <View style={styles.statRow}>
              <View style={styles.statItem}>
                <View style={[styles.statIconContainer, { backgroundColor: 'rgba(255, 145, 0, 0.12)' }]}>
                  <MaterialCommunityIcons name="router" size={20} color="#FF9100" />
                </View>
                <View style={styles.statInfo}>
                  <Text style={[styles.statValue, { color: theme.colors.textPrimary }]}>{routeLoading ? '...' : (displayDistanceKm > 0 ? `${displayDistanceKm.toFixed(1)} km` : '-')}</Text>
                  <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>Distance</Text>
                </View>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statItem}>
                <View style={[styles.statIconContainer, { backgroundColor: 'rgba(255, 145, 0, 0.12)' }]}>
                  <MaterialCommunityIcons name="clock-outline" size={20} color="#FF9100" />
                </View>
                <View style={styles.statInfo}>
                  <Text style={[styles.statValue, { color: theme.colors.textPrimary }]}>
                    {routeLoading ? '...' : shouldShowEta ? (displayEtaMin > 0 ? `${Math.round(displayEtaMin)} min` : '-') : (displayDurationMin > 0 ? `${Math.round(displayDurationMin)} min` : '-')}
                  </Text>
                  <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>{shouldShowEta ? 'ETA' : 'Duration'}</Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Rider Card */}
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <Text style={[styles.sectionHeader, { color: theme.colors.textSecondary }]}>RIDER</Text>
          <View style={styles.riderRow}>
            <View style={styles.avatarImage}>
              <Image 
                source={{ uri: ride?.rider?.profile_picture_url || `https://ui-avatars.com/api/?name=${ride?.rider?.first_name || 'Rider'}&background=FF9101&color=fff` }} 
                style={styles.avatarImage} 
              />
            </View>
            <View style={{ flex: 1, paddingHorizontal: 10 }}>
              <Text style={[styles.riderName, { color: theme.colors.textPrimary }]}>
                {ride?.rider?.first_name || 'Rider'} {ride?.rider?.last_name || ''}
              </Text>
              <Text style={[styles.riderSub, { color: theme.colors.textSecondary }]}>
                {ride?.rider?.phone_number || 'Phone not provided'}
              </Text>
            </View>
            {ride?.rider?.phone_number && (
              <View style={styles.actionButtons}>
                <TouchableOpacity onPress={() => Linking.openURL(`tel:${ride?.rider?.phone_number}`)} style={styles.iconBtn}>
                  <MaterialCommunityIcons name="phone" size={18} color="#FAF6F1" />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => router.push(`/driver/chat?rideId=${ride.id}`)} style={styles.iconBtn}>
                  <MaterialCommunityIcons name="message" size={18} color="#FAF6F1" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>

        {/* Earnings Card */}
        <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <View style={styles.earningsRow}>
            <View>
              <Text style={[styles.amountLabel, { color: theme.colors.textSecondary }]}>Total fare</Text>
              <View style={[styles.paymentMethodBadge, { backgroundColor: theme.colors.inputBackground }]}>
                 <MaterialCommunityIcons name="cash" size={12} color={theme.colors.textSecondary} />
                 <Text style={[styles.paymentMethodText, { color: theme.colors.textSecondary }]}>Rider paid</Text>
              </View>
            </View>
            <Text style={[styles.amountValue, { color: theme.colors.textPrimary }]}>
              ₦{fareAmount.toLocaleString()}
            </Text>
          </View>
          <View style={styles.earningsDivider} />
          <View style={styles.earningsRow}>
            <View>
              <Text style={[styles.amountLabel, { color: theme.colors.textSecondary }]}>Platform fee</Text>
              <Text style={[styles.earningsNote, { color: theme.colors.textSecondary }]}>15% of total fare</Text>
            </View>
            <Text style={[styles.amountValue, { color: theme.colors.textSecondary }]}>
              -₦{platformFee.toLocaleString()}
            </Text>
          </View>
          <View style={styles.earningsDivider} />
          <View style={styles.earningsRow}>
            <View>
              <Text style={[styles.amountLabel, { color: '#FF9100' }]}>Your earnings</Text>
              <View style={[styles.paymentMethodBadge, { backgroundColor: 'rgba(255, 145, 0, 0.15)' }]}>
                 <MaterialCommunityIcons name="wallet" size={12} color="#FF9100" />
                 <Text style={[styles.paymentMethodText, { color: '#FF9100' }]}>After platform fee</Text>
              </View>
            </View>
            <Text style={[styles.amountValue, { color: '#FF9100' }]}>
              ₦{driverEarnings.toLocaleString()}
            </Text>
          </View>
        </View>

        {/* Actions */}
        {!isCompleted && !isCancelled && (
          <>
            {rideStatus === 'accepted' && (
              <TouchableOpacity
                style={[
                  styles.mainBtn,
                  {
                    backgroundColor: hasNotifiedArrival ? theme.colors.surface : theme.colors.surface,
                    borderColor: BRAND.primary,
                    borderWidth: 1.5,
                    marginBottom: 12,
                  },
                ]}
                onPress={handleNotifyArrival}
                disabled={updating || hasNotifiedArrival}
              >
                <Text style={[styles.btnText, { color: BRAND.primary }]}>
                  {hasNotifiedArrival ? '✓ Rider Notified — You’ve Arrived' : "I’ve Arrived"}
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.mainBtn, { backgroundColor: BRAND.primary }]}
              onPress={isAwaitingAcceptance ? handleAcceptRide : () => handleUpdate(nextTripStatus)}
              disabled={updating}
            >
              {updating ? (
                <View style={styles.busyAction}>
                  <ActivityIndicator color="#000" />
                  <Text style={styles.btnText}>{actionLabel || 'Working...'}</Text>
                </View>
              ) : (
                <Text style={styles.btnText}>{primaryActionLabel}</Text>
              )}
            </TouchableOpacity>

            {/* Handover — only while the ride is accepted and inside the window */}
            {rideStatus === 'accepted' && !isAwaitingAcceptance && (
              <>
                {handoverOpen ? (
                  <TouchableOpacity
                    onPress={handleWithdrawHandover}
                    disabled={handoverLoading}
                    style={[
                      styles.mainBtn,
                      {
                        marginTop: 12,
                        backgroundColor: 'rgba(245, 158, 11, 0.10)',
                        borderColor: '#f59e0b',
                        borderWidth: 1.5,
                      },
                    ]}
                  >
                    <Text style={[styles.btnText, { color: '#b45309' }]}>
                      {handoverLoading
                        ? 'Withdrawing…'
                        : 'Handover requested — waiting for a driver (tap to withdraw)'}
                    </Text>
                  </TouchableOpacity>
                ) : handoverSeconds > 0 ? (
                  <TouchableOpacity
                    onPress={() => setHandoverVisible(true)}
                    style={[
                      styles.mainBtn,
                      {
                        marginTop: 12,
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text style={[styles.btnText, { color: theme.colors.textPrimary }]}>
                      Hand Over Ride ({formatHandoverCountdown(handoverSeconds)})
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={() =>
                      showError(
                        'The handover window has closed. If you cannot complete this ride, contact support so it can be reassigned.'
                      )
                    }
                    style={[
                      styles.mainBtn,
                      {
                        marginTop: 12,
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                        borderWidth: 1,
                        marginBottom: 140,
                      },
                    ]}
                  >
                    <Text style={[styles.btnText, { color: theme.colors.textPrimary }]}>
                      Can’t complete this ride?
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </>
        )}

 {/* Completed / Cancelled Actions */}
 {isCompleted && (
 <View style={[styles.completeCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
 <View style={styles.completeHeader}>
 <MaterialCommunityIcons name="check-circle" size={22} color="#10B981" />
 <Text style={[styles.completeTitle, { color: theme.colors.textPrimary }]}>The Ride has been Completed</Text>
 </View>
 <TouchableOpacity onPress={() => router.back()} style={[styles.receiptBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1 }]}>
 <MaterialCommunityIcons name="arrow-left" size={18} color={theme.colors.textPrimary} />
 <Text style={[styles.receiptBtnText, { color: theme.colors.textPrimary }]}>Go Back</Text>
 </TouchableOpacity>
 </View>
 )}

 {isCancelled && (
 <View style={[styles.completeCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
 <View style={styles.completeHeader}>
 <MaterialCommunityIcons name="close-circle" size={22} color={theme.colors.error} />
 <Text style={[styles.completeTitle, { color: theme.colors.textPrimary }]}>The Ride has been Cancelled</Text>
 </View>
 <TouchableOpacity onPress={() => router.back()} style={[styles.receiptBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderWidth: 1 }]}>
 <MaterialCommunityIcons name="arrow-left" size={18} color={theme.colors.textPrimary} />
 <Text style={[styles.receiptBtnText, { color: theme.colors.textPrimary }]}>Go Back</Text>
 </TouchableOpacity>
 </View>
 )}

      </ScrollView>
      </Animated.View>
      
      {/* Share Modal */}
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
                
                <View style={styles.shareModalHeader}>
                  <Text style={[styles.shareModalTitle, { color: theme.colors.textPrimary }]}>Share ride</Text>
                  <TouchableOpacity onPress={() => setShowShareModal(false)} style={styles.shareModalCloseBtn}>
                    <MaterialCommunityIcons name="close" size={20} color={theme.colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <View style={[styles.shareModalRouteCard, { backgroundColor: theme.colors.background, borderColor: theme.colors.border }]}>
                  <View style={styles.shareModalRouteItem}>
                    <View style={[styles.shareModalRouteDot, { backgroundColor: '#FF9100' }]} />
                    <View style={styles.shareModalRouteTextContainer}>
                      <Text style={[styles.shareModalRouteLabel, { color: theme.colors.textSecondary }]}>Pickup</Text>
                      <Text style={[styles.shareModalRouteText, { color: theme.colors.textPrimary }]} numberOfLines={2}>
                        {ride?.pickup_zone?.replace(/\\n/g, ' ')}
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
                        {ride?.destination_zone?.replace(/\\n/g, ' ')}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.shareModalPriceDivider, { backgroundColor: theme.colors.border }]} />

                  <View style={styles.shareModalPriceRow}>
                    <Text style={[styles.shareModalPriceLabel, { color: theme.colors.textSecondary }]}>Your earnings</Text>
                    <Text style={[styles.shareModalPriceText, { color: '#FF9100' }]}>
                      ₦{driverEarnings.toLocaleString()}
                    </Text>
                  </View>
                </View>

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
          <View
            style={{
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              borderWidth: 1,
              borderRadius: scale(16),
              padding: scale(18),
            }}
          >
            <Text
              style={{
                fontSize: scale(18),
                fontWeight: 'bold',
                color: theme.colors.textPrimary,
                marginBottom: scale(8),
              }}
            >
              Hand this ride over?
            </Text>
            <Text
              style={{
                fontSize: scale(13),
                color: theme.colors.textSecondary,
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
              placeholderTextColor={theme.colors.textSecondary}
              multiline
              style={{
                borderWidth: 1,
                borderColor: theme.colors.border,
                borderRadius: scale(8),
                padding: scale(12),
                minHeight: scale(70),
                color: theme.colors.textPrimary,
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
                  borderColor: theme.colors.border,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontWeight: '600', color: theme.colors.textPrimary, fontSize: scale(14) }}>
                  Keep Ride
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSubmitHandover}
                disabled={handoverLoading}
                style={{
                  flex: 1,
                  paddingVertical: scale(12),
                  borderRadius: scale(8),
                  backgroundColor: BRAND.primary,
                  alignItems: 'center',
                  opacity: handoverLoading ? 0.6 : 1,
                }}
              >
                {handoverLoading ? (
                  <ActivityIndicator color="#000" />
                ) : (
                  <Text style={{ fontWeight: '700', color: '#000', fontSize: scale(14) }}>
                    Request Handover
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <RideMapFullscreenModal
        visible={showFullMap}
        title="Ride Map"
        routeCoordinates={routeCoordinates}
        focusCoordinates={routeFitCoordinates}
        pickup={pickupCoordinate}
        dropoff={dropoffCoordinate}
        riderLocation={riderCoordinate}
        driverLocation={driverCoordinate}
        speedText={routeLoading ? 'Loading route...' : `${shouldShowEta ? 'ETA' : 'Duration'} ${shouldShowEta ? displayEtaMin || 0 : displayDurationMin || 0} min | ${displayDistanceKm || 0} km`}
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

      {/* Completion Verification Modal */}
      <Modal
        visible={showCompletionModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCompletionModal(false)}
      >
        <View style={[styles.modalOverlay, { backgroundColor: 'rgba(0,0,0,0.7)' }]}>
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: theme.colors.surface,
                paddingBottom: Math.max(insets.bottom, 0) + 32,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>Complete Trip Verification</Text>
              <TouchableOpacity onPress={() => setShowCompletionModal(false)}>
                <MaterialCommunityIcons name="close" size={24} color={theme.colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={styles.modalBody}
              showsVerticalScrollIndicator={false}
            >
              <Text style={[styles.modalText, { color: theme.colors.textSecondary, marginBottom: 16 }]}>
                Please confirm that you have arrived at the destination before completing the trip.
              </Text>

              <View style={[styles.locationCheck, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border }]}>
                <MaterialCommunityIcons name="map-marker-check" size={32} color={locationVerified ? '#10B981' : verifyingLocation ? BRAND.primary : theme.colors.textSecondary} />
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={[styles.checkLabel, { color: theme.colors.textPrimary }]}>
                    {locationVerified ? 'Location Verified' : verifyingLocation ? 'Verifying Location...' : 'Location Verification'}
                  </Text>
                  <Text style={[styles.checkSublabel, { color: theme.colors.textSecondary }]}>
                    {locationVerified ? 'You are at the destination' : verifyingLocation ? 'Checking GPS coordinates...' : 'Tap Verify Location below to confirm arrival'}
                  </Text>
                </View>
                {verifyingLocation && <ActivityIndicator size="small" color={BRAND.primary} />}
              </View>

              {verifyError && !locationVerified && (
                <View
                  style={{
                    backgroundColor: 'rgba(239, 68, 68, 0.10)',
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                    borderWidth: 1,
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  <Text style={{ color: '#B91C1C', fontSize: 13, lineHeight: 18 }}>{verifyError}</Text>
                </View>
              )}

              {verifyNotice && !verifyError && (
                <View
                  style={{
                    backgroundColor: 'rgba(245, 158, 11, 0.12)',
                    borderColor: 'rgba(245, 158, 11, 0.35)',
                    borderWidth: 1,
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  <Text style={{ color: '#B45309', fontSize: 13, lineHeight: 18 }}>{verifyNotice}</Text>
                </View>
              )}

              <TouchableOpacity
                style={[styles.verifyBtn, { backgroundColor: locationVerified ? '#10B981' : BRAND.primary }]}
                onPress={handleVerifyLocation}
                disabled={verifyingLocation || locationVerified}
              >
                <Text style={[styles.verifyBtnText, { color: '#fff' }]}>
                  {verifyingLocation ? 'Verifying...' : 'Verify Location'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.completeBtn, { backgroundColor: locationVerified ? BRAND.primary : theme.colors.border }]}
                onPress={async () => {
                  if (!locationVerified) {
                    setProximityAlert({ visible: true, distanceKm: 0, type: 'dropoff' });
                    return;
                  }
                  setShowCompletionModal(false);
                  // Proceed with completion bypassing modal check
                  await handleUpdate('completed', true);
                }}
                disabled={!locationVerified}
              >
                <Text style={[styles.completeBtnText, { color: locationVerified ? '#fff' : theme.colors.textSecondary }]}>
                  Confirm Completion
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.cancelBtn, { backgroundColor: 'transparent', borderColor: theme.colors.border }]}
                onPress={() => setShowCompletionModal(false)}
              >
                <Text style={[styles.cancelBtnText, { color: theme.colors.textSecondary }]}>
                  Cancel
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <View pointerEvents="none" style={styles.hiddenReceipt}>
        <View ref={receiptRef} collapsable={false}>
          <RideReceiptTemplate ride={ride} audience="driver" />
        </View>
      </View>

      <ProximityAlertModal
        visible={proximityAlert.visible}
        distanceKm={proximityAlert.distanceKm}
        type={proximityAlert.type}
        onClose={() => setProximityAlert(prev => ({ ...prev, visible: false }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapWrapper: { height: 250, position: 'relative' },
  map: { ...StyleSheet.absoluteFillObject },
  mapFadeOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 80,
  },
  headerSafe: { ...StyleSheet.absoluteFillObject },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: scale(12) },
  backCircle: { width: scale(40), height: scale(40), borderRadius: scale(14), justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, elevation: 4 },
  shareCircle: { width: scale(40), height: scale(40), borderRadius: scale(14), justifyContent: 'center', alignItems: 'center', shadowColor: '#FF9100', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, elevation: 4 },
  statusPill: { paddingHorizontal: scale(10), paddingVertical: verticalScale(5), borderRadius: scale(14), justifyContent: 'center', elevation: 4 },
  statusText: { fontSize: scale(9), fontWeight: '800', color: '#fff' },
  fullMapBtn: { position: 'absolute', right: scale(16), bottom: scale(16), zIndex: 20, backgroundColor: 'rgba(23, 17, 13, 0.8)', borderRadius: scale(14), paddingHorizontal: scale(12), paddingVertical: scale(8), flexDirection: 'row', alignItems: 'center', gap: scale(6), elevation: 4 },
  fullMapBtnText: { fontSize: 11, fontWeight: '700', color: '#FAF6F1' },
  contentContainer: { flex: 1, padding: 16, marginTop: -20, marginBottom: 80, borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  headerRowContent: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  card: { padding: 14, borderRadius: 20, borderWidth: 1, marginBottom: 11, shadowColor: '#000', shadowOffset: {width: 0, height: 2}, shadowOpacity: 0.03, elevation: 2 },
  rideDetailsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  rideDetailsTitle: { fontSize: 20, fontWeight: '700' },
  rideDetailsDate: { fontSize: 11.5, fontWeight: '500' },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  statusBadgeText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  routeCard: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 11 },
  routeTimeline: { alignItems: 'center', marginRight: 12, paddingTop: 4 },
  routeDot: { width: 10, height: 10, borderRadius: 5 },
  routeLine: { width: 2, flex: 1, marginVertical: 4, backgroundColor: 'rgba(255,255,255,0.1)' },
  routeSquare: { width: 10, height: 10, borderWidth: 2, borderRadius: 2 },
  routeAddresses: { flex: 1 },
  routeAddressBlock: { marginBottom: 4 },
  routeLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  routeLabelIcon: { width: 24, height: 24, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  routeLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5, color: '#A79B90' },
  routeTime: { fontSize: 11, fontWeight: '500', color: '#FF9100', marginLeft: 'auto' },
  routeText: { fontSize: 14, fontWeight: '500', lineHeight: 20, color: '#FAF6F1' },
  statsCard: { flexDirection: 'row', marginBottom: 11 },
  statRow: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  statItem: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  statIconContainer: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  statInfo: { flex: 1 },
  statValue: { fontSize: 16, fontWeight: '700', color: '#FAF6F1', marginBottom: 2 },
  statLabel: { fontSize: 12, fontWeight: '500', color: '#A79B90' },
  statDivider: { width: 1, height: 40, backgroundColor: 'rgba(255,255,255,0.06)', marginHorizontal: 4 },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  earningsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  earningsDivider: { height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginVertical: 10 },
  earningsNote: { fontSize: 10, color: '#A79B90', marginTop: 2 },
  amountLabel: { fontSize: 11, fontWeight: '600', marginBottom: 4, color: '#A79B90' },
  amountValue: { fontSize: 18, fontWeight: '800', color: '#FF9100' },
  paymentMethodBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, backgroundColor: '#211913' },
  paymentMethodText: { fontSize: 10, fontWeight: '600', textTransform: 'uppercase', color: '#A79B90' },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FF9100', justifyContent: 'center', alignItems: 'center' },
  completeCard: { paddingVertical: 20, paddingHorizontal: 18, borderRadius: 16, borderWidth: 1, marginTop: 8, marginBottom: 160 },
 completeHeader: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 18 },
 completeTitle: { flex: 1, fontSize: 15, fontWeight: "700", lineHeight: 22 },
  sectionHeader: { fontSize: 10, fontWeight: '700', marginBottom: 10, letterSpacing: 0.5 },
  sectionTitle: { fontSize: 10, fontWeight: '700', marginBottom: 10, letterSpacing: 0.5 },
  riderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  riderAvatarContainer: { position: 'relative' },
  riderAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#eee' },
  avatarPlaceholder: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#eee', justifyContent: 'center', alignItems: 'center' },
  avatarImage: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#eee' },
  riderName: { fontSize: 14, fontWeight: '700' },
  riderPhone: { fontSize: 11 },
  riderSub: { fontSize: 11 },
  callBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  actionButtons: { flexDirection: 'row', gap: 8 },
  chatBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, elevation: 3 },
  routeRow: { flexDirection: 'row' },
  routeSummary: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: 1 },
  routeSummaryLabel: { fontSize: 12, fontWeight: '600' },
  routeSummaryValue: { fontSize: 16, fontWeight: '700', marginTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  line: { width: 2, flex: 1, marginVertical: 4 },
  square: { width: 8, height: 8, borderWidth: 2 },
  address: { fontSize: 13, fontWeight: '600' },
  financeRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  finLabel: { fontSize: 12 },
  finValue: { fontSize: 12, fontWeight: '600' },
  divider: { height: 1, marginVertical: 6 },
  totalLabel: { fontSize: 12, fontWeight: '700' },
  totalValue: { fontSize: 18, fontWeight: '800' },
  mainBtn: { height: 50, borderRadius: 14, justifyContent: 'center', alignItems: 'center', },
  busyAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnText: { fontSize: 14, fontWeight: '800', color: '#000' },
  receiptActions: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  receiptBtn: { flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  receiptBtnText: { color: '#000', fontWeight: '800', fontSize: 13 },
  hiddenReceipt: { position: 'absolute', left: -1200, top: 0, opacity: 1 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalContent: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 24, maxHeight: '88%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 16, fontWeight: '700' },
  modalBody: { gap: 12 },
  modalText: { fontSize: 13, lineHeight: 18 },
  locationCheck: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 12, borderWidth: 1 },
  checkLabel: { fontSize: 14, fontWeight: '600' },
  checkSublabel: { fontSize: 11, marginTop: 3 },
  verifyBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', marginBottom: 10 },
  verifyBtnText: { fontSize: 14, fontWeight: '700' },
  completeBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', marginBottom: 6 },
  completeBtnText: { fontSize: 14, fontWeight: '700' },
  cancelBtn: { paddingVertical: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: 'transparent' },
  cancelBtnText: { fontSize: 14, fontWeight: '600' },
  routeContainer: { flexDirection: 'row' },
  timeline: { alignItems: 'center', marginRight: 12, paddingTop: 4 },
  addresses: { flex: 1 },
  addressBlock: { justifyContent: 'center' },
  addressLabel: { fontSize: 10, marginBottom: 2 },
  addressText: { fontSize: 13, fontWeight: '600' },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  // Share modal styles
  shareModalOverlayContent: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  shareModalSafeArea: { width: '100%', justifyContent: 'flex-end' },
  shareModalContainer: { width: '100%' },
  shareModalContent: { width: '100%', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 34 },
  shareModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  shareModalTitle: { fontSize: 22, fontWeight: '700' },
  shareModalCloseBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.05)' },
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
  shareActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, borderRadius: 14, marginBottom: 12 },
  shareActionBtnPrimary: { backgroundColor: '#FF9100' },
  shareActionBtnSecondary: { borderWidth: 1 },
  shareActionBtnText: { fontSize: 15, fontWeight: '600', color: '#190E02' },
  dragHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', alignSelf: 'center', marginBottom: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8, alignItems: 'center' },
  rowLabel: { fontSize: 12 },
  rowValue: { fontSize: 12, fontWeight: '600' },
  paymentMethod: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  methodText: { fontSize: 10, fontWeight: '600', textTransform: 'uppercase' },
});
