export type LimitType = 'per_user' | 'per_household';
export type LimitPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'unlimited';
export type RedemptionStatus = 'pending' | 'approved' | 'denied' | 'fulfilled';

export interface Reward {
  id: string;
  name: string;
  icon: string | null;
  description: string;
  assignedUsers: string[]; // profile IDs; empty = everyone
  userPricing: Record<string, number>; // profileId → price, or '__all__' → price
  imageUrl: string | null; // QA-7 PR-C: signed URL for display (read-only)
  imageKey?: string | null; // QA-7 PR-C: S3 key to send on write (from uploadRewardImage)
  limitType: LimitType;
  limitPeriod: LimitPeriod;
  limitCount: number; // 0 = unlimited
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
  status: RedemptionStatus;
  scheduledDate: string | null;
  scheduledTime: string | null;
  denialReason: string;
  // Bryson QA-B #2: optional note the kid attached when redeeming.
  kidComment: string;
  createdAt: string;
  processedAt: string | null;
  // Bryson QA-B #1: when a parent marked it delivered (status 'fulfilled').
  deliveredAt: string | null;
}

export const mockRewards: Reward[] = [
  {
    id: 'rw-001',
    name: 'Movie Night',
    icon: '🎬',
    description: 'Pick any movie for family movie night this weekend!',
    assignedUsers: [],
    userPricing: { __all__: 100 },
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'weekly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'rw-002',
    name: 'Extra Screen Time (30 min)',
    icon: '📱',
    description: 'Get an extra 30 minutes of screen time today',
    assignedUsers: ['p-003', 'p-004'],
    userPricing: { 'p-003': 50, 'p-004': 30 },
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'daily',
    limitCount: 1,
    requiresScheduling: false,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'rw-003',
    name: 'Ice Cream Trip',
    icon: '🍦',
    description: 'A trip to the ice cream shop — pick any flavor!',
    assignedUsers: [],
    userPricing: { __all__: 200 },
    imageUrl: null,
    limitType: 'per_household',
    limitPeriod: 'weekly',
    limitCount: 2,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-05T10:00:00Z',
  },
  {
    id: 'rw-004',
    name: 'New Book',
    icon: '📖',
    description: 'Choose any book under $15 from the bookstore',
    assignedUsers: [],
    userPricing: { __all__: 150 },
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'monthly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-10T10:00:00Z',
  },
  {
    id: 'rw-005',
    name: 'Stay Up Late (1 hour)',
    icon: '🌙',
    description: 'Stay up one hour past bedtime on a weekend night',
    assignedUsers: [],
    userPricing: { __all__: 75 },
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'weekly',
    limitCount: 1,
    requiresScheduling: true,
    requiresApproval: false,
    isActive: true,
    createdAt: '2026-02-10T10:00:00Z',
  },
  {
    id: 'rw-006',
    name: 'Skip One Chore',
    icon: null,
    description: 'Skip any one assigned chore (not a high-effort one)',
    assignedUsers: [],
    userPricing: { __all__: 300 },
    imageUrl: null,
    limitType: 'per_user',
    limitPeriod: 'monthly',
    limitCount: 1,
    requiresScheduling: false,
    requiresApproval: true,
    isActive: true,
    createdAt: '2026-02-15T10:00:00Z',
  },
];

export const mockRedemptions: Redemption[] = [
  {
    id: 'rd-001',
    rewardId: 'rw-002',
    rewardName: 'Extra Screen Time (30 min)',
    rewardIcon: '📱',
    profileId: 'p-003',
    pointsSpent: 50,
    status: 'approved',
    scheduledDate: null,
    scheduledTime: null,
    denialReason: '',
    kidComment: '',
    createdAt: '2026-02-22T14:00:00Z',
    processedAt: '2026-02-22T14:30:00Z',
    deliveredAt: null,
  },
  {
    id: 'rd-002',
    rewardId: 'rw-001',
    rewardName: 'Movie Night',
    rewardIcon: '🎬',
    profileId: 'p-003',
    pointsSpent: 100,
    status: 'fulfilled',
    scheduledDate: '2026-02-23',
    scheduledTime: '19:00',
    denialReason: '',
    kidComment: 'Can we watch the new space movie?',
    createdAt: '2026-02-20T10:00:00Z',
    processedAt: '2026-02-20T10:30:00Z',
    deliveredAt: '2026-02-23T20:00:00Z',
  },
  {
    id: 'rd-003',
    rewardId: 'rw-002',
    rewardName: 'Extra Screen Time (30 min)',
    rewardIcon: '📱',
    profileId: 'p-004',
    pointsSpent: 50,
    status: 'denied',
    scheduledDate: null,
    scheduledTime: null,
    denialReason: 'Complete your chores first, then you can redeem this.',
    kidComment: '',
    createdAt: '2026-02-21T16:00:00Z',
    processedAt: '2026-02-21T16:30:00Z',
    deliveredAt: null,
  },
  {
    id: 'rd-004',
    rewardId: 'rw-003',
    rewardName: 'Ice Cream Trip',
    rewardIcon: '🍦',
    profileId: 'p-003',
    pointsSpent: 200,
    status: 'pending',
    scheduledDate: '2026-03-01',
    scheduledTime: '15:00',
    denialReason: '',
    kidComment: '',
    createdAt: '2026-02-24T09:00:00Z',
    processedAt: null,
    deliveredAt: null,
  },
];
