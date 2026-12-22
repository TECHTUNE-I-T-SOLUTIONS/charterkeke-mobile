// Design tokens for Charter Keke UI redesign
import { COLORS } from '@utils/colors';

export const SPACING = {
  xs: 4, sm: 6, md: 9, lg: 11, xl: 13, xxl: 15, screen: 18, section: 20,
};

export const RADIUS = {
  xs: 6, sm: 8, md: 10, lg: 12, xl: 14, card: 20, hero: 24, button: 14, chip: 12, iconTile: 11, bottomSheet: 28, pill: 999,
};

export const TYPE = {
  title: { fontSize: 24, fontWeight: '700' as const, lineHeight: 30 },
  cardTitle: { fontSize: 14, fontWeight: '600' as const, lineHeight: 18 },
  body: { fontSize: 13, fontWeight: '500' as const, lineHeight: 18 },
  caption: { fontSize: 11, fontWeight: '400' as const, lineHeight: 14 },
  wallet: { fontSize: 38, fontWeight: '700' as const, lineHeight: 44 },
};

export const ICON_STROKE = 1.9;

export const COLORS_DARK = COLORS.dark;
export const COLORS_LIGHT = COLORS.light;

export const getColors = (isDark: boolean) => (isDark ? COLORS.dark : COLORS.light);
