import { create } from 'zustand';
import { Profile, Household } from '../types';
import * as auth from '../services/auth';
import { mapApiProfileToProfile, mapApiHouseholdToHousehold } from '../services/auth';
import type { ApiUser } from '../services/auth';
import { deleteProfileData } from '../services/compliance';

interface ProfileState {
  profiles: Profile[];
  activeProfile: Profile | null;
  household: Household | null;
  setActiveProfile: (profile: Profile) => void;
  clearActiveProfile: () => void;
  addProfile: (profile: Profile) => void;
  // `avatarKey` is transport-only: the S3 key from uploadProfileAvatar that
  // the PATCH persists. It is NOT part of Profile (the server never returns
  // one — reads come back as a signed `avatarUrl`), so it is threaded in
  // alongside the profile fields and stripped before the optimistic merge.
  updateProfile: (
    profileId: string,
    updates: Partial<Omit<Profile, 'id'>> & { avatarKey?: string }
  ) => Promise<void>;
  deleteProfile: (profileId: string) => Promise<void>;
  setHousehold: (household: Household) => void;
  load: () => void;
  loadFromApiUser: (user: ApiUser) => void;
  updatePointsBalance: (profileId: string, delta: number) => void;
  updateXp: (profileId: string, amount: number) => void;
  setNotificationPermission: (profileId: string, granted: boolean) => void;
  setNotificationsEnabled: (profileId: string, enabled: boolean) => Promise<void>;
  // opts pass through to the PATCH — the forced-creation modal opts out of
  // the admin re-prompt (silentOnAdminRequired), which can't present over a
  // native modal on iOS. Optional, so existing call sites are unchanged.
  setProfilePin: (profileId: string, pin: string, opts?: auth.ProfileRequestOpts) => Promise<void>;
  removeProfilePin: (profileId: string) => Promise<void>;
  validateProfilePin: (profileId: string, pin: string) => boolean;
  validateMasterPin: (pin: string) => boolean;
  changeMasterPin: (newPin: string) => Promise<void>;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  activeProfile: null,
  household: null,
  setActiveProfile: profile => set({ activeProfile: profile }),
  clearActiveProfile: () => set({ activeProfile: null }),
  addProfile: profile => set(state => ({ profiles: [...state.profiles, profile] })),
  updateProfile: async (profileId, updates) => {
    const prev = get().profiles.find(p => p.id === profileId);
    if (!prev) return;
    // Split the transport-only avatar key off the Profile fields, so the
    // optimistic merge never writes a non-Profile property into the store.
    // `avatarUrl` still comes through here — as the LOCAL preview uri — so the
    // picked image shows immediately and rolls back with everything else.
    const { avatarKey, ...profileUpdates } = updates;
    // Optimistic update
    set(state => {
      const profiles = state.profiles.map(p =>
        p.id === profileId ? { ...p, ...profileUpdates } : p
      );
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, ...profileUpdates }
          : state.activeProfile;
      return { profiles, activeProfile };
    });
    try {
      const updated = await auth.patchProfile(profileId, {
        name: updates.name,
        role: updates.role,
        avatarKey,
        avatarColor: updates.avatarColor,
        dateOfBirth: updates.dateOfBirth,
      });
      // Merge backend response (server is source of truth)
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updated } : p));
        const activeProfile =
          state.activeProfile?.id === profileId
            ? { ...state.activeProfile, ...updated }
            : state.activeProfile;
        return { profiles, activeProfile };
      });
    } catch (err) {
      // Rollback to the pre-edit snapshot
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? prev : p));
        const activeProfile = state.activeProfile?.id === profileId ? prev : state.activeProfile;
        return { profiles, activeProfile };
      });
      throw err;
    }
  },
  deleteProfile: async profileId => {
    // Server-first, NOT optimistic: the compliance endpoint is the real
    // erasure (ownership + last-admin guards, S3 photo sweep, audited hard
    // cascade — backend delete_profile_data). Local state changes only after
    // the server confirms, so a rejected delete can never show a profile as
    // gone that still exists (and vice versa: the pre-fix local-only delete
    // made the profile vanish while all its data stayed on the server).
    await deleteProfileData(profileId);
    set(state => {
      const profiles = state.profiles.filter(p => p.id !== profileId);
      const activeProfile = state.activeProfile?.id === profileId ? null : state.activeProfile;
      return { profiles, activeProfile };
    });
  },
  setHousehold: household => set({ household }),
  load: () => {
    // Profiles come exclusively from auth (login / checkStoredAuth).
    // No mock fallback — real API only.
  },
  loadFromApiUser: (user: ApiUser) =>
    set({
      profiles: user.household.profiles.map(mapApiProfileToProfile),
      household: mapApiHouseholdToHousehold(user.household),
    }),
  updatePointsBalance: (profileId, delta) =>
    set(state => {
      const profiles = state.profiles.map(p =>
        p.id === profileId ? { ...p, pointsBalance: Math.max(0, p.pointsBalance + delta) } : p
      );
      const activeProfile =
        state.activeProfile?.id === profileId
          ? {
              ...state.activeProfile,
              pointsBalance: Math.max(0, state.activeProfile.pointsBalance + delta),
            }
          : state.activeProfile;
      return { profiles, activeProfile };
    }),
  updateXp: (profileId, amount) =>
    set(state => {
      const profiles = state.profiles.map(p =>
        p.id === profileId ? { ...p, totalXp: p.totalXp + amount } : p
      );
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, totalXp: state.activeProfile.totalXp + amount }
          : state.activeProfile;
      return { profiles, activeProfile };
    }),
  setNotificationPermission: async (profileId: string, granted: boolean) => {
    // Optimistic local update first so the UI doesn't lag the dismissal.
    // On dismissal, bump the prompt-count and stamp dismissed_at — the
    // 14-day single re-prompt rule keys off both fields.
    //
    // PR-FIX-PUSH: this records the OUTCOME of a permission round-trip /
    // prompt interaction — it must NOT touch `notificationsEnabled`. That
    // flag is the user's send preference (it gates notify() server-side,
    // in-app rows included); only an explicit toggle via
    // setNotificationsEnabled may change it. Coupling them here meant one
    // failed token round-trip silently killed all notifications for the
    // profile (the #260 conflation, now fully decoupled).
    const prev = get().profiles.find(p => p.id === profileId);
    if (!prev) return;
    const dismissedAt = granted ? null : new Date().toISOString();
    const newCount = granted
      ? (prev.notificationPromptCount ?? 0)
      : (prev.notificationPromptCount ?? 0) + 1;
    const updates: Partial<Profile> = {
      hasSeenNotificationPrompt: true,
      notificationPromptCount: newCount,
      notificationPromptDismissedAt: dismissedAt,
    };
    set(state => {
      const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updates } : p));
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, ...updates }
          : state.activeProfile;
      return { profiles, activeProfile };
    });
    try {
      await auth.patchProfile(profileId, {
        hasSeenNotificationPrompt: true,
        notificationPromptCount: newCount,
        notificationPromptDismissedAt: dismissedAt,
      });
    } catch {
      // Best-effort persistence — UX should not block on this. The local
      // state still reflects the dismissal so we don't re-prompt mid-
      // session.
    }
  },
  setNotificationsEnabled: async (profileId, enabled) => {
    // Optimistic update
    const prev = get().profiles.find(p => p.id === profileId)?.notificationsEnabled ?? true;
    set(state => {
      const profiles = state.profiles.map(p =>
        p.id === profileId ? { ...p, notificationsEnabled: enabled } : p
      );
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, notificationsEnabled: enabled }
          : state.activeProfile;
      return { profiles, activeProfile };
    });
    try {
      await auth.setProfileNotificationsEnabled(profileId, enabled);
    } catch (err) {
      // Rollback on failure
      set(state => {
        const profiles = state.profiles.map(p =>
          p.id === profileId ? { ...p, notificationsEnabled: prev } : p
        );
        const activeProfile =
          state.activeProfile?.id === profileId
            ? { ...state.activeProfile, notificationsEnabled: prev }
            : state.activeProfile;
        return { profiles, activeProfile };
      });
      throw err;
    }
  },
  setProfilePin: async (profileId, pin, opts) => {
    const prev = get().profiles.find(p => p.id === profileId);
    if (!prev) return;
    // Optimistic update
    set(state => {
      const updates = { pin, hasPinSet: true };
      const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updates } : p));
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, ...updates }
          : state.activeProfile;
      return { profiles, activeProfile };
    });
    try {
      // A pinless admin's FIRST PIN routes via the JWT-authorized
      // set-initial-pin action: the admin-gated PATCH 403s whenever no
      // admin token exists, which is guaranteed at the forced-create gate
      // (FORCED_PIN_TOKEN_GAP_RECON). Overwrites keep the gated PATCH.
      const updated =
        prev.role === 'admin' && !prev.hasPinSet
          ? await auth.setInitialProfilePin(profileId, pin)
          : await auth.patchProfile(profileId, { pin }, opts);
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updated } : p));
        const activeProfile =
          state.activeProfile?.id === profileId
            ? { ...state.activeProfile, ...updated }
            : state.activeProfile;
        return { profiles, activeProfile };
      });
    } catch (err) {
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? prev : p));
        const activeProfile = state.activeProfile?.id === profileId ? prev : state.activeProfile;
        return { profiles, activeProfile };
      });
      throw err;
    }
  },
  removeProfilePin: async profileId => {
    const prev = get().profiles.find(p => p.id === profileId);
    if (!prev) return;
    // Optimistic update
    set(state => {
      const updates = { pin: null, hasPinSet: false };
      const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updates } : p));
      const activeProfile =
        state.activeProfile?.id === profileId
          ? { ...state.activeProfile, ...updates }
          : state.activeProfile;
      return { profiles, activeProfile };
    });
    try {
      const updated = await auth.patchProfile(profileId, { pin: '' });
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? { ...p, ...updated } : p));
        const activeProfile =
          state.activeProfile?.id === profileId
            ? { ...state.activeProfile, ...updated }
            : state.activeProfile;
        return { profiles, activeProfile };
      });
    } catch (err) {
      set(state => {
        const profiles = state.profiles.map(p => (p.id === profileId ? prev : p));
        const activeProfile = state.activeProfile?.id === profileId ? prev : state.activeProfile;
        return { profiles, activeProfile };
      });
      throw err;
    }
  },
  validateProfilePin: (profileId, pin) => {
    const { profiles, household } = get();
    const profile = profiles.find(p => p.id === profileId);
    if (!profile) return false;
    if (profile.pin === pin) return true;
    if (household?.masterPin === pin) return true;
    return false;
  },
  validateMasterPin: pin => {
    const { household } = get();
    return household?.masterPin === pin;
  },
  changeMasterPin: async newPin => {
    // Only commit the new PIN to local state after the backend
    // acknowledges. The previous behaviour wrote it regardless of API
    // failure, which left validateMasterPin matching a PIN that didn't
    // actually persist — broken on next session.
    await auth.changeMasterPin(newPin);
    set(state => ({
      household: state.household ? { ...state.household, masterPin: newPin } : state.household,
    }));
  },
}));
