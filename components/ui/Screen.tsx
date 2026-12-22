import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getColors } from '@/constants/design';
import { SPACING } from '@/constants/design';

interface ScreenProps {
  children: React.ReactNode;
  isDark?: boolean;
  scroll?: boolean;
  bottomNav?: boolean;
}

const Screen: React.FC<ScreenProps> = ({ children, isDark = false, bottomNav = false }) => {
  const insets = useSafeAreaInsets();
  const colors = getColors(isDark);
  return (
    <View style={[styles.container, { backgroundColor: colors.background, paddingBottom: bottomNav ? 0 : insets.bottom + SPACING.md }]}>
      {children}
    </View>
  );
};

const styles = StyleSheet.create({ container: { flex: 1 } });

export default Screen;
