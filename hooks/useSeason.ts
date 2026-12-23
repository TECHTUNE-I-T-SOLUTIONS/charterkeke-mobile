import { useState, useEffect, useCallback } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabaseService } from '@/services/supabase';
import { SeasonKey, SeasonRow, DEFAULT_ROWS, activeKey } from '@/utils/seasons';

const SEASONS_CACHE_KEY = 'seasons-rows-cache';
const SEASONS_CACHE_TIMESTAMP_KEY = 'seasons-rows-cache-timestamp';
const CACHE_DURATION = 24 * 60 * 60 * 1000; // 24 hours

export function useSeason() {
  // Initialize with DEFAULT_ROWS immediately to avoid null season
  const initialSeason = activeKey(DEFAULT_ROWS);
  const [season, setSeason] = useState<SeasonKey | null>(initialSeason);
  const [rows, setRows] = useState<SeasonRow[]>(DEFAULT_ROWS);
  const [loading, setLoading] = useState(false);

  const loadFromCache = useCallback(async () => {
    try {
      const cached = await AsyncStorage.getItem(SEASONS_CACHE_KEY);
      const cachedTimestamp = await AsyncStorage.getItem(
        SEASONS_CACHE_TIMESTAMP_KEY
      );

      if (cached && cachedTimestamp) {
        const timestamp = parseInt(cachedTimestamp, 10);
        const now = Date.now();

        // Use cache if it's less than 24 hours old
        if (now - timestamp < CACHE_DURATION) {
          const parsedRows = JSON.parse(cached) as SeasonRow[];
          setRows(parsedRows);
          setSeason(activeKey(parsedRows));
          return true;
        }
      }
    } catch (error) {
      console.error('Error loading seasons from cache:', error);
    }
    return false;
  }, []);

  const fetchFromSupabase = useCallback(async () => {
    try {
      setLoading(true);
      const { data, error } = await supabaseService.client
        .from('seasons')
        .select('key, start, end') // Supabase auto-escapes reserved keywords
        .order('start', { ascending: true });

      if (error) {
        console.error('Error fetching seasons from Supabase:', error);
        return;
      }

      if (data && data.length > 0) {
        const fetchedRows = data as SeasonRow[];
        setRows(fetchedRows);
        setSeason(activeKey(fetchedRows));

        // Cache the result
        await AsyncStorage.setItem(
          SEASONS_CACHE_KEY,
          JSON.stringify(fetchedRows)
        );
        await AsyncStorage.setItem(
          SEASONS_CACHE_TIMESTAMP_KEY,
          Date.now().toString()
        );
      } else {
        setRows(DEFAULT_ROWS);
        setSeason(activeKey(DEFAULT_ROWS));
      }
    } catch (error) {
      console.error('Error in fetchFromSupabase:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  const checkSeason = useCallback(() => {
    const currentSeason = activeKey(rows);
    setSeason(currentSeason);
  }, [rows]);

  useEffect(() => {
    const initializeSeasons = async () => {
      // Always use DEFAULT_ROWS immediately to avoid null season on first render
      const initialSeason = activeKey(DEFAULT_ROWS);
      setSeason(initialSeason);
      setRows(DEFAULT_ROWS);

      // Then try to load from cache
      const cacheHit = await loadFromCache();

      // Then fetch from Supabase in the background (non-blocking)
      fetchFromSupabase();
    };

    initializeSeasons();
  }, [loadFromCache, fetchFromSupabase]);

  // Re-check season when app returns to foreground
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        checkSeason();
        // Also refresh from Supabase when app becomes active
        fetchFromSupabase();
      }
    };

    const subscription = AppState.addEventListener(
      'change',
      handleAppStateChange
    );

    return () => subscription.remove();
  }, [checkSeason, fetchFromSupabase]);

  return { season, rows, loading };
}
