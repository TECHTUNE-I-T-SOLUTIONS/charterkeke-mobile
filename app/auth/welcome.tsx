import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Image,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@context/ThemeContext';
import { ThemeToggle } from '@components/ThemeToggle';

const { width, height } = Dimensions.get('window');

const BRAND_ORANGE = '#FF9101';

// Responsive scaling helpers
const guidelineBaseWidth = 375;
const guidelineBaseHeight = 812;
const scale = (size: number) => (width / guidelineBaseWidth) * size;
const verticalScale = (size: number) => (height / guidelineBaseHeight) * size;
const moderateScale = (size: number, factor = 0.5) =>
  size + (scale(size) - size) * factor;

type FeatureIcon = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface Feature {
  icon: FeatureIcon;
  title: string;
  description: string;
}

const FEATURES: Feature[] = [
  {
    icon: 'map-marker-radius-outline',
    title: 'Ride Anywhere',
    description: 'Set pickup and destination — we match you with the nearest keke.',
  },
  {
    icon: 'cash-check',
    title: 'Upfront Pricing',
    description: 'See your fare before you book. No surge, no surprises.',
  },
  {
    icon: 'shield-check-outline',
    title: 'Verified & Tracked',
    description: 'Vetted drivers, live GPS and in-app safety tools on every trip.',
  },
];

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme, mode } = useTheme();
  const isLight = mode === 'light';

  // Entrance
  const heroFade = useRef(new Animated.Value(0)).current;
  const heroLift = useRef(new Animated.Value(24)).current;
  const ctaFade = useRef(new Animated.Value(0)).current;
  const ctaLift = useRef(new Animated.Value(20)).current;

  // Ambient
  const halo = useRef(new Animated.Value(0)).current;

  // Feature rows (staggered)
  const rows = useRef([
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]).current;

  useEffect(() => {
    const heroIn = Animated.parallel([
      Animated.timing(heroFade, {
        toValue: 1,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(heroLift, {
        toValue: 0,
        duration: 650,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    const rowsIn = Animated.stagger(
      110,
      rows.map((value) =>
        Animated.timing(value, {
          toValue: 1,
          duration: 460,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        })
      )
    );

    const ctaIn = Animated.parallel([
      Animated.timing(ctaFade, {
        toValue: 1,
        duration: 520,
        delay: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(ctaLift, {
        toValue: 0,
        duration: 520,
        delay: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    const breathe = Animated.loop(
      Animated.sequence([
        Animated.timing(halo, {
          toValue: 1,
          duration: 2600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(halo, {
          toValue: 0,
          duration: 2600,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );

    const running = [heroIn, rowsIn, ctaIn, breathe];
    heroIn.start();
    rowsIn.start();
    ctaIn.start();
    breathe.start();

    return () => {
      running.forEach((animation) => animation.stop());
    };
  }, [heroFade, heroLift, ctaFade, ctaLift, halo, rows]);

  const handleProceed = () => {
    router.push('/auth/choice');
  };

  const surface = isLight ? '#FFFFFF' : '#0C0E11';
  const hairline = isLight ? 'rgba(17, 24, 39, 0.07)' : 'rgba(255, 255, 255, 0.07)';
  const chipBg = isLight ? 'rgba(255, 145, 1, 0.10)' : 'rgba(255, 145, 1, 0.14)';

  return (
    <View style={styles.root}>
      <StatusBar barStyle={isLight ? 'dark-content' : 'light-content'} />

      {/* Backdrop */}
      <LinearGradient
        colors={
          isLight
            ? ['#FFF7EC', '#FFFFFF', '#FFFFFF']
            : ['#140D03', '#050506', '#000000']
        }
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />

      {/* Soft brand halo, top-right */}
      <View pointerEvents="none" style={styles.orbitWrap}>
        <LinearGradient
          colors={
            isLight
              ? ['rgba(255, 145, 1, 0.16)', 'rgba(255, 145, 1, 0)']
              : ['rgba(255, 145, 1, 0.22)', 'rgba(255, 145, 1, 0)']
          }
          style={styles.halo}
        />
      </View>

      <ThemeToggle top={insets.top + 12} right={20} />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + verticalScale(56),
            paddingBottom: insets.bottom + verticalScale(32),
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Brand mark */}
        <Animated.View
          style={[
            styles.hero,
            { opacity: heroFade, transform: [{ translateY: heroLift }] },
          ]}
        >
          <View style={styles.logoWrap}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: halo.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.35, 0.9],
                  }),
                },
              ]}
            >
              <LinearGradient
                colors={[
                  isLight ? 'rgba(255,145,1,0.22)' : 'rgba(255,145,1,0.30)',
                  'rgba(255,145,1,0)',
                ]}
                style={styles.logoGlow}
              />
            </Animated.View>

            <View
              style={[
                styles.logoRing,
                {
                  borderColor: isLight
                    ? 'rgba(255, 145, 1, 0.34)'
                    : 'rgba(255, 145, 1, 0.42)',
                  backgroundColor: isLight
                    ? 'rgba(255, 255, 255, 0.85)'
                    : 'rgba(255, 255, 255, 0.04)',
                },
              ]}
            >
              <Image
                source={require('@assets/charter keke.png')}
                style={styles.logo}
                resizeMode="contain"
              />
            </View>
          </View>

          <Text
            style={[
              styles.wordmark,
              { color: isLight ? '#111827' : '#FFFFFF' },
            ]}
          >
            Charter Keke
          </Text>
          <Text style={styles.tagline}>Moving Nigeria, one keke at a time.</Text>
        </Animated.View>

        {/* Value props */}
        <View
          style={[
            styles.panel,
            { backgroundColor: surface, borderColor: hairline },
          ]}
        >
          {FEATURES.map((feature, index) => (
            <Animated.View
              key={feature.title}
              style={[
                styles.row,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline },
                {
                  opacity: rows[index],
                  transform: [
                    {
                      translateY: rows[index].interpolate({
                        inputRange: [0, 1],
                        outputRange: [14, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={[styles.chip, { backgroundColor: chipBg }]}>
                <MaterialCommunityIcons
                  name={feature.icon}
                  size={22}
                  color={BRAND_ORANGE}
                />
              </View>
              <View style={styles.rowCopy}>
                <Text
                  style={[
                    styles.rowTitle,
                    { color: theme.colors.textPrimary },
                  ]}
                >
                  {feature.title}
                </Text>
                <Text
                  style={[
                    styles.rowBody,
                    { color: theme.colors.textSecondary },
                  ]}
                >
                  {feature.description}
                </Text>
              </View>
            </Animated.View>
          ))}
        </View>

        {/* CTA */}
        <Animated.View
          style={{
            width: '100%',
            opacity: ctaFade,
            transform: [{ translateY: ctaLift }],
          }}
        >
          <TouchableOpacity
            activeOpacity={0.92}
            onPress={handleProceed}
            accessibilityRole="button"
            accessibilityLabel="Get started"
            style={[
              styles.ctaShadow,
              {
                shadowColor: BRAND_ORANGE,
                shadowOpacity: isLight ? 0.28 : 0.42,
              },
            ]}
          >
            <LinearGradient
              colors={['#FFAE3D', '#FF9101', '#EE8300']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.cta}
            >
              <Text style={styles.ctaLabel}>Get Started</Text>
              <MaterialCommunityIcons name="arrow-right" size={20} color="#0A0A0A" />
            </LinearGradient>
          </TouchableOpacity>

          <Text style={[styles.footnote, { color: theme.colors.textSecondary }]}>
            Secure payments · Verified drivers · Live trip tracking
          </Text>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: scale(24),
    justifyContent: 'space-between',
  },
  orbitWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'flex-end',
  },
  halo: {
    width: width * 0.9,
    height: width * 0.9,
    borderRadius: width * 0.45,
    marginTop: -width * 0.28,
    marginRight: -width * 0.3,
  },
  hero: {
    alignItems: 'center',
  },
  logoWrap: {
    width: scale(132),
    height: scale(132),
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: verticalScale(22),
  },
  logoGlow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: scale(66),
  },
  logoRing: {
    width: scale(112),
    height: scale(112),
    borderRadius: scale(34),
    borderWidth: StyleSheet.hairlineWidth * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: scale(84),
    height: scale(84),
  },
  wordmark: {
    fontSize: moderateScale(30),
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  tagline: {
    marginTop: verticalScale(8),
    fontSize: moderateScale(14.5),
    fontWeight: '500',
    letterSpacing: 0.2,
    color: BRAND_ORANGE,
    textAlign: 'center',
  },
  panel: {
    width: '100%',
    borderRadius: scale(22),
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scale(18),
    marginTop: verticalScale(36),
    marginBottom: verticalScale(28),
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: verticalScale(16),
  },
  chip: {
    width: scale(42),
    height: scale(42),
    borderRadius: scale(13),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: scale(14),
  },
  rowCopy: {
    flex: 1,
    paddingTop: scale(2),
  },
  rowTitle: {
    fontSize: moderateScale(15.5),
    fontWeight: '700',
    letterSpacing: 0.1,
    marginBottom: verticalScale(4),
  },
  rowBody: {
    fontSize: moderateScale(13),
    lineHeight: moderateScale(18.5),
    fontWeight: '400',
  },
  ctaShadow: {
    borderRadius: scale(18),
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 18,
    elevation: 10,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: scale(8),
    paddingVertical: verticalScale(17),
    borderRadius: scale(18),
  },
  ctaLabel: {
    color: '#0A0A0A',
    fontSize: moderateScale(16),
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  footnote: {
    marginTop: verticalScale(14),
    fontSize: moderateScale(11.5),
    fontWeight: '500',
    letterSpacing: 0.3,
    textAlign: 'center',
    opacity: 0.8,
  },
});
