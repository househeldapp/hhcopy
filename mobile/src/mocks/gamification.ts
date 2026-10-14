export interface BadgeTierInfo {
  tier: number;
  name: string;
  threshold: number;
  color: string;
}

export const BADGE_TIERS: BadgeTierInfo[] = [
  { tier: 1, name: 'Common', threshold: 1, color: '#9ca3af' },
  { tier: 2, name: 'Uncommon', threshold: 10, color: '#22c55e' },
  { tier: 3, name: 'Rare', threshold: 25, color: '#3b82f6' },
  { tier: 4, name: 'Epic', threshold: 50, color: '#8b5cf6' },
  { tier: 5, name: 'Elite', threshold: 100, color: '#ec4899' },
  { tier: 6, name: 'Legendary', threshold: 150, color: '#f59e0b' },
  { tier: 7, name: 'Mythic', threshold: 200, color: '#ef4444' },
  { tier: 8, name: 'Ultimate', threshold: 300, color: '#06b6d4' },
];

export interface ChoreProgress {
  choreId: string;
  choreName: string;
  completionCount: number;
  currentTier: number; // 0 = no badge yet
}

export interface BadgeAward {
  id: string;
  profileId: string;
  choreId: string;
  choreName: string;
  tier: number;
  tierName: string;
  tierColor: string;
  awardedAt: string;
}

export interface ChoreStreak {
  choreId: string;
  choreName: string;
  room: string;
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
  totalCompletions: number;
}

export interface XPTransaction {
  id: string;
  amount: number;
  source: 'chore' | 'bonus' | 'badge';
  description: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  profileId: string;
  profileName: string;
  avatarUrl: string | null;
  // Sweep S-22: the profile's chosen colour (the API sends it). Without it the
  // Avatar fell back to a name-hash colour — Leo pink here, orange everywhere else.
  avatarColor?: string;
  role: string;
  totalXp: number;
  currentLevel: number;
  totalCompletions: number;
  pointsBalance: number;
}

// Mock data for Emma (p-003)
export const mockEmmaChoreProgress: ChoreProgress[] = [
  { choreId: 'c-001', choreName: 'Clean Kitchen', completionCount: 47, currentTier: 3 },
  { choreId: 'c-002', choreName: 'Make Bed', completionCount: 30, currentTier: 3 },
  { choreId: 'c-003', choreName: 'Take Out Trash', completionCount: 8, currentTier: 1 },
  { choreId: 'c-004', choreName: 'Vacuum Living Room', completionCount: 3, currentTier: 1 },
];

export const mockEmmaBadges: BadgeAward[] = [
  {
    id: 'ba-001',
    profileId: 'p-003',
    choreId: 'c-001',
    choreName: 'Clean Kitchen',
    tier: 1,
    tierName: 'Common',
    tierColor: '#9ca3af',
    awardedAt: '2026-01-16T10:00:00Z',
  },
  {
    id: 'ba-002',
    profileId: 'p-003',
    choreId: 'c-001',
    choreName: 'Clean Kitchen',
    tier: 2,
    tierName: 'Uncommon',
    tierColor: '#22c55e',
    awardedAt: '2026-02-01T10:00:00Z',
  },
  {
    id: 'ba-003',
    profileId: 'p-003',
    choreId: 'c-001',
    choreName: 'Clean Kitchen',
    tier: 3,
    tierName: 'Rare',
    tierColor: '#3b82f6',
    awardedAt: '2026-02-15T10:00:00Z',
  },
  {
    id: 'ba-004',
    profileId: 'p-003',
    choreId: 'c-002',
    choreName: 'Make Bed',
    tier: 1,
    tierName: 'Common',
    tierColor: '#9ca3af',
    awardedAt: '2026-01-17T10:00:00Z',
  },
  {
    id: 'ba-005',
    profileId: 'p-003',
    choreId: 'c-002',
    choreName: 'Make Bed',
    tier: 2,
    tierName: 'Uncommon',
    tierColor: '#22c55e',
    awardedAt: '2026-02-05T10:00:00Z',
  },
  {
    id: 'ba-006',
    profileId: 'p-003',
    choreId: 'c-002',
    choreName: 'Make Bed',
    tier: 3,
    tierName: 'Rare',
    tierColor: '#3b82f6',
    awardedAt: '2026-02-20T10:00:00Z',
  },
  {
    id: 'ba-007',
    profileId: 'p-003',
    choreId: 'c-003',
    choreName: 'Take Out Trash',
    tier: 1,
    tierName: 'Common',
    tierColor: '#9ca3af',
    awardedAt: '2026-01-25T10:00:00Z',
  },
  {
    id: 'ba-008',
    profileId: 'p-003',
    choreId: 'c-004',
    choreName: 'Vacuum Living Room',
    tier: 1,
    tierName: 'Common',
    tierColor: '#9ca3af',
    awardedAt: '2026-02-10T10:00:00Z',
  },
];

export const mockEmmaStreaks: ChoreStreak[] = [
  {
    choreId: 'c-002',
    choreName: 'Make Bed',
    room: 'Bedroom',
    currentStreak: 7,
    longestStreak: 12,
    lastCompletedDate: '2026-02-24',
    totalCompletions: 30,
  },
  {
    choreId: 'c-001',
    choreName: 'Clean Kitchen',
    room: 'Kitchen',
    currentStreak: 5,
    longestStreak: 8,
    lastCompletedDate: '2026-02-24',
    totalCompletions: 47,
  },
  {
    choreId: 'c-003',
    choreName: 'Take Out Trash',
    room: 'General',
    currentStreak: 0,
    longestStreak: 4,
    lastCompletedDate: '2026-02-20',
    totalCompletions: 8,
  },
  {
    choreId: 'c-004',
    choreName: 'Vacuum Living Room',
    room: 'Living Room',
    currentStreak: 2,
    longestStreak: 2,
    lastCompletedDate: '2026-02-24',
    totalCompletions: 3,
  },
];

export const mockLeaderboard: LeaderboardEntry[] = [
  {
    profileId: 'p-003',
    profileName: 'Emma',
    avatarUrl: null,
    role: 'member',
    totalXp: 650,
    currentLevel: 3,
    totalCompletions: 88,
    pointsBalance: 120,
  },
  {
    profileId: 'p-004',
    profileName: 'Jack',
    avatarUrl: null,
    role: 'member',
    totalXp: 320,
    currentLevel: 2,
    totalCompletions: 52,
    pointsBalance: 80,
  },
  {
    profileId: 'p-001',
    profileName: 'Mom',
    avatarUrl: null,
    role: 'admin',
    totalXp: 200,
    currentLevel: 2,
    totalCompletions: 10,
    pointsBalance: 0,
  },
  {
    profileId: 'p-002',
    profileName: 'Dad',
    avatarUrl: null,
    role: 'admin',
    totalXp: 150,
    currentLevel: 2,
    totalCompletions: 8,
    pointsBalance: 0,
  },
];

export interface FamilyStreak {
  currentStreak: number;
  longestStreak: number;
  lastCompleteDate: string | null;
  streakBrokenBy: string[] | null;
}

export const mockFamilyStreak: FamilyStreak = {
  currentStreak: 12,
  longestStreak: 18,
  lastCompleteDate: '2026-03-31',
  streakBrokenBy: null,
};
