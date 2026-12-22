import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useLocation } from '@/context/LocationContext';
import { useRide } from '@/context/RideContext';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { ListScreenSkeleton } from '@/components/ListScreenSkeleton';
import { COLORS } from '@/utils/colors';
import { formatDistance } from '@/utils/formatting';
import { useWindowDimensions } from 'react-native';
import { apiService } from '@/services/api';
const PLATFORM_FEE_PERCENTAGE = 0.15;

export default function AvailableRidesScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const scale = (value: number) => (width / 375) * value;
  const { currentLocation } = useLocation();
  const { availableRides, isLoading, getAvailableRides, acceptRide } = useRide();
  const [isDark, setIsDark] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedRideId, setSelectedRideId] = useState<string | null>(null);
  const { focusRide } = useLocalSearchParams<{ focusRide: string }>();

  // Set focus ride from deep-link
  useEffect(() => {
    if (focusRide) {
      setSelectedRideId(focusRide);
    }
  }, [focusRide]);

  const colors = isDark ? COLORS.dark : COLORS.light;

  // Mock available rides data
  const mockRides = [
    {
      id: '1',
      rider: {
        name: 'Zainab Ahmed',
        rating: 4.9,
        image: 'https://avatar.vercel.sh/zainab?size=100',
      },
      pickup: {
        address: 'Ikoyi, Lagos',
        latitude: 6.6271,
        longitude: 3.0829,
      },
      dropoff: {
        address: 'VI, Lagos',
        latitude: 6.5244,
        longitude: 3.3792,
      },
      distance: 12.5,
      duration: 25,
      fare: 2500,
      distanceFromYou: 1.2,
    },
    {
      id: '2',
      rider: {
        name: 'Emeka Obi',
        rating: 4.7,
        image: 'https://avatar.vercel.sh/emeka?size=100',
      },
      pickup: {
        address: 'Shomolu, Lagos',
        latitude: 6.5700,
        longitude: 3.3800,
      },
      dropoff: {
        address: 'Lekki, Lagos',
        latitude: 6.4729,
        longitude: 3.5898,
      },
      distance: 18.5,
      duration: 35,
      fare: 3500,
      distanceFromYou: 2.5,
    },
    {
      id: '3',
      rider: {
        name: 'Chineze Nwa',
        rating: 4.8,
        image: 'https://avatar.vercel.sh/chineze?size=100',
      },
      pickup: {
        address: 'Yaba, Lagos',
        latitude: 6.5344,
        longitude: 3.3397,
      },
      dropoff: {
        address: 'Ikeja, Lagos',
        latitude: 6.6018,
        longitude: 3.3413,
      },
      distance: 8.5,
      duration: 18,
      fare: 1800,
      distanceFromYou: 3.1,
    },
  ];

  const handleRefresh = async () => {
    setRefreshing(true);
    await getAvailableRides(currentLocation?.latitude, currentLocation?.longitude);
    setRefreshing(false);
  };

  const handleAcceptRide = async (rideId: string) => {
    setSelectedRideId(rideId);
    try {
      await acceptRide(rideId);
      Alert.alert(
        'Ride Accepted! 🎉',
        'You have successfully accepted this ride. Head to pickup location.',
        [
          {
            text: 'View Ride Details',
            onPress: () => router.push({ pathname: '/driver/ride-details', params: { rideId } } as any),
          },
          {
            text: 'Stay Here',
            style: 'cancel',
          },
        ]
      );
      // Don't refresh immediately - let the user see the updated state
      // The card will be filtered out by the backend on next refresh
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to accept ride. It may have already been accepted by another driver.');
    } finally {
      setSelectedRideId(null);
    }
  };

  const handleDeclineRide = async (rideId: string) => {
    try {
      setSelectedRideId(rideId);
      await apiService.rejectRide(rideId, 'declined_by_driver').catch(() => {});
      Alert.alert('Ride Declined', 'The ride has been removed from your list.');
      await handleRefresh();
    } catch {
      // Best-effort
    } finally {
      setSelectedRideId(null);
    }
  };

  useEffect(() => {
    handleRefresh();
  }, []);


  const ridesToRender = (availableRides || []).map((ride: any) => ({
    id: ride.id,
    rider: {
      name: [ride.users?.first_name, ride.users?.last_name].filter(Boolean).join(' ') || 'Rider',
      rating: Number(ride.users?.rating || 5),
      image: ride.users?.profile_picture_url,
    },
    pickup: { address: ride.pickup_zone || ride.pickup?.address || 'Pickup location' },
    dropoff: { address: ride.destination_zone || ride.dropoff?.address || 'Destination' },
    distance: Number(ride.distance_km || ride.distance || 0),
    duration: Number(ride.duration_minutes || ride.duration || 0),
    fare: Number(ride.fare_amount || ride.fare || 0),
    driverEarnings: Number(ride.driver_earnings || 0),
    platformFee: Number(ride.platform_fee || 0),
    distanceFromYou: Number(ride.distance_from_driver_km || ride.distanceFromYou || ride.distance_km || 0),
    status: ride.status || 'pending',
  }));

  const renderRideCard = ({ item }: { item: any }) => {
    const isFocused = selectedRideId === item.id;
    
    return (
      <View style={{ marginBottom: 12, marginHorizontal: 16 }}>
        {isFocused && (
          <View
            style={{
              position: 'absolute',
              top: -8,
              left: 0,
              right: 0,
              backgroundColor: COLORS.light.primary,
              paddingHorizontal: 12,
              paddingVertical: 4,
              borderTopLeftRadius: 8,
              borderTopRightRadius: 8,
              zIndex: 10,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '600', color: '#fff', textAlign: 'center' }}>
              🎯 Deep-linked from notification
            </Text>
          </View>
        )}
        <Card isDark={isDark} style={{ borderWidth: isFocused ? 2 : 1, borderColor: isFocused ? COLORS.light.primary : colors.border, marginTop: isFocused ? 12 : 0 }}>
          {/* Rider Info */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View>
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
                {item.rider.name}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                <Text style={{ color: colors.primary, marginRight: 4 }}>★</Text>
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                  {item.rider.rating}
                </Text>
              </View>
            </View>
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 6,
                backgroundColor: colors.primary + '15',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
                {formatDistance(item.distanceFromYou)} away
              </Text>
            </View>
          </View>

      {/* Route Info */}
      <View style={{ marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', marginBottom: 8 }}>
          <Text style={{ fontSize: 20, marginRight: 8 }}>📍</Text>
          <Text style={{ flex: 1, fontSize: 13, color: colors.text }}>
            {item.pickup.address}
          </Text>
        </View>
        <View
          style={{
            height: 20,
            marginLeft: 10,
            borderLeftWidth: 2,
            borderLeftColor: colors.primary,
          }}
        />
        <View style={{ flexDirection: 'row' }}>
          <Text style={{ fontSize: 20, marginRight: 8 }}>🎯</Text>
          <Text style={{ flex: 1, fontSize: 13, color: colors.text }}>
            {item.dropoff.address}
          </Text>
        </View>
      </View>

      {/* Journey Details */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-around',
          paddingVertical: 12,
          backgroundColor: colors.background,
          borderRadius: 8,
          marginBottom: 12,
        }}
      >
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 4 }}>
            Distance
          </Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
            {formatDistance(item.distance)}
          </Text>
        </View>
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 4 }}>
            Duration
          </Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
            {item.duration}min
          </Text>
        </View>
        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 4 }}>
            Your Earning
          </Text>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.primary }}>
            ₦{(item.driverEarnings || item.fare * (1 - PLATFORM_FEE_PERCENTAGE)).toFixed(0)}
          </Text>
        </View>
      </View>

      {/* Fare Breakdown */}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingBottom: 12,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          marginBottom: 12,
        }}
      >
        <Text style={{ fontSize: 12, color: colors.textSecondary }}>Rider fare</Text>
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
          ₦{item.fare}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
        <Text style={{ fontSize: 12, color: colors.textSecondary }}>Platform fee (15%)</Text>
        <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
          ₦{(item.platformFee || item.fare * PLATFORM_FEE_PERCENTAGE).toFixed(0)}
        </Text>
      </View>

      {/* Accept Button */}
      <Button
        title={selectedRideId === item.id ? 'Accepting...' : 'Accept Ride'}
        onPress={() => handleAcceptRide(item.id)}
        isDark={isDark}
        disabled={selectedRideId !== null}
      />
        </Card>
      </View>
    );
  };

  if (isLoading && ridesToRender.length === 0) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ marginTop: 12, color: colors.textSecondary }}>
          Finding nearby rides...
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      {/* Header */}
      <View
        style={{
          paddingHorizontal: 20,
          paddingVertical: 16,
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
      >
        <Text style={{ fontSize: 24, fontWeight: '700', color: colors.text }}>
          Available Rides
        </Text>
        <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>
          {ridesToRender.length} rides nearby
        </Text>
      </View>

      {/* Rides List */}
      {ridesToRender.length > 0 ? (
        <FlatList
          data={ridesToRender}
          renderItem={renderRideCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: scale(16), paddingBottom: scale(100) }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
            />
          }
        />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20 }}>
          <Text style={{ fontSize: 40, marginBottom: 12 }}>🔍</Text>
          <Text style={{ fontSize: 18, fontWeight: '600', color: colors.text, marginBottom: 8 }}>
            No rides available
          </Text>
          <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>
            Check back soon or move to a more active area
          </Text>
          <TouchableOpacity
            onPress={handleRefresh}
            style={{
              marginTop: 20,
              paddingHorizontal: 16,
              paddingVertical: 10,
              borderRadius: 8,
              borderWidth: 1,
              borderColor: colors.primary,
            }}
          >
            <Text style={{ color: colors.primary, fontWeight: '600' }}>Refresh</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}
