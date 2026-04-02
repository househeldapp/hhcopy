import { create } from 'zustand';
import {
  ChoreProgress,
  BadgeAward,
  ChoreStreak,
  LeaderboardEntry,
  FamilyStreak,
  BADGE_TIERS,
  mockEmmaChoreProgress,
  mockEmmaBadges,
  mockEmmaStreaks,
  mockLeaderboard,
  mockFamilyStreak,
} from '../mocks/gamification';

type LeaderboardSort = 'xp' | 'level' | 'completions';
type LeaderboardPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'allTime';

const PERIOD_MULTIPLIERS: Record<LeaderboardPeriod, number> = {
  daily: 0.05,
  weekly: 0.15,
  monthly: 0.35,
  yearly: 0.8,
  allTime: 1.0,
};

interface LevelInfo {
  level: number;
  currentXpInLevel: number;
  xpForNextLevel: number;
  progress: number; // 0-1
  totalXpForCurrentLevel: number;
  totalXpForNextLevel: number;
}

interface GamificationState {
  choreProgress: Record<string, ChoreProgress[]>;
  badges: Record<string, BadgeAward[]>;
  streaks: Record<string, ChoreStreak[]>;
  leaderboard: LeaderboardEntry[];
  leaderboardSort: LeaderboardSort;
  leaderboardPeriod: LeaderboardPeriod;
  familyStreak: FamilyStreak;
  loadMockData: () => void;
  setLeaderboardSort: (sort: LeaderboardSort) => void;
  setLeaderboardPeriod: (period: LeaderboardPeriod) => void;
  getBadgesForProfile: (profileId: string) => BadgeAward[];
  getProgressForProfile: (profileId: string) => ChoreProgress[];
  getStreaksForProfile: (profileId: string) => ChoreStreak[];
  getLevelInfo: (totalXp: number) => LevelInfo;
  getSortedLeaderboard: () => LeaderboardEntry[];
}

function cumulativeXpForLevel(level: number): number {
  return ((level * (level + 1)) / 2) * 100;
}

function levelFromXp(totalXp: number): number {
  let level = 1;
  while (cumulativeXpForLevel(level) <= totalXp) {
    level++;
  }
  return level - 1 || 1;
}

export const useGamificationStore = create<GamificationState>((set, get) => ({
  choreProgress: {},
  badges: {},
  streaks: {},
  leaderboard: [],
  leaderboardSort: 'xp',
  leaderboardPeriod: 'allTime',
  familyStreak: {
    currentStreak: 0,
    longestStreak: 0,
    lastCompleteDate: null,
    streakBrokenBy: null,
  },

  loadMockData: () =>
    set({
      choreProgress: { 'p-003': mockEmmaChoreProgress },
      badges: { 'p-003': mockEmmaBadges },
      streaks: { 'p-003': mockEmmaStreaks },
      leaderboard: mockLeaderboard,
      familyStreak: mockFamilyStreak,
    }),

  setLeaderboardSort: leaderboardSort => set({ leaderboardSort }),
  setLeaderboardPeriod: leaderboardPeriod => set({ leaderboardPeriod }),

  getBadgesForProfile: profileId => get().badges[profileId] || [],
  getProgressForProfile: profileId => get().choreProgress[profileId] || [],
  getStreaksForProfile: profileId => get().streaks[profileId] || [],

  getLevelInfo: totalXp => {
    const level = levelFromXp(totalXp);
    const totalXpForCurrentLevel = cumulativeXpForLevel(level);
    const totalXpForNextLevel = cumulativeXpForLevel(level + 1);
    const xpInRange = totalXpForNextLevel - totalXpForCurrentLevel;
    const currentXpInLevel = totalXp - totalXpForCurrentLevel;
    const progress = xpInRange > 0 ? Math.min(1, Math.max(0, currentXpInLevel / xpInRange)) : 0;

    return {
      level,
      currentXpInLevel,
      xpForNextLevel: xpInRange,
      progress,
      totalXpForCurrentLevel,
      totalXpForNextLevel,
    };
  },

  getSortedLeaderboard: () => {
    const { leaderboard, leaderboardSort, leaderboardPeriod } = get();
    const multiplier = PERIOD_MULTIPLIERS[leaderboardPeriod];
    const adjusted = leaderboard.map(e => ({
      ...e,
      totalXp: Math.round(e.totalXp * multiplier),
      totalCompletions: Math.round(e.totalCompletions * multiplier),
    }));
    switch (leaderboardSort) {
      case 'xp':
        adjusted.sort((a, b) => b.totalXp - a.totalXp);
        break;
      case 'level':
        adjusted.sort((a, b) => b.currentLevel - a.currentLevel || b.totalXp - a.totalXp);
        break;
      case 'completions':
        adjusted.sort((a, b) => b.totalCompletions - a.totalCompletions);
        break;
    }
    return adjusted;
  },
}));

export { BADGE_TIERS };
