import AsyncStorage from '@react-native-async-storage/async-storage';
import { secureStorage, AUTH_TOKEN_KEY } from './authStorage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { apiService } from '@/services/api';

const CONSENT_KEY = '@charter_keke_experience_consent_v1';
const MIGRATED_CONSENT_KEY = '@charter_keke_experience_consent_v2';
const QUEUE_KEY = '@charter_keke_experience_queue_v1';
const REVOCATION_KEY = '@charter_keke_experience_revocation_pending_v1';
const MAX_QUEUED_EVENTS = 30;
const recentErrors = new Map<string, number>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let flushInProgress = false;
let consentCache: boolean | null | undefined;

export type ExperienceEvent = {
  id: string;
  type: 'error' | 'screen_view' | 'task_success' | 'task_failure' | 'feedback';
  occurredAt: string;
  screen?: string;
  action?: string;
  durationMs?: number;
  errorName?: string;
  message?: string;
  stack?: string;
  feedback?: string;
  appVersion?: string;
  platform: string;
};

const cleanText = (value: unknown, limit: number) => String(value ?? '')
  .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
  .replace(/\b(?:\+?\d[\d ()-]{7,}\d)\b/g, '[phone]')
  .replace(/([?&](?:token|key|secret|reference|authorization)=)[^&\s]+/gi, '$1[redacted]')
  .slice(0, limit);

const eventId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export async function getExperienceConsent(): Promise<boolean | null> {
  if (consentCache !== undefined) return consentCache;
  try {
    const value = await AsyncStorage.getItem(CONSENT_KEY);
    if (value !== null) {
      consentCache = value === 'granted';
      return consentCache;
    }
    // Migrate a decision made while the newer consent key was active.
    const migratedValue = await AsyncStorage.getItem(MIGRATED_CONSENT_KEY);
    if (migratedValue !== null) {
      await AsyncStorage.setItem(CONSENT_KEY, migratedValue);
      await AsyncStorage.removeItem(MIGRATED_CONSENT_KEY);
      consentCache = migratedValue === 'granted';
      return consentCache;
    }
    // No saved decision exists, so do not upload events queued by an older install.
    await AsyncStorage.removeItem(QUEUE_KEY);
    consentCache = null;
    return consentCache;
  } catch {
    return false;
  }
}

export async function setExperienceConsent(granted: boolean): Promise<void> {
  const previous = await AsyncStorage.getItem(CONSENT_KEY).catch(() => null);
  const migratedPrevious = await AsyncStorage.getItem(MIGRATED_CONSENT_KEY).catch(() => null);
  await AsyncStorage.setItem(CONSENT_KEY, granted ? 'granted' : 'denied');
  consentCache = granted;
  await AsyncStorage.removeItem(MIGRATED_CONSENT_KEY).catch(() => undefined);
  if (granted) void flushExperienceQueue();
  else {
    await AsyncStorage.removeItem(QUEUE_KEY);
    if (previous === 'granted' || migratedPrevious === 'granted') {
      await AsyncStorage.setItem(REVOCATION_KEY, '1');
      void retryConsentRevocation();
    }
  }
}

async function retryConsentRevocation(): Promise<void> {
  try {
    if (await AsyncStorage.getItem(REVOCATION_KEY)) {
      await apiService.delete('/mobile/experience/reports');
      await AsyncStorage.removeItem(REVOCATION_KEY);
    }
  } catch {
    // Retry when the app returns to the foreground.
  }
}

function createEvent(input: Omit<ExperienceEvent, 'id' | 'occurredAt' | 'appVersion' | 'platform'>): ExperienceEvent {
  return {
    id: eventId(),
    occurredAt: new Date().toISOString(),
    appVersion: Constants.expoConfig?.version || Constants.nativeAppVersion || 'unknown',
    platform: Platform.OS,
    ...input,
    screen: input.screen ? cleanText(input.screen, 80) : undefined,
    action: input.action ? cleanText(input.action, 80) : undefined,
    errorName: input.errorName ? cleanText(input.errorName, 100) : undefined,
    message: input.message ? cleanText(input.message, 1000) : undefined,
    stack: input.stack ? cleanText(input.stack, 5000) : undefined,
    feedback: input.feedback ? cleanText(input.feedback, 800) : undefined,
  };
}

