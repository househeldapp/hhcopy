/**
 * PR-FIX-PUSH (2) — registration/permission outcome must NOT rewrite the
 * user's send preference (`notificationsEnabled`). This finishes the #260
 * decouple: previously a failed/false permission round-trip silently flipped
 * the toggle OFF locally AND persisted `notificationsEnabled: false`, which
 * gates notify() server-side and kills ALL notifications (in-app + push)
 * for the profile. setNotificationPermission now only records prompt
 * bookkeeping (hasSeen / count / dismissedAt).
 */
import { useProfileStore } from '../../src/stores/profileStore';
import * as auth from '../../src/services/auth';

// Hoisted above the imports by babel-plugin-jest-hoist.
jest.mock('../../src/services/auth', () => {
  const actual = jest.requireActual('../../src/services/auth');
  return { __esModule: true, ...actual, patchProfile: jest.fn(() => Promise.resolve()) };
});

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Kid',
    role: 'member',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    notificationsEnabled: true,
    hasSeenNotificationPrompt: false,
    notificationPromptCount: 0,
    notificationPromptDismissedAt: null,
    ...over,
  }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  const profile = mkProfile();
  useProfileStore.setState({ profiles: [profile], activeProfile: profile, household: null });
});

describe('profileStore — setNotificationPermission is decoupled from the send preference', () => {
  it('granted=false does NOT flip notificationsEnabled off', async () => {
    await useProfileStore.getState().setNotificationPermission('p1', false);
    const state = useProfileStore.getState();
    expect(state.profiles[0].notificationsEnabled).toBe(true);
    expect(state.activeProfile?.notificationsEnabled).toBe(true);
  });

  it('does not persist notificationsEnabled to the server in either direction', async () => {
    await useProfileStore.getState().setNotificationPermission('p1', false);
    await useProfileStore.getState().setNotificationPermission('p1', true);
    for (const call of (auth.patchProfile as jest.Mock).mock.calls) {
      expect(call[1]).not.toHaveProperty('notificationsEnabled');
    }
    expect(auth.patchProfile).toHaveBeenCalledTimes(2);
  });

  it('still records prompt bookkeeping (hasSeen, count bump + dismissal stamp on false)', async () => {
    await useProfileStore.getState().setNotificationPermission('p1', false);
    const p = useProfileStore.getState().profiles[0];
    expect(p.hasSeenNotificationPrompt).toBe(true);
    expect(p.notificationPromptCount).toBe(1);
    expect(p.notificationPromptDismissedAt).toEqual(expect.any(String));
  });
});
