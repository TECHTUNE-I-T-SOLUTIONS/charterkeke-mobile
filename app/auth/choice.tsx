import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
  Animated,
  Easing,
  StatusBar,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@context/ThemeContext';
import { ThemeToggle } from '@components/ThemeToggle';
import { BRAND } from '@utils/colors';

const { width } = Dimensions.get('window');
const scale = (size: number) => (width / 375) * size;

// Feature definitions for the cards
const features = [
  {
    id: 1,
    title: 'Ride as a Rider',
    description: 'Set your pickup and destination - we find the nearest available keke',
    icon: 'map-marker',
  },
  {
    id: 2,
    title: 'Drive as a Driver',
    description: 'Accept ride requests and earn on your schedule',
    icon: 'car',
  },
];

export default function AuthChoiceScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const [userName, setUserName] = useState<string>('');

  // UseRef-based animations (fix: was incorrectly using useState for Animated.Value)
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  // Load user name and start animations
  useEffect(() => {
    // Fade and slide animations
    const entrance = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 700,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(slideAnim, {
        toValue: 0,
        tension: 50,
        friction: 8,
        useNativeDriver: true,
      }),
    ]);
    entrance.start();

    // Load user name
    const loadUserName = async () => {
      try {
        const stored = await AsyncStorage.getItem('userProfile');
        if (stored) {
          const profile = JSON.parse(stored);
          setUserName(profile.firstName || profile.name || '');
        }
      } catch (error) {
        console.log('Error loading user profile:', error);
      }
    };
    loadUserName();

    return () => entrance.stop();
  }, [fadeAnim, slideAnim]);

  const handleSignup = () => router.push('/auth/signup-new');
  const handleLogin = () => router.push('/auth/login-new');

  const isLight = theme.mode === 'light';

  // Mode-aware type scale: light mode needs deeper inks to stay legible
  const headlineColor = isLight ? '#B4530A' : theme.colors.moving;
  const bodyColor = isLight ? '#4B5563' : theme.colors.textSecondary;
  const footnoteColor = isLight ? '#6B7280' : 'rgba(255, 255, 255, 0.55)';

  return (
    <View style={[{ flex: 1, backgroundColor: theme.colors.background }]}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />
      <ThemeToggle top={insets.top + 16} right={20} />

      {/* Backdrop veil: lightens in light mode instead of dimming to grey */}
      <LinearGradient
        pointerEvents="none"
        colors={
          isLight
            ? ['rgba(255, 248, 238, 0.75)', 'rgba(255, 255, 255, 0.92)', '#FFFFFF']
            : ['rgba(0, 0, 0, 0.45)', 'rgba(0, 0, 0, 0.72)', 'rgba(0, 0, 0, 0.88)']
        }
        locations={[0, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />

      <View style={{ flex: 1, paddingTop: insets.top + 56, paddingHorizontal: scale(24), paddingBottom: scale(32) }}>

        {/* Brand Area */}
        <Animated.View style={{ flex: 1, justifyContent: 'center', opacity: fadeAnim, transform: [{ translateY: slideAnim }], alignItems: 'center', marginBottom: scale(28) }}>
          <Image
            source={require('@assets/charter keke.png')}
            style={{ width: scale(100), height: scale(100), borderRadius: scale(26), borderWidth: scale(3.5), borderColor: BRAND.primary }}
            resizeMode="contain"
          />
          <Text style={{ fontSize: scale(34), fontWeight: '800', letterSpacing: 0.2, color: headlineColor, textAlign: 'center', marginTop: scale(20), marginBottom: scale(12) }}>
            {userName ? `Welcome,\n${userName}!` : 'Let\'s Get\nStarted'}
          </Text>
          <Text style={{ fontSize: scale(15), lineHeight: scale(21), fontWeight: '500', color: bodyColor, textAlign: 'center', maxWidth: '88%' }}>
            {userName
              ? 'Ready for your next ride?'
              : 'Join the community of riders and drivers moving effortlessly through the city.'}
          </Text>
        </Animated.View>

        {/* Action Area */}
        <Animated.View style={[{ opacity: fadeAnim, transform: [{ translateY: slideAnim }], gap: scale(14) }]}>

          {/* Create Account (primary) — glow wrapper carries the shadow so the
              gradient itself can keep rounded corners and clip cleanly */}
          <View
            style={{
              borderRadius: scale(18),
              backgroundColor: BRAND.primary,
              shadowColor: BRAND.primary,
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: isLight ? 0.32 : 0.5,
              shadowRadius: isLight ? 14 : 20,
              elevation: isLight ? 8 : 14,
            }}
          >
            <TouchableOpacity activeOpacity={0.9} onPress={handleSignup} accessibilityRole="button">
              <LinearGradient
                colors={['#FFAE3D', '#FF9101', '#E98200']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={{
                  borderRadius: scale(18),
                  overflow: 'hidden',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingVertical: scale(16),
                  paddingHorizontal: scale(20),
                }}
              >
                <View>
                  <Text style={{ color: '#0A0A0A', fontSize: scale(17), fontWeight: '800', letterSpacing: 0.2 }}>
                    Create Account
                  </Text>
                  <Text style={{ color: 'rgba(10,10,10,0.62)', fontSize: scale(12.5), fontWeight: '500', marginTop: 2 }}>
                    New to Charter Keke?
                  </Text>
                </View>
                <View
                  style={{
                    width: scale(38),
                    height: scale(38),
                    borderRadius: scale(19),
                    backgroundColor: '#FFFFFF',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <MaterialCommunityIcons name="arrow-right" size={20} color={BRAND.primary} />
                </View>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          {/* Login (secondary) */}
          <TouchableOpacity
            style={{
              borderColor: isLight ? '#E5E7EB' : '#2A2E35',
              backgroundColor: isLight ? '#FFFFFF' : '#121212',
              borderWidth: 1,
              borderRadius: scale(18),
              paddingVertical: scale(18),
              paddingHorizontal: scale(20),
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 4 },
              shadowOpacity: isLight ? 0.06 : 0,
              shadowRadius: 10,
              elevation: isLight ? 2 : 0,
            }}
            activeOpacity={0.7}
            onPress={handleLogin}
            accessibilityRole="button"
          >
            <View>
              <Text style={{ color: theme.colors.textPrimary, fontSize: scale(17), fontWeight: '700' }}>Login</Text>
              <Text style={{ color: bodyColor, fontSize: scale(12.5), fontWeight: '500', marginTop: 2 }}>Welcome back!</Text>
            </View>
            <MaterialCommunityIcons name="login" size={22} color={theme.colors.textPrimary} />
          </TouchableOpacity>

          <View style={{ marginTop: scale(10), alignItems: 'center' }}>
            <Text style={{ color: footnoteColor, textAlign: 'center', fontSize: scale(11), lineHeight: scale(15.5) }}>
              By continuing, you agree to our Terms of Service and Privacy Policy.
            </Text>
          </View>

        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  bgGraphicContainer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: -1,
    overflow: 'hidden',
  },
  gradientSpot: {
    position: 'absolute',
    top: -width * 0.3,
    right: -width * 0.3,
    width: width * 1.6,
    height: width * 1.6,
    borderRadius: width * 0.8,
    borderWidth: 2,
    borderColor: BRAND.primary,
    opacity: 0.3,
  },
  orb: {
    position: 'absolute',
    borderRadius: 999,
  },
  orbOne: {
    width: width * 0.5,
    height: width * 0.5,
    top: -width * 0.15,
    left: -width * 0.1,
    backgroundColor: BRAND.primary,
  },
  orbTwo: {
    width: width * 0.4,
    height: width * 0.5,
    bottom: width * 0.1,
    right: -width * 0.1,
    backgroundColor: '#E68200',
  },
  content: {
    flex: 1,
    paddingHorizontal: scale(24),
    paddingBottom: scale(40),
    justifyContent: 'center',
  },
  brandArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: scale(32),
  },
  logo: {
    width: scale(100),
    height: scale(100),
    marginBottom: scale(20),
    borderRadius: scale(24),
    borderWidth: scale(4),
    borderColor: BRAND.primary,
  },
  title: {
    fontSize: scale(36),
    fontWeight: '800',
    lineHeight: scale(42),
    color: '#1A1A1A',
    marginBottom: scale(12),
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: scale(15),
    lineHeight: scale(22),
    color: '#6B6B6B',
    marginBottom: scale(24),
    maxWidth: '90%',
  },
  actionArea: {
    gap: scale(16),
    marginTop: scale(24),
  },
  primaryButton: {
    borderRadius: scale(24),
    paddingVertical: scale(16),
    paddingHorizontal: scale(32),
    elevation: 6,
    shadowColor: BRAND.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 12,
  },
  primaryGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scale(16),
    paddingHorizontal: scale(24),
  },
  shimmer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 90,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    transform: [{ skewX: '-12deg' }],
  },
  primaryBtnTitle: {
    color: '#000000',
    fontSize: scale(18),
    fontWeight: '700',
  },
  primaryBtnSubtitle: {
    color: 'rgba(0,0,0,0.6)',
    fontSize: scale(13),
    marginTop: 2,
  },
  iconCircle: {
    width: scale(40),
    height: scale(40),
    borderRadius: scale(20),
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: scale(20),
    paddingHorizontal: scale(24),
    borderRadius: scale(16),
    borderWidth: 1,
  },
  secondaryBtnTitle: {
    fontSize: scale(18),
    fontWeight: '700',
  },
  secondaryBtnSubtitle: {
    fontSize: scale(13),
    marginTop: 2,
  },
  termsContainer: {
    marginTop: scale(16),
    alignItems: 'center',
  },
  termsText: {
    textAlign: 'center',
    fontSize: scale(11),
    lineHeight: scale(16),
  },
});