async function enqueue(event: ExperienceEvent): Promise<void> {
  if (!(await getExperienceConsent())) return;
  try {
    const stored = await AsyncStorage.getItem(QUEUE_KEY);
    const queue: ExperienceEvent[] = stored ? JSON.parse(stored) : [];
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify([...queue, event].slice(-MAX_QUEUED_EVENTS)));
  } catch {
    // Reporting must never interfere with app functionality.
  }
  if (event.type === 'error' || event.type === 'task_failure' || event.type === 'feedback') {
    // Only flush non-auth-related errors immediately; auth-related errors will be handled on login
    await flushExperienceQueue();
  } else {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flushExperienceQueue(), 3000);
  }
}

export async function flushExperienceQueue(): Promise<void> {
  if (flushInProgress) return;
  if (!(await getExperienceConsent())) {
    await retryConsentRevocation();
    return;
  }
  // The reports endpoint is authenticated. After logout there is no session left,
  // so skip the send (the queue is kept for the next login) instead of firing a 401.
  if (!(await secureStorage.getItem(AUTH_TOKEN_KEY))) return;
  flushInProgress = true;
  try {
    const stored = await AsyncStorage.getItem(QUEUE_KEY);
    if (!stored) return;
    const queue: ExperienceEvent[] = JSON.parse(stored);
    if (!Array.isArray(queue) || queue.length === 0) return;
    const batch = queue.slice(0, 15);
    await apiService.post('/mobile/experience/reports', { events: batch, consent: true });
    const latest = await AsyncStorage.getItem(QUEUE_KEY);
    const latestQueue: ExperienceEvent[] = latest ? JSON.parse(latest) : [];
    const sentIds = new Set(batch.map((event) => event.id));
    const remaining = latestQueue.filter((event) => !sentIds.has(event.id));
    if (remaining.length) await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    else await AsyncStorage.removeItem(QUEUE_KEY);
    if (remaining.length) {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(() => void flushExperienceQueue(), 1000);
    }
  } catch {
    // Keep the bounded queue for the next foreground/network opportunity.
  } finally {
    flushInProgress = false;
  }
}

export async function reportAppError(error: unknown, screen: string, action = 'unhandled_error'): Promise<void> {
  const value = error instanceof Error ? error : new Error(String(error));
  const fingerprint = `${screen}:${value.name}:${value.message}`;
  const now = Date.now();
  if (now - (recentErrors.get(fingerprint) || 0) < 30_000) return;
  recentErrors.set(fingerprint, now);
  if (recentErrors.size > 50) {
    for (const [key, timestamp] of recentErrors) if (now - timestamp > 30_000) recentErrors.delete(key);
  }
  await enqueue(createEvent({
    type: 'error', screen, action, errorName: value.name, message: value.message, stack: value.stack,
  }));
}

export async function recordExperience(
  type: ExperienceEvent['type'],
  screen: string,
  action: string,
  durationMs?: number,
  feedback?: string,
): Promise<void> {
  await enqueue(createEvent({ type, screen, action, durationMs: durationMs ? Math.round(durationMs) : undefined, feedback }));
}

export async function submitExperienceHealthCheck(): Promise<boolean> {
  if (!(await getExperienceConsent())) return false;

  try {
    const stored = await AsyncStorage.getItem(QUEUE_KEY);
    const queued: ExperienceEvent[] = stored ? JSON.parse(stored) : [];
    const events = Array.isArray(queued) ? queued.slice(-MAX_QUEUED_EVENTS) : [];
    const counts = events.reduce<Record<string, number>>((result, event) => {
      result[event.type] = (result[event.type] || 0) + 1;
      return result;
    }, {});
    const errors = events
      .filter((event) => event.type === 'error' || event.type === 'task_failure')
      .slice(-5)
      .map((event) => ({
        occurredAt: event.occurredAt,
        screen: event.screen,
        action: event.action,
        errorName: event.errorName,
        message: event.message,
        stack: event.stack?.slice(0, 1200),
      }));
    const details = JSON.stringify({
      kind: 'user_requested_mobile_health_check',
      generatedAt: new Date().toISOString(),
      appVersion: Constants.expoConfig?.version || Constants.nativeAppVersion || 'unknown',
      platform: Platform.OS,
      queuedEventCount: events.length,
      eventCounts: counts,
      recentErrors: errors,
      note: 'The server will combine this report with recent consented experience events for this account.',
    }, null, 2);
    const report = createEvent({
      type: 'error',
      screen: 'privacy-settings',
      action: 'user_initiated_health_check',
      errorName: 'MobileExperienceHealthCheck',
      message: `User requested an app health check. ${events.length} locally queued experience event(s) were summarized.`,
      stack: details,
    });

    await apiService.post('/mobile/experience/reports', { events: [report], consent: true, healthCheck: true });
    return true;
  } catch {
    return false;
  }
}
