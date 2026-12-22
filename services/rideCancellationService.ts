import { apiService } from '@/services/api';
import { parseUtcDate } from '@/utils/formatting';

/**
 * Ride cancellation service
 * -------------------------
 * One place for the rider cancellation rules, the countdown and the API calls.
 * Screens use `evaluateCancellation` for an instant local answer (so the gate
 * and countdown never flicker) and `fetchCancellationStatus` to reconcile with
 * the server clock, which is the authority on whether a fee applies.
 */

export const FREE_CANCEL_AFTER_ACCEPT_MS = 5 * 60 * 1000;
export const CANCELLATION_PENALTY_PERCENT = 30;

export type CancelStatus = 'free' | 'penalty' | 'not_allowed';

export type CancellationCode =
  | 'free_before_accept'
  | 'free_within_window'
  | 'penalty'
  | 'not_cancellable'
  | 'already_terminal';

export interface CancellationDecision {
  allowed: boolean;
  isFree: boolean;
  feeAmount: number;
  feePercent: number;
  code: CancellationCode;
  message: string;
  freeWindowEndsAt: string | null;
  secondsRemainingInFreeWindow: number;
  minutesSinceAcceptance: number | null;
}

export interface CancellableRideLike {
  status?: string | null;
  fare_amount?: number | string | null;
  accepted_at?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
  metadata?: Record<string, any> | null;
}

export interface CancelRideResult {
  success: boolean;
  message: string;
  cancellationFee: number;
  feeWaived: boolean;
  penaltyRecorded: boolean;
  pendingCancellationPenalty: number;
  cancellation: CancellationDecision | null;
}

const TERMINAL_STATUSES = ['completed', 'cancelled', 'in_progress', 'started'];

