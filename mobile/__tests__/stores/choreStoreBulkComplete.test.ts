/**
 * PR-FIX-7 — bulkCompleteOverdue symmetric refresh + points totals.
 *
 * Catch-up smoke (Leke, 2026-06-11): the confirm dialog says "Points are
 * credited right away" but the visible balance stayed stale until the next
 * app-start auth check — bulkCompleteOverdue mapped the returned instances
 * but, unlike approveChore, never refreshed the active profile. It also
 * returned only counts, so the toast couldn't show point figures.
 */
import { useChoreStore } from '../../src/stores/choreStore';
import { useProfileStore } from '../../src/stores/profileStore';

const mockCheckStoredAuth = jest.fn();

jest.mock('../../src/services/chores', () => ({
  __esModule: true,
  bulkCompleteInstances: jest.fn(),
}));

jest.mock('../../src/stores/authStore', () => ({
  __esModule: true,
  useAuthStore: { getState: () => ({ checkStoredAuth: mockCheckStoredAuth }) },
}));

import * as choresApi from '../../src/services/chores';

const kid = {
  id: 'kid1',
  name: 'Emma',
  role: 'member',
  pointsBalance: 100,
  totalXp: 0,
} as never;

const mkInstance = (over: Record<string, unknown>) =>
  ({
    id: 'i1',
    choreId: 'c1',
    choreName: 'Make Bed',
    assignedTo: 'kid1',
    status: 'incomplete',
    dueDate: '2026-06-01',
    xpAwarded: 0,
    rewardPoints: 0,
    perInstanceRewardPoints: null,
    photos: [],
    checklist: [],
    checklistCompleted: {},
    ...over,
  }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [kid], activeProfile: kid });
  useChoreStore.setState({
    choreInstances: [mkInstance({ id: 'i1' }), mkInstance({ id: 'i2' })],
  });
});

describe('bulkCompleteOverdue', () => {
  it('refreshes the active profile balance when instances are credited', async () => {
    (choresApi.bulkCompleteInstances as jest.Mock).mockResolvedValue({
      credited: 1,
      queued: 0,
      instances: [mkInstance({ id: 'i1', status: 'approved', xpAwarded: 10 })],
    });
    // checkStoredAuth re-fetches /auth/me/ — simulate the server's new balance.
    mockCheckStoredAuth.mockImplementation(async () => {
      useProfileStore.setState({ profiles: [{ ...(kid as object), pointsBalance: 110 } as never] });
    });

    await useChoreStore.getState().bulkCompleteOverdue(['i1']);

    expect(mockCheckStoredAuth).toHaveBeenCalled();
    expect(useProfileStore.getState().activeProfile?.pointsBalance).toBe(110);
  });

  it('returns credited and pending point totals for the toast', async () => {
    (choresApi.bulkCompleteInstances as jest.Mock).mockResolvedValue({
      credited: 1,
      queued: 1,
      instances: [
        mkInstance({ id: 'i1', status: 'approved', xpAwarded: 10 }),
        // Pending value: per-instance override wins, else chore default.
        mkInstance({
          id: 'i2',
          status: 'awaiting_approval',
          rewardPoints: 5,
          perInstanceRewardPoints: 15,
        }),
      ],
    });

    const result = await useChoreStore.getState().bulkCompleteOverdue(['i1', 'i2']);

    expect(result).toEqual(
      expect.objectContaining({ credited: 1, queued: 1, creditedPoints: 10, pendingPoints: 15 })
    );
  });

  it('does not refresh when nothing was credited (approval-only batch)', async () => {
    (choresApi.bulkCompleteInstances as jest.Mock).mockResolvedValue({
      credited: 0,
      queued: 2,
      instances: [
        mkInstance({ id: 'i1', status: 'awaiting_approval', rewardPoints: 5 }),
        mkInstance({ id: 'i2', status: 'awaiting_approval', rewardPoints: 5 }),
      ],
    });

    await useChoreStore.getState().bulkCompleteOverdue(['i1', 'i2']);

    expect(mockCheckStoredAuth).not.toHaveBeenCalled();
  });
});
