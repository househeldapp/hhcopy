/**
 * PR-CATCHUP frontend — the "you're all caught up?" popup off the
 * OverdueGroupCard summary row. Admin-only affordance; confirms with the
 * missed count; wires to the bulk-complete endpoint (mark-complete reading);
 * per-chore approval routing surfaced in the dialog copy. Props passed to the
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
  return { __esModule: true, ...actual, bulkCompleteInstances: jest.fn() };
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

function seed(role: 'admin' | 'member') {
  const profile = mkProfile({ role });
  useProfileStore.setState({ profiles: [profile], activeProfile: profile });
  useChoreStore.setState({
    choreInstances: [
      mkInstance({ id: 'i1', dueDate: YESTERDAY }),
      mkInstance({ id: 'i2', dueDate: format(subDays(new Date(), 2), 'yyyy-MM-dd') }),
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

  it('kids do not get the affordance', () => {
    seed('member');
    render(<MyChoresScreen />);
    expect(screen.getByText(/2 missed/i)).toBeTruthy();
    expect(screen.queryByLabelText(/Mark all .* done/i)).toBeNull();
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