function toNumber(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function resolveAcceptedAt(ride: CancellableRideLike | null | undefined): number | null {
  if (!ride) return null;
  const candidates = [
    ride.accepted_at,
    ride.metadata?.accepted_at,
    ride.metadata?.driver_accepted_at,
  ];
  for (const candidate of candidates) {
    const parsed = parseUtcDate(candidate);
    if (parsed !== null) return parsed;
  }
  return null;
}

/**
 * Local mirror of the server policy. Used for the live countdown and the
 * button state; the server re-checks everything when the cancel is submitted.
 */
export function evaluateCancellation(
  ride: CancellableRideLike | null | undefined,
  now: number = Date.now()
): CancellationDecision {
  if (!ride) {
    return {
      allowed: false,
      isFree: false,
      feeAmount: 0,
      feePercent: 0,
      code: 'not_cancellable',
      message: 'Ride not loaded yet',
      freeWindowEndsAt: null,
      secondsRemainingInFreeWindow: 0,
      minutesSinceAcceptance: null,
    };
  }

  const status = String(ride.status || '').toLowerCase();
  const fare = toNumber(ride.fare_amount);

  if (TERMINAL_STATUSES.includes(status)) {
    return {
      allowed: false,
      isFree: false,
      feeAmount: 0,
      feePercent: 0,
      code: 'already_terminal',
      message:
        status === 'in_progress' || status === 'started'
          ? 'This ride has already started and can no longer be cancelled'
          : `This ride is already ${status}`,
      freeWindowEndsAt: null,
      secondsRemainingInFreeWindow: 0,
      minutesSinceAcceptance: null,
    };
  }

  const acceptedAt = resolveAcceptedAt(ride);

  if (!acceptedAt) {
    return {
      allowed: true,
      isFree: true,
      feeAmount: 0,
      feePercent: 0,
      code: 'free_before_accept',
      message: 'Free cancellation — no driver has accepted this ride yet',
      freeWindowEndsAt: null,
      secondsRemainingInFreeWindow: 0,
      minutesSinceAcceptance: null,
    };
  }

  const elapsedMs = Math.max(0, now - acceptedAt);
  const remainingMs = FREE_CANCEL_AFTER_ACCEPT_MS - elapsedMs;
  const minutesSinceAcceptance = Math.round((elapsedMs / 60000) * 10) / 10;

  if (remainingMs > 0) {
    return {
      allowed: true,
      isFree: true,
      feeAmount: 0,
      feePercent: 0,
      code: 'free_within_window',
      message: 'Free cancellation — you are still inside the free window',
      freeWindowEndsAt: new Date(acceptedAt + FREE_CANCEL_AFTER_ACCEPT_MS).toISOString(),
      secondsRemainingInFreeWindow: Math.ceil(remainingMs / 1000),
      minutesSinceAcceptance,
    };
  }

  return {
    allowed: true,
    isFree: false,
    feeAmount: Math.round(fare * (CANCELLATION_PENALTY_PERCENT / 100) * 100) / 100,
    feePercent: CANCELLATION_PENALTY_PERCENT,
    code: 'penalty',
    message: `The free cancellation window has closed. A ${CANCELLATION_PENALTY_PERCENT}% cancellation fee applies`,
    freeWindowEndsAt: null,
    secondsRemainingInFreeWindow: 0,
    minutesSinceAcceptance,
  };
}

export function cancelStatusOf(decision: CancellationDecision): CancelStatus {
  if (!decision.allowed) return 'not_allowed';
  return decision.isFree ? 'free' : 'penalty';
}

/** mm:ss for the free-window countdown. */
export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

const statusCache = new Map<string, { decision: CancellationDecision; fetchedAt: number }>();
const STATUS_TTL_MS = 15 * 1000;
// Set once the API answers 404/405/501 for the status endpoint, so we stop
// retrying a route the deployed backend does not have.
let statusEndpointUnsupported = false;

/**
 * Server-authoritative cancellation gate for a ride. Cached for a few seconds
 * so both the details and active-ride screens can ask without extra latency.
 */
export async function fetchCancellationStatus(
  rideId: string,
  options?: { force?: boolean }
): Promise<{ decision: CancellationDecision; pendingCancellationPenalty: number } | null> {
  if (!rideId) return null;

  const cached = statusCache.get(rideId);
  if (!options?.force && cached && Date.now() - cached.fetchedAt < STATUS_TTL_MS) {
    return { decision: cached.decision, pendingCancellationPenalty: 0 };
  }

  // The server gate is an optimisation: the local policy already computes the
  // same answer from the ride row. If the deployed API does not expose the GET
  // (404/405/501 — e.g. an older build), stop asking for the rest of the
  // session instead of logging an error on every screen open.
  if (statusEndpointUnsupported) return null;

  try {
    const response = await apiService.get<any>(`/rides/${rideId}/cancel`, { silent: true });
    const decision: CancellationDecision | null = response?.cancellation ?? null;
    if (!decision) return null;
    statusCache.set(rideId, { decision, fetchedAt: Date.now() });
    return {
      decision,
      pendingCancellationPenalty: toNumber(response?.pendingCancellationPenalty),
    };
  } catch (error: any) {
    const status = error?.status ?? error?.response?.status;
    if (status === 404 || status === 405 || status === 501) {
      statusEndpointUnsupported = true;
      console.warn(
        '[RideCancellation] Server status endpoint unavailable — using the local cancellation policy.'
      );
      return null;
    }
    // A failed status check must never block the screen — the local policy stands in.
    console.warn('[RideCancellation] status check failed:', error?.message || error);
    return null;
  }
}

export function clearCancellationStatusCache(rideId?: string) {
  if (rideId) statusCache.delete(rideId);
  else statusCache.clear();
}

/**
 * Cancels a ride. The server decides the fee; the returned amount is what was
 * actually recorded, so the screen can tell the rider exactly what they owe.
 */
export async function cancelRide(
  rideId: string,
  options?: { reason?: string; waiver?: boolean }
): Promise<CancelRideResult> {
  const response = await apiService.post<any>(`/rides/${rideId}/cancel`, {
    reason: options?.reason || 'User cancelled',
    waiver: options?.waiver === true,
  });

  clearCancellationStatusCache(rideId);

  return {
    success: Boolean(response?.success),
    message: response?.message || 'Ride cancelled successfully',
    cancellationFee: toNumber(response?.cancellationFee),
    feeWaived: Boolean(response?.feeWaived),
    penaltyRecorded: Boolean(response?.penaltyRecorded),
    pendingCancellationPenalty: toNumber(response?.pendingCancellationPenalty),
    cancellation: response?.cancellation ?? null,
  };
}

/** Human-readable confirmation line shown after a cancellation. */
export function describeCancellationResult(result: CancelRideResult): string {
  if (result.cancellationFee > 0) {
    return `A ₦${result.cancellationFee.toLocaleString()} cancellation fee has been added to your next ride.`;
  }
  if (result.feeWaived) {
    return 'No cancellation fee was charged.';
  }
  return 'No cancellation fee was charged — you cancelled inside the free window.';
}
