/**
 * Setup-first onboarding state (Phase 3).
 *
 * Backs the /(setup)/* screens. The flow:
 *   - Welcome → user taps Get Started → ensureSession() lazily mints an
 *     AnonymousSession on the backend + persists the UUID via secure
 *     storage so app-restart resumes where the user left off.
 *   - Each setup screen reads from this store + calls patch() to write
 *     its changes. patch() updates local state immediately so the UI
 *     never lags; a 1-second debounce schedules a PATCH to the backend
 *     so we don't fire one request per keystroke.
 *   - On Continue from /(setup)/account, claim() calls signup-and-claim
 *     which turns session.data into a User + Household + Profiles +
 *     chores + rewards + allowance. authStore + profileStore are
 *     populated from the response so the rest of the app sees an
 *     authenticated user immediately.
 *   - On successful claim, the stored UUID is cleared so a future
 *     unauthenticated visit starts fresh at /(setup)/welcome.
 *
 * Cross-store coupling: claim() reaches into authStore + profileStore
 * directly via getState() — mirrors the pattern used elsewhere
 * (e.g. choreStore reaching into profileStore for activeProfile).
 */

import { create } from 'zustand';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Sentry from '@sentry/react-native';
import * as setupService from '../services/setup';
import type {
  SetupAllowance,
  SetupChore,
  SetupData,
  SetupMember,
  SetupReward,
} from '../services/setup';
import { useAuthStore } from './authStore';
import { useProfileStore } from './profileStore';
import { useRewardStore } from './rewardStore';

// ---------------------------------------------------------------------------
// Persistence — same pattern as api.ts (SecureStore on native, localStorage
// on web, since SecureStore is native-only).
// ---------------------------------------------------------------------------

const SESSION_UUID_KEY = 'hh_setup_session_uuid';

const isWeb = Platform.OS === 'web';

async function storedUuidGet(): Promise<string | null> {
  if (isWeb) {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(SESSION_UUID_KEY);
  }
  return SecureStore.getItemAsync(SESSION_UUID_KEY);
}

async function storedUuidSet(value: string): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.setItem(SESSION_UUID_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(SESSION_UUID_KEY, value);
}

async function storedUuidClear(): Promise<void> {
  if (isWeb) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(SESSION_UUID_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(SESSION_UUID_KEY);
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface SetupState {
  uuid: string | null;
  hydrated: boolean; // true once hydrate() has run (even if nothing was found)
  loading: boolean; // in-flight session create / fetch
  error: string | null;

  // Setup payload — mirrors the backend's expected session.data shape.
  householdName: string;
  masterPin: string;
  members: SetupMember[];
  chores: SetupChore[];
  rewards: SetupReward[];
  allowance: SetupAllowance;
  // QA-7 (Q4-A): household-level reward reset days. Rehydrated into
  // rewardStore after claim (see claim()).
  weeklyResetDay: number;
  monthlyResetDay: number;

  hydrate: () => Promise<void>;
  ensureSession: () => Promise<string>;
  patch: (partial: PartialSetupPatch) => void;
  flush: () => Promise<void>;
  claim: (input: {
    email: string;
    password: string;
    coppa_consent: boolean;
    parental_disclosure_consent: boolean;
  }) => Promise<void>;
  discard: () => Promise<void>;
  reset: () => void;
}

export type PartialSetupPatch = Partial<{
  householdName: string;
  masterPin: string;
  members: SetupMember[];
  chores: SetupChore[];
  rewards: SetupReward[];
  allowance: SetupAllowance;
  weeklyResetDay: number;
  monthlyResetDay: number;
}>;

const EMPTY_ALLOWANCE: SetupAllowance = {
  period: 'disabled',
  // QA-9 #16: auto-payout defaults ON for new setups. This seed is the single
  // source of truth — the screen reads it directly (no `?? true` band-aid). The
  // 'disabled'/skip paths still force it false when there's no allowance.
  auto_payout: true,
  per_user_amounts: {},
};

const EMPTY_STATE_FIELDS = {
  householdName: '',
  masterPin: '',
  members: [] as SetupMember[],
  chores: [] as SetupChore[],
  rewards: [] as SetupReward[],
  allowance: EMPTY_ALLOWANCE,
  // Defaults mirror rewardStore (weeklyResetDay / monthlyResetDay = 1).
  weeklyResetDay: 1,
  monthlyResetDay: 1,
};

// ---------------------------------------------------------------------------
// Debounce — coalesces N patches into one PATCH ~1s after the last call.
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 1000;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSync() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void useSetupStore.getState().flush();
  }, DEBOUNCE_MS);
}

function buildSessionData(state: SetupState): SetupData {
  return {
    household_name: state.householdName,
    master_pin: state.masterPin,
    members: state.members,
    chores: state.chores,
    rewards: state.rewards,
    allowance: state.allowance,
    weekly_reset_day: state.weeklyResetDay,
    monthly_reset_day: state.monthlyResetDay,
  };
}

