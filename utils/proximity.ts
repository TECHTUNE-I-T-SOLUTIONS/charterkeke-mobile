/**
 * Proximity / geofence helpers for driver arrival checks.
 *
 * Why this file exists: the driver app used to compare a raw GPS fix against a
 * raw ride coordinate with a hard-coded threshold and no tolerance for GPS
 * error. On iOS a fix can be 300–1500 m off (especially indoors, in a vehicle,
 * or right after the app is opened), so a driver standing on the dropoff point
 * was told they were "1.2 km away" and could not complete the trip.
 *
 * Rules encoded here:
 *  - A coordinate is only trusted if it is a real, in-range, non-null pair.
 *    `Number(null)` is 0 and `Number('')` is 0, which used to turn a missing
 *    column into (0, 0) — the Gulf of Guinea, ~4000 km from Lagos.
 *  - The tolerance is 500 m (the 400–500 m flex the ops team asked for).
 *  - The device's own reported accuracy is subtracted from the measured
 *    distance (capped, so a 2 km "accuracy" cannot wave anything through).
 */

export type LatLng = { latitude: number; longitude: number };

/** Base flex allowed between the driver and the target point. */
export const PROXIMITY_TOLERANCE_M = 500;

/** How much of the device's reported accuracy we forgive, at most. */
export const MAX_ACCURACY_ALLOWANCE_M = 300;

/** A fix older than this is not used to block a driver. */
export const MAX_FIX_AGE_MS = 60 * 1000;

/** A fix with worse accuracy than this is treated as "no fix". */
export const MAX_USABLE_ACCURACY_M = 2000;

/**
 * True only for a real coordinate. Rejects NaN, null-ish values that coerce to
 * 0, out-of-range numbers, and the (0, 0) null island.
 */
export function isValidCoordinate(latitude: unknown, longitude: unknown): boolean {
  const lat = typeof latitude === 'number' ? latitude : Number(latitude);
  const lng = typeof longitude === 'number' ? longitude : Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

/** Haversine distance in metres. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);

  // Clamp so a floating-point overshoot cannot produce sqrt of a negative.
  const clamped = Math.min(1, Math.max(0, h));

  return 2 * R * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
}

export interface ProximityResult {
  /** Raw measured distance in metres. */
  distanceM: number;
  /** Distance after forgiving the device's accuracy. */
  effectiveDistanceM: number;
  /** The tolerance that was applied, in metres. */
  toleranceM: number;
  /** True when the driver counts as being at the target. */
  withinTolerance: boolean;
}

/**
 * Compare a driver fix against a target point.
 *
 * `accuracyM` is the fix's own accuracy radius. We subtract it (capped) from
 * the measured distance, so a driver with a poor fix is not punished for the
 * device's error — but a genuinely far driver still fails.
 */
export function evaluateProximity(params: {
  from: LatLng;
  to: LatLng;
  toleranceM?: number;
  accuracyM?: number | null;
}): ProximityResult {
  const toleranceM = params.toleranceM ?? PROXIMITY_TOLERANCE_M;
  const distance = distanceMeters(params.from, params.to);

  const rawAccuracy = Number(params.accuracyM);
  const accuracy = Number.isFinite(rawAccuracy) && rawAccuracy > 0 ? rawAccuracy : 0;
  const allowance = Math.min(accuracy, MAX_ACCURACY_ALLOWANCE_M);

  const effectiveDistanceM = Math.max(0, distance - allowance);

  return {
    distanceM: distance,
    effectiveDistanceM,
    toleranceM,
    withinTolerance: effectiveDistanceM <= toleranceM,
  };
}

/** "320 m" / "1.2 km" — for driver-facing copy. */
export function formatDistance(meters: number): string {
  const safe = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (safe < 1000) return `${Math.round(safe)} m`;
  return `${(safe / 1000).toFixed(1)} km`;
}

/**
 * Pull a coordinate out of a ride row, trying every shape the API has used.
 *
 * Order matters: explicit numeric columns first, then the nested object, then
 * the "Lat: x, Lng: y" text the booking API writes into the description.
 * Anything that fails validation is skipped rather than returned as (0, 0).
 */
export function coordinateFromRide(
  ride: any,
  kind: 'pickup' | 'dropoff'
): LatLng | null {
  if (!ride) return null;

  const isDropoff = kind === 'dropoff';
  const latKeys = isDropoff
    ? ['dropoff_latitude', 'dropoffLat', 'dropoff_lat', 'destination_latitude', 'destinationLat']
    : ['pickup_latitude', 'pickupLat', 'pickup_lat'];
  const lngKeys = isDropoff
    ? ['dropoff_longitude', 'dropoffLng', 'dropoff_lon', 'destination_longitude', 'destinationLng']
    : ['pickup_longitude', 'pickupLng', 'pickup_lon'];

  // 1. Flat numeric columns.
  for (let i = 0; i < latKeys.length; i += 1) {
    const lat = ride[latKeys[i]];
    const lng = ride[lngKeys[i]];
    if (isValidCoordinate(lat, lng)) {
      return { latitude: Number(lat), longitude: Number(lng) };
    }
  }

  // 2. Nested object (pickup_location / dropoff_location / destination_location).
  const nestedKeys = isDropoff
    ? ['dropoff_location', 'destination_location']
    : ['pickup_location'];
  for (const key of nestedKeys) {
    const nested = ride[key];
    if (!nested) continue;
    const lat = nested.latitude ?? nested.lat;
    const lng = nested.longitude ?? nested.lng ?? nested.lon;
    if (isValidCoordinate(lat, lng)) {
      return { latitude: Number(lat), longitude: Number(lng) };
    }
  }

  // 3. "Lat: 6.5244, Lng: 3.3792" written by the booking API.
  const description = isDropoff
    ? ride.destination_description ?? ride.dropoff_description
    : ride.pickup_description;
  if (typeof description === 'string') {
    const latMatch = description.match(/Lat:\s*(-?\d+(?:\.\d+)?)/i);
    const lngMatch = description.match(/Lng:\s*(-?\d+(?:\.\d+)?)/i);
    if (latMatch && lngMatch) {
      const lat = Number(latMatch[1]);
      const lng = Number(lngMatch[1]);
      if (isValidCoordinate(lat, lng)) {
        return { latitude: lat, longitude: lng };
      }
    }
  }

  return null;
}

/**
 * Normalise a driver fix into a LatLng, rejecting stale or wildly inaccurate
 * readings. Returns null when the fix cannot be trusted for a gate.
 */
export function usableFix(
  location: { latitude?: number; longitude?: number; accuracy?: number | null; timestamp?: number | null } | null | undefined,
  now: number = Date.now()
): { point: LatLng; accuracyM: number } | null {
  if (!location) return null;
  if (!isValidCoordinate(location.latitude, location.longitude)) return null;

  const accuracy = Number(location.accuracy);
  if (Number.isFinite(accuracy) && accuracy > MAX_USABLE_ACCURACY_M) return null;

  const timestamp = Number(location.timestamp);
  if (Number.isFinite(timestamp) && timestamp > 0 && now - timestamp > MAX_FIX_AGE_MS) {
    return null;
  }

  return {
    point: { latitude: Number(location.latitude), longitude: Number(location.longitude) },
    accuracyM: Number.isFinite(accuracy) && accuracy > 0 ? accuracy : 0,
  };
}
