import { apiService } from '@/services/api';

/**
 * Ride handover ("drop this ride, let another driver take it").
 *
 * A driver who has accepted a ride cannot cancel it. Inside the same free
 * window the rider has (5 minutes from acceptance) they can instead ask for a
 * handover. The request is broadcast to every other online driver; the first to
 * accept takes the ride over and the previous driver goes back online.
 */

export const HANDOVER_WINDOW_MS = 5 * 60 * 1000;

export interface HandoverRequest {
  id: string;
  rideId: string;
  reason: string;
  requestedAt: string;
  expiresAt: string;
  secondsRemaining: number;
  ride: {
    id: string;
    pickupZone: string | null;
    destinationZone: string | null;
    pickupAddress: string | null;
    destinationAddress: string | null;
    fareAmount: number;
    rideType: string | null;
    distanceKm: number | null;
  };
}

export interface HandoverResult {
  success: boolean;
  message: string;
  code?: string;
  request?: any;
  rideId?: string | null;
}

function messageOf(error: any, fallback: string) {
  return (
    error?.response?.data?.message ||
    error?.response?.data?.error ||
    error?.message ||
    fallback
  );
}

/** Seconds left in the handover window, from the ride's acceptance time. */
export function handoverSecondsRemaining(acceptedAt?: string | null): number {
  if (!acceptedAt) return 0;
  const accepted = new Date(acceptedAt).getTime();
  if (!Number.isFinite(accepted)) return 0;
  return Math.max(0, Math.floor((accepted + HANDOVER_WINDOW_MS - Date.now()) / 1000));
}

export function formatHandoverCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

/** Ask for this ride to be handed to another driver. */
export async function requestHandover(rideId: string, reason: string): Promise<HandoverResult> {
  try {
    const response = await apiService.post<any>(`/driver/rides/${rideId}/drop-request`, { reason });
    return {
      success: true,
      message: response?.message || 'Handover requested. Nearby drivers have been notified.',
      code: response?.code,
      request: response?.request ?? null,
    };
  } catch (error: any) {
    return {
      success: false,
      message: messageOf(error, 'Could not request a handover. Please try again.'),
      code: error?.response?.data?.code,
    };
  }
}

/** Withdraw a handover request the driver already made. */
export async function withdrawHandover(rideId: string): Promise<HandoverResult> {
  try {
    const response = await apiService.delete<any>(`/driver/rides/${rideId}/drop-request`);
    return { success: true, message: response?.message || 'Handover request withdrawn' };
  } catch (error: any) {
    return {
      success: false,
      message: messageOf(error, 'Could not withdraw the request. Please try again.'),
    };
  }
}

/** Is there already an open handover request for this ride? */
export async function fetchHandoverStatus(rideId: string): Promise<{
  hasOpenRequest: boolean;
  request: any | null;
}> {
  try {
    const response = await apiService.get<any>(`/driver/rides/${rideId}/drop-request`);
    return {
      hasOpenRequest: Boolean(response?.hasOpenRequest),
      request: response?.request ?? null,
    };
  } catch {
    return { hasOpenRequest: false, request: null };
  }
}

/** Open handovers this driver may take. Never throws — the home screen polls it. */
export async function fetchOpenHandovers(): Promise<HandoverRequest[]> {
  try {
    const response = await apiService.get<any>('/driver/ride-change-requests');
    const requests = Array.isArray(response?.requests) ? response.requests : [];
    return requests as HandoverRequest[];
  } catch {
    return [];
  }
}

/** Take over a ride another driver handed over. */
export async function acceptHandover(requestId: string): Promise<HandoverResult> {
  try {
    const response = await apiService.post<any>(
      `/driver/ride-change-requests/${requestId}/accept`,
      {}
    );
    return {
      success: true,
      message: response?.message || 'Ride taken over. Head to the pickup point.',
      rideId: response?.rideId ?? null,
    };
  } catch (error: any) {
    return {
      success: false,
      message: messageOf(error, 'Could not take this ride. It may have been taken already.'),
      code: error?.response?.data?.code,
    };
  }
}
