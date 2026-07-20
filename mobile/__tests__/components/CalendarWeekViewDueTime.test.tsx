/**
 * Bryson QA #3 (re-land) — the LIVE Week view card (CalendarWeekView) shows
 * the due-by time in red (Colors.error). #476 styled the orphaned
 * CalendarWeek component, so the red time never rendered anywhere; these
 * tests pin the behaviour to the component the Week tab actually mounts:
 *   1. a real dueTime renders "Due by h:mm a" in Colors.error
 *   2. the 23:59 end-of-day sentinel (= anytime) renders NO time
 */
import { render, screen } from '@testing-library/react-native';

import { CalendarWeekView } from '../../src/components/calendar/CalendarWeekView';
import { Colors } from '../../src/constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../src/stores';
import type { ChoreInstance } from '../../src/types';

const DAY = '2026-07-20';

const mkInstance = (over: Partial<ChoreInstance> = {}): ChoreInstance => ({
  id: 'i1',
  choreId: 'c1',
  choreName: 'Brush Teeth (AM)',
  choreDescription: '',
  icon: null,
  effortLevel: 1,
  rewardPoints: 10,
  requiresPhoto: false,
  requiresApproval: false,
  assignedTo: 'p1',
  dueDate: DAY,
  dueTime: '07:30',
  status: 'incomplete',
  room: 'Bathroom',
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
  useCalendarStore.setState({ selectedDate: DAY, selectedProfileIds: [] });
  useChoreStore.setState({ choreInstances: [] });
});

describe('CalendarWeekView — red due-by time on the live Week card (Bryson #3)', () => {
  it('renders the due-by time in Colors.error when a real dueTime is set', () => {
    useChoreStore.setState({ choreInstances: [mkInstance()] });

    render(<CalendarWeekView />);

    const time = screen.getByText('Due by 7:30 AM');
    expect(time).toHaveStyle({ color: Colors.error });
  });

  it('renders NO time for anytime chores (23:59 end-of-day sentinel)', () => {
    useChoreStore.setState({
      choreInstances: [mkInstance({ id: 'i2', choreName: 'Make Bed', dueTime: '23:59' })],
    });

    render(<CalendarWeekView />);

    expect(screen.getByText('Make Bed')).toBeTruthy();
    expect(screen.queryByText(/Due by/)).toBeNull();
  });

  it('shows the time only on the timed card when timed and anytime chores mix', () => {
    useChoreStore.setState({
      choreInstances: [
        mkInstance(),
        mkInstance({ id: 'i2', choreName: 'Make Bed', dueTime: '23:59' }),
      ],
    });

    render(<CalendarWeekView />);

    expect(screen.getAllByText(/Due by/)).toHaveLength(1);
    expect(screen.getByText('Due by 7:30 AM')).toBeTruthy();
  });
});
