/**
 * PR-CATCHUP frontend — the "you're all caught up?" popup off the
 * OverdueGroupCard summary row. CATCHUP-BATCH split: parents bulk-COMPLETE
 * (direct credit, Bryson option d); kids get the affordance too but only on
 * proof-free groups (option b) and their batch bulk-SUBMITs — every instance
 * routes to parent approval, surfaced in the dialog copy. Props passed to the
 * memoized cards stay reference-stable (PERF-2 discipline).
 */
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { format, subDays } from 'date-fns';

import MyChoresScreen from '../../app/(app)/chores/index';
import { useChoreStore, useProfileStore } from '../../src/stores';
import * as choresApi from '../../src/services/chores';
import type { ChoreInstance } from '../../src/types';

jest.mock('../../src/services/chores', () => {
  const actual = jest.requireActual('../../src/services/chores');
  return {
    __esModule: true,
    ...actual,
    bulkCompleteInstances: jest.fn(),
    bulkSubmitInstances: jest.fn(),
  };
});

const YESTERDAY = format(subDays(new Date(), 1), 'yyyy-MM-dd');

const mkInstance = (over: Partial<ChoreInstance> = {}): ChoreInstance => ({
  id: 'i1',
  choreId: 'c1',
  choreName: 'Trash',
  choreDescription: '',
  icon: null,
  effortLevel: 1,
  rewardPoints: 10,
  requiresPhoto: false,
  requiresApproval: false,
  assignedTo: 'p1',
  dueDate: YESTERDAY,
  dueTime: '08:00',
  status: 'incomplete',
  room: 'Kitchen',
  category: 'Cleaning',
  checklist: [],
  checklistCompleted: {},
  photos: [],
  rejectionFeedback: '',
  xpAwarded: 0,
  completedAt: null,
  approvedAt: null,
  currentStreak: 0,
  perInstanceRewardPoints: null,
  requestedBy: null,
  ...over,
});

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Kid',
    role: 'admin',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    avatarUrl: null,
    avatarColor: null,
    ...over,
  }) as never;

