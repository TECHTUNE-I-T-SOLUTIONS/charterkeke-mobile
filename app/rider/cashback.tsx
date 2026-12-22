import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Modal,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import Animated, {
  Easing,
  useSharedValue,
  withTiming,
  withRepeat,
  useAnimatedStyle,
} from 'react-native-reanimated';
import {
  CashbackHistoryEntry,
  CashbackOverview,
  CashbackReward,
  claimFirstRideReward,
  fetchCashbackOverview,
  getProgramName,
  peekCashbackOverview,
} from '@/services/cashbackService';
import { SPACING, RADIUS, TYPE } from '@/constants/design';

const AnimatedDiamondBackground = () => {
  return (
    <View style={styles.diamondContainer}>
      <View style={styles.diamond} />
    </View>
  );
};

const TreasureChestModal = ({
  visible,
  onClose,
  discountPercentage,
  alreadyRevealed,
  justClaimed,
}: {
  visible: boolean;
  onClose: () => void;
  discountPercentage: number | null;
  alreadyRevealed: boolean;
  justClaimed: boolean;
}) => {
  const scaleValue = useSharedValue(alreadyRevealed ? 1 : 0);
  const rotateValue = useSharedValue(0);
  const [isOpen, setIsOpen] = useState(alreadyRevealed);

  // Animated style — never read .value in JSX
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scaleValue.value }],
  }));

  const rotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotateValue.value}deg` }],
  }));

  useEffect(() => {
    if (visible) {
      if (alreadyRevealed) {
        // Chest was opened before — show fully open immediately
        scaleValue.value = 1;
        setIsOpen(true);
      } else if (discountPercentage !== null) {
        // First time opening — animate
        scaleValue.value = 0;
        setIsOpen(false);
        setTimeout(() => {
          scaleValue.value = withTiming(1, {
            duration: 800,
            easing: Easing.elastic(1),
          });
          setIsOpen(true);
        }, 500);
      }
    }
  }, [visible, alreadyRevealed, discountPercentage]);

  // Animate diamond rotation
  useEffect(() => {
    if (visible) {
      rotateValue.value = withTiming(360, {
        duration: 2000,
        easing: Easing.linear,
      });
    }
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <TouchableOpacity style={styles.closeButton} onPress={onClose}>
            <MaterialCommunityIcons name="close" size={24} color="#888" />
          </TouchableOpacity>

          <Text style={styles.modalTitle}>
            {alreadyRevealed ? '🎉 Your Reward' : '🎁 Your Reward Awaits!'}
          </Text>
          <Text style={styles.modalSubtitle}>
            {alreadyRevealed
              ? 'Your first ride discount is ready to use!'
              : 'Complete your first ride to unlock your treasure!'}
          </Text>

          <View style={styles.chestContainer}>
            {/* Use animatedStyle — NOT scaleValue.value directly */}
            <Animated.View style={animatedStyle}>
              <MaterialCommunityIcons
                name="treasure-chest"
                size={150}
                color={isOpen ? '#FFD700' : '#8B4513'}
              />
            </Animated.View>
          </View>

          {isOpen && discountPercentage !== null && (
            <View style={styles.revealContainer}>
              <Text style={styles.revealTitle}>
                {alreadyRevealed ? 'Your Reward 🎊' : 'Congratulations!'}
              </Text>
              <Text style={styles.revealText}>
                You {alreadyRevealed ? 'have' : 'won'} {discountPercentage}% off your next ride!
              </Text>
              <TouchableOpacity style={styles.claimButton} onPress={onClose}>
                <Text style={styles.claimButtonText}>
                  {justClaimed ? 'Claim Reward' : 'Great!'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const STATUS_STYLES: Record<
  string,
  { bg: string; text: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string }
> = {
  earned: { bg: '#ECFDF5', text: '#047857', icon: 'check-circle', label: 'Available' },
  used: { bg: '#EFF6FF', text: '#1D4ED8', icon: 'check', label: 'Used' },
  expired: { bg: '#F3F4F6', text: '#6B7280', icon: 'clock-alert-outline', label: 'Expired' },
  cancelled: { bg: '#FEF2F2', text: '#B91C1C', icon: 'close-circle', label: 'Cancelled' },
};

function formatMoney(value: number) {
  return `₦${Number(value || 0).toLocaleString()}`;
}

function formatDate(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export default function RiderCashback() {
  const router = useRouter();
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [cashbackData, setCashbackData] = useState<CashbackOverview | null>(null);
  const [treasureModalVisible, setTreasureModalVisible] = useState(false);
  const [justClaimed, setJustClaimed] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    // Paint instantly from cache when we have it, then refresh in the background.
    const cached = peekCashbackOverview();
    if (cached) {
      setCashbackData(cached);
      setLoading(false);
    }
    loadCashbackData({ force: true });
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadCashbackData = useCallback(async (options?: { force?: boolean }) => {
    try {
      if (!options?.force) setLoading(true);
      const overview = await fetchCashbackOverview({ force: options?.force });
      if (mounted.current) setCashbackData(overview);
    } catch (error: any) {
      console.error('Failed to load cashback data:', error);
      if (mounted.current && !cashbackData) {
        Alert.alert('Error', 'Unable to load cashback data');
      }
    } finally {
      if (mounted.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [cashbackData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadCashbackData({ force: true });
  }, [loadCashbackData]);

  const firstRideReward: CashbackReward | null = cashbackData?.firstRideReward ?? null;
  const firstRideClaimed = Boolean(cashbackData?.firstRideClaimed);
  const firstRideUsed = Boolean(cashbackData?.firstRideUsed);
  const firstRideAvailable = firstRideReward?.status === 'earned';
  const bonusEarned = Boolean(cashbackData?.stats?.first_ride_bonus_earned) || firstRideClaimed;

  const handleOpenChest = async () => {
    if (claiming) return;
    try {
      setClaiming(true);
      // Idempotent on the server: returns the existing reward instead of a new one.
      const result = await claimFirstRideReward();
      setJustClaimed(!result.alreadyClaimed);
      await loadCashbackData({ force: true });
      setTreasureModalVisible(true);
    } catch (error: any) {
      console.error('Failed to generate reward:', error);
      Alert.alert(
        'Reward unavailable',
        error?.response?.data?.error || error?.message || 'Failed to generate reward'
      );
    } finally {
      if (mounted.current) setClaiming(false);
    }
  };

  const handleCloseModal = useCallback(async () => {
    setTreasureModalVisible(false);
    setJustClaimed(false);
    await loadCashbackData({ force: true });
  }, [loadCashbackData]);

  const history: CashbackHistoryEntry[] = cashbackData?.history ?? [];
  const pendingPenalty = Number(cashbackData?.pendingCancellationPenalty ?? 0);

  const chestSubtitle = firstRideUsed
    ? 'Your first ride reward has been used'
    : firstRideAvailable
      ? 'Your reward has been revealed!'
      : firstRideClaimed
        ? 'Your reward has expired'
        : bonusEarned
          ? 'Open to reveal your reward!'
          : 'Complete your first ride to unlock';

  const chestDescription = firstRideUsed
    ? 'You already claimed and used your first ride bonus. Complete more rides to earn cashback on future bookings.'
    : firstRideAvailable
      ? `You have a ${firstRideReward?.discount_percentage ?? ''}% discount ready to use on your next booking!`
      : firstRideClaimed
        ? 'Your first ride reward has expired. Keep riding to earn new cashback rewards.'
        : bonusEarned
          ? 'You have a treasure waiting! Tap the chest below to reveal your discount (1-5% off)!'
          : 'Complete your first ride to unlock your treasure chest with a random discount (1-5% off)!';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      {/* Header */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 18,
          paddingVertical: 12,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
        }}
      >
        <Text
          style={[TYPE.cardTitle, {
            color: theme.colors.textPrimary,
            flex: 1,
          }]}
        >
          Cashback rewards
        </Text>
        <TouchableOpacity
          onPress={onRefresh}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          disabled={refreshing}
        >
          {refreshing ? (
            <ActivityIndicator size="small" color="#FF8A00" />
          ) : (
            <MaterialCommunityIcons name="refresh" size={22} color={theme.colors.textSecondary} />
          )}
        </TouchableOpacity>
      </View>

      {loading && !cashbackData ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#FF8A00" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 18 }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#FF8A00" />
          }
        >
          {/* Stats Cards */}
          <View style={styles.statsContainer}>
            <View
              style={[
                styles.statCard,
                { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
              ]}
            >
              <MaterialCommunityIcons name="wallet-giftcard" size={24} color="#FF8A00" />
              <Text style={[styles.statValue, { color: theme.colors.textPrimary }]}>
                {formatMoney(cashbackData?.stats?.available_cashback_balance ?? 0)}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>
                Available balance
              </Text>
            </View>
            <View
              style={[
                styles.statCard,
                { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
              ]}
            >
              <MaterialCommunityIcons name="cash" size={24} color="#10B981" />
              <Text style={[styles.statValue, { color: theme.colors.textPrimary }]}>
                {formatMoney(cashbackData?.stats?.total_cashback_earned ?? 0)}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>
                Total earned
              </Text>
            </View>
            <View
              style={[
                styles.statCard,
                { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
              ]}
            >
              <MaterialCommunityIcons name="history" size={24} color="#3B82F6" />
              <Text style={[styles.statValue, { color: theme.colors.textPrimary }]}>
                {cashbackData?.stats?.total_rides_completed ?? 0}
              </Text>
              <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>
                Rides completed
              </Text>
            </View>
          </View>

          {/* Pending cancellation fine */}
          {pendingPenalty > 0 && (
            <View
              style={[
                styles.card,
                { backgroundColor: '#FEF2F2', borderColor: '#FECACA', marginBottom: 16 },
              ]}
            >
              <View style={styles.cardHeader}>
                <MaterialCommunityIcons name="alert-circle" size={22} color="#B91C1C" />
                <View style={styles.cardHeaderContent}>
                  <Text style={[styles.cardTitle, { color: '#B91C1C' }]}>
                    Cancellation fee pending
                  </Text>
                  <Text style={[styles.cardSubtitle, { color: '#B91C1C' }]}>
                    {formatMoney(pendingPenalty)} will be added to your next ride fare.
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Treasure Chest */}
          <View style={styles.treasureCard}>
            {/* Animated Diamond Background */}
            <AnimatedDiamondBackground />

            <View style={styles.treasureContent}>
              <View style={styles.cardHeader}>
                <MaterialCommunityIcons name="treasure-chest" size={24} color="#FFF" />
                <View style={styles.cardHeaderContent}>
                  <Text style={[styles.cardTitle, { color: '#FFF' }]}>
                    Your treasure
                  </Text>
                  <Text style={[styles.cardSubtitle, { color: 'rgba(255,255,255,0.8)' }]}>
                    {chestSubtitle}
                  </Text>
                </View>
              </View>

              <Text style={[styles.cardDescription, { color: 'rgba(255,255,255,0.9)' }]}>
                {chestDescription}
              </Text>

              {/* Open the chest only when the bonus is earned and never claimed */}
              {bonusEarned && !firstRideClaimed && (
                <TouchableOpacity
                  style={styles.chestButton}
                  onPress={handleOpenChest}
                  disabled={claiming}
                >
                  {claiming ? (
                    <ActivityIndicator size="small" color="#1f2937" />
                  ) : (
                    <MaterialCommunityIcons name="treasure-chest" size={32} color="#FF8A00" />
                  )}
                  <Text style={styles.chestButtonText}>
                    {claiming ? 'Opening…' : 'Open Chest'}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Already claimed — show the reward and its status */}
              {firstRideClaimed && firstRideReward && (
                <View>
                  <View
                    style={[
                      styles.chestOpenedBadge,
                      { backgroundColor: firstRideAvailable ? '#10B981' : '#6B7280' },
                    ]}
                  >
                    <MaterialCommunityIcons
                      name={firstRideAvailable ? 'check-circle' : firstRideUsed ? 'check' : 'clock-alert-outline'}
                      size={20}
                      color="#10B981"
                    />
                    <Text style={styles.chestOpenedText}>
                      {firstRideAvailable
                        ? `Reward Revealed: ${firstRideReward.discount_percentage}% off`
                        : firstRideUsed
                          ? `Reward used on ${formatDate(firstRideReward.used_at)}`
                          : 'Reward expired'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.chestButton, { backgroundColor: 'rgba(255,138,0,0.2)', marginTop: 8 }]}
                    onPress={() => {
                      setJustClaimed(false);
                      setTreasureModalVisible(true);
                    }}
                  >
                    <MaterialCommunityIcons name="eye" size={20} color="#FF8A00" />
                    <Text style={[styles.chestButtonText, { color: '#FF8A00' }]}>View Reward</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>

          {/* Available Rewards */}
          <View
            style={[
              styles.card,
              { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
              Available rewards
            </Text>
            {!cashbackData || cashbackData.availableRewards.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                No available rewards. Complete rides to earn cashback!
              </Text>
            ) : (
              cashbackData.availableRewards.map((reward) => (
                <View
                  key={reward.id}
                  style={[styles.rewardItem, { borderColor: theme.colors.border }]}
                >
                  <View style={styles.rewardIcon}>
                    <MaterialCommunityIcons name="tag" size={20} color="#FF8A00" />
                  </View>
                  <View style={styles.rewardContent}>
                    <Text style={[styles.rewardTitle, { color: theme.colors.textPrimary }]}>
                      {getProgramName(reward)}
                    </Text>
                    <Text style={[styles.rewardDiscount, { color: theme.colors.textSecondary }]}>
                      {reward.discount_percentage}% off
                      {Number(reward.discount_amount) > 0 &&
                        ` (max ${formatMoney(Number(reward.discount_amount))})`}
                    </Text>
                    <Text style={[styles.rewardExpiry, { color: theme.colors.textSecondary }]}>
                      Expires: {reward.expires_at ? formatDate(reward.expires_at) : 'Never'}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Full reward history — every reward, every status */}
          <View
            style={[
              styles.card,
              { backgroundColor: theme.colors.card, borderColor: theme.colors.border },
            ]}
          >
            <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary }]}>
              Reward history
            </Text>
            {history.length === 0 ? (
              <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                No rewards yet. Your earned, used and expired rewards will appear here.
              </Text>
            ) : (
              history.map((entry) => {
                const statusStyle = STATUS_STYLES[entry.status] ?? STATUS_STYLES.earned;
                return (
                  <View
                    key={entry.id}
                    style={[
                      styles.rewardItem,
                      {
                        borderColor: theme.colors.border,
                        opacity: entry.status === 'earned' ? 1 : 0.75,
                      },
                    ]}
                  >
                    <View style={[styles.rewardIcon, { backgroundColor: statusStyle.bg }]}>
                      <MaterialCommunityIcons
                        name={statusStyle.icon}
                        size={20}
                        color={statusStyle.text}
                      />
                    </View>
                    <View style={styles.rewardContent}>
                      <View style={styles.historyTitleRow}>
                        <Text
                          style={[styles.rewardTitle, { color: theme.colors.textPrimary, flex: 1 }]}
                          numberOfLines={1}
                        >
                          {entry.programName}
                        </Text>
                        <View style={[styles.statusPill, { backgroundColor: statusStyle.bg }]}>
                          <Text style={[styles.statusPillText, { color: statusStyle.text }]}>
                            {statusStyle.label}
                          </Text>
                        </View>
                      </View>
                      <Text style={[styles.rewardDiscount, { color: theme.colors.textSecondary }]}>
                        {entry.discountPercentage}% off
                        {entry.status === 'used' && entry.savedAmount
                          ? ` · Saved ${formatMoney(entry.savedAmount)}`
                          : ''}
                      </Text>
                      <Text style={[styles.rewardExpiry, { color: theme.colors.textSecondary }]}>
                        {entry.status === 'used'
                          ? `Used on ${formatDate(entry.usedAt)}`
                          : entry.status === 'expired'
                            ? `Expired ${formatDate(entry.expiresAt)}`
                            : `Earned ${formatDate(entry.earnedAt)}${
                                entry.expiresAt ? ` · Expires ${formatDate(entry.expiresAt)}` : ''
                              }`}
                      </Text>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      )}

      <TreasureChestModal
        visible={treasureModalVisible}
        onClose={handleCloseModal}
        discountPercentage={firstRideReward?.discount_percentage ?? null}
        alreadyRevealed={firstRideClaimed}
        justClaimed={justClaimed}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 11,
  },
  statCard: {
    flex: 1,
    marginHorizontal: 4,
    padding: 13,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 6,
  },
  statLabel: {
    fontSize: 11,
    marginTop: 4,
    textAlign: 'center',
  },
  card: {
    padding: 13,
    borderRadius: RADIUS.card,
    borderWidth: 1,
    marginBottom: 11,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardHeaderContent: {
    flex: 1,
    marginLeft: 10,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  cardSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  cardDescription: {
    fontSize: 13,
    fontWeight: '500',
    lineHeight: 18,
  },
  chestButton: {
    backgroundColor: '#FFD700',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: RADIUS.button,
    marginTop: 10,
  },
  chestButtonText: {
    color: '#1f2937',
    fontSize: 14,
    fontWeight: '700',
    marginLeft: 10,
  },
  chestOpenedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    padding: 10,
    borderRadius: 8,
    marginTop: 10,
  },
  chestOpenedText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
    marginLeft: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 9,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    padding: 14,
  },
  rewardItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    marginBottom: 9,
  },
  rewardIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.iconTile,
    backgroundColor: '#FFF5E5',
    justifyContent: 'center',
    alignItems: 'center',
  },
  rewardContent: {
    flex: 1,
    marginLeft: 10,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  rewardTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  rewardDiscount: {
    fontSize: 12,
    marginTop: 2,
  },
  rewardExpiry: {
    fontSize: 11,
    marginTop: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '85%',
    borderRadius: 28,
    padding: 24,
    alignItems: 'center',
    backgroundColor: '#fff',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  closeButton: {
    position: 'absolute',
    top: 16,
    right: 16,
    padding: 8,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 8,
    marginTop: 10,
    color: '#1f2937',
  },
  modalSubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
    paddingHorizontal: 10,
    color: '#6b7280',
  },
  chestContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 30,
  },
  revealContainer: {
    alignItems: 'center',
    marginTop: 20,
  },
  revealTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginTop: 12,
    color: '#1f2937',
  },
  revealText: {
    fontSize: 16,
    marginTop: 4,
    color: '#6b7280',
    textAlign: 'center',
  },
  claimButton: {
    backgroundColor: '#FF8A00',
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 24,
    marginTop: 20,
  },
  claimButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  treasureCard: {
    position: 'relative',
    padding: 16,
    borderRadius: RADIUS.card,
    marginBottom: 11,
    overflow: 'hidden',
    backgroundColor: '#FF9100',
  },
  diamondContainer: {
    position: 'absolute',
    top: -20,
    right: -20,
    width: 80,
    height: 80,
  },
  diamond: {
    width: 0,
    height: 0,
    position: 'absolute',
    top: 0,
    left: 0,
    borderLeftWidth: 40,
    borderRightWidth: 40,
    borderTopWidth: 40,
    borderBottomWidth: 40,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: 'rgba(255,255,255,0.25)',
    borderBottomColor: 'rgba(255,255,255,0.15)',
  },
  treasureContent: {
    position: 'relative',
    zIndex: 1,
  },
});