function applyServerSnapshot(data: SetupData) {
  useSetupStore.setState({
    householdName: data.household_name ?? '',
    masterPin: data.master_pin ?? '',
    members: data.members ?? [],
    chores: data.chores ?? [],
    rewards: data.rewards ?? [],
    allowance: data.allowance ?? EMPTY_ALLOWANCE,
    weeklyResetDay: data.weekly_reset_day ?? 1,
    monthlyResetDay: data.monthly_reset_day ?? 1,
  });
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSetupStore = create<SetupState>((set, get) => ({
  uuid: null,
  hydrated: false,
  loading: false,
  error: null,
  ...EMPTY_STATE_FIELDS,

  hydrate: async () => {
    if (get().hydrated) return;
    const stored = await storedUuidGet();
    if (!stored) {
      set({ hydrated: true });
      return;
    }
    set({ loading: true });
    try {
      const session = await setupService.getSession(stored);
      set({ uuid: session.id, loading: false, hydrated: true });
      applyServerSnapshot(session.data);
    } catch (err) {
      // 404 = expired or claimed. Treat both as "stale, start fresh."
      // Anything else: report to Sentry but still let the user start
      // a new session so the welcome screen isn't stuck.
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status !== 404) {
        Sentry.captureException(err, {
          tags: { area: 'setupStore.hydrate', uuid: stored.slice(0, 8) },
          level: 'warning',
        });
      }
      await storedUuidClear();
      set({ uuid: null, loading: false, hydrated: true });
    }
  },

  ensureSession: async () => {
    const existing = get().uuid;
    if (existing) return existing;
    set({ loading: true, error: null });
    try {
      const session = await setupService.createSession();
      await storedUuidSet(session.id);
      set({ uuid: session.id, loading: false });
      return session.id;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not start setup.';
      set({ error: message, loading: false });
      throw err;
    }
  },

  patch: partial => {
    set(state => ({ ...state, ...partial }));
    scheduleSync();
  },

  flush: async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const state = get();
    let uuid = state.uuid;
    if (!uuid) {
      // First flush from a still-anonymous session: lazily mint one.
      uuid = await get().ensureSession();
    }
    // QA-6 Issue 4 (telemetry only): breadcrumb flush start/ok + flag
    // unusually slow flushes, so the intermittent setup freeze can be
    // correlated in Sentry. No behavioural change.
    const startedAt = Date.now();
    Sentry.addBreadcrumb({ category: 'setup.flush', message: 'flush start', level: 'info' });
    try {
      const data = buildSessionData(get());
      await setupService.updateSession(uuid, data);
      const ms = Date.now() - startedAt;
      Sentry.addBreadcrumb({
        category: 'setup.flush',
        message: 'flush ok',
        level: 'info',
        data: { ms },
      });
      if (ms > 3000) {
        Sentry.captureMessage('setup flush slow', {
          level: 'warning',
          tags: { area: 'setupStore.flush' },
          extra: { ms },
        });
      }
    } catch (err) {
      Sentry.addBreadcrumb({ category: 'setup.flush', message: 'flush error', level: 'warning' });
      const status = (err as { response?: { status?: number } }).response?.status;
      if (status === 404) {
        // Backend says the session is gone (expired or claimed by
        // another tab). Clear the UUID + state so the next ensureSession
        // mints a fresh one — the user only loses the in-progress draft,
        // not their already-claimed work.
        await storedUuidClear();
        set({ uuid: null });
      } else {
        Sentry.captureException(err, {
          tags: { area: 'setupStore.flush', uuid: uuid.slice(0, 8) },
          level: 'warning',
        });
      }
    }
  },

  claim: async input => {
    await get().flush();
    const uuid = get().uuid;
    if (!uuid) {
      throw new Error('Setup session is missing — please restart.');
    }
    set({ loading: true, error: null });
    try {
      const resp = await setupService.signupAndClaim({
        email: input.email,
        password: input.password,
        anonymous_session_id: uuid,
        coppa_consent: input.coppa_consent,
        parental_disclosure_consent: input.parental_disclosure_consent,
      });
      // Backend persisted the JWT pair inside the service. Wire the
      // rest of the app to the new user via the existing stores so
      // any guards on /(app)/* see an authenticated session.
      useProfileStore.getState().loadFromApiUser(resp.user);
      useAuthStore.setState({ isAuthenticated: true, user: resp.user, loading: false });
      // QA-7 (Q4-A): reward reset days have no backend home, so carry the
      // setup-chosen values straight into rewardStore now that the user
      // exists. Matches in-app, where these live only in rewardStore.
      const { weeklyResetDay, monthlyResetDay } = get();
      useRewardStore.getState().setWeeklyResetDay(weeklyResetDay);
      useRewardStore.getState().setMonthlyResetDay(monthlyResetDay);
      // Phase 3 hotfix 9 Item 1 (P0 data loss): the session is genuinely
      // gone server-side so the UUID gets cleared from SecureStore here.
      // The in-memory store fields stay populated so /(setup)/payment +
      // /(setup)/review's back path still see members/chores/rewards/
      // allowance — the wipe is deferred to /(setup)/complete's effect.
      // Previously we wiped both at once and any back-from-payment
      // rendered a blank review screen.
      await storedUuidClear();
      set({ uuid: null, loading: false, hydrated: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not complete signup.';
      set({ error: message, loading: false });
      throw err;
    }
  },

  discard: async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const uuid = get().uuid;
    if (uuid) {
      try {
        await setupService.deleteSession(uuid);
      } catch (err) {
        // Best-effort — the cron will reap it within 7 days even if
        // this DELETE fails.
        Sentry.captureException(err, {
          tags: { area: 'setupStore.discard', uuid: uuid.slice(0, 8) },
          level: 'warning',
        });
      }
    }
    await storedUuidClear();
    set({ uuid: null, hydrated: true, ...EMPTY_STATE_FIELDS });
  },

  reset: () => {
    set({ uuid: null, hydrated: false, loading: false, error: null, ...EMPTY_STATE_FIELDS });
  },
}));
