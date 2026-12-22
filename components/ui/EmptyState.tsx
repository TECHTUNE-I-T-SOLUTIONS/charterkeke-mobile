import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getColors } from '@/constants/design';
import { SPACING } from '@/constants/design';

interface EmptyStateProps {
  title: string;
  subtitle?: string;
  isDark?: boolean;
}

const EmptyState: React.FC<EmptyStateProps> = ({ title, subtitle, isDark = false }) => {
  const colors = getColors(isDark);
  return (
    <View style={styles.container}>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      {subtitle ? <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { padding: SPACING.xxl, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600', marginBottom: SPACING.xs },
  subtitle: { fontSize: 13, textAlign: 'center' },
});

export default EmptyState;
