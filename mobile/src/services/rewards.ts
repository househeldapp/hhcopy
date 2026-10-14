import { api } from './api';
import { resizeForUpload } from './photos';

// Backend DTOs
interface ApiReward {
  id: string;
  household: string;
  name: string;
  description: string;
  icon: string;
  // QA-7 PR-C: signed URL minted on read from the stored S3 key (or null).
  image_url: string | null;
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
  // Bryson QA-B #2: optional note the kid attached when redeeming.
  kid_comment: string;
  created_at: string;
  processed_at: string | null;
  // Bryson QA-B #1: stamped when a parent marks the redemption delivered.
  delivered_at: string | null;
}

// Store-shape types (mirror mobile/src/mocks/rewards.ts)
export interface Reward {
  id: string;
  name: string;
  icon: string | null;
  description: string;
  assignedUsers: string[];
  userPricing: Record<string, number>;
  // imageUrl = signed URL for display (read). imageKey = the S3 key to
  // send on write (from uploadRewardImage); only set when the image was
  // just picked/changed, so PATCH leaves it untouched otherwise.
  imageUrl: string | null;
  imageKey?: string | null;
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
  kidComment: string;
  createdAt: string;
  processedAt: string | null;
  deliveredAt: string | null;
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
    // DRF TimeField serializes HH:mm:ss — normalize to HH:mm like the chore
    // mapper (due_time.slice(0, 5)) so display formatters see one shape.
    scheduledTime: r.scheduled_time ? r.scheduled_time.slice(0, 5) : null,
    denialReason: r.denial_reason,
    kidComment: r.kid_comment ?? '',
    createdAt: r.created_at,
    processedAt: r.processed_at,
    deliveredAt: r.delivered_at ?? null,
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

/**
 * QA-7 PR-C: upload a locally-picked reward image to the backend, which
 * stores it in private Bucketeer S3 and returns an opaque KEY. Mirrors
 * services/photos.ts uploadPhoto (chore-completion photos). Callers persist
 * the KEY in Reward.imageKey; the serializer signs it on read.
 *
 * PR-PERF-1: downscale to 1080px/0.8 before upload via resizeForUpload —
 * GUARDED, so it runs the native resize on 1.0.5+ and passes the original
 * through on the 1.0.4 binary (OTA-safe). Previously the picker's capture-time
 * `quality` compressed but never downscaled, so library photos uploaded at
 * full sensor resolution for a <=160px display.
 */
export async function uploadRewardImage(localUri: string): Promise<string> {
  const uploadUri = await resizeForUpload(localUri);
  const form = new FormData();
  form.append('image', {
    uri: uploadUri,
    name: 'reward-image.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);
  const resp = await api.post<{ key: string; url: string }>('/rewards/upload-image/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return resp.data.key;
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
  image_key?: string;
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
    // QA-7 PR-C: send the uploaded S3 key, not a URL. Only included when
    // set (fresh pick / change / "" to remove) so an unchanged image is
    // left as-is on PATCH.
    image_key: r.imageKey ?? undefined,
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

/**
 * Sweep S-33: Manage Rewards' Pause sent `{isActive}` through toPayload,
 * which fills an absent name with '' — the server rejected the blank name, so
 * a reward could never be paused or re-activated. A PATCH sends the name only
 * when the caller passed one; every other absent field is already `undefined`
 * and drops out of the JSON body.
 */
export function rewardToPatch(updates: Partial<Reward>): Partial<RewardPayload> {
  const { name, ...rest } = toPayload(updates);
  return 'name' in updates ? { name, ...rest } : rest;
}

export async function updateReward(id: string, updates: Partial<Reward>): Promise<Reward> {
  const resp = await api.patch<ApiReward>(`/rewards/${id}/`, rewardToPatch(updates));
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
  scheduledTime?: string | null,
  kidComment?: string
): Promise<Redemption> {
  const resp = await api.post<ApiRedemption>('/rewards/redemptions/', {
    reward_id: rewardId,
    profile_id: profileId,
    scheduled_date: scheduledDate ?? null,
    scheduled_time: scheduledTime ?? null,
    kid_comment: kidComment ?? '',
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
