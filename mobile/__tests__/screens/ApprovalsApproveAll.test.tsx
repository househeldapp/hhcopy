/**
 * CATCHUP-BATCH Part 3 — the Approvals screen groups awaiting siblings of
 * the same (chore, kid) under one "Approve all N" action. Singles and
 * pending_request rows render exactly as before (no group chrome). The
 * button wires to the batch store action once (approver XP + summary push
 * are server-side batch semantics), and partial failure toasts the split.
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';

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

function seed(instances: ChoreInstance[], bulkApproveChores = jest.fn()) {
  useProfileStore.setState({
    profiles: [parent, kid],
    activeProfile: parent,
    updateXp: jest.fn(),
  });
  useChoreStore.setState({
    choreInstances: instances,
    loadFromApi: jest.fn(() => Promise.resolve()),
    bulkApproveChores,
  });
  useRewardStore.setState({
    redemptions: [],
    rewards: [],
    loadFromApi: jest.fn(() => Promise.resolve()),
  });
  return bulkApproveChores;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Approvals — Approve all N (CATCHUP-BATCH Part 3)', () => {
  it('groups awaiting siblings of the same (chore, kid) under one Approve all button', () => {
    seed([
      mkInstance({ id: 'i1' }),
      mkInstance({ id: 'i2', dueDate: '2026-07-02' }),
      mkInstance({ id: 'i3', dueDate: '2026-07-03' }),
    ]);
    render(<ApprovalsScreen />);
    expect(screen.getByLabelText('Approve all 3 Trash')).toBeTruthy();
  });

  it('does not group singles or different (chore, kid) pairs', () => {
    seed([
      mkInstance({ id: 'i1' }),
      mkInstance({ id: 'i2', choreId: 'c2', choreName: 'Dishes' }),
      mkInstance({ id: 'i3', choreId: 'c1', assignedTo: 'kid2' }),
    ]);
    render(<ApprovalsScreen />);
    expect(screen.queryByLabelText(/Approve all/i)).toBeNull();
  });

  it('does not batch pending_request rows (accept, not approve)', () => {
    seed([
      mkInstance({ id: 'i1', status: 'pending_request' }),
      mkInstance({ id: 'i2', status: 'pending_request', dueDate: '2026-07-02' }),
    ]);
    render(<ApprovalsScreen />);
    expect(screen.queryByLabelText(/Approve all/i)).toBeNull();
  });

  it('pressing Approve all calls the batch action once with the group ids and toasts', async () => {
    const bulkApproveChores = seed(
      [mkInstance({ id: 'i1' }), mkInstance({ id: 'i2', dueDate: '2026-07-02' })],
      jest.fn(() =>
        Promise.resolve({ approved: 2, failed: 0, points: 10, approverXpGranted: true })
      )
    );
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    expect(bulkApproveChores).toHaveBeenCalledTimes(1);
    expect(bulkApproveChores).toHaveBeenCalledWith(['i1', 'i2']);
    expect(screen.getByText('2 chores approved! +5 XP for review')).toBeTruthy();
  });

  it('partial failure toasts the split and refetches (allSettled-style UX)', async () => {
    const loadFromApi = jest.fn(() => Promise.resolve());
    seed(
      [mkInstance({ id: 'i1' }), mkInstance({ id: 'i2', dueDate: '2026-07-02' })],
      jest.fn(() =>
        Promise.resolve({ approved: 1, failed: 1, points: 10, approverXpGranted: true })
      )
    );
    useChoreStore.setState({ loadFromApi });
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    expect(screen.getByText('1 approved — 1 could not be approved')).toBeTruthy();
    // Failed rows stayed un-approved server-side — the screen re-syncs
    // (once on mount + once after the partial failure).
    expect(loadFromApi).toHaveBeenCalledTimes(2);
  });
});
