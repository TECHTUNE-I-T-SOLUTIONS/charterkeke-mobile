import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { getColors, TYPE, SPACING, RADIUS } from '@/constants/design';

interface RideCardProps {
  pickup: string;
  destination: string;
  fare?: string;
  status?: string;
  isDark?: boolean;
}

const RideCard: React.FC<RideCardProps> = ({ pickup, destination, fare, status, isDark = false }) => {
  const colors = getColors(isDark);
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.row}>
        <View style={[styles.dot, { backgroundColor: colors.primary }]} />
        <Text style={[TYPE.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>{pickup}</Text>
      </View>
      <View style={styles.connector} />
      <View style={styles.row}>
        <View style={[styles.square, { borderColor: colors.textSecondary }]} />
        <Text style={[TYPE.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>{destination}</Text>
      </View>
      {fare || status ? (
        <>
          <View style={[styles.divider, { borderColor: colors.border }]} />
          <View style={styles.footer}>
            {fare ? <Text style={[TYPE.cardTitle, { color: colors.primary }]}>{fare}</Text> : null}
            {status ? <Text style={[TYPE.caption, { color: colors.textSecondary }]}>{status}</Text> : null}
          </View>
        </>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderRadius: RADIUS.card, borderWidth: 1, padding: SPACING.xl, gap: SPACING.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  dot: { width: 10, height: 10, borderRadius: 5 },
  square: { width: 10, height: 10, borderWidth: 1.5, borderRadius: 2 },
  connector: { width: 1, height: 12, marginLeft: 4.5, borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.15)', borderStyle: 'dashed' },
  divider: { borderTopWidth: 1, borderStyle: 'dashed', marginVertical: SPACING.xs },
  footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});

export default RideCard;
