import { ImageSourcePropType } from 'react-native';

export type SeasonKey =
  | 'detty'
  | 'christmas'
  | 'newYear'
  | 'eidFitr'
  | 'eidAdha'
  | 'easter';

export type SeasonRow = { key: SeasonKey; start: string; end: string }; // SQL uses "end" (escaped)

export type ParticleConfig = {
  items: string[];
  color: string;
  count: number;
};

export type SeasonConfig = {
  particles: ParticleConfig;
  overlay: ImageSourcePropType;
  poster: ImageSourcePropType;
  carousel: ImageSourcePropType | null;
};

export const SEASONS: Record<SeasonKey, SeasonConfig> = {
  detty: {
    particles: { items: ['🎉', '✨', '🎊'], color: '#FFD700', count: 8 },
    overlay: require('../assets/overlay_detty_december.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_detty_december_poster.webp') as ImageSourcePropType,
    carousel: require('../assets/overlay_detty_december.webp') as ImageSourcePropType,
  },
  christmas: {
    particles: { items: ['❄️', '⛄', '🎄'], color: '#A0D8EF', count: 10 },
    overlay: require('../assets/overlay_christmas.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_christmas_poster.webp') as ImageSourcePropType,
    carousel: require('../assets/overlay_christmas.webp') as ImageSourcePropType,
  },
  newYear: {
    particles: { items: ['🎆', '🎇', '✨'], color: '#FFD700', count: 6 },
    overlay: require('../assets/overlay_new_year.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_new_year_poster.webp') as ImageSourcePropType,
    carousel: require('../assets/overlay_new_year.webp') as ImageSourcePropType,
  },
  eidFitr: {
    particles: { items: ['🌙', '⭐', '✨'], color: '#87CEEB', count: 6 },
    overlay: require('../assets/overlay_eid_al_fitr.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_eid_al_fitr_poster.webp') as ImageSourcePropType,
    carousel: null,
  },
  eidAdha: {
    particles: { items: ['🌙', '⭐', '✨'], color: '#87CEEB', count: 6 },
    overlay: require('../assets/overlay_eid_al_adha.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_eid_al_adha_poster.webp') as ImageSourcePropType,
    carousel: null,
  },
  easter: {
    particles: { items: ['🐣', '🥚', '🌷'], color: '#98FB98', count: 6 },
    overlay: require('../assets/overlay_easter.webp') as ImageSourcePropType,
    poster: require('../assets/overlay_easter_poster.webp') as ImageSourcePropType,
    carousel: null,
  },
};

// Fallback rows using month-day format (MM-DD) for year-agnostic seasons
// For Eid (moon-based), these are approximate and should be updated in Supabase each year
export const DEFAULT_ROWS: SeasonRow[] = [
  { key: 'detty', start: '12-01', end: '12-19' },
  { key: 'christmas', start: '12-20', end: '12-26' },
  { key: 'newYear', start: '12-27', end: '01-05' },
  { key: 'eidFitr', start: '03-09', end: '03-11' }, // Approximate, update in Supabase
  { key: 'easter', start: '03-26', end: '03-29' },
  { key: 'eidAdha', start: '05-16', end: '05-18' }, // Approximate, update in Supabase
];

// Lagos is UTC+1 all year.
export const lagosToday = () =>
  new Date(Date.now() + 3600000).toISOString().slice(0, 10);

// Convert MM-DD to day of year (1-366) for comparison
const monthDayToDayOfYear = (monthDay: string): number => {
  const [month, day] = monthDay.split('-').map(Number);
  const date = new Date(2000, month - 1, day); // Use leap year to handle Feb 29
  const start = new Date(2000, 0, 1);
  return Math.floor((date.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
};

// Check if a day of year is within a range (handles year boundaries)
const isDayOfYearInRange = (dayOfYear: number, start: string, end: string): boolean => {
  const startDay = monthDayToDayOfYear(start);
  const endDay = monthDayToDayOfYear(end);

  if (startDay <= endDay) {
    // Normal range within same year
    return dayOfYear >= startDay && dayOfYear <= endDay;
  } else {
    // Range crosses year boundary (e.g., Dec 27 to Jan 5)
    return dayOfYear >= startDay || dayOfYear <= endDay;
  }
};

export const activeKey = (rows: SeasonRow[]) => {
  const today = lagosToday();
  const [year, month, day] = today.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const startOfYear = new Date(year, 0, 1);
  const dayOfYear = Math.floor((date.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  return rows.find(r => isDayOfYearInRange(dayOfYear, r.start, r.end))?.key ?? null;
};
