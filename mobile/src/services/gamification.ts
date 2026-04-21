import { api } from './api';

interface ApiProgress {
  id: string;
  profile: string;
  chore: string;
  chore_name: string;
  room: string;
  completion_count: number;
  current_tier: number;
  current_streak: number;
  longest_streak: number;
  last_completed_date: string | null;
}

interface ApiBadgeAward {
  id: string;
  profile: string;
  chore: string;
  chore_name: string;
  tier: number;
  tier_name: string;
  tier_color: string;
  awarded_at: string;
}

interface ApiXP {
  id: string;
  profile: string;
  amount: number;
  source: 'chore' | 'bonus' | 'badge';
  reference_id: string | null;
  description: string;
  created_at: string;
}

interface ApiLeaderboardEntry {
  profile_id: string;
  profile_name: string;
  avatar_url: string;
  avatar_color: string;
  role: string;
  total_xp: number;
  current_level: number;
  rank: number;
}

interface ApiBadgeTier {
  tier: number;
  name: string;
  threshold: number;
  color: string;
}

export interface ChoreProgress {
  choreId: string;
  choreName: string;
  room: string;
  completionCount: number;
  currentTier: number;
  currentStreak: number;
  longestStreak: number;
  lastCompletedDate: string | null;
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

export interface XPTransaction {
  id: string;
  amount: number;
  source: ApiXP['source'];
  description: string;
  createdAt: string;
}

export interface LeaderboardEntry {
  profileId: string;
  profileName: string;
  avatarUrl: string | null;
  avatarColor: string;
  role: string;
  totalXp: number;
  currentLevel: number;
  rank: number;
}

interface Paginated<T> {
  results: T[];
}

async function getAll<T>(path: string, params?: Record<string, string>): Promise<T[]> {
  const resp = await api.get<Paginated<T> | T[]>(path, { params });
  if (Array.isArray(resp.data)) return resp.data;
  return resp.data.results;
}

export async function listProgress(profileId?: string): Promise<ChoreProgress[]> {
  const data = await getAll<ApiProgress>(
    '/gamification/progress/',
    profileId ? { profile: profileId } : undefined
  );
  return data.map(p => ({
    choreId: p.chore,
    choreName: p.chore_name,
    room: p.room,
    completionCount: p.completion_count,
    currentTier: p.current_tier,
    currentStreak: p.current_streak,
    longestStreak: p.longest_streak,
    lastCompletedDate: p.last_completed_date,
  }));
}

export async function listBadges(profileId?: string): Promise<BadgeAward[]> {
  const data = await getAll<ApiBadgeAward>(
    '/gamification/badges/',
    profileId ? { profile: profileId } : undefined
  );
  return data.map(b => ({
    id: b.id,
    profileId: b.profile,
    choreId: b.chore,
    choreName: b.chore_name,
    tier: b.tier,
    tierName: b.tier_name,
    tierColor: b.tier_color,
    awardedAt: b.awarded_at,
  }));
}

export async function listXPTransactions(profileId?: string): Promise<XPTransaction[]> {
  const data = await getAll<ApiXP>(
    '/gamification/xp/',
    profileId ? { profile: profileId } : undefined
  );
  return data.map(t => ({
    id: t.id,
    amount: t.amount,
    source: t.source,
    description: t.description,
    createdAt: t.created_at,
  }));
}

export async function getLeaderboard(
  period: 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all' = 'all'
): Promise<LeaderboardEntry[]> {
  const resp = await api.get<ApiLeaderboardEntry[]>('/gamification/leaderboard/', {
    params: { period },
  });
  return resp.data.map(e => ({
    profileId: e.profile_id,
    profileName: e.profile_name,
    avatarUrl: e.avatar_url || null,
    avatarColor: e.avatar_color,
    role: e.role,
    totalXp: e.total_xp,
    currentLevel: e.current_level,
    rank: e.rank,
  }));
}

export async function getBadgeTiers(): Promise<ApiBadgeTier[]> {
  const resp = await api.get<ApiBadgeTier[]>('/gamification/badge-tiers/');
  return resp.data;
}
