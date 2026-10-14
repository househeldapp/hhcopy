/**
 * Sweep S-33 / S-20 — partial updates sent a blank name.
 *
 * On both platforms (walked on Android): Manage Chores → swipe → Pause,
 * Manage Rewards → Pause, and the Assign Chores grid's Apply each PATCHed a
 * body built for a full create — `name: ''`, `recurrence_pattern: ''`,
 * `one_time_date: null`, … and for chores no `is_active` at all. The server
 * rejected the blank name (400), so none of the three could ever save.
 * These tests drive the real service functions and assert the exact body.
 */
const mockPatch = jest.fn();
jest.mock('../../src/services/api', () => ({
  __esModule: true,
  api: { patch: (...args: unknown[]) => mockPatch(...args) },
}));
jest.mock('../../src/services/photos', () => ({ __esModule: true, resizeForUpload: jest.fn() }));

import { updateChore } from '../../src/services/chores';
import { updateReward } from '../../src/services/rewards';

beforeEach(() => {
  mockPatch.mockReset();
  // The response shape doesn't matter here — only what was sent.
  mockPatch.mockResolvedValue({ data: { assignments: [], checklist: [] } });
});

const sentBody = () => mockPatch.mock.calls[0][1] as Record<string, unknown>;

describe('chore PATCH bodies', () => {
  it('Pause sends is_active and nothing else', async () => {
    await updateChore('c1', { isActive: false }).catch(() => undefined);
    expect(mockPatch).toHaveBeenCalledWith('/chores/c1/', { is_active: false });
  });

  it('the Assign grid sends only the assignments', async () => {
    await updateChore('c1', {
      assignments: [
        {
          profileId: 'p1',
          rotationOrder: 0,
          timesAssigned: 0,
          lastAssigned: null,
        },
      ],
    } as never).catch(() => undefined);
    expect(sentBody()).toEqual({ assignments: [{ profile_id: 'p1', rotation_order: 0 }] });
  });

  it("Edit Chore's start date and never-recur now reach the server", async () => {
    await updateChore('c1', {
      name: 'Laundry',
      startDate: '2026-10-20',
      neverRecur: true,
    }).catch(() => undefined);
    expect(sentBody()).toMatchObject({
      name: 'Laundry',
      start_date: '2026-10-20',
      never_recur: true,
    });
  });
});

describe('reward PATCH bodies', () => {
  it('Pause sends is_active without a blank name', async () => {
    await updateReward('r1', { isActive: false }).catch(() => undefined);
    expect(sentBody()).toEqual({ is_active: false });
    expect(sentBody()).not.toHaveProperty('name');
  });

  it('an edit that passes a name still sends it', async () => {
    await updateReward('r1', { name: 'Movie Night', isActive: true }).catch(() => undefined);
    expect(sentBody()).toMatchObject({ name: 'Movie Night', is_active: true });
  });
});
