/**
 * PERF-2 — render memoization on the chores list (ChoreCard / OverdueGroupCard
 * / section grouping) must NOT break live reactivity. These tests pin the
 * behaviors the memo boundaries could silently kill: a store update to one
 * instance re-renders its card, section counts recompute, and the narrowed
 * profile subscription still tracks assignee changes.
 *
 * ChoreCard's onPress now receives the card's instance (stable parent handler
 * instead of a fresh per-render closure — the closure defeated React.memo).
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { format } from 'date-fns';

import MyChoresScreen from '../../app/(app)/chores/index';
import { ChoreCard } from '../../src/components/chores/ChoreCard';
import { useChoreStore, useProfileStore } from '../../src/stores';
import type { ChoreInstance } from '../../src/types';

const TODAY = format(new Date(), 'yyyy-MM-dd');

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
  dueDate: TODAY,
  // 23:59 keeps "incomplete due today" from computing as overdue regardless
  // of the wall-clock time the suite runs at.
  dueTime: '23:59',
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

beforeEach(() => {
  const profile = mkProfile();
  useProfileStore.setState({ profiles: [profile], activeProfile: profile });
  useChoreStore.setState({
    choreInstances: [],
    loading: false,
    activeTab: 'today',
    sortBy: 'status',
  });
});

describe('ChoreCard — stable onPress contract (PERF-2)', () => {
  it('calls onPress with the card instance', () => {
    const inst = mkInstance();
    const onPress = jest.fn();
    render(<ChoreCard instance={inst} onPress={onPress} />);
    fireEvent.press(screen.getByLabelText('Trash'));
    expect(onPress).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }));
  });
});

describe('Chores list — live reactivity survives memoization (PERF-2)', () => {
  it('an instance status change in the store updates its card + section counts', () => {
    useChoreStore.setState({
      choreInstances: [
        mkInstance({ id: 'i1', choreName: 'Trash' }),
        mkInstance({ id: 'i2', choreName: 'Dishes' }),
      ],
    });
    render(<MyChoresScreen />);
    expect(screen.getByText('Incomplete (2)')).toBeTruthy();

    // Mirror completeChore's store write: replace ONE instance object.
    act(() => {
      useChoreStore.setState(state => ({
        choreInstances: state.choreInstances.map(ci =>
          ci.id === 'i1' ? { ...ci, status: 'approved' as const, xpAwarded: 10 } : ci
        ),
      }));
    });

    expect(screen.getByText('Incomplete (1)')).toBeTruthy();
    expect(screen.getByText('Complete (1)')).toBeTruthy();
    expect(screen.getByText('1 of 2 complete')).toBeTruthy();
  });

  it('an assignee profile change still re-renders the card (narrowed subscription)', () => {
    useChoreStore.setState({ choreInstances: [mkInstance()] });
    render(<MyChoresScreen />);
    // Admin view renders the assignee avatar (initial of the name); the
    // TabHeader also shows the active profile's initial, so use getAll.
    expect(screen.getAllByText('K').length).toBeGreaterThan(0);

    act(() => {
      useProfileStore.setState(state => ({
        profiles: state.profiles.map(p => (p.id === 'p1' ? { ...p, name: 'Rex' } : p)),
      }));
    });

    // The card's assignee avatar reads from `profiles` (the TabHeader reads
    // `activeProfile`, deliberately untouched here) — 'R' appearing proves
    // the card re-rendered off the narrowed subscription.
    expect(screen.getAllByText('R').length).toBeGreaterThan(0);
  });

  it('all-approved flips to the all-done state', () => {
    useChoreStore.setState({ choreInstances: [mkInstance()] });
    render(<MyChoresScreen />);
    expect(screen.queryByText(/All done for today/i)).toBeNull();

    act(() => {
      useChoreStore.setState(state => ({
        choreInstances: state.choreInstances.map(ci => ({
          ...ci,
          status: 'approved' as const,
        })),
      }));
    });

    expect(screen.getByText(/All done for today/i)).toBeTruthy();
  });
});