function seed(role: 'admin' | 'member', over: Partial<ChoreInstance> = {}) {
  const profile = mkProfile({ role });
  useProfileStore.setState({ profiles: [profile], activeProfile: profile });
  useChoreStore.setState({
    choreInstances: [
      mkInstance({ id: 'i1', dueDate: YESTERDAY, ...over }),
      mkInstance({ id: 'i2', dueDate: format(subDays(new Date(), 2), 'yyyy-MM-dd'), ...over }),
    ],
    loading: false,
    activeTab: 'today',
    sortBy: 'status',
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Overdue catch-up popup (PR-CATCHUP)', () => {
  it('admin sees the catch-up affordance on a multi-missed group', () => {
    seed('admin');
    render(<MyChoresScreen />);
    expect(screen.getByText(/2 missed/i)).toBeTruthy();
    expect(screen.getByLabelText('Mark all 2 missed Trash done')).toBeTruthy();
  });

  it('kid sees the affordance on a proof-free group (CATCHUP-BATCH Part 2)', () => {
    seed('member');
    render(<MyChoresScreen />);
    expect(screen.getByText(/2 missed/i)).toBeTruthy();
    expect(screen.getByLabelText('Mark all 2 missed Trash done')).toBeTruthy();
  });

  it('kid does NOT get the affordance on a photo-proof group (option b)', () => {
    seed('member', { requiresPhoto: true });
    render(<MyChoresScreen />);
    expect(screen.getByText(/2 missed/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Mark all .* done/i)).toBeNull();
  });

  it('kid does NOT get the affordance on a checklist group (option b)', () => {
    seed('member', {
      checklist: [{ id: 'cl1', description: 'step', order: 0 }] as ChoreInstance['checklist'],
    });
    render(<MyChoresScreen />);
    expect(screen.queryByLabelText(/Mark all .* done/i)).toBeNull();
  });

  it('admin still sees the affordance on proof-required groups (parent authority substitutes)', () => {
    seed('admin', { requiresPhoto: true });
    render(<MyChoresScreen />);
    expect(screen.getByLabelText('Mark all 2 missed Trash done')).toBeTruthy();
  });

  it('kid approval-required group: copy promises parent approval and the batch bulk-SUBMITs', async () => {
    (choresApi.bulkSubmitInstances as jest.Mock).mockResolvedValue({
      queued: 2,
      credited: 0,
      instances: [
        mkInstance({ id: 'i1', status: 'awaiting_approval', requiresApproval: true }),
        mkInstance({
          id: 'i2',
          status: 'awaiting_approval',
          requiresApproval: true,
          dueDate: format(subDays(new Date(), 2), 'yyyy-MM-dd'),
        }),
      ],
    });
    seed('member', { requiresApproval: true });
    render(<MyChoresScreen />);

    fireEvent.press(screen.getByLabelText('Mark all 2 missed Trash done'));
    // Approval-required chores still route to the parent — the copy says so.
    expect(screen.getByText(/sent for parent approval/i)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Mark all done'));
    });

    await waitFor(() => {
      expect(choresApi.bulkSubmitInstances).toHaveBeenCalledWith(
        expect.arrayContaining(['i1', 'i2'])
      );
    });
    // The kid path must never hit the parent (direct-credit) endpoint.
    expect(choresApi.bulkCompleteInstances).not.toHaveBeenCalled();
    // Instances now awaiting approval — the overdue group is gone.
    expect(screen.queryByText(/2 missed/i)).toBeNull();
  });

  it('kid NO-approval group auto-catches-up: no approval promise, direct credit (Bryson #2)', async () => {
    (choresApi.bulkSubmitInstances as jest.Mock).mockResolvedValue({
      queued: 0,
      credited: 2,
      instances: [
        mkInstance({ id: 'i1', status: 'approved', xpAwarded: 10 }),
        mkInstance({
          id: 'i2',
          status: 'approved',
          xpAwarded: 0,
          dueDate: format(subDays(new Date(), 2), 'yyyy-MM-dd'),
        }),
      ],
    });
    seed('member'); // mkInstance default: requiresApproval false
    render(<MyChoresScreen />);

    fireEvent.press(screen.getByLabelText('Mark all 2 missed Trash done'));
    // No-approval chores auto-complete — the copy must NOT promise approval.
    expect(screen.queryByText(/sent for parent approval/i)).toBeNull();

    await act(async () => {
      fireEvent.press(screen.getByText('Mark all done'));
    });

    // Still the kid endpoint — the server does the routing split.
    await waitFor(() => {
      expect(choresApi.bulkSubmitInstances).toHaveBeenCalledWith(
        expect.arrayContaining(['i1', 'i2'])
      );
    });
    expect(choresApi.bulkCompleteInstances).not.toHaveBeenCalled();
    // Instances approved — the overdue group is gone.
    expect(screen.queryByText(/2 missed/i)).toBeNull();
  });

  it('confirming the popup calls bulk-complete with the group ids and toasts the result', async () => {
    (choresApi.bulkCompleteInstances as jest.Mock).mockResolvedValue({
      credited: 2,
      queued: 0,
      instances: [
        mkInstance({ id: 'i1', status: 'approved', xpAwarded: 10 }),
        mkInstance({
          id: 'i2',
          status: 'approved',
          xpAwarded: 10,
          dueDate: format(subDays(new Date(), 2), 'yyyy-MM-dd'),
        }),
      ],
    });
    seed('admin');
    render(<MyChoresScreen />);

    fireEvent.press(screen.getByLabelText('Mark all 2 missed Trash done'));
    expect(screen.getByText(/all caught up/i)).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByText('Mark all done'));
    });

    await waitFor(() => {
      expect(choresApi.bulkCompleteInstances).toHaveBeenCalledWith(
        expect.arrayContaining(['i1', 'i2'])
      );
    });
    // Store updated from the response — overdue group gone.
    expect(screen.queryByText(/2 missed/i)).toBeNull();
  });
});
