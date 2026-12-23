
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Image,
  Switch,
  ActivityIndicator,
  Modal,
  Dimensions,
  StatusBar,
  Animated,
  BackHandler,
  Platform,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { MapboxMap, MapboxMarker } from '@/components/MapboxMap';
import CtaCarousel, { CtaCard } from '@/components/CtaCarousel';
import HomePromoCarousel, { HomePromoSlide } from '@/components/HomePromoCarousel';
import { LinearGradient } from 'expo-linear-gradient';
import { useAuth } from '@/context/AuthContext';
import { useLocation } from '@/context/LocationContext';
import { useTheme } from '@/context/ThemeContext';
import { useNotificationBadge } from '@/context/NotificationContext';
import { apiService } from '@/services/api';
import { supabaseService } from '@/services/supabase';
import { cacheService } from '@/services/cache';
import { setNotificationCallbacks } from '@/services/notificationService';
import { setNavigationRef } from '@/services/navigationService';
import { HomeSkeleton } from '@/components/HomeSkeleton';
import SupportFloatingWidget from '@/components/SupportFloatingWidget';
import SeasonalOverlay from '@/components/SeasonalOverlay';
import SeasonParticles from '@/components/SeasonParticles';
import { TourStep, TourTarget, useGuidedTour } from '@/components/GuidedTour';
import { getTourStorageKey } from '@/utils/appTour';
import { formatCurrency } from '@/utils/formatting';
import { BRAND, COLORS } from '@/utils/colors';
import { useAutoUpdateCheck } from '@/hooks/useAutoUpdateCheck';
import { useSeasonalIcon } from '@/hooks/useSeasonalIcon';
import { useSeason } from '@/hooks/useSeason';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  fetchOpenHandovers,
  acceptHandover,
  formatHandoverCountdown,
  type HandoverRequest,
} from '@/services/rideHandoverService';

const { width } = Dimensions.get('window');

const DRIVER_HOME_TOUR_STEPS: TourStep[] = [
  {
    id: 'driver-notifications',
    title: 'Ride alerts arrive here',
    body: 'New ride requests, rider updates, settlements, support messages, and account notices show here.',
  },
  {
    id: 'driver-online-toggle',
    title: 'Go online to earn',
    body: 'Switch online when you are ready to receive nearby ride requests. Settlement locks are shown here too.',
  },
  {
    id: 'driver-earnings',
    title: 'Track earnings',
    body: "Open earnings to see today's income, ride totals, and settlement information.",
  },
  {
    id: 'driver-support',
    title: 'Support is one tap away',
    body: 'Use the floating support button to reach Charter Keke support without hunting through settings.',
  },
];

interface DriverData {
  id?: string;
  total_earnings?: number;
  total_rides_completed?: number;
  average_rating?: number;
  is_online?: boolean;
  first_name?: string;
  last_name?: string;
  phone_number?: string;
  email?: string;
  profile_picture_url?: string;
  vehicle_type?: string;
  plate_number?: string;
  vehicle_color?: string;
  verified?: boolean;
  availability_status?: string;
}

function parseRideCoordinate(ride: any, isDropoff: boolean = false): [number, number] | null {
  const lngKey = isDropoff ? 'dropoff_longitude' : 'pickup_longitude';
  const latKey = isDropoff ? 'dropoff_latitude' : 'pickup_latitude';
  const descKey = isDropoff ? 'destination_description' : 'pickup_description';

  // Direct numeric keys
  const directLng = parseFloat(String(ride?.[lngKey] ?? ride?.[isDropoff ? 'dropoff_location' : 'pickup_location']?.longitude ?? ride?.[isDropoff ? 'dropoff_location' : 'pickup_location']?.lng));
  const directLat = parseFloat(String(ride?.[latKey] ?? ride?.[isDropoff ? 'dropoff_location' : 'pickup_location']?.latitude ?? ride?.[isDropoff ? 'dropoff_location' : 'pickup_location']?.lat));
  if (Number.isFinite(directLat) && Number.isFinite(directLng)) {
    return [directLng, directLat];
  }

  // Regex parse from description text e.g. "Lat: 6.5244, Lng: 3.3792"
  const desc = ride?.[descKey];
  if (typeof desc === 'string') {
    const latMatch = desc.match(/Lat:\s*([-\d.]+)/i);
    const lngMatch = desc.match(/Lng:\s*([-\d.]+)/i);
    if (latMatch && lngMatch) {
      const pLat = parseFloat(latMatch[1]);
      const pLng = parseFloat(lngMatch[1]);
      if (Number.isFinite(pLat) && Number.isFinite(pLng)) {
        return [pLng, pLat];
      }
    }
  }

  return null;
}

function formatRemittanceCountdown(ms: number) {
  const safe = Math.max(Number(ms || 0), 0);
  const hours = Math.floor(safe / 3600000);
  const minutes = Math.floor((safe % 3600000) / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);

  if (hours <= 0 && minutes <= 0 && seconds <= 0) return 'due now';
  if (hours <= 0) return `${minutes}m ${seconds}s`;
  return `${hours}h ${minutes}m ${seconds}s`;
}

function getRemittanceGrandTotal(payload: any, fallback = 0) {
  if (typeof payload?.remittanceSummary?.grandTotal !== 'undefined') {
    return Number(payload.remittanceSummary.grandTotal || 0);
  }
  if (typeof payload?.totalDueNow !== 'undefined') {
    return Number(payload.totalDueNow || 0);
  }

  const computed =
    Number(payload?.totalOutstanding ?? payload?.totalOverdue ?? payload?.remittanceSummary?.overdueTotal ?? 0) +
    Number(payload?.todayRemittance?.totalDue ?? payload?.totalTodayDue ?? payload?.remittanceSummary?.todayTotal ?? 0);

  if (computed > 0) return computed;

  return Number(
    fallback ??
    0
  );
}

function getRemittanceOverdueTotal(payload: any, fallback = 0) {
  return Number(
    payload?.remittanceSummary?.overdueTotal ??
    payload?.totalOverdue ??
    payload?.totalOutstanding ??
    fallback ??
    0
  );
}

