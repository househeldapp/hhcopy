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

type ApiLeaderboardPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all';

/**
 * Client period → the `period` query param the API already accepts.
 *
 * This replaces a set of invented multipliers (daily 0.05, weekly 0.15,
 * monthly 0.35, yearly 0.8) that were applied to the all-time total. The
 * store only ever fetched 'all', so every period except All Time showed a
 * fabricated number — a fixed fraction of lifetime XP rather than XP earned
 * in the window. The backend has always computed the real figure from
 * XPTransaction rows in the period (`leaderboard_for_household`).
 */
const PERIOD_TO_API: Record<LeaderboardPeriod, ApiLeaderboardPeriod> = {
  daily: 'daily',
  weekly: 'weekly',
  monthly: 'monthly',
  yearly: 'yearly',
  allTime: 'all',
};

// Latest-wins guard: tapping through the period chips fires overlapping
// requests, and without this a slow earlier response could land after a
// faster later one and leave the list showing the wrong period.
let leaderboardRequestId = 0;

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
  // Set while a period switch is in flight, so the screen can show the
  // numbers are being refetched instead of leaving the previous period's
  // figures on screen looking like the new period's.
  leaderboardLoading: boolean;
  error: string | null;
  load: () => void;
  loadFromApi: () => Promise<void>;
  loadProfile: (profileId: string) => Promise<void>;
  loadLeaderboard: (period?: LeaderboardPeriod) => Promise<void>;
  setLeaderboardSort: (sort: LeaderboardSort) => void;
  setLeaderboardPeriod: (period: LeaderboardPeriod) => void;
  getBadgesForProfile: (profileId: string) => BadgeAward[];
  getProgressForProfile: (profileId: string) => ChoreProgress[];
  getStreaksForProfile: (profileId: string) => ChoreStreak[];
  getSortedLeaderboard: () => LeaderboardEntry[];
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

/**
 * API leaderboard rows → store rows.
 *
 * `pointsBalance` is joined from the profile store; `totalCompletions` stays 0
 * because the leaderboard payload carries no completion count (see the
 * "completions" sort caveat in the PR — a pre-existing, separate gap).
 */
function mapLeaderboard(
  entries: Awaited<ReturnType<typeof gamificationApi.getLeaderboard>>
): LeaderboardEntry[] {
  const profilesById = Object.fromEntries(useProfileStore.getState().profiles.map(p => [p.id, p]));
  return entries.map(e => ({
    profileId: e.profileId,
    profileName: e.profileName,
    avatarUrl: e.avatarUrl,
    // Sweep S-22: without this the row and podium fell back to a name-hash
    // colour. Blank → undefined so the Avatar still picks one.
    avatarColor: e.avatarColor || undefined,
    role: e.role,
    totalXp: e.totalXp,
    currentLevel: e.currentLevel,
    totalCompletions: 0,
    pointsBalance: profilesById[e.profileId]?.pointsBalance ?? 0,
  }));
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
  loading: false,
  loaded: false,
  loadedProfiles: {},
  leaderboardLoading: false,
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
      // Honour the period the user is actually looking at. This used to be a
      // hardcoded 'all' with the other periods faked client-side.
      const requestId = ++leaderboardRequestId;
      const [leaderboard, activeData] = await Promise.all([
        gamificationApi.getLeaderboard(PERIOD_TO_API[get().leaderboardPeriod]),
        activeId ? fetchProfileData(activeId) : Promise.resolve(null),
      ]);

      set(state => {
        const patch: Partial<GamificationState> = {
          loading: false,
          loaded: true,
        };
        // A period switch that started after this load owns the list now.
        if (requestId === leaderboardRequestId) {
          patch.leaderboard = mapLeaderboard(leaderboard);
          patch.leaderboardLoading = false;
        }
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

  // Refetch just the leaderboard for a period. The window is computed
  // SERVER-side from XPTransaction rows, so switching period is a real
  // request, not arithmetic on the all-time total.
  loadLeaderboard: async period => {
    const target = period ?? get().leaderboardPeriod;
    const requestId = ++leaderboardRequestId;
    // Clear the rows: they belong to the previous period, and leaving them up
    // would present them as the newly-selected period's figures — the same
    // class of lie the multipliers told, just briefer.
    set({ leaderboardLoading: true, leaderboard: [], error: null });
    try {
      const entries = await gamificationApi.getLeaderboard(PERIOD_TO_API[target]);
      // Drop a stale response: the user has since picked another period.
      if (requestId !== leaderboardRequestId) return;
      set({ leaderboard: mapLeaderboard(entries), leaderboardLoading: false, loaded: true });
    } catch (err) {
      captureException(err, {
        level: 'warning',
        tags: { area: 'background-sync', store: 'gamificationStore' },
      });
      if (requestId === leaderboardRequestId) {
        set({ leaderboardLoading: false, error: "Couldn't load the leaderboard." });
      }
    }
  },

  setLeaderboardSort: leaderboardSort => set({ leaderboardSort }),
  // Sorting is local, but the period changes WHICH XP the server reports —
  // so it has to refetch.
  setLeaderboardPeriod: leaderboardPeriod => {
    if (get().leaderboardPeriod === leaderboardPeriod) return;
    set({ leaderboardPeriod });
    get().loadLeaderboard(leaderboardPeriod);
  },

  getBadgesForProfile: profileId => get().badges[profileId] || [],
  getProgressForProfile: profileId => get().choreProgress[profileId] || [],
  getStreaksForProfile: profileId => get().streaks[profileId] || [],

  // getLevelInfo moved to src/utils/levels.ts — it was a pure function that
  // held a SECOND level curve, disagreeing with the server's. The level a
  // screen shows now comes from the server's `current_level`; the util only
  // supplies progress-bar geometry.

  getSortedLeaderboard: () => {
    const { leaderboard, leaderboardSort } = get();
    // Sort only. The XP figures are whatever the server reported for the
    // selected period — no client-side scaling.
    const adjusted = [...leaderboard];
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
