import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Animated,
  Dimensions,
  Image,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SeasonKey, SEASONS } from '@/utils/seasons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import AsyncStorage from '@react-native-async-storage/async-storage';

const { width, height } = Dimensions.get('window');
const OVERLAY_SEEN_KEY = 'seasonal-overlay-seen';

interface SeasonalOverlayProps {
  season?: SeasonKey | null;
  visible?: boolean;
  onClose?: () => void;
}

export default function SeasonalOverlay({ season: propSeason, visible: propVisible, onClose }: SeasonalOverlayProps) {
  const [visible, setVisible] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const checkOverlaySeen = async () => {
      const currentSeason = propSeason;
      
      if (!currentSeason) {
        setVisible(false);
        return;
      }

      if (propVisible !== undefined) {
        setVisible(propVisible);
        return;
      }

      // Check if the user has already seen the overlay for this season
      try {
        const seenSeason = await AsyncStorage.getItem(OVERLAY_SEEN_KEY);

        // If user has already seen this season's overlay
        if (seenSeason === currentSeason) {
          setVisible(false);
          return;
        }

        // Show the overlay and mark it as seen
        setVisible(true);
        await AsyncStorage.setItem(OVERLAY_SEEN_KEY, currentSeason);
      } catch (error) {
        console.error('Error checking overlay seen status:', error);
        // Show overlay anyway if there's an error
        setVisible(true);
      }
    };

    checkOverlaySeen();
  }, [propSeason, propVisible]);

  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }),
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 40,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(scaleAnim, {
          toValue: 0.9,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [visible]);

  const handleClose = () => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
      Animated.timing(scaleAnim, {
        toValue: 0.9,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setVisible(false);
      onClose?.();
    });
  };

  if (!visible || !propSeason) {
    return null;
  }

  const seasonConfig = SEASONS[propSeason];
  const overlaySource = typeof seasonConfig.overlay === 'string' ? { uri: seasonConfig.overlay } : seasonConfig.overlay;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleClose}
    >
      <StatusBar barStyle="light-content" backgroundColor="rgba(0,0,0,0.8)" />
      <View style={styles.overlay}>
        <Animated.View
          style={[
            styles.content,
            {
              opacity: fadeAnim,
              transform: [{ scale: scaleAnim }],
            },
          ]}
        >
          <TouchableOpacity
            style={styles.closeButton}
            onPress={handleClose}
            hitSlop={{ top: 20, bottom: 20, left: 20, right: 20 }}
          >
            <View style={styles.closeButtonInner}>
              <MaterialCommunityIcons name="close" size={24} color="#fff" />
            </View>
          </TouchableOpacity>

          <Image
            source={overlaySource}
            style={styles.overlayImage}
            resizeMode="contain"
          />
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    width: width * 0.9,
    height: height * 0.7,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    top: 20,
    right: 20,
    zIndex: 10,
  },
  closeButtonInner: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  overlayImage: {
    width: '100%',
    height: '100%',
  },
});
