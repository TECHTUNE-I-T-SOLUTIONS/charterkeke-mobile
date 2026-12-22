import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { getColors } from '@/constants/design';
import { SPACING, RADIUS } from '@/constants/design';

interface ChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  isDark?: boolean;
}

const Chip: React.FC<ChipProps> = ({ label, selected = false, onPress, isDark = false }) => {
  const colors = getColors(isDark);
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={[
        styles.chip,
        { backgroundColor: selected ? colors.primary : colors.surface, borderColor: selected ? colors.primary : colors.border },
      ]}
    >
      <Text style={[styles.label, { color: selected ? colors.primaryForeground : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  chip: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.xs, borderRadius: RADIUS.chip, borderWidth: 1 },
  label: { fontSize: 12, fontWeight: '500' },
});

export default Chip;
