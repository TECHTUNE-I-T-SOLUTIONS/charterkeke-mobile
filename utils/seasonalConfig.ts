/**
 * Seasonal Configuration System
 * Handles seasonal app icons, overlays, and carousel content
 */

import React from 'react';
import { ImageSourcePropType } from 'react-native';

export type Season = 'christmas' | 'new_year' | 'easter' | 'eid_al_adha' | 'eid_al_fitr' | 'default';

export interface SeasonalConfig {
  season: Season;
  overlay: {
    webp: ImageSourcePropType;
    gif?: ImageSourcePropType;
    poster?: ImageSourcePropType;
  };
  carousel: {
    webp: ImageSourcePropType;
    gif?: ImageSourcePropType;
    poster?: ImageSourcePropType;
  };
  androidIcon: string;
  iosIcon: string;
}

/**
 * Get current season based on date
 */
export function getCurrentSeason(): Season {
  const now = new Date();
  const month = now.getMonth(); // 0-11 (January = 0)
  const day = now.getDate();

  // Christmas season: December 15 - December 31
  if (month === 11 && day >= 15) {
    return 'christmas';
  }

  // New Year season: January 1 - January 7
  if (month === 0 && day <= 7) {
    return 'new_year';
  }

  // Easter: Variable date (approximately March/April)
  // For simplicity, we'll use a fixed range around typical Easter dates
  // Easter 2026: April 5, 2026
  if (month === 3 && day >= 1 && day <= 15) {
    return 'easter';
  }

  // Eid al-Fitr 2026: Approximately March 30 (estimated)
  // Show for a week around the date
  if (month === 2 && day >= 25 && day <= 31) {
    return 'eid_al_fitr';
  }

  // Eid al-Adha 2026: Approximately June 6 (estimated)
  // Show for a week around the date
  if (month === 5 && day >= 3 && day <= 9) {
    return 'eid_al_adha';
  }

  return 'default';
}

/**
 * Get seasonal configuration for current season
 */
export function getSeasonalConfig(): SeasonalConfig {
  const season = getCurrentSeason();

  const configs: Record<Season, SeasonalConfig> = {
    christmas: {
      season: 'christmas',
      overlay: {
        webp: require('../assets/overlay_christmas.webp') as ImageSourcePropType,
        gif: require('../assets/overlay_christmas.gif') as ImageSourcePropType,
        poster: require('../assets/overlay_christmas_poster.webp') as ImageSourcePropType,
      },
      carousel: {
        webp: require('../assets/overlay_detty_december.webp') as ImageSourcePropType,
        gif: require('../assets/overlay_detty_december.gif') as ImageSourcePropType,
        poster: require('../assets/overlay_detty_december_poster.webp') as ImageSourcePropType,
      },
      androidIcon: '../assets/icon_1024_december.png',
      iosIcon: '../assets/ios-app-icon-1024_december.png',
    },
    new_year: {
      season: 'new_year',
      overlay: {
        webp: require('../assets/overlay_new_year.webp') as ImageSourcePropType,
        gif: require('../assets/overlay_new_year.gif') as ImageSourcePropType,
        poster: require('../assets/overlay_new_year_poster.webp') as ImageSourcePropType,
      },
      carousel: {
        webp: require('../assets/overlay_new_year.webp') as ImageSourcePropType,
        gif: require('../assets/overlay_new_year.gif') as ImageSourcePropType,
        poster: require('../assets/overlay_new_year_poster.webp') as ImageSourcePropType,
      },
      androidIcon: '../assets/icon_1024_december.png',
      iosIcon: '../assets/ios-app-icon-1024_december.png',
    },
    easter: {
      season: 'easter',
      overlay: {
        webp: require('../assets/overlay_easter.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_easter_poster.webp') as ImageSourcePropType,
      },
      carousel: {
        webp: require('../assets/overlay_easter.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_easter_poster.webp') as ImageSourcePropType,
      },
      androidIcon: '../assets/icon_1024_december.png',
      iosIcon: '../assets/ios-app-icon-1024_december.png',
    },
    eid_al_adha: {
      season: 'eid_al_adha',
      overlay: {
        webp: require('../assets/overlay_eid_al_adha.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_eid_al_adha_poster.webp') as ImageSourcePropType,
      },
      carousel: {
        webp: require('../assets/overlay_eid_al_adha.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_eid_al_adha_poster.webp') as ImageSourcePropType,
      },
      androidIcon: '../assets/icon_1024_december.png',
      iosIcon: '../assets/ios-app-icon-1024_december.png',
    },
    eid_al_fitr: {
      season: 'eid_al_fitr',
      overlay: {
        webp: require('../assets/overlay_eid_al_fitr.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_eid_al_fitr_poster.webp') as ImageSourcePropType,
      },
      carousel: {
        webp: require('../assets/overlay_eid_al_fitr.webp') as ImageSourcePropType,
        poster: require('../assets/overlay_eid_al_fitr_poster.webp') as ImageSourcePropType,
      },
      androidIcon: '../assets/icon_1024_december.png',
      iosIcon: '../assets/ios-app-icon-1024_december.png',
    },
    default: {
      season: 'default',
      overlay: {
        webp: null as any, // No overlay in default season
      },
      carousel: {
        webp: null as any, // Use default carousel
      },
      androidIcon: '../assets/charter keke.png',
      iosIcon: '../assets/ios-app-icon-1024.png',
    },
  };

  return configs[season];
}

/**
 * Check if overlay should be shown
 */
export function shouldShowOverlay(): boolean {
  const config = getSeasonalConfig();
  return config.season !== 'default' && !!config.overlay.webp;
}

/**
 * Check if carousel should use seasonal content
 */
export function shouldUseSeasonalCarousel(): boolean {
  const config = getSeasonalConfig();
  return config.season !== 'default' && !!config.carousel.webp;
}
