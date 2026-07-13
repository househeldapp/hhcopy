/**
 * Catch-up revision (Bryson #2, parent popup) — after a parent approval on
 * the Approvals screen, EARLIER still-open siblings of the same (chore, kid)
 * trigger a "catch up X instances?" confirm; accepting routes the sibling
 * ids through bulkCompleteOverdue (parent catch-up = implicit approval).
 * The confirm renders at screen root only after the chore detail popup has
 * closed (no nested modals).
 */
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';

import ApprovalsScreen from '../../app/(admin)/approvals/index';
import { useChoreStore, useProfileStore, useRewardStore } from '../../src/stores';
import type { ChoreInstance } from '../../src/types';

const mkInstance = (over: Partial<ChoreInstance> = {}): ChoreInstance => ({
  id: 'i1',
  choreId: 'c1',
  choreName: 'Trash',
  choreDescription: '',
  icon: null,
  effortLevel: 1,
  rewardPoints: 10,
  requiresPhoto: false,
  requiresApproval: true,
  assignedTo: 'kid1',
  dueDate: '2026-07-01',
  dueTime: '08:00',
  status: 'awaiting_approval',
  room: 'Kitchen',
  category: 'Cleaning',
  checklist: [],
  checklistCompleted: {},
  photos: [],
  rejectionFeedback: '',
  xpAwarded: 0,
  completedAt: '2026-07-07T10:00:00Z',
  approvedAt: null,
  currentStreak: 0,
  perInstanceRewardPoints: null,
  requestedBy: null,
  ...over,
});

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'parent1',
    name: 'Parent',
    role: 'admin',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    avatarUrl: null,
    avatarColor: null,
    ...over,
  }) as never;

const parent = mkProfile();
const kid = mkProfile({ id: 'kid1', name: 'Kid', role: 'member' });

// Marks the given ids approved in the store, like the real store actions do
// (the response instances are the source of truth) — the sibling scan runs
// against post-approval state.
function approveInStore(ids: string[]) {
  useChoreStore.setState(state => ({
    choreInstances: state.choreInstances.map(ci =>
      ids.includes(ci.id) ? { ...ci, status: 'approved' as const } : ci
    ),
  }));
}

function seed(
  instances: ChoreInstance[],
  {
    bulkApproveChores = jest.fn(),
    approveChore = jest.fn(),
    bulkCompleteOverdue = jest.fn(),
  }: {
    bulkApproveChores?: jest.Mock;
    approveChore?: jest.Mock;
    bulkCompleteOverdue?: jest.Mock;
  } = {}
) {
  useProfileStore.setState({
    profiles: [parent, kid],
    activeProfile: parent,
    updateXp: jest.fn(),
  });
  useChoreStore.setState({
    choreInstances: instances,
    loadFromApi: jest.fn(() => Promise.resolve()),
    bulkApproveChores,
    approveChore,
    bulkCompleteOverdue,
  });
  useRewardStore.setState({
    redemptions: [],
    rewards: [],
    loadFromApi: jest.fn(() => Promise.resolve()),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Approvals — parent catch-up prompt (Bryson #2)', () => {
  it('Approve all with earlier open siblings prompts and catches them up via bulk-complete', async () => {
    const bulkApproveChores = jest.fn(async (ids: string[]) => {
      approveInStore(ids);
      return { approved: 2, failed: 0, points: 10, approverXpGranted: true };
    });
    const bulkCompleteOverdue = jest.fn(async (_ids: string[]) => ({
      credited: 2,
      queued: 0,
      creditedPoints: 0,
      pendingPoints: 0,
    }));
    seed(
      [
        // Two awaiting siblings render as the "Approve all 2" group; two
        // EARLIER never-submitted siblings stay open.
        mkInstance({ id: 'old1', dueDate: '2026-06-28', status: 'incomplete' }),
        mkInstance({ id: 'old2', dueDate: '2026-06-29', status: 'incomplete' }),
        mkInstance({ id: 'i1', dueDate: '2026-07-01' }),
        mkInstance({ id: 'i2', dueDate: '2026-07-02' }),
      ],
      { bulkApproveChores, bulkCompleteOverdue }
    );
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    // The popup fires with the correct X count.
    expect(screen.getByText(/are 2 incomplete instances of "Trash"/i)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Catch up'));
    });

    // Accepting catches up ONLY the earlier open siblings.
    expect(bulkCompleteOverdue).toHaveBeenCalledTimes(1);
    expect(bulkCompleteOverdue.mock.calls[0][0].sort()).toEqual(['old1', 'old2']);
  });

  it('no prompt when the approval has no earlier open siblings', async () => {
    const bulkApproveChores = jest.fn(async (ids: string[]) => {
      approveInStore(ids);
      return { approved: 2, failed: 0, points: 10, approverXpGranted: true };
    });
    seed([mkInstance({ id: 'i1' }), mkInstance({ id: 'i2', dueDate: '2026-07-02' })], {
      bulkApproveChores,
    });
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    expect(screen.queryByText(/incomplete instance/i)).toBeNull();
  });

  it('earlier APPROVED siblings never enter the prompt (finality intact)', async () => {
    const bulkApproveChores = jest.fn(async (ids: string[]) => {
      approveInStore(ids);
      return { approved: 2, failed: 0, points: 10, approverXpGranted: true };
    });
    seed(
      [
        mkInstance({ id: 'done', dueDate: '2026-06-28', status: 'approved' }),
        mkInstance({ id: 'old1', dueDate: '2026-06-29', status: 'incomplete' }),
        mkInstance({ id: 'i1', dueDate: '2026-07-01' }),
        mkInstance({ id: 'i2', dueDate: '2026-07-02' }),
      ],
      { bulkApproveChores }
    );
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    // Only the open sibling counts — the approved one is final.
    expect(screen.getByText(/is 1 incomplete instance of "Trash"/i)).toBeTruthy();
  });

  it('single approve from the chore popup prompts after the popup closes', async () => {
    const approveChore = jest.fn(async (id: string) => {
      approveInStore([id]);
    });
    const bulkCompleteOverdue = jest.fn(async () => ({
      credited: 1,
      queued: 0,
      creditedPoints: 0,
      pendingPoints: 0,
    }));
    seed(
      [
        mkInstance({ id: 'old1', dueDate: '2026-06-29', status: 'incomplete' }),
        mkInstance({ id: 'i1', dueDate: '2026-07-01' }),
      ],
      { approveChore, bulkCompleteOverdue }
    );
    render(<ApprovalsScreen />);

    // Open the chore detail popup from the pending row and approve.
    fireEvent.press(screen.getByText('Trash'));
    await act(async () => {
      fireEvent.press(screen.getByText('Approve'));
    });

    // Before the approve-ceremony timeout elapses: no prompt yet (the chore
    // popup is still up — the confirm must never nest inside it).
    expect(screen.queryByText(/incomplete instance/i)).toBeNull();

    // After the ceremony (real 700ms timeout) the popup closes and the
    // catch-up prompt appears.
    await waitFor(
      () => expect(screen.getByText(/is 1 incomplete instance of "Trash"/i)).toBeTruthy(),
      {
        timeout: 3000,
      }
    );

    await act(async () => {
      fireEvent.press(screen.getByText('Catch up'));
    });
    expect(bulkCompleteOverdue).toHaveBeenCalledWith(['old1']);
  });
});