export default function DriverHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, isAuthenticated, logout } = useAuth();
  const { currentLocation, hasLocationPermission, requestLocationPermission } = useLocation();
  const { theme, mode, toggleTheme } = useTheme();
  const { unreadCount, resetUnreadCount, incrementUnreadCount, setUnreadCount } = useNotificationBadge();

  // Auto-check for updates on app startup
  useAutoUpdateCheck(true);
  // Enable seasonal app icon switching (Android only)
  useSeasonalIcon();
  // Get current season for particles and overlay
  const { season } = useSeason();

  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState(false);
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [driverData, setDriverData] = useState<DriverData | null>(null);
  const [todayEarnings, setTodayEarnings] = useState(0);
  const [activeRidesCount, setActiveRidesCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [availableRides, setAvailableRides] = useState<any[]>([]);
  const [activeRides, setActiveRides] = useState<any[]>([]);
  const [recentRides, setRecentRides] = useState<any[]>([]);
  const [hasCached, setHasCached] = useState(false);
  const [settlementBlocked, setSettlementBlocked] = useState(false);
  const [settlementOutstanding, setSettlementOutstanding] = useState(0);
  const [todayRemittanceDue, setTodayRemittanceDue] = useState(0);
  const [remittanceDueAt, setRemittanceDueAt] = useState<string | null>(null);
  const [countdownNow, setCountdownNow] = useState(Date.now());
  const [remittanceModalVisible, setRemittanceModalVisible] = useState(false);
  const [remittanceModalAmount, setRemittanceModalAmount] = useState(0);
  const [activeRideModalVisible, setActiveRideModalVisible] = useState(false);
  const [handovers, setHandovers] = useState<HandoverRequest[]>([]);
  const [handoverModalVisible, setHandoverModalVisible] = useState(false);
  const [handoverAccepting, setHandoverAccepting] = useState<string | null>(null);
  const [handoverDismissedIds, setHandoverDismissedIds] = useState<string[]>([]);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [driverStats, setDriverStats] = useState({ completedTrips: 0, averageRating: 0 });
  const [locationPermissionVisible, setLocationPermissionVisible] = useState(false);
  const [checkingLocationPermission, setCheckingLocationPermission] = useState(false);
  const [loadingAvailableRides, setLoadingAvailableRides] = useState(false);
  const [loadingRecentRides, setLoadingRecentRides] = useState(false);
  const [loadingSettlement, setLoadingSettlement] = useState(false);
  const [loadingEarnings, setLoadingEarnings] = useState(false);
  const { startTour } = useGuidedTour();
  const hasCheckedDriverTourRef = useRef(false);

  const startDriverHomeTour = useCallback(() => {
    startTour(DRIVER_HOME_TOUR_STEPS, () => {
      AsyncStorage.setItem(getTourStorageKey('driver'), 'true').catch(() => { });
    });
  }, [startTour]);

  // Refs to prevent state updates on unmounted component
  const isMountedRef = useRef(true);
  const isLoadingRef = useRef(false);
  const lastLoadedAtRef = useRef<number>(0);

  // Animations
  const onlineAnim = useRef(new Animated.Value(0)).current;

  // Set up navigation ref and notification callbacks
  useEffect(() => {
    setNavigationRef(router);
    setNotificationCallbacks(incrementUnreadCount);
  }, [router, incrementUnreadCount]);

  useEffect(() => {
    const maybeShowTour = async () => {
      if (hasCheckedDriverTourRef.current) return;
      hasCheckedDriverTourRef.current = true;
      const seen = await AsyncStorage.getItem(getTourStorageKey('driver'));
      if (!seen) {
        startDriverHomeTour();
      }
    };
    if (!loading) maybeShowTour().catch(() => { });
  }, [loading, startDriverHomeTour]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      if (!isAuthenticated) {
        console.log('[DRIVER-HOME] Not authenticated, redirecting to login');
        return router.replace('/auth/welcome');
      }
      // Ensure auth is fully initialized before loading dashboard
      if (!user?.id) {
        console.warn('[DRIVER-HOME] User ID not available, skipping dashboard load');
        if (isMountedRef.current) {
          setLoading(false);
        }
        return;
      }
      // Throttle focus reload - do not refetch if already fetched recently (within 60s)
      const now = Date.now();
      if (now - lastLoadedAtRef.current < 60000 && lastLoadedAtRef.current > 0) {
        return;
      }
      console.log('[DRIVER-HOME] Loading dashboard for user:', user.id);
      if (!isLoadingRef.current) {
        loadDashboard();
      }
    }, [isAuthenticated, user?.id])
  );

  useFocusEffect(
    React.useCallback(() => {
      if (Platform.OS !== 'android' || !isAuthenticated) return;

      const backSubscription = BackHandler.addEventListener('hardwareBackPress', () => {
        BackHandler.exitApp();
        return true;
      });

      return () => backSubscription.remove();
    }, [isAuthenticated])
  );

  useEffect(() => {
    Animated.timing(onlineAnim, {
      toValue: isOnline ? 1 : 0,
      duration: 300,
      useNativeDriver: false,
    }).start();
  }, [isOnline]);

  useEffect(() => {
    const timer = setInterval(() => setCountdownNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Ride handovers: another driver asked for this ride to be taken over. The
  // first driver to accept gets it, so this polls while the driver is online.
  useEffect(() => {
    if (!isOnline || !isAuthenticated) {
      setHandovers([]);
      setHandoverModalVisible(false);
      return;
    }

    let active = true;
    const load = async () => {
      const requests = await fetchOpenHandovers();
      if (!active) return;
      const visible = requests.filter((request) => !handoverDismissedIds.includes(request.id));
      setHandovers(visible);
      setHandoverModalVisible(visible.length > 0);
    };

    load();
    const timer = setInterval(load, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isOnline, isAuthenticated, handoverDismissedIds]);

  const handleAcceptHandover = useCallback(
    async (request: HandoverRequest) => {
      setHandoverAccepting(request.id);
      try {
        const result = await acceptHandover(request.id);
        if (!result.success) {
          Alert.alert('Ride not available', result.message);
          setHandoverDismissedIds((prev) => [...prev, request.id]);
          return;
        }
        setHandoverModalVisible(false);
        setHandovers([]);
        router.push(`/driver/active-ride?rideId=${result.rideId || request.rideId}` as any);
      } finally {
        setHandoverAccepting(null);
      }
    },
    [router]
  );

  const dismissHandover = useCallback((requestId: string) => {
    setHandoverDismissedIds((prev) => (prev.includes(requestId) ? prev : [...prev, requestId]));
  }, []);

  useEffect(() => {
    const ensureLocationEnabled = async () => {
      if (!isAuthenticated) return;
      try {
        setCheckingLocationPermission(true);
        const granted = await hasLocationPermission();
        if (!granted) {
          setLocationPermissionVisible(true);
          const requested = await requestLocationPermission();
          if (!requested) return;
        }
        if (!currentLocation) {
          await requestLocationPermission();
        }
      } catch (error) {
        console.warn('[DRIVER-HOME] Location permission check failed:', error);
        setLocationPermissionVisible(true);
      } finally {
        setCheckingLocationPermission(false);
      }
    };

    ensureLocationEnabled().catch(() => undefined);
  }, [isAuthenticated]);

  const loadDashboard = async () => {
    if (!isMountedRef.current || isLoadingRef.current) return;

    try {
      isLoadingRef.current = true;
      lastLoadedAtRef.current = Date.now();
      const cached = await cacheService.get<any>('driver_home_dashboard');

      if (!isMountedRef.current) return;

      if (cached) {
        console.log('[DRIVER-HOME] Using cached dashboard data');
        setDriverData(cached.driverData || null);
        setTodayEarnings(cached.todayEarnings || 0);
        setIsOnline(!!cached.isOnline);
        setActiveRidesCount(cached.activeRidesCount || 0);
        setActiveRides(cached.activeRides || []);
        setAvailableRides(cached.availableRides || []);
        setRecentRides(cached.recentRides || []);
        setSettlementBlocked(!!cached.settlementBlocked);
        setSettlementOutstanding(cached.settlementOutstanding || 0);
        setTodayRemittanceDue(cached.todayRemittanceDue || 0);
        setRemittanceDueAt(cached.remittanceDueAt || null);
        setDriverStats(cached.driverStats || { completedTrips: 0, averageRating: 0 });
        setHasCached(true);
        setLoading(false);
      }

      if (isMountedRef.current) {
        await fetchDashboardData(!cached);
      }
    } catch (error) {
      console.error('[DRIVER-HOME] loadDashboard error:', error);
      if (isMountedRef.current) {
        setLoading(false);
      }
    } finally {
      isLoadingRef.current = false;
    }
  };

  const fetchDashboardData = async (showLoader: boolean = true) => {
    if (!isMountedRef.current) return;

    try {
      if (showLoader) setLoading(true);

      console.log('[DRIVER-HOME] Fetching critical dashboard data (details, status, active rides)...');

      // Phase 1: Critical data - load these first and show the screen using Supabase for speed
      const driverId = user?.id;
      if (!driverId) {
        console.warn('[DRIVER-HOME] No user ID, skipping dashboard load');
        setLoading(false);
        return;
      }
      
      // Store driverId for use in other functions
      setDriverId(driverId);

      const [details, status, notifications] = await Promise.all([
        supabaseService.getDriverDetails(driverId).catch((err) => {
          console.warn('[DRIVER-HOME] getDriverDetails failed:', err?.message || err);
          return { driver: {} };
        }),
        supabaseService.getDriverStatus(driverId).catch((err) => {
          console.warn('[DRIVER-HOME] getDriverStatus failed:', err?.message || err);
          return { availability_status: 'offline' };
        }),
        apiService.get('/driver/notifications').catch((err) => {
          console.warn('[DRIVER-HOME] getNotifications failed:', err?.message || err);
          return [];
        }),
      ]);

      if (!isMountedRef.current) return;

      // Update unread count from notifications
      const notificationData = (notifications as any)?.notifications || notifications || [];
      const unreadCount = Array.isArray(notificationData) ? notificationData.filter((n: any) => !n.read).length : 0;
      setUnreadCount(unreadCount);

      if (!isMountedRef.current) return;

      const nextDriverData: DriverData = details.driver || details;
      const nextIsOnline = status?.availability_status === 'online';
      const actualDriverId = nextDriverData?.id || '';

      // Load active rides after getting driver ID
      const rides = await supabaseService.getDriverActiveRides(actualDriverId).catch((err) => {
        console.warn('[DRIVER-HOME] getActiveRides failed:', err?.message || err);
        return [];
      });

      if (!isMountedRef.current) return;

      const nextActiveRides = rides || [];
      const nextActiveRidesCount = nextActiveRides.length;

      console.log('[DRIVER-HOME] Critical data loaded:', {
        hasDriverData: !!nextDriverData,
        isOnline: nextIsOnline,
        activeRides: nextActiveRidesCount,
      });

      setDriverData(nextDriverData);
      setIsOnline(nextIsOnline);
      setActiveRidesCount(nextActiveRidesCount);
      setActiveRides(nextActiveRides);

      // Show the screen now with critical data
      if (showLoader && isMountedRef.current) {
        setLoading(false);
      }

      // Save Phase 1 data to cache immediately (background phases will update state, re-reading from state on next open)
      // Save Phase 1 data to cache immediately (preserve current settlement & stats state)
      cacheService.get<any>('driver_home_dashboard').then((prevCached) => {
        cacheService.set('driver_home_dashboard', {
          driverData: nextDriverData,
          isOnline: nextIsOnline,
          activeRides: nextActiveRides,
          activeRidesCount: nextActiveRidesCount,
          availableRides: prevCached?.availableRides || [],
          recentRides: prevCached?.recentRides || [],
          settlementBlocked: prevCached?.settlementBlocked ?? false,
          settlementOutstanding: prevCached?.settlementOutstanding ?? 0,
          todayRemittanceDue: prevCached?.todayRemittanceDue ?? 0,
          remittanceDueAt: prevCached?.remittanceDueAt ?? null,
          driverStats: prevCached?.driverStats || { completedTrips: 0, averageRating: 0 },
          todayEarnings: prevCached?.todayEarnings ?? 0,
        }, 5 * 60).catch(() => undefined);
      }).catch(() => undefined);
      // Phase 2: Load remaining data in background
      console.log('[DRIVER-HOME] Loading background data (available rides, history, settlement, earnings)...');

      // Load available rides using Supabase (location optional - no PostGIS filter)
      setLoadingAvailableRides(true);
      supabaseService.getAvailableRides(currentLocation?.latitude ?? 0, currentLocation?.longitude ?? 0, 10)
        .then((available) => {
          if (isMountedRef.current) {
            const nextAvailableRides = available?.slice(0, 3) || [];
            setAvailableRides(nextAvailableRides);
            console.log('[DRIVER-HOME] Available rides loaded');
          }
        })
        .catch((err) => {
          console.warn('[DRIVER-HOME] getAvailableRides failed:', err?.message || err);
        })
        .finally(() => {
          if (isMountedRef.current) setLoadingAvailableRides(false);
        });

      // Load recent ride history using Supabase
      setLoadingRecentRides(true);
      if (actualDriverId) {
        supabaseService.getDriverRideHistory(actualDriverId, 1, 5)
          .then((history) => {
            if (isMountedRef.current) {
              const nextRecentRides = history?.slice(0, 5) || [];
              setRecentRides(nextRecentRides);
              console.log('[DRIVER-HOME] Recent rides loaded');
            }
          })
          .catch((err) => {
            console.warn('[DRIVER-HOME] getRideHistory failed:', err?.message || err);
          })
          .finally(() => {
            if (isMountedRef.current) setLoadingRecentRides(false);
          });
      } else {
        setLoadingRecentRides(false);
      }

      // Load settlement data - direct Supabase (bypasses slow server API route)
      setLoadingSettlement(true);
      // Load settlement data - direct Supabase (bypasses slow server API route)
      setLoadingSettlement(true);
      if (actualDriverId) {
        supabaseService.getDriverSettlementSummary(actualDriverId)
          .then((summary) => {
            if (isMountedRef.current) {
              const nextTodayEarnings = Number(summary.todaySettlement?.total_driver_earnings || 0);
              const nextTodayRemittanceDue = Number(summary.todayTotal || 0);
              const nextOverdueTotal = Number(summary.overdueTotal || 0);
              const nextGrandTotal = Number(summary.grandTotal || (nextOverdueTotal + nextTodayRemittanceDue));
              const nextRemittanceDueAt = summary.todayRemittance?.dueAt || null;
              const isBlocked = !!summary.blocked || nextOverdueTotal > 0;

              if (nextTodayEarnings > 0) setTodayEarnings(nextTodayEarnings);
              setSettlementBlocked(isBlocked);
              if (isBlocked) {
                setIsOnline(false);
                apiService.setDriverStatus('offline').catch(() => undefined);
              }
              // Overdue lock must only show the overdue amount, matching the Wallet screen!
              setSettlementOutstanding(isBlocked ? nextOverdueTotal : nextGrandTotal);
              setTodayRemittanceDue(nextTodayRemittanceDue);
              setRemittanceDueAt(nextRemittanceDueAt);
              console.log("[DRIVER-HOME] Settlement data loaded:", { overdueTotal: nextOverdueTotal, nextTodayRemittanceDue, nextGrandTotal, isBlocked });

              // Persist accurate settlement values to dashboard cache
              cacheService.get<any>("driver_home_dashboard").then((cachedDash) => {
                if (cachedDash) {
                  cacheService.set("driver_home_dashboard", {
                    ...cachedDash,
                    settlementBlocked: isBlocked,
                    settlementOutstanding: isBlocked ? nextOverdueTotal : nextGrandTotal,
                    todayRemittanceDue: nextTodayRemittanceDue,
                    remittanceDueAt: nextRemittanceDueAt,
                    ...(nextTodayEarnings > 0 ? { todayEarnings: nextTodayEarnings } : {}),
                  }, 5 * 60).catch(() => undefined);
                }
              }).catch(() => undefined);

              // Auto-enable online status if settlement is no longer blocked and driver was previously offline due to settlement
              if (!isBlocked && !isOnline) {
                console.log('[DRIVER-HOME] Settlement cleared, auto-enabling online status');
                apiService.setDriverStatus('online')
                  .then((result) => {
                    const nextStatus = String(result?.status || '').toLowerCase();
                    setIsOnline(nextStatus === 'online');
                    console.log('[DRIVER-HOME] Auto-enabled online status:', nextStatus);
                  })
                  .catch((autoOnlineError) => {
                    console.warn('[DRIVER-HOME] Failed to auto-enable online status:', autoOnlineError);
                    // Don't block the dashboard load if auto-enable fails
                  });
              }
            }
          })
          .catch((err) => {
            console.warn('[DRIVER-HOME] Settlement data failed:', err?.message || err);
          })
          .finally(() => {
            if (isMountedRef.current) setLoadingSettlement(false);
          });
      } else {
        setLoadingSettlement(false);
      }
      // Load earnings stats using Supabase
      setLoadingEarnings(true);
      if (actualDriverId) {
        supabaseService.getDriverEarningsStats(actualDriverId)
          .then((earningsStats) => {
            if (isMountedRef.current) {
              const nextStats = {
                completedTrips: Number(earningsStats?.stats?.totalRides || nextDriverData?.total_rides_completed || 0),
                averageRating: Number(earningsStats?.stats?.averageRating || nextDriverData?.average_rating || 0),
              };
              setDriverStats(nextStats);
              console.log('[DRIVER-HOME] Earnings stats loaded');
            }
          })
          .catch((err) => {
            console.warn('[DRIVER-HOME] getDriverEarningsStats failed:', err?.message || err);
          })
          .finally(() => {
            if (isMountedRef.current) setLoadingEarnings(false);
          });
      } else {
        setLoadingEarnings(false);
      }

    } catch (error) {
      console.error('[DRIVER-HOME] fetchDashboardData error:', error);
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await cacheService.remove('driver_home_dashboard');
    await fetchDashboardData(!hasCached);
    setRefreshing(false);
  };

  const handleOnlineToggle = async (value: boolean) => {
    try {
      console.log('[DRIVER-HOME] handleOnlineToggle called with value:', value, 'driverId:', driverId);
      
      // Don't allow toggle if already toggling
      if (togglingOnline) {
        console.log('[DRIVER-HOME] Already toggling, ignoring');
        return;
      }

      setTogglingOnline(true);
      
      // Check for settlement block first
      if (value && settlementBlocked) {
        console.log('[DRIVER-HOME] Settlement blocked, showing remittance modal');
        setIsOnline(false);
        setRemittanceModalAmount(settlementOutstanding);
        setRemittanceModalVisible(true);
        setTogglingOnline(false);
        return;
      }

      // Check for active rides when trying to go online using Supabase SDK directly
      if (value && driverId) {
        console.log('[DRIVER-HOME] Checking for active rides for driver:', driverId);
        try {
          // Query rides table directly for accepted or in_progress rides
          const { data: activeRides, error } = await supabaseService.getClient()
            .from('rides')
            .select('id, status')
            .eq('driver_id', driverId)
            .in('status', ['accepted', 'in_progress'])
            .limit(1);

          console.log('[DRIVER-HOME] Active rides query result:', { activeRides, error });

          if (error) {
            console.warn('[DRIVER-HOME] Failed to check active rides:', error);
          } else if (activeRides && activeRides.length > 0) {
            console.log('[DRIVER-HOME] Driver has active ride, blocking online status:', activeRides[0]);
            setIsOnline(false);
            setActiveRideModalVisible(true);
            setTogglingOnline(false);
            return;
          } else {
            console.log('[DRIVER-HOME] No active rides found, proceeding to go online');
          }
        } catch (error) {
          console.warn('[DRIVER-HOME] Failed to check active rides:', error);
          // Continue with status toggle even if check fails
        }
      } else if (value && !driverId) {
        console.warn('[DRIVER-HOME] Cannot check active rides - driverId is null');
      }

      if (value && settlementBlocked) {
        setIsOnline(false);
        setRemittanceModalAmount(settlementOutstanding);
        setRemittanceModalVisible(true);
        setTogglingOnline(false);
        return;
      }
      if (!value) setIsOnline(false);
      const result = await apiService.setDriverStatus(value ? 'online' : 'offline');
      const nextStatus = String(result?.status || '').toLowerCase();
      setIsOnline(nextStatus ? nextStatus === 'online' : value);
      await cacheService.remove('driver_home_dashboard');
      fetchDashboardData(false).catch(() => undefined);
    } catch (error) {
      if (value) {
        setIsOnline(false);
      } else {
        setIsOnline(true);
      }
      const err: any = error;
      if (err?.status === 403 || err?.code === 'settlement_overdue' || settlementBlocked) {
        const apiPayload = err?.details || err?.response?.data || err;
        const amount = getRemittanceGrandTotal(apiPayload, settlementOutstanding);
        setSettlementOutstanding(amount);
        setSettlementBlocked(true);
        setRemittanceModalAmount(amount);
        setRemittanceModalVisible(true);
        setTogglingOnline(false);
        return;
      }
      setRemittanceModalAmount(0);
      setRemittanceModalVisible(true);
    } finally {
      setTogglingOnline(false);
    }
  };

  const isLight = theme.mode === 'light';
  const statusColor = onlineAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [theme.colors.textSecondary, '#10B981']
  });

  const remittanceCountdownMs = remittanceDueAt
    ? Math.max(new Date(remittanceDueAt).getTime() - countdownNow, 0)
    : 0;

  const mapRides = useMemo(() => {
    const source = activeRides.length > 0 ? activeRides : recentRides;
    return source.slice(0, 5);
  }, [activeRides, recentRides]);

  const mapFocusCoordinates = useMemo<[number, number][]>(() => {
    const coordinates: [number, number][] = [];

    if (currentLocation) {
      coordinates.push([currentLocation.longitude, currentLocation.latitude]);
    }

    mapRides.forEach((ride) => {
      const pickupLng = parseFloat(String(
        ride.pickup_longitude ?? ride.pickup_location?.longitude ?? ride.pickup_location?.lng
      ));
      const pickupLat = parseFloat(String(
        ride.pickup_latitude ?? ride.pickup_location?.latitude ?? ride.pickup_location?.lat
      ));
      const dropoffLng = parseFloat(String(
        ride.dropoff_longitude ?? ride.dropoff_location?.longitude ?? ride.dropoff_location?.lng
      ));
      const dropoffLat = parseFloat(String(
        ride.dropoff_latitude ?? ride.dropoff_location?.latitude ?? ride.dropoff_location?.lat
      ));

      if (Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
        coordinates.push([pickupLng, pickupLat]);
      }
      if (Number.isFinite(dropoffLat) && Number.isFinite(dropoffLng)) {
        coordinates.push([dropoffLng, dropoffLat]);
      }
    });

    return coordinates;
  }, [currentLocation, mapRides]);

  const promoSlides = useMemo<HomePromoSlide[]>(() => ([
    {
      id: 'driver-promo-alerts',
      image: require('@assets/carousel_alerts.webp'),
      onPress: () => router.push('/driver/rides'),
      accessibilityLabel: 'View ride alerts',
    },
    {
      id: 'driver-promo-book',
      image: require('@assets/carousel_book.webp'),
      onPress: () => router.push('/driver/rides'),
      accessibilityLabel: 'Book a ride',
    },
    {
      id: 'driver-promo-share',
      image: require('@assets/carousel_share.webp'),
      onPress: () => router.push('/driver/rides'),
      accessibilityLabel: 'Share your ride',
    },
  ]), [router]);

  return (
    <View style={[styles.container, { backgroundColor: isLight ? COLORS.light.background : COLORS.dark.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />

      {/* Fixed Header */}
      <LinearGradient
        colors={isLight ? ['#FFFFFF', '#FFF8F0'] : ['#000000', '#1A1100']}
        style={[styles.fixedHeader, { paddingTop: insets.top + 10 }]}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: theme.colors.textSecondary }]}>Ready to earn?</Text>
            <Text style={[styles.name, { color: theme.colors.textPrimary }]}>
              {user?.firstName || (user as any)?.first_name || (driverData as any)?.first_name || 'Driver'}
            </Text>
          </View>
          <View style={styles.headerButtons}>
            <TourTarget id="driver-notifications">
              <TouchableOpacity
                onPress={() => {
                  resetUnreadCount();
                  router.push('/driver/notifications');
                }}
                style={[styles.iconBtn, { backgroundColor: theme.colors.inputBackground }]}
              >
                <MaterialCommunityIcons name="bell-outline" size={20} color={theme.colors.textPrimary} />
                {unreadCount > 0 && (
                  <>
                    <View style={[styles.badge, { backgroundColor: BRAND.primary }]}>
                      <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                    </View>
                    <View style={styles.newBanner}>
                      <Text style={styles.newBannerText}>NEW</Text>
                    </View>
                  </>
                )}
              </TouchableOpacity>
            </TourTarget>
            <TouchableOpacity onPress={toggleTheme} style={[styles.iconBtn, { backgroundColor: theme.colors.inputBackground }]}>
              <MaterialCommunityIcons name={isLight ? "weather-sunny" : "weather-night"} size={20} color={theme.colors.textPrimary} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.push('/driver/profile')} style={styles.profileBtn}>
              <Image source={{ uri: (user as any)?.avatar || (driverData as any)?.profile_picture_url || 'https://via.placeholder.com/40' }} style={styles.profileImage} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Status Toggle Card */}
        <TourTarget id="driver-online-toggle">
          <View style={[styles.statusCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.statusInfo}>
              <Text style={[styles.statusLabel, { color: theme.colors.textSecondary }]}>Current Status</Text>
              {togglingOnline ? (
                <Text style={[styles.statusValue, { color: BRAND.primary }]}>Updating...</Text>
              ) : (
                <Animated.Text style={[styles.statusValue, { color: statusColor }]}>
                  {isOnline ? 'Online - Receiving Requests' : 'Offline'}
                </Animated.Text>
              )}
              {loadingSettlement ? (
                <ActivityIndicator size="small" color={BRAND.primary} />
              ) : settlementBlocked || settlementOutstanding > 0 ? (
                <Text style={[styles.statusNote, { color: settlementBlocked ? "#EF4444" : BRAND.primary }]}>
                  {settlementBlocked ? "Overdue remittance lock: " : "Remittance outstanding: "}
                  {formatCurrency(settlementOutstanding || todayRemittanceDue || 0)}
                  {todayRemittanceDue > 0 && !settlementBlocked ? ` (Today: ${formatCurrency(todayRemittanceDue)} due in ${formatRemittanceCountdown(remittanceCountdownMs)})` : ""}
                </Text>
              ) : todayRemittanceDue > 0 ? (
                <Text style={[styles.statusNote, { color: BRAND.primary }]}>
                  Remittance due in {formatRemittanceCountdown(remittanceCountdownMs)} - {formatCurrency(todayRemittanceDue)}
                </Text>
              ) : (
                <Text style={[styles.statusNote, { color: theme.colors.textSecondary }]}>
                  No remittance due right now
                </Text>
              )}
            </View>
            <View style={styles.switchContainer}>
              {togglingOnline ? (
                <ActivityIndicator size="small" color={BRAND.primary} />
              ) : (
                <Switch
                  value={isOnline}
                  onValueChange={handleOnlineToggle}
                  trackColor={{ false: theme.colors.border, true: '#10B981' }}
                  thumbColor="#FFF"
                  disabled={togglingOnline}
                />
              )}
            </View>
          </View>
        </TourTarget>
      </LinearGradient>

      {loading && !driverData ? (
        <HomeSkeleton />
      ) : (
        <ScrollView
          style={styles.scrollView}
          scrollEnabled={scrollEnabled}
          contentContainerStyle={{ paddingBottom: 100 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BRAND.primary} />}
          showsVerticalScrollIndicator={false}
        >

          {/* Stats Grid */}
          <View style={styles.statsContainer}>
            <TourTarget id="driver-earnings" style={{ flex: 1 }}>
              <StatCard
                label="Today's Earnings"
                value={formatCurrency(todayEarnings || 0)}
                icon="wallet-outline"
                color={BRAND.primary}
                theme={theme}
                isLight={isLight}
                onPress={() => router.push('/driver/earnings')}
              />
            </TourTarget>
            <StatCard
              label="Completed Trips"
              value={loadingEarnings ? '...' : driverStats.completedTrips.toString()}
              icon="check-circle-outline"
              color="#10B981"
              theme={theme}
              isLight={isLight}
              onPress={() => router.push('/driver/rides')}
            />
          </View>

          <View style={[styles.statsContainer, { marginTop: 12 }]}>
            <StatCard
              label="Active Rides"
              value={activeRidesCount.toString()}
              icon="rickshaw"
              color="#3B82F6"
              theme={theme}
              isLight={isLight}
              onPress={() => router.push('/driver/rides')}
            />
            <StatCard
              label="Rating"
              value={loadingEarnings ? '...' : (driverStats.averageRating || 0).toFixed(1)}
              icon="star"
              color="#F59E0B"
              theme={theme}
              isLight={isLight}
              onPress={() => router.push('/driver/profile')}
            />
          </View>


          {/* <View style={[styles.mapSection, { borderColor: theme.colors.border }]}> */}
            {/* <MapboxMap
              style={StyleSheet.absoluteFill}
              latitude={currentLocation?.latitude || 6.5244}
              longitude={currentLocation?.longitude || 3.3792}
              zoom={13}
              mapStyle={isLight ? 'light' : 'dark'}
              showUserLocation
              showCompass
              showScaleBar
              autoCenter={false}
              fitCoordinates={mapFocusCoordinates}
              onTouchStart={() => setScrollEnabled(false)}
              onTouchEnd={() => setScrollEnabled(true)}
            >
              {mapRides.flatMap((ride) => {
                const markers = [];
                const pickupLng = parseFloat(String(
                  ride.pickup_longitude ?? ride.pickup_location?.longitude ?? ride.pickup_location?.lng
                ));
                const pickupLat = parseFloat(String(
                  ride.pickup_latitude ?? ride.pickup_location?.latitude ?? ride.pickup_location?.lat
                ));
                const dropoffLng = parseFloat(String(
                  ride.dropoff_longitude ?? ride.dropoff_location?.longitude ?? ride.dropoff_location?.lng
                ));
                const dropoffLat = parseFloat(String(
                  ride.dropoff_latitude ?? ride.dropoff_location?.latitude ?? ride.dropoff_location?.lat
                ));

                if (Number.isFinite(pickupLat) && Number.isFinite(pickupLng)) {
                  markers.push(
                    <MapboxMarker
                      key={`pickup-${ride.id}`}
                      id={`pickup-${ride.id}`}
                      coordinate={[pickupLng, pickupLat]}
                      title={activeRides.length > 0 ? 'Active Pickup' : 'Pickup'}
                      description={ride.pickup_zone || 'Pickup Location'}
                      color="#2563EB"
                    />
                  );
                }
                if (Number.isFinite(dropoffLat) && Number.isFinite(dropoffLng)) {
                  markers.push(
                    <MapboxMarker
                      key={`dropoff-${ride.id}`}
                      id={`dropoff-${ride.id}`}
                      coordinate={[dropoffLng, dropoffLat]}
                      title={activeRides.length > 0 ? 'Active Dropoff' : 'Dropoff'}
                      description={ride.destination_zone || 'Dropoff Location'}
                      color="#10B981"
                    />
                  );
                }
                return markers;
              })}
            </MapboxMap> */}
            {/* CTA Carousel moved below mapSection */}
            {/* {(mapRides.length > 0 || loadingRecentRides) && (
              <View style={[styles.mapInfo, { backgroundColor: theme.colors.surface }]}>
                {loadingRecentRides ? (
                  <ActivityIndicator size="small" color={BRAND.primary} />
                ) : (
                  <Text numberOfLines={1} style={[styles.mapInfoText, { color: theme.colors.textPrimary }]}>
                    {activeRides.length > 0
                      ? `Showing ${activeRides.length} active ride${activeRides.length > 1 ? 's' : ''}`
                      : `Showing ${mapRides.length} recent ride${mapRides.length > 1 ? 's' : ''}`}
                  </Text>
                )}
              </View>
            )} */}
            {/* <View style={[styles.mapOverlay, { backgroundColor: theme.colors.surface }]}>
              <View style={styles.dot} />
              <Text style={[styles.locationText, { color: theme.colors.textPrimary }]}>
                {currentLocation ? 'You are here' : 'Locating...'}
              </Text>
            </View> */}
          {/* </View> */}
          {isOnline && availableRides.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.ridesScroll}>
              {availableRides.map((ride) => (
                <TouchableOpacity
                  key={ride.id}
                  style={[styles.rideCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
                  onPress={() => router.push('/driver/rides')}
                >
                  <View style={styles.rideHeader}>
                    <View style={styles.rideBadge}><Text style={styles.rideBadgeText}>NEW</Text></View>
                    <Text style={[styles.rideFare, { color: BRAND.primary }]}>₦{ride.driver_earnings?.toLocaleString()}</Text>
                  </View>
                  <Text numberOfLines={1} style={[styles.rideLoc, { color: theme.colors.textPrimary }]}>{ride.pickup_zone}</Text>
                  <Text style={[styles.rideArrow, { color: theme.colors.textSecondary }]}>↓</Text>
                  <Text numberOfLines={1} style={[styles.rideLoc, { color: theme.colors.textPrimary }]}>{ride.destination_zone}</Text>
                  <View style={styles.rideMeta}>
                    <Text style={[styles.metaText, { color: theme.colors.textSecondary }]}>{ride.distance_km?.toFixed(1)} km</Text>
                  </View>
                </TouchableOpacity>
              ))}
              {loadingAvailableRides && (
                <View style={[styles.rideCard, { justifyContent: 'center', alignItems: 'center' }]}>
                  <ActivityIndicator size="small" color={BRAND.primary} />
                </View>
              )}
            </ScrollView>
          ) : loadingAvailableRides ? (
            <View style={[styles.emptyState, { borderColor: theme.colors.border, borderStyle: 'dashed' }]}>
              <ActivityIndicator size="small" color={BRAND.primary} />
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>Loading rides...</Text>
            </View>
          ) : (
            <View style={[styles.emptyState, { borderColor: theme.colors.border, borderStyle: 'dashed' }]}>
              <MaterialCommunityIcons name={isOnline ? "rickshaw" : "power-sleep"} size={32} color={theme.colors.textTertiary} />
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                {isOnline ? 'Searching for nearby rides...' : 'Go online to see requests'}
              </Text>
            </View>
          )}

          {/* CTA Carousel (driver-only cards) - placed under map and above recent/available rides */}
          <View style={[styles.paddingH, { marginTop: 16 }]}>
            <CtaCarousel
              items={[
                {
                  id: 'earn-more',
                  title: 'View Earnings',
                  subtitle: 'See how much you earned today and withdraw.',
                  label: 'Earnings',
                  onPress: () => router.push('/driver/earnings'),
                } as CtaCard,
                {
                  id: 'settlement',
                  title: 'Settlement Status',
                  subtitle: 'Check outstanding settlements and remittance details.',
                  label: 'Settlements',
                  onPress: () => router.push('/driver/wallet'),
                } as CtaCard,
                {
                  id: 'refer',
                  title: 'Refer a friend',
                  subtitle: 'Share your referral code and earn rewards.',
                  label: 'Share',
                  share: true,
                  onPress: () => router.push('/driver/referrals'),
                } as CtaCard,
              ]}
            />
          </View>
          <HomePromoCarousel slides={promoSlides} />


        </ScrollView>
      )}

      <Modal
        transparent
        visible={locationPermissionVisible}
        animationType="fade"
        onRequestClose={() => setLocationPermissionVisible(false)}
      >
        <View style={styles.permissionOverlay}>
          <View style={[styles.permissionCard, { backgroundColor: theme.colors.card, borderColor: theme.colors.border }]}>
            <MaterialCommunityIcons name="crosshairs-gps" size={32} color={BRAND.primary} />
            <Text style={[styles.permissionTitle, { color: theme.colors.textPrimary }]}>Turn on location</Text>
            <Text style={[styles.permissionText, { color: theme.colors.textSecondary }]}>
              Driver mode needs location access to receive rides, keep your status accurate, and update tracking while the app is open.
            </Text>
            <View style={styles.permissionActions}>
              <TouchableOpacity
                onPress={async () => {
                  const granted = await requestLocationPermission().catch(() => false);
                  if (granted) setLocationPermissionVisible(false);
                }}
                disabled={checkingLocationPermission}
                style={[styles.permissionButton, { backgroundColor: BRAND.primary, opacity: checkingLocationPermission ? 0.7 : 1 }]}
              >
                <Text style={styles.permissionButtonText}>Enable</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => Linking.openSettings().catch(() => { })}
                style={[styles.permissionButton, { backgroundColor: theme.colors.inputBackground, borderColor: theme.colors.border, borderWidth: 1 }]}
              >
                <Text style={[styles.permissionButtonText, { color: theme.colors.textPrimary }]}>Open Settings</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <SupportFloatingWidget route="/driver/help-and-support" tourId="driver-support" />

      {/* Ride handovers broadcast by other drivers */}
      <Modal
        visible={handoverModalVisible && handovers.length > 0}
        transparent
        animationType="slide"
        onRequestClose={() => setHandoverModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              <MaterialCommunityIcons name="swap-horizontal" size={22} color={BRAND.primary} />
              <Text
                style={{
                  fontSize: 17,
                  fontWeight: '700',
                  color: theme.colors.text,
                  marginLeft: 8,
                }}
              >
                Ride available
              </Text>
            </View>
            <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginBottom: 16 }}>
              Another driver has handed this ride over. The first driver to accept takes it.
            </Text>

            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {handovers.map((request) => (
                <View
                  key={request.id}
                  style={{
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: 12,
                    padding: 14,
                    marginBottom: 12,
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: '600', color: theme.colors.text }}>
                    {request.ride.pickupZone || 'Pickup'} → {request.ride.destinationZone || 'Destination'}
                  </Text>
                  {request.ride.pickupAddress ? (
                    <Text
                      style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 4 }}
                      numberOfLines={1}
                    >
                      From: {request.ride.pickupAddress}
                    </Text>
                  ) : null}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginTop: 10,
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: '700', color: BRAND.primary }}>
                      {formatCurrency(request.ride.fareAmount || 0)}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                      Expires in {formatHandoverCountdown(request.secondsRemaining)}
                    </Text>
                  </View>
                  {request.reason ? (
                    <Text
                      style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 8 }}
                      numberOfLines={2}
                    >
                      {request.reason}
                    </Text>
                  ) : null}

                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    <TouchableOpacity
                      onPress={() => dismissHandover(request.id)}
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.text }}>
                        Not now
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleAcceptHandover(request)}
                      disabled={handoverAccepting !== null}
                      style={{
                        flex: 1,
                        paddingVertical: 11,
                        borderRadius: 10,
                        backgroundColor: BRAND.primary,
                        alignItems: 'center',
                        opacity: handoverAccepting !== null ? 0.6 : 1,
                      }}
                    >
                      {handoverAccepting === request.id ? (
                        <ActivityIndicator size="small" color="#fff" />
                      ) : (
                        <Text style={{ fontSize: 14, fontWeight: '700', color: '#fff' }}>
                          Take Ride
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </ScrollView>

            <TouchableOpacity
              onPress={() => setHandoverModalVisible(false)}
              style={{ paddingVertical: 12, alignItems: 'center' }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: theme.colors.textSecondary }}>
                Close
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={remittanceModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setRemittanceModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.modalIconWrap}>
              <MaterialCommunityIcons name="alert-circle-outline" size={28} color="#EF4444" />
            </View>
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              Remittance Overdue
            </Text>
            <Text style={[styles.modalText, { color: theme.colors.textSecondary }]}>
              You can only go online after paying overdue platform fees. Today&apos;s remittance stays open until midnight; this lock only applies to overdue balances.
            </Text>
            {remittanceModalAmount > 0 && (
              <View style={[styles.modalAmountBox, { backgroundColor: theme.colors.inputBackground }]}>
                <Text style={[styles.modalAmountLabel, { color: theme.colors.textSecondary }]}>Total amount to remit</Text>
                <Text style={styles.modalAmount}>{formatCurrency(remittanceModalAmount)}</Text>
              </View>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setRemittanceModalVisible(false)}
                style={[styles.modalBtn, { borderColor: theme.colors.border, borderWidth: 1 }]}
              >
                <Text style={[styles.modalBtnSecondaryText, { color: theme.colors.textPrimary }]}>Not Now</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setRemittanceModalVisible(false);
                  router.push('/driver/wallet');
                }}
                style={[styles.modalBtn, { backgroundColor: BRAND.primary }]}
              >
                <Text style={styles.modalBtnPrimaryText}>Pay Now</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeRideModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveRideModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={styles.modalIconWrap}>
              <MaterialCommunityIcons name="car-side" size={28} color="#F59E0B" />
            </View>
            <Text style={[styles.modalTitle, { color: theme.colors.textPrimary }]}>
              Active Ride in Progress
            </Text>
            <Text style={[styles.modalText, { color: theme.colors.textSecondary }]}>
              You cannot go online while you have an active ride. Please complete your current ride before accepting new rides.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setActiveRideModalVisible(false)}
                style={[styles.modalBtn, { backgroundColor: BRAND.primary }]}
              >
                <Text style={styles.modalBtnPrimaryText}>OK, Got It</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <SeasonParticles season={season} />
      <SeasonalOverlay season={season} />
    </View>
  );
}

