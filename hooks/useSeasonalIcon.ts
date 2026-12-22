import { useEffect } from 'react';
import { Platform } from 'react-native';
import { getCurrentSeason } from '@/utils/seasonalConfig';

/**
 * Hook to dynamically change Android app icon based on season
 * iOS does not support dynamic icon changes, so this only works on Android
 */
export function useSeasonalIcon() {
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const updateIcon = async () => {
      try {
        const season = getCurrentSeason();
        
        // Only update if we have a seasonal season
        if (season === 'default') return;

        // Import React Native modules dynamically to avoid issues on iOS
        const NativeModules = require('react-native').NativeModules;
        
        if (NativeModules?.AppIconSwitcher) {
          const aliasName = season === 'christmas' 
            ? 'com.charterkeke.mobile.MainActivity-Christmas'
            : season === 'new_year'
            ? 'com.charterkeke.mobile.MainActivity-NewYear'
            : season === 'easter'
            ? 'com.charterkeke.mobile.MainActivity-Easter'
            : season === 'eid_al_adha'
            ? 'com.charterkeke.mobile.MainActivity-EidAlAdha'
            : season === 'eid_al_fitr'
            ? 'com.charterkeke.mobile.MainActivity-EidAlFitr'
            : 'com.charterkeke.mobile.MainActivity';
          
          await NativeModules.AppIconSwitcher.setAppIcon(aliasName);
          console.log(`[SeasonalIcon] Changed app icon to ${season}`);
        }
      } catch (error) {
        console.warn('[SeasonalIcon] Failed to change app icon:', error);
      }
    };

    updateIcon();
  }, []);
}
