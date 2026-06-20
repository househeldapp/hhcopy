/**
 * Setup-first onboarding state — R2 (client-buffered).
 *
 * R2 flips onboarding from the legacy server-draft + claim path to the
 * client-buffered signup-lite + commit-setup path. The full setup payload now
 * lives CLIENT-SIDE until the $1 payment confirms — no child PII reaches the
 * server pre-consent (COPPA data-minimization). `AnonymousSession` is no longer
 * minted or written.
 *
 * Flow:
 *   - Setup screens read this store + call patch() to write. patch() updates
 *     memory immediately and debounce-persists the draft LOCALLY (a JSON file
 *     via expo-file-system; the master PIN to SecureStore). See services/setupDraft.
 *   - /(setup)/account → signupLite(): creates User + Household ONLY (household
 *     name + master PIN + email/password + dual consent). No child data. The
 *     local draft is kept (it's committed after payment).
 *   - /(setup)/payment → $1 Checkout → pollUntilEntitled → commitSetup(): sends
 *     the buffered members/chores/rewards/allowance to commit-setup. Consent is
 *     stamped by the $1 webhook; commit is consent-gated (409 consent_pending →
 *     keep polling; 409 already_committed → treat as done).
 *   - /(setup)/complete → clearLocal(): wipes the local draft once profiles exist.
 *
 * Cross-store coupling mirrors the prior claim() (authStore/profileStore/rewardStore
 * via getState()).
 */

import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';
import * as authService from '../services/auth';
import * as setupService from '../services/setup';
import type {
  SetupAllowance,
  SetupChore,
  SetupMember,
  SetupReward,
  CommitSetupOutcome,
} from '../services/setup';
import { clearDraft, loadDraft, saveDraft, type SetupDraft } from '../services/setupDraft';
import { useAuthStore } from './authStore';
import { useProfileStore } from './profileStore';
import { useRewardStore } from './rewardStore';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

interface SetupState {
  hydrated: boolean; // true once hydrate() has run (even if no draft was found)
  loading: boolean;
  error: string | null;

  householdName: string;
  masterPin: string;
  members: SetupMember[];
  chores: SetupChore[];
  rewards: SetupReward[];
  allowance: SetupAllowance;
  weeklyResetDay: number;
  monthlyResetDay: number;

  hydrate: () => Promise<void>;
  patch: (partial: PartialSetupPatch) => void;
  flush: () => Promise<void>; // force-persist the local draft now
  hasDraft: () => boolean;
  signupLite: (input: {
    email: string;
    password: string;
    coppa_consent: boolean;
    parental_disclosure_consent: boolean;
  }) => Promise<void>;
  commitSetup: () => Promise<CommitSetupOutcome>;
  discard: () => Promise<void>; // "start over" — wipe local draft + state
  clearLocal: () => Promise<void>; // post-complete wipe (local draft + state)
  reset: () => void; // in-memory reset only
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
  weeklyResetDay: 1,
  monthlyResetDay: 1,
};

// ---------------------------------------------------------------------------
// Debounce — coalesces N patches into one local persist ~1s after the last.
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 1000;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSave() {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void useSetupStore.getState().flush();
  }, DEBOUNCE_MS);
}

function buildDraft(state: SetupState): SetupDraft {
  return {
    householdName: state.householdName,
    members: state.members,
    chores: state.chores,
    rewards: state.rewards,
    allowance: state.allowance,
    weeklyResetDay: state.weeklyResetDay,
    monthlyResetDay: state.monthlyResetDay,
  };
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useSetupStore = create<SetupState>((set, get) => ({
  hydrated: false,
  loading: false,
  error: null,
  ...EMPTY_STATE_FIELDS,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const { draft, masterPin } = await loadDraft();
      if (draft) {
        set({
          householdName: draft.householdName ?? '',
          masterPin,
          members: draft.members ?? [],
          chores: draft.chores ?? [],
          rewards: draft.rewards ?? [],
          allowance: draft.allowance ?? EMPTY_ALLOWANCE,
          weeklyResetDay: draft.weeklyResetDay ?? 1,
          monthlyResetDay: draft.monthlyResetDay ?? 1,
          hydrated: true,
        });
      } else {
        set({ masterPin: masterPin || '', hydrated: true });
      }
    } catch (err) {
      // A corrupt/unreadable draft must not wedge the welcome screen — start fresh.
      Sentry.captureException(err, { tags: { area: 'setupStore.hydrate' }, level: 'warning' });
      set({ hydrated: true });
    }
  },

  patch: partial => {
    set(state => ({ ...state, ...partial }));
    scheduleSave();
  },

  flush: async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    try {
      await saveDraft(buildDraft(get()), get().masterPin);
    } catch (err) {
      // Best-effort local persistence — a failed write only costs cross-restart
      // resume, not the in-memory flow.
      Sentry.captureException(err, { tags: { area: 'setupStore.flush' }, level: 'warning' });
    }
  },

  hasDraft: () => {
    const s = get();
    return s.householdName.trim().length > 0 || s.members.length > 0;
  },

  signupLite: async input => {
    await get().flush(); // ensure the buffered draft is on disk before we leave this screen
    set({ loading: true, error: null });
    try {
      const resp = await setupService.signupLite({
        email: input.email,
        password: input.password,
        household_name: get().householdName,
        master_pin: get().masterPin,
        coppa_consent: input.coppa_consent,
        parental_disclosure_consent: input.parental_disclosure_consent,
      });
      // User + Household exist now (no profiles yet — those land at commit).
      useProfileStore.getState().loadFromApiUser(resp.user);
      useAuthStore.setState({ isAuthenticated: true, user: resp.user, loading: false });
      set({ loading: false });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create your account.';
      set({ error: message, loading: false });
      throw err;
    }
  },

  commitSetup: async () => {
    const state = get();
    const outcome = await setupService.commitSetup({
      members: state.members,
      chores: state.chores,
      rewards: state.rewards,
      allowance: state.allowance,
    });
    if (outcome === 'consent_pending') return outcome;
    // committed | already_committed → profiles now exist server-side. Refresh
    // the user so profileStore has them, and carry the reset days into
    // rewardStore (no backend home — mirrors the legacy claim).
    try {
      const user = await authService.me();
      useProfileStore.getState().loadFromApiUser(user);
      useAuthStore.setState({ user });
    } catch (err) {
      Sentry.captureException(err, {
        tags: { area: 'setupStore.commitSetup.refresh' },
        level: 'warning',
      });
    }
    useRewardStore.getState().setWeeklyResetDay(state.weeklyResetDay);
    useRewardStore.getState().setMonthlyResetDay(state.monthlyResetDay);
    return outcome;
  },

  discard: async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    await clearDraft().catch(err =>
      Sentry.captureException(err, { tags: { area: 'setupStore.discard' }, level: 'warning' })
    );
    set({ hydrated: true, ...EMPTY_STATE_FIELDS });
  },

  clearLocal: async () => {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    await clearDraft().catch(err =>
      Sentry.captureException(err, { tags: { area: 'setupStore.clearLocal' }, level: 'warning' })
    );
    set({ ...EMPTY_STATE_FIELDS });
  },

  reset: () => {
    set({ hydrated: false, loading: false, error: null, ...EMPTY_STATE_FIELDS });
  },
}));
