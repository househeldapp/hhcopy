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
    expect(screen.getByText('2 chores approved')).toBeTruthy();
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

  it('★ re-syncs when the batch call THROWS, not only on a reported split', async () => {
    // The 503 case: Heroku's router kills the response at 30s while the
    // worker commits, so the batch IS approved but the client only sees an
    // error. The old code read `result.failed` to decide whether to refetch,
    // so it never refetched here — the approved rows stayed in the list
    // marked awaiting, and the next tap hit the server's stale-entry guard.
    const loadFromApi = jest.fn(() => Promise.resolve());
    seed(
      [mkInstance({ id: 'i1' }), mkInstance({ id: 'i2', dueDate: '2026-07-02' })],
      jest.fn(() => Promise.reject(new Error('Request failed with status code 503')))
    );
    useChoreStore.setState({ loadFromApi });
    render(<ApprovalsScreen />);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Approve all 2 Trash'));
    });

    // Mount + once after the throw.
    expect(loadFromApi).toHaveBeenCalledTimes(2);
  });
});

// APPROVALS_REFRESH_RECON option A. The single-approve path only ever learned
// about a failure through apiErrorAlert — which fires the ROOT GlobalToast,
// drawn behind the popup's native modal window on iOS — and then played the
// success checkmark anyway, because handleApproveChore returned void. So a
// failed approve looked exactly like a successful one, and the row that never
// left the list read as "the list didn't refresh".
//
// The refresh model is deliberately unchanged: on SUCCESS the store still
// updates from the mutation response alone, with no refetch. Only the failure
// branch re-syncs, mirroring the partial-failure test above.
describe('Approvals — single approve that does not land (false-success fix)', () => {
  // The ceremony overlay is deliberately hidden from the a11y tree (it wraps a
  // bare Ionicons glyph VoiceOver would otherwise read as an unlabelled
  // character), and RNTL skips hidden elements by default — so BOTH the
  // presence and the absence assertion have to opt in, or the absence one
  // passes for the wrong reason. The positive control below is what proves it.
  const CHECKMARK_QUERY = { includeHiddenElements: true };

  const openPopupAndApprove = async () => {
    fireEvent.press(screen.getByText('Trash'));
    await act(async () => {
      fireEvent.press(screen.getByText('Approve'));
    });
  };

  it('plays no checkmark and re-syncs when the approve fails', async () => {
    const loadFromApi = jest.fn(() => Promise.resolve());
    seed([mkInstance({ id: 'i1' })]);
    useChoreStore.setState({
      loadFromApi,
      // The real store rethrows after logging (choreStore.approveChore), and
      // the screen's handler swallows it into a toast.
      approveChore: jest.fn(() => Promise.reject(new Error('Network Error'))),
    });
    render(<ApprovalsScreen />);

    await openPopupAndApprove();

    // No success ceremony over a failed action.
    expect(screen.queryByTestId('approve-checkmark', CHECKMARK_QUERY)).toBeNull();
    // Popup closed rather than left sitting with a live Approve button.
    expect(screen.queryByText('Reject')).toBeNull();
    // Re-synced: once on mount + once after the failure. This is what retires
    // a row the server DID approve before the response was lost, so the next
    // tap can't hit the server's stale-entry guard.
    expect(loadFromApi).toHaveBeenCalledTimes(2);
  });

  it('★ positive control — a successful approve still plays the checkmark and does NOT refetch', async () => {
    const loadFromApi = jest.fn(() => Promise.resolve());
    seed([mkInstance({ id: 'i1' })]);
    useChoreStore.setState({
      loadFromApi,
      approveChore: jest.fn(async (id: string) => {
        useChoreStore.setState(state => ({
          choreInstances: state.choreInstances.map(ci =>
            ci.id === id ? { ...ci, status: 'approved' as const } : ci
          ),
        }));
      }),
    });
    render(<ApprovalsScreen />);

    await openPopupAndApprove();

    // Proves the absence assertion above is not vacuous.
    expect(screen.queryByTestId('approve-checkmark', CHECKMARK_QUERY)).toBeTruthy();
    // Success path untouched: mount only, no added round-trip per approval.
    expect(loadFromApi).toHaveBeenCalledTimes(1);
  });
});
