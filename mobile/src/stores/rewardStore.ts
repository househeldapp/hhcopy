import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import { Reward, Redemption, RedemptionStatus } from '../mocks/rewards';
import { useProfileStore } from './profileStore';
import { useAuthStore } from './authStore';
import { refreshProfilesFromServer } from './profileRefresh';
import * as rewardsApi from '../services/rewards';

const SYNC_TAGS = { area: 'background-sync', store: 'rewardStore' } as const;

export function getRewardPrice(reward: Reward, profileId: string): number {
  return reward.userPricing[profileId] ?? reward.userPricing['__all__'] ?? 0;
}

type SortBy = 'lowest' | 'highest' | 'newest';
type FilterBy = 'all' | 'available' | 'unavailable';

interface RewardState {
  rewards: Reward[];
  redemptions: Redemption[];
  sortBy: SortBy;
  filterBy: FilterBy;
  weeklyResetDay: number;
  monthlyResetDay: number;
  loading: boolean;
  // D3 (recon Class 4): first-successful-load marker + load-failure state,
  // so screens can distinguish fetching / loaded-empty / failed.
  loaded: boolean;
  error: string | null;

  load: () => void;
  loadFromApi: () => Promise<void>;
  // Smoke #2: cheap pre-confirm hardening — refresh the redemptions cache
  // so checkLimit isn't acting on stale data from another device. The
  // backend now enforces limits authoritatively either way.
  refreshRedemptions: () => Promise<void>;
  setSortBy: (sort: SortBy) => void;
  setFilterBy: (filter: FilterBy) => void;
  setWeeklyResetDay: (day: number) => void;
  setMonthlyResetDay: (day: number) => void;
  createReward: (reward: Omit<Reward, 'id' | 'createdAt'>) => Promise<Reward>;
  updateReward: (id: string, updates: Partial<Reward>) => Promise<void>;
  deleteReward: (id: string) => Promise<void>;
  toggleRewardActive: (id: string) => Promise<void>;
  redeemReward: (
    rewardId: string,
    profileId: string,
    scheduledDate?: string,
    scheduledTime?: string,
    kidComment?: string
  ) => Promise<void>;
  approveRedemption: (redemptionId: string) => Promise<void>;
  denyRedemption: (redemptionId: string, reason: string) => Promise<void>;
  // Bryson QA-B #1: parent marks an approved (scheduled) redemption
  // delivered — tracking only, no points move.
  markRedemptionDelivered: (redemptionId: string) => Promise<void>;
  canAfford: (rewardId: string, pointsBalance: number) => boolean;
  checkLimit: (
    rewardId: string,
    profileId: string
  ) => { allowed: boolean; remaining: number; message: string };
  getRedemptionsForProfile: (profileId: string) => Redemption[];
  getSortedFilteredRewards: (pointsBalance: number) => Reward[];
}

function getPeriodStart(period: string, weeklyResetDay: number, monthlyResetDay: number): Date {
  const now = new Date();
  switch (period) {
    case 'daily':
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    case 'weekly': {
      const day = now.getDay();
      const diff = (day - weeklyResetDay + 7) % 7;
      return new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
    }
    case 'monthly': {
      const d = now.getDate();
      if (d >= monthlyResetDay) {
        return new Date(now.getFullYear(), now.getMonth(), monthlyResetDay);
      }
      return new Date(now.getFullYear(), now.getMonth() - 1, monthlyResetDay);
    }
    case 'yearly':
      return new Date(now.getFullYear(), 0, 1);
    default:
      return new Date(0);
  }
}

