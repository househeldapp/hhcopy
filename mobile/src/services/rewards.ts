import { api } from './api';

// Backend DTOs
interface ApiReward {
  id: string;
  household: string;
  name: string;
  description: string;
  icon: string;
  image_url: string;
  assigned_users: string[];
  user_pricing: Record<string, number>;
  limit_type: 'per_user' | 'per_household';
  limit_period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'unlimited';
  limit_count: number;
  requires_scheduling: boolean;
  requires_approval: boolean;
  is_active: boolean;
  created_at: string;
}

interface ApiRedemption {
  id: string;
  reward: string;
  reward_name: string;
  reward_icon: string;
  profile: string;
  points_spent: number;
  status: 'pending' | 'approved' | 'denied' | 'fulfilled';
  scheduled_date: string | null;
  scheduled_time: string | null;
  approved_by: string | null;
  denial_reason: string;
  created_at: string;
  processed_at: string | null;
}

// Store-shape types (mirror mobile/src/mocks/rewards.ts)
export interface Reward {
  id: string;
  name: string;
  icon: string | null;
  description: string;
  assignedUsers: string[];
  userPricing: Record<string, number>;
  imageUrl: string | null;
  limitType: ApiReward['limit_type'];
  limitPeriod: ApiReward['limit_period'];
  limitCount: number;
  requiresScheduling: boolean;
  requiresApproval: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface Redemption {
  id: string;
  rewardId: string;
  rewardName: string;
  rewardIcon: string | null;
  profileId: string;
  pointsSpent: number;
  status: ApiRedemption['status'];
  scheduledDate: string | null;
  scheduledTime: string | null;
  denialReason: string;
  createdAt: string;
  processedAt: string | null;
}

function mapReward(r: ApiReward): Reward {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon || null,
    description: r.description,
    assignedUsers: r.assigned_users,
    userPricing: r.user_pricing,
    imageUrl: r.image_url || null,
    limitType: r.limit_type,
    limitPeriod: r.limit_period,
    limitCount: r.limit_count,
    requiresScheduling: r.requires_scheduling,
    requiresApproval: r.requires_approval,
    isActive: r.is_active,
    createdAt: r.created_at,
  };
}

function mapRedemption(r: ApiRedemption): Redemption {
  return {
    id: r.id,
    rewardId: r.reward,
    rewardName: r.reward_name,
    rewardIcon: r.reward_icon || null,
    profileId: r.profile,
    pointsSpent: r.points_spent,
    status: r.status,
    scheduledDate: r.scheduled_date,
    scheduledTime: r.scheduled_time,
    denialReason: r.denial_reason,
    createdAt: r.created_at,
    processedAt: r.processed_at,
  };
}

interface Paginated<T> {
  results: T[];
  count: number;
}

async function getAll<T>(path: string, params?: Record<string, string>): Promise<T[]> {
  const resp = await api.get<Paginated<T>>(path, { params });
  return resp.data.results;
}

// ---------- Rewards ----------

export async function listRewards(): Promise<Reward[]> {
  const data = await getAll<ApiReward>('/rewards/');
  return data.map(mapReward);
}

interface RewardPayload {
  name: string;
  description?: string;
  icon?: string;
  image_url?: string;
  assigned_users?: string[];
  user_pricing?: Record<string, number>;
  limit_type?: string;
  limit_period?: string;
  limit_count?: number;
  requires_scheduling?: boolean;
  requires_approval?: boolean;
  is_active?: boolean;
}

function toPayload(r: Partial<Reward>): RewardPayload {
  return {
    name: r.name ?? '',
    description: r.description,
    icon: r.icon ?? undefined,
    image_url: r.imageUrl ?? undefined,
    assigned_users: r.assignedUsers,
    user_pricing: r.userPricing,
    limit_type: r.limitType,
    limit_period: r.limitPeriod,
    limit_count: r.limitCount,
    requires_scheduling: r.requiresScheduling,
    requires_approval: r.requiresApproval,
    is_active: r.isActive,
  };
}

export async function createReward(reward: Reward): Promise<Reward> {
  const resp = await api.post<ApiReward>('/rewards/', toPayload(reward));
  return mapReward(resp.data);
}

export async function updateReward(id: string, updates: Partial<Reward>): Promise<Reward> {
  const resp = await api.patch<ApiReward>(`/rewards/${id}/`, toPayload(updates));
  return mapReward(resp.data);
}

export async function deleteReward(id: string): Promise<void> {
  await api.delete(`/rewards/${id}/`);
}

// ---------- Redemptions ----------

export async function listRedemptions(params?: {
  profile?: string;
  status?: string;
}): Promise<Redemption[]> {
  const data = await getAll<ApiRedemption>('/rewards/redemptions/', params);
  return data.map(mapRedemption);
}

export async function purchaseReward(
  rewardId: string,
  profileId: string,
  scheduledDate?: string | null,
  scheduledTime?: string | null
): Promise<Redemption> {
  const resp = await api.post<ApiRedemption>('/rewards/redemptions/', {
    reward_id: rewardId,
    profile_id: profileId,
    scheduled_date: scheduledDate ?? null,
    scheduled_time: scheduledTime ?? null,
  });
  return mapRedemption(resp.data);
}

export async function approveRedemption(
  id: string,
  approverProfileId?: string
): Promise<Redemption> {
  const resp = await api.post<ApiRedemption>(`/rewards/redemptions/${id}/approve/`, {
    approver_profile_id: approverProfileId,
  });
  return mapRedemption(resp.data);
}

export async function denyRedemption(id: string, reason: string): Promise<Redemption> {
  const resp = await api.post<ApiRedemption>(`/rewards/redemptions/${id}/deny/`, {
    reason,
  });
  return mapRedemption(resp.data);
}

export async function fulfillRedemption(id: string): Promise<Redemption> {
  const resp = await api.post<ApiRedemption>(`/rewards/redemptions/${id}/fulfill/`);
  return mapRedemption(resp.data);
}
