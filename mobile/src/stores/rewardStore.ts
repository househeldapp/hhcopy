import { create } from 'zustand';
import {
  Reward,
  Redemption,
  RedemptionStatus,
  mockRewards,
  mockRedemptions,
} from '../mocks/rewards';
import { useProfileStore } from './profileStore';

type SortBy = 'lowest' | 'highest' | 'newest';
type FilterBy = 'all' | 'available' | 'unavailable';

interface RewardState {
  rewards: Reward[];
  redemptions: Redemption[];
  sortBy: SortBy;
  filterBy: FilterBy;
  loadMockData: () => void;
  setSortBy: (sort: SortBy) => void;
  setFilterBy: (filter: FilterBy) => void;
  createReward: (reward: Omit<Reward, 'id' | 'createdAt'>) => void;
  updateReward: (id: string, updates: Partial<Reward>) => void;
  deleteReward: (id: string) => void;
  toggleRewardActive: (id: string) => void;
  redeemReward: (
    rewardId: string,
    profileId: string,
    scheduledDate?: string,
    scheduledTime?: string,
  ) => void;
  approveRedemption: (redemptionId: string) => void;
  denyRedemption: (redemptionId: string, reason: string) => void;
  canAfford: (rewardId: string, pointsBalance: number) => boolean;
  checkLimit: (
    rewardId: string,
    profileId: string,
  ) => { allowed: boolean; remaining: number; message: string };
  getRedemptionsForProfile: (profileId: string) => Redemption[];
  getSortedFilteredRewards: (pointsBalance: number) => Reward[];
}

function getPeriodStart(period: string): Date {
  const now = new Date();
  switch (period) {
    case 'daily':
      return new Date(now.getFullYear(), now.getMonth(), now.getDate());
    case 'weekly': {
      const day = now.getDay();
      const diff = day === 0 ? 6 : day - 1; // Monday = 0
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diff);
      return monday;
    }
    case 'monthly':
      return new Date(now.getFullYear(), now.getMonth(), 1);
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

  loadMockData: () => set({ rewards: mockRewards, redemptions: mockRedemptions }),

  setSortBy: (sortBy) => set({ sortBy }),
  setFilterBy: (filterBy) => set({ filterBy }),

  createReward: (reward) =>
    set((state) => ({
      rewards: [
        ...state.rewards,
        {
          ...reward,
          id: `rw-${Date.now()}`,
          createdAt: new Date().toISOString(),
        },
      ],
    })),

  updateReward: (id, updates) =>
    set((state) => ({
      rewards: state.rewards.map((r) => (r.id === id ? { ...r, ...updates } : r)),
    })),

  deleteReward: (id) =>
    set((state) => ({
      rewards: state.rewards.filter((r) => r.id !== id),
    })),

  toggleRewardActive: (id) =>
    set((state) => ({
      rewards: state.rewards.map((r) => (r.id === id ? { ...r, isActive: !r.isActive } : r)),
    })),

  redeemReward: (rewardId, profileId, scheduledDate, scheduledTime) => {
    const { rewards } = get();
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward) return;

    const redemption: Redemption = {
      id: `rd-${Date.now()}`,
      rewardId,
      rewardName: reward.name,
      profileId,
      pointsSpent: reward.pointCost,
      status: reward.requiresApproval ? 'pending' : ('approved' as RedemptionStatus),
      scheduledDate: scheduledDate || null,
      scheduledTime: scheduledTime || null,
      denialReason: '',
      createdAt: new Date().toISOString(),
      processedAt: reward.requiresApproval ? null : new Date().toISOString(),
    };

    set((state) => ({ redemptions: [...state.redemptions, redemption] }));
    useProfileStore.getState().updatePointsBalance(profileId, -reward.pointCost);
  },

  approveRedemption: (redemptionId) =>
    set((state) => ({
      redemptions: state.redemptions.map((r) =>
        r.id === redemptionId
          ? { ...r, status: 'approved' as RedemptionStatus, processedAt: new Date().toISOString() }
          : r,
      ),
    })),

  denyRedemption: (redemptionId, reason) => {
    const { redemptions } = get();
    const redemption = redemptions.find((r) => r.id === redemptionId);
    if (!redemption) return;

    // Refund points
    useProfileStore.getState().updatePointsBalance(redemption.profileId, redemption.pointsSpent);

    set((state) => ({
      redemptions: state.redemptions.map((r) =>
        r.id === redemptionId
          ? {
              ...r,
              status: 'denied' as RedemptionStatus,
              denialReason: reason,
              processedAt: new Date().toISOString(),
            }
          : r,
      ),
    }));
  },

  canAfford: (rewardId, pointsBalance) => {
    const reward = get().rewards.find((r) => r.id === rewardId);
    return reward ? pointsBalance >= reward.pointCost : false;
  },

  checkLimit: (rewardId, profileId) => {
    const { rewards, redemptions } = get();
    const reward = rewards.find((r) => r.id === rewardId);
    if (!reward || reward.limitCount === 0 || reward.limitPeriod === 'unlimited') {
      return { allowed: true, remaining: Infinity, message: 'Unlimited' };
    }

    const periodStart = getPeriodStart(reward.limitPeriod);

    const relevantRedemptions = redemptions.filter((r) => {
      if (r.rewardId !== rewardId) return false;
      if (r.status === 'denied') return false;
      if (new Date(r.createdAt) < periodStart) return false;
      if (reward.limitType === 'per_user') return r.profileId === profileId;
      return true; // per_household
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

  getRedemptionsForProfile: (profileId) => {
    return get()
      .redemptions.filter((r) => r.profileId === profileId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  getSortedFilteredRewards: (pointsBalance) => {
    const { rewards, sortBy, filterBy } = get();

    let filtered = rewards.filter((r) => r.isActive);

    if (filterBy === 'available') {
      filtered = filtered.filter((r) => pointsBalance >= r.pointCost);
    } else if (filterBy === 'unavailable') {
      filtered = filtered.filter((r) => pointsBalance < r.pointCost);
    }

    switch (sortBy) {
      case 'lowest':
        filtered.sort((a, b) => a.pointCost - b.pointCost);
        break;
      case 'highest':
        filtered.sort((a, b) => b.pointCost - a.pointCost);
        break;
      case 'newest':
        filtered.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
        break;
    }

    return filtered;
  },
}));
