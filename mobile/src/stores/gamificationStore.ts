import { create } from 'zustand';
import { captureException } from '../services/telemetry';
import {
  ChoreProgress,
  BadgeAward,
  ChoreStreak,
  LeaderboardEntry,
  FamilyStreak,
  BADGE_TIERS,
} from '../mocks/gamification';
import * as gamificationApi from '../services/gamification';
import { useProfileStore } from './profileStore';
import { useAuthStore } from './authStore';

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
  loading: boolean;
  // D3 (recon Class 4): first-successful-load marker + load-failure state,
  // so screens can distinguish fetching / loaded-empty / failed.
  loaded: boolean;
  // Perf #5: which profiles have per-profile progress/badges fetched, so
  // lazy loads (loadProfile) are one-shot per profile per session.
  loadedProfiles: Record<string, boolean>;
  error: string | null;
  load: () => void;
  loadFromApi: () => Promise<void>;
  loadProfile: (profileId: string) => Promise<void>;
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

interface ProfileGamificationData {
  progress: Awaited<ReturnType<typeof gamificationApi.listProgress>>;
  badges: Awaited<ReturnType<typeof gamificationApi.listBadges>>;
}

async function fetchProfileData(profileId: string): Promise<ProfileGamificationData> {
  const [progress, badges] = await Promise.all([
    gamificationApi.listProgress(profileId),
    gamificationApi.listBadges(profileId),
  ]);
  return { progress, badges };
}

function mapProfileData({ progress, badges }: ProfileGamificationData): {
  choreProgress: ChoreProgress[];
  badges: BadgeAward[];
  streaks: ChoreStreak[];
} {
  return {
    choreProgress: progress.map(p => ({
      choreId: p.choreId,
      choreName: p.choreName,
      completionCount: p.completionCount,
      currentTier: p.currentTier,
    })),
    badges: badges.map(b => ({
      id: b.id,
      profileId: b.profileId,
      choreId: b.choreId,
      choreName: b.choreName,
      tier: b.tier,
      tierName: b.tierName,
      tierColor: b.tierColor,
      awardedAt: b.awardedAt,
    })),
    streaks: progress.map(p => ({
      choreId: p.choreId,
      choreName: p.choreName,
      room: p.room,
      currentStreak: p.currentStreak,
      longestStreak: p.longestStreak,
      lastCompletedDate: p.lastCompletedDate,
      totalCompletions: p.completionCount,
    })),
  };
}

// In-flight dedupe for loadProfile — a badges screen and a streaks screen
// mounting in the same tick must not double-fetch the same profile.
const profileLoadsInFlight = new Set<string>();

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
  loading: false,
  loaded: false,
  loadedProfiles: {},
  error: null,

  load: () => {
    if (useAuthStore.getState().isAuthenticated) {
      get().loadFromApi();
    }
  },

  loadFromApi: async () => {
    set({ loading: true, error: null });
    try {
      // Perf #5: fetch the leaderboard plus the ACTIVE profile's progress and
      // badges only. The old shape fanned out per household profile (5
      // profiles = 11 requests, fired twice at login), but every per-profile
      // consumer (badges, streaks, profile tab) renders the active profile —
      // other profiles lazy-load via loadProfile when a screen needs them.
      const activeId = useProfileStore.getState().activeProfile?.id;
      const [leaderboard, activeData] = await Promise.all([
        gamificationApi.getLeaderboard('all'),
        activeId ? fetchProfileData(activeId) : Promise.resolve(null),
      ]);

      const profiles = useProfileStore.getState().profiles;
      const profilesById = Object.fromEntries(profiles.map(p => [p.id, p]));
      set(state => {
        const patch: Partial<GamificationState> = {
          leaderboard: leaderboard.map(e => ({
            profileId: e.profileId,
            profileName: e.profileName,
            avatarUrl: e.avatarUrl,
            role: e.role,
            totalXp: e.totalXp,
            currentLevel: e.currentLevel,
            totalCompletions: 0,
            pointsBalance: profilesById[e.profileId]?.pointsBalance ?? 0,
          })),
          loading: false,
          loaded: true,
        };
        if (activeId && activeData) {
          // Merge, don't replace — lazily-loaded profiles keep their data.
          const mapped = mapProfileData(activeData);
          patch.choreProgress = { ...state.choreProgress, [activeId]: mapped.choreProgress };
          patch.badges = { ...state.badges, [activeId]: mapped.badges };
          patch.streaks = { ...state.streaks, [activeId]: mapped.streaks };
          patch.loadedProfiles = { ...state.loadedProfiles, [activeId]: true };
        }
        return patch;
      });
    } catch (err) {
      captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'gamificationStore' },
      });
      set({ loading: false, error: "Couldn't load progress and badges." });
    }
  },

  // Perf #5 lazy path: one-shot per-profile fetch for screens that render a
  // profile the entry-point load didn't cover (e.g. badges opened right
  // after a profile switch, before Home's focus refetch lands). Deduped
  // against both completed loads and in-flight ones; best-effort — a
  // failure leaves existing state untouched.
  loadProfile: async profileId => {
    if (!profileId || get().loadedProfiles[profileId] || profileLoadsInFlight.has(profileId)) {
      return;
    }
    profileLoadsInFlight.add(profileId);
    try {
      const mapped = mapProfileData(await fetchProfileData(profileId));
      set(state => ({
        choreProgress: { ...state.choreProgress, [profileId]: mapped.choreProgress },
        badges: { ...state.badges, [profileId]: mapped.badges },
        streaks: { ...state.streaks, [profileId]: mapped.streaks },
        loadedProfiles: { ...state.loadedProfiles, [profileId]: true },
      }));
    } catch (err) {
      captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'gamificationStore' },
      });
    } finally {
      profileLoadsInFlight.delete(profileId);
    }
  },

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
