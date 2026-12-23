import React, { useEffect, useMemo } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SeasonKey, SEASONS } from '@/utils/seasons';

function Particle({
  item,
  color,
  width,
  height,
}: {
  item: string;
  color: string;
  width: number;
  height: number;
}) {
  const p = useMemo(
    () => ({
      x: Math.random() * (width - 20),
      size: 5 + Math.random() * 5, // Small (5-10px)
      time: 8000 + Math.random() * 4000,
      delay: Math.random() * 3000,
      drift: Math.random() * 30 - 15,
    }),
    [width]
  );
  const v = useMemo(() => new Animated.Value(0), []);
  const opacity = useMemo(() => new Animated.Value(0), []);

  useEffect(() => {
    const anim = Animated.sequence([
      Animated.delay(p.delay),
      Animated.loop(
        Animated.parallel([
          Animated.timing(v, {
            toValue: 1,
            duration: p.time,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.timing(opacity, {
              toValue: 0.5, // Fade in to 50%
              duration: 1000,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 0.3, // Stay at 30% during animation
              duration: p.time - 2000,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 0.1, // Fade out at end
              duration: 1000,
              useNativeDriver: true,
            }),
          ]),
        ])
      ),
    ]);
    anim.start();
    return () => anim.stop();
  }, [p, v, opacity]);

  const transform = [
    {
      translateY: v.interpolate({
        inputRange: [0, 1],
        outputRange: [-40, height + 40],
      }),
    },
    {
      translateX: v.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [0, p.drift, 0],
      }),
    },
  ];

  return (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: p.x,
        transform,
        opacity,
      }}
    >
      {item ? (
        <Animated.Text
          style={{
            fontSize: p.size * 2,
            opacity: 0.4, // 40% opacity for emojis
          }}
        >
          {item}
        </Animated.Text>
      ) : (
        <View
          style={{
            width: p.size,
            height: p.size,
            borderRadius: p.size / 2,
            backgroundColor: color,
            opacity: 0.3, // 30% opacity for dots
          }}
        />
      )}
    </Animated.View>
  );
}

export default function SeasonParticles({
  season,
}: {
  season: SeasonKey | null;
}) {
  const { width, height } = useWindowDimensions();

  if (!season) return null;

  const look = SEASONS[season]?.particles;
  if (!look) return null;

  // Reduce particle count by 40% for better performance
  const reducedCount = Math.floor(look.count * 0.6);

  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          pointerEvents: 'none', // Ensures touches pass through
          overflow: 'hidden',
          zIndex: 10, // Visible but below interactive elements
        },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {Array.from({ length: reducedCount }, (_, i) => (
        <Particle
          key={`${season}-${i}`}
          item={look.items[i % look.items.length]}
          color={look.color}
          width={width}
          height={height}
        />
      ))}
    </View>
  );
}