const StatCard = ({ label, value, icon, color, theme, onPress }: any) => (
  <TouchableOpacity activeOpacity={0.75} onPress={onPress} style={[styles.statCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
    <View style={[styles.statIcon, { backgroundColor: color + '15' }]}>
      <MaterialCommunityIcons name={icon} size={20} color={color} />
    </View>
    <View style={{ flex: 1 }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.statValue, { color: theme.colors.textPrimary }]}>{value}</Text>
      <Text numberOfLines={1} style={[styles.statLabel, { color: theme.colors.textSecondary }]}>{label}</Text>
    </View>
  </TouchableOpacity>
);

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  fixedHeader: { paddingHorizontal: 18, paddingBottom: 12, borderBottomLeftRadius: 20, borderBottomRightRadius: 20, elevation: 4, shadowColor: '#000', shadowOpacity: 0.1, shadowOffset: { width: 0, height: 2 }, zIndex: 10 },
  headerGradient: { paddingHorizontal: 18, paddingBottom: 12, borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  greeting: { fontSize: 13, fontWeight: '500' },
  name: { fontSize: 19, fontWeight: '700' },
  headerButtons: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  iconBtn: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', position: 'relative' },
  badge: { position: 'absolute', top: -6, right: -4, width: 24, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  badgeText: { fontSize: 10, fontWeight: '700', color: '#fff' },
  newBanner: { position: 'absolute', top: -4, left: -4, backgroundColor: BRAND.primary, paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 },
  newBannerText: { fontSize: 8, fontWeight: '700', color: '#000' },
  profileBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 2, borderColor: BRAND.primary, padding: 1 },
  profileImage: { width: '100%', height: '100%', borderRadius: 20 },
  statusCard: { padding: 10, borderRadius: 16, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.05, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
  statusLabel: { fontSize: 12, marginBottom: 2 },
  statusValue: { fontSize: 14, fontWeight: '700' },
  statusNote: { fontSize: 12, marginTop: 4, fontWeight: '600' },
  statusInfo: { flex: 1 },
  switchContainer: { justifyContent: 'center', alignItems: 'center', width: 50 },
  statsContainer: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, marginTop: 20 },
  statCard: { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 16, borderWidth: 1, gap: 8 },
  statIcon: { width: 36, height: 36, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  statValue: { fontSize: 15, fontWeight: '700' },
  statLabel: { fontSize: 10 },
  // mapSection: { margin: 20, height: 280, borderRadius: 20, overflow: 'hidden', borderWidth: 1, position: 'relative' },
  // mapInfo: {
  //   position: 'absolute',
  //   top: 12,
  //   left: 12,
  //   right: 12,
  //   borderRadius: 10,
  //   paddingHorizontal: 10,
  //   paddingVertical: 8,
  // },
  // mapInfoText: {
  //   fontSize: 12,
  //   fontWeight: '600',
  // },
  // mapOverlay: { position: 'absolute', bottom: 12, left: 12, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, gap: 6 },
  // dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BRAND.primary },
  locationText: { fontSize: 12, fontWeight: '600' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700' },
  seeAll: { fontSize: 13, fontWeight: '600' },
  ridesScroll: { paddingHorizontal: 20, gap: 12, marginTop: 24 },
  rideCard: { width: 200, padding: 16, borderRadius: 16, borderWidth: 1, marginRight: 4 },
  rideHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  rideBadge: { backgroundColor: BRAND.primary, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  rideBadgeText: { fontSize: 10, fontWeight: '700', color: '#000' },
  rideFare: { fontSize: 14, fontWeight: '700' },
  rideLoc: { fontSize: 13, fontWeight: '600' },
  rideArrow: { fontSize: 12, marginVertical: 2 },
  rideMeta: { marginTop: 12, flexDirection: 'row', alignItems: 'center' },
  metaText: { fontSize: 11 },
  emptyState: { margin: 20, padding: 30, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { marginTop: 8, fontSize: 13 },
  paddingH: { paddingHorizontal: 20 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    borderRadius: 22,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
  },
  modalIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  modalText: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  modalAmountBox: {
    width: '100%',
    borderRadius: 14,
    padding: 14,
    marginTop: 16,
    alignItems: 'center',
  },
  modalAmountLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  modalAmount: {
    color: '#EF4444',
    fontSize: 24,
    fontWeight: '900',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    width: '100%',
  },
  modalBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnSecondaryText: {
    fontWeight: '800',
  },
  modalBtnPrimaryText: {
    color: '#000',
    fontWeight: '900',
  },
  permissionOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  permissionCard: { width: '100%', maxWidth: 420, borderRadius: 24, padding: 24, borderWidth: 1, alignItems: 'center', gap: 12 },
  permissionTitle: { fontSize: 20, fontWeight: '800', textAlign: 'center' },
  permissionText: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  permissionActions: { width: '100%', gap: 10, marginTop: 4 },
  permissionButton: { borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  permissionButtonText: { fontSize: 14, fontWeight: '800' },
});

// const mapDarkStyle = [
//   { "elementType": "geometry", "stylers": [{ "color": "#242f3e" }] },
//   { "elementType": "labels.text.stroke", "stylers": [{ "color": "#242f3e" }] },
//   { "elementType": "labels.text.fill", "stylers": [{ "color": "#746855" }] },
//   { "featureType": "road", "elementType": "geometry", "stylers": [{ "color": "#38414e" }] },
//   { "featureType": "road", "elementType": "geometry.stroke", "stylers": [{ "color": "#212a37" }] },
// ];