export const useRewardStore = create<RewardState>((set, get) => ({
  rewards: [],
  redemptions: [],
  sortBy: 'lowest',
  filterBy: 'all',
  weeklyResetDay: 1,
  monthlyResetDay: 1,
  loading: false,
  loaded: false,
  error: null,

  load: () => {
    if (useAuthStore.getState().isAuthenticated) {
      get().loadFromApi();
      return;
    }
  },

  loadFromApi: async () => {
    set({ loading: true, error: null });
    try {
      const [rewards, redemptions] = await Promise.all([
        rewardsApi.listRewards(),
        rewardsApi.listRedemptions(),
      ]);
      set({ rewards, redemptions, loading: false, loaded: true });
    } catch (err) {
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
      set({ loading: false, error: "Couldn't load rewards." });
    }
  },

  refreshRedemptions: async () => {
    try {
      const redemptions = await rewardsApi.listRedemptions();
      set({ redemptions });
    } catch (err) {
      // Best-effort: the server rejects over-limit purchases regardless.
      captureException(err, { level: 'warning', tags: SYNC_TAGS });
    }
  },

  setSortBy: sortBy => set({ sortBy }),
  setFilterBy: filterBy => set({ filterBy }),
  setWeeklyResetDay: day => set({ weeklyResetDay: day }),
  setMonthlyResetDay: day => set({ monthlyResetDay: day }),

  createReward: async reward => {
    try {
      const created = await rewardsApi.createReward({
        ...reward,
        id: 'temp',
        createdAt: new Date().toISOString(),
      });
      set(state => ({ rewards: [...state.rewards, created] }));
      return created;
    } catch (err) {
      console.warn('createReward failed', err);
      throw err;
    }
  },

  updateReward: async (id, updates) => {
    try {
      const updated = await rewardsApi.updateReward(id, updates);
      set(state => ({
        rewards: state.rewards.map(r => (r.id === id ? updated : r)),
      }));
    } catch (err) {
      console.warn('updateReward failed', err);
      throw err;
    }
  },

  deleteReward: async id => {
    try {
      await rewardsApi.deleteReward(id);
      set(state => ({ rewards: state.rewards.filter(r => r.id !== id) }));
    } catch (err) {
      console.warn('deleteReward failed', err);
      throw err;
    }
  },

  toggleRewardActive: async id => {
    const reward = get().rewards.find(r => r.id === id);
    if (!reward) return;
    await get().updateReward(id, { isActive: !reward.isActive });
  },

  redeemReward: async (rewardId, profileId, scheduledDate, scheduledTime, kidComment) => {
    try {
      const created = await rewardsApi.purchaseReward(
        rewardId,
        profileId,
        scheduledDate,
        scheduledTime,
        kidComment
      );
      set(state => ({ redemptions: [...state.redemptions, created] }));
      await refreshProfilesFromServer();
    } catch (err) {
      console.warn('redeemReward failed', err);
      throw err;
    }
  },

  approveRedemption: async redemptionId => {
    const activeProfile = useProfileStore.getState().activeProfile;
    try {
      const updated = await rewardsApi.approveRedemption(redemptionId, activeProfile?.id);
      set(state => ({
        redemptions: state.redemptions.map(r => (r.id === redemptionId ? updated : r)),
      }));
    } catch (err) {
      console.warn('approveRedemption failed', err);
      throw err;
    }
  },

  markRedemptionDelivered: async redemptionId => {
    try {
      const updated = await rewardsApi.fulfillRedemption(redemptionId);
      set(state => ({
        redemptions: state.redemptions.map(r => (r.id === redemptionId ? updated : r)),
      }));
    } catch (err) {
      console.warn('markRedemptionDelivered failed', err);
      throw err;
    }
  },

  denyRedemption: async (redemptionId, reason) => {
    try {
      const updated = await rewardsApi.denyRedemption(redemptionId, reason);
      set(state => ({
        redemptions: state.redemptions.map(r => (r.id === redemptionId ? updated : r)),
      }));
      // Deny refunds the KID's points server-side; the parent is the active
      // profile here, so the refresh must run regardless of who is active
      // (the old guard skipped it and the refund never showed on-screen).
      await refreshProfilesFromServer();
    } catch (err) {
      console.warn('denyRedemption failed', err);
      throw err;
    }
  },

  canAfford: (rewardId, pointsBalance) => {
    const reward = get().rewards.find(r => r.id === rewardId);
    if (!reward) return false;
    const activeProfile = useProfileStore.getState().activeProfile;
    const price = getRewardPrice(reward, activeProfile?.id ?? '');
    return pointsBalance >= price;
  },

  checkLimit: (rewardId, profileId) => {
    const { rewards, redemptions } = get();
    const reward = rewards.find(r => r.id === rewardId);
    if (!reward || reward.limitCount === 0 || reward.limitPeriod === 'unlimited') {
      return { allowed: true, remaining: Infinity, message: 'Unlimited' };
    }

    const periodStart = getPeriodStart(
      reward.limitPeriod,
      get().weeklyResetDay,
      get().monthlyResetDay
    );

    const relevantRedemptions = redemptions.filter(r => {
      if (r.rewardId !== rewardId) return false;
      if (r.status === 'denied') return false;
      if (new Date(r.createdAt) < periodStart) return false;
      if (reward.limitType === 'per_user') return r.profileId === profileId;
      return true;
    });

    const used = relevantRedemptions.length;
    const remaining = Math.max(0, reward.limitCount - used);
    const allowed = remaining > 0;

    const periodLabels: Record<string, string> = {
      daily: 'today',
      weekly: 'this week',
      monthly: 'this month',
      yearly: 'this year',
    };
    const periodLabel = periodLabels[reward.limitPeriod] || reward.limitPeriod;

    const message = allowed
      ? `${remaining} of ${reward.limitCount} remaining ${periodLabel}`
      : `Limit reached ${periodLabel}. Try again next ${reward.limitPeriod === 'daily' ? 'day' : reward.limitPeriod === 'weekly' ? 'Monday' : reward.limitPeriod === 'monthly' ? 'month' : 'year'}.`;

    return { allowed, remaining, message };
  },

  getRedemptionsForProfile: profileId => {
    return get()
      .redemptions.filter(r => r.profileId === profileId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  getSortedFilteredRewards: pointsBalance => {
    const { rewards, sortBy, filterBy } = get();
    const activeProfile = useProfileStore.getState().activeProfile;
    const profileId = activeProfile?.id ?? '';

    let filtered = rewards.filter(r => {
      if (!r.isActive) return false;
      if (r.assignedUsers.length > 0 && !r.assignedUsers.includes(profileId)) return false;
      return true;
    });

    if (filterBy === 'available') {
      filtered = filtered.filter(r => pointsBalance >= getRewardPrice(r, profileId));
    } else if (filterBy === 'unavailable') {
      filtered = filtered.filter(r => pointsBalance < getRewardPrice(r, profileId));
    }

    switch (sortBy) {
      case 'lowest':
        filtered.sort((a, b) => getRewardPrice(a, profileId) - getRewardPrice(b, profileId));
        break;
      case 'highest':
        filtered.sort((a, b) => getRewardPrice(b, profileId) - getRewardPrice(a, profileId));
        break;
      case 'newest':
        filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        break;
    }

    return filtered;
  },
}));

// ensure types stay in scope after edits
export type { Reward, Redemption, RedemptionStatus };
