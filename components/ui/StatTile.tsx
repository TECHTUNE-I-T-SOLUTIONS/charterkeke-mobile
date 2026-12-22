import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getColors, TYPE, SPACING, RADIUS } from '@/constants/design';

interface StatTileProps {
  label: string;
  value: string | number;
  isDark?: boolean;
}

const StatTile: React.FC<StatTileProps> = ({ label, value, isDark = false }) => {
  const colors = getColors(isDark);
  return (
    <View style={[styles.tile, { backgroundColor: colors.surface, borderRadius: RADIUS.card }]}>
      <Text style={[TYPE.caption, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[TYPE.wallet, { color: colors.text, fontSize: 24, marginTop: SPACING.xs }]}>{value}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  tile: { padding: SPACING.xl, flex: 1 },
});

export default StatTile;
