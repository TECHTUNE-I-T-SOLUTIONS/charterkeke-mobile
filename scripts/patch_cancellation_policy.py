import os

path = 'd:/Codes/charter-keke-web/lib/cancellation-policy.ts'
with open(path, 'r', encoding='utf-8') as f:
    text = f.read()

# Make resolveAcceptedAt robust to UTC/Lagos offsets, timezone missing Z, etc.
old_func = '''export function resolveAcceptedAt(ride: CancellableRide): number | null {
  const candidates = [
    ride.accepted_at,
    ride.metadata?.accepted_at,
    ride.metadata?.driver_accepted_at,
  ]
  for (const candidate of candidates) {
    if (!candidate) continue
    const time = new Date(candidate).getTime()
    if (Number.isFinite(time)) return time
  }
  return null
}'''

new_func = '''export function parseNormalizedTimestamp(candidate?: unknown): number | null {
  if (!candidate) return null;
  if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
  if (typeof candidate !== "string") return null;
  const str = candidate.trim();
  if (!str) return null;
  // If string has date + time without timezone (e.g. YYYY-MM-DDTHH:mm:ss or space separated),
  // standardize it so JS Date doesn't treat local vs UTC unpredictably.
  let iso = str;
  if (!iso.endsWith("Z") && !iso.includes("+") && !iso.match(/-\d{2}:\d{2}$/)) {
    iso = iso.replace(" ", "T") + "Z";
  }
  const time = new Date(iso).getTime();
  if (Number.isFinite(time)) return time;
  const fallback = new Date(str).getTime();
  return Number.isFinite(fallback) ? fallback : null;
}

export function resolveAcceptedAt(ride: CancellableRide): number | null {
  const candidates = [
    ride.accepted_at,
    ride.metadata?.accepted_at,
    ride.metadata?.driver_accepted_at,
  ]
  for (const candidate of candidates) {
    const time = parseNormalizedTimestamp(candidate)
    if (time !== null) return time
  }
  return null
}'''

if old_func in text:
    text = text.replace(old_func, new_func, 1)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    print("SUCCESS: cancellation-policy.ts updated")
else:
    print("WARNING: old_func not found in cancellation-policy.ts")
