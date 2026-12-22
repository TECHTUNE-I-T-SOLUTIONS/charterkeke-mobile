import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getColors } from '@/constants/design';
import { SPACING, RADIUS } from '@/constants/design';

interface BadgeProps {
  label: string;
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
  isDark?: boolean;
}

const Badge: React.FC<BadgeProps> = ({ label, variant = 'default', isDark = false }) => {
  const colors = getColors(isDark);
  const map: Record<string, string> = {
    default: colors.muted,
    success: colors.success,
    warning: colors.warning,
    error: colors.error,
    info: colors.info,
  };
  const bg = map[variant];
  return (
    <View style={[styles.badge, { backgroundColor: bg + '22' }]}>
      <Text style={[styles.label, { color: bg }]}>{label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: { paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.sm },
  label: { fontSize: 11, fontWeight: '500' },
});

export default Badge;
