import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { getColors } from '@/constants/design';
import { SPACING, RADIUS, TYPE } from '@/constants/design';

interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
  isDark?: boolean;
  divider?: boolean;
}

const ListRow: React.FC<ListRowProps> = ({ title, subtitle, icon, right, onPress, isDark = false, divider = true }) => {
  const colors = getColors(isDark);
  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper onPress={onPress} activeOpacity={0.7} style={styles.row}>
      {icon ? <View style={styles.iconTile}>{icon}</View> : null}
      <View style={styles.center}>
        <Text style={[TYPE.cardTitle, { color: colors.text }]}>{title}</Text>
        {subtitle ? <Text style={[TYPE.caption, { color: colors.textSecondary, marginTop: 2 }]}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={styles.right}>{right}</View> : null}
      {divider ? <View style={[styles.divider, { backgroundColor: (colors as any).cardBorder ?? colors.border }]} /> : null}
    </Wrapper>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: SPACING.screen, gap: SPACING.md, position: 'relative' },
  iconTile: { width: 34, height: 34, borderRadius: RADIUS.iconTile, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,145,0,0.09)' },
  center: { flex: 1 },
  right: { alignItems: 'flex-end' },
  divider: { position: 'absolute', left: SPACING.screen, right: SPACING.screen, bottom: 0, height: 1 },
});

export default ListRow;
