import { apiService } from '@/services/api';

/**
 * Cashback service
 * ----------------
 * Single entry point for the cashback screen. Keeps a short-lived in-memory
 * cache so re-opening the screen is instant, while `refresh: true` always hits
 * the API. The cache is keyed by the signed-in rider implicitly (the API is
 * session-scoped) and is cleared on sign-out or on demand.
 */

const CACHE_TTL_MS = 30 * 1000;

export type CashbackRewardStatus = 'earned' | 'used' | 'expired' | 'cancelled';

export interface CashbackProgramSummary {
  name: string | null;
  program_type: string | null;
  discount_percentage: number | null;
}

export interface CashbackReward {
  id: string;
  user_id: string;
  program_id: string;
  ride_id: string | null;
  related_ride_id: string | null;
  discount_percentage: number;
  discount_amount: number;
  original_fare_amount: number;
  final_fare_amount: number;
  status: CashbackRewardStatus;
  earned_at: string | null;
  used_at: string | null;
  expires_at: string | null;
  created_at: string | null;
  metadata?: Record<string, any> | null;
  cashback_programs?: CashbackProgramSummary | CashbackProgramSummary[] | null;
}

export interface CashbackHistoryEntry {
  id: string;
  status: CashbackRewardStatus;
  programName: string;
  programType: string | null;
  discountPercentage: number;
  discountAmount: number;
  savedAmount: number | null;
  earnedAt: string | null;
  usedAt: string | null;
  expiresAt: string | null;
  rideId: string | null;
  isExpiredByDate: boolean;
  label: string;
}

export interface CashbackStats {
  total_rides_completed: number;
  total_cashback_earned: number;
  total_cashback_used: number;
  available_cashback_balance: number;
  first_ride_bonus_earned: boolean;
  spin_wheel_plays_count: number;
  pending_cancellation_penalty: number;
}

export interface CashbackOverview {
  stats: CashbackStats;
  availableRewards: CashbackReward[];
  usedRewards: CashbackReward[];
  expiredRewards: CashbackReward[];
  history: CashbackHistoryEntry[];
  firstRideReward: CashbackReward | null;
  firstRideClaimed: boolean;
  firstRideUsed: boolean;
  pendingCancellationPenalty: number;
  generatedAt: string;
}

export interface AwardFirstRideResult {
  reward: CashbackReward | null;
  alreadyClaimed: boolean;
  message: string;
}

let cachedOverview: { data: CashbackOverview; fetchedAt: number } | null = null;
let inFlight: Promise<CashbackOverview> | null = null;

const EMPTY_OVERVIEW: CashbackOverview = {
  stats: {
    total_rides_completed: 0,
    total_cashback_earned: 0,
    total_cashback_used: 0,
    available_cashback_balance: 0,
    first_ride_bonus_earned: false,
    spin_wheel_plays_count: 0,
    pending_cancellation_penalty: 0,
  },
  availableRewards: [],
  usedRewards: [],
  expiredRewards: [],
  history: [],
  firstRideReward: null,
  firstRideClaimed: false,
  firstRideUsed: false,
  pendingCancellationPenalty: 0,
  generatedAt: new Date(0).toISOString(),
};

function normalise(payload: any): CashbackOverview {
  if (!payload || typeof payload !== 'object') return { ...EMPTY_OVERVIEW };

  const firstRideReward: CashbackReward | null = payload.firstRideReward ?? null;

  return {
    stats: {
      ...EMPTY_OVERVIEW.stats,
      ...(payload.stats || {}),
    },
    availableRewards: Array.isArray(payload.availableRewards) ? payload.availableRewards : [],
    usedRewards: Array.isArray(payload.usedRewards) ? payload.usedRewards : [],
    expiredRewards: Array.isArray(payload.expiredRewards) ? payload.expiredRewards : [],
    history: Array.isArray(payload.history)
      ? payload.history
      : Array.isArray(payload.availableRewards)
        ? []
        : [],
    firstRideReward,
    firstRideClaimed: Boolean(payload.firstRideClaimed ?? firstRideReward),
    firstRideUsed: Boolean(payload.firstRideUsed ?? firstRideReward?.status === 'used'),
    pendingCancellationPenalty: Number(
      payload.pendingCancellationPenalty ??
        payload.stats?.pending_cancellation_penalty ??
        0
    ),
    generatedAt: payload.generatedAt ?? new Date().toISOString(),
  };
}

export function peekCashbackOverview(): CashbackOverview | null {
  if (!cachedOverview) return null;
  if (Date.now() - cachedOverview.fetchedAt > CACHE_TTL_MS) return null;
  return cachedOverview.data;
}

export function invalidateCashbackCache() {
  cachedOverview = null;
  inFlight = null;
}

export async function fetchCashbackOverview(options?: {
  force?: boolean;
}): Promise<CashbackOverview> {
  const force = options?.force === true;

  if (!force) {
    const cached = peekCashbackOverview();
    if (cached) return cached;
    if (inFlight) return inFlight;
  }

  const request = (async () => {
    const response = await apiService.get<any>(
      force ? '/user/cashback?fresh=true' : '/user/cashback'
    );
    const overview = normalise(response);
    cachedOverview = { data: overview, fetchedAt: Date.now() };
    return overview;
  })();

  inFlight = request;
  try {
    return await request;
  } finally {
    if (inFlight === request) inFlight = null;
  }
}

/**
 * Claims the first-ride bonus. Safe to call repeatedly — the API returns the
 * existing reward instead of creating a second one, and `alreadyClaimed` tells
 * the screen whether this tap actually minted anything.
 */
export async function claimFirstRideReward(): Promise<AwardFirstRideResult> {
  const response = await apiService.post<any>('/user/cashback', {
    action: 'generate_first_ride_reward',
  });
  invalidateCashbackCache();

  const reward: CashbackReward | null = response?.reward ?? null;
  return {
    reward,
    alreadyClaimed: Boolean(response?.alreadyClaimed),
    message: response?.message || '',
  };
}

export function getProgramType(reward: CashbackReward | null | undefined): string | null {
  const program = reward?.cashback_programs;
  if (!program) return null;
  const single = Array.isArray(program) ? program[0] : program;
  return single?.program_type ?? null;
}

export function getProgramName(reward: CashbackReward | null | undefined): string {
  const program = reward?.cashback_programs;
  if (!program) return 'Cashback Reward';
  const single = Array.isArray(program) ? program[0] : program;
  return single?.name || 'Cashback Reward';
}
