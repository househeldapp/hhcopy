/**
 * Yesterday's Recap reports the CREDITED points figure, once.
 *
 * The recap used to render two lines — a nominal sum of each approved
 * instance's `rewardPoints`, and the `xpAwarded` sum — both labelled "pts"
 * after the POINTS/XP relabel. They agree in the common case and diverge only
 * after a caught-up backlog, so the pair taught nobody anything while doubling
 * the chance of quoting the wrong number.
 *
 * The surviving line is the credited one. `xp_awarded` is set by
 * `_credit_completion` (backend/apps/chores/views.py) to the same
 * `_effective_reward_points` value that increments `points_balance`, so it IS
 * the balance delta. The chore's nominal `rewardPoints` is not: the catch-up
 * guard credits one instance of a cleared backlog, not all of them.
 *
 * These tests pin that choice with a fixture where the two figures DIVERGE, so
 * a future "fix" back to the nominal sum fails rather than silently reporting
 * points the kid never received.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { format, subDays } from 'date-fns';

import Home from '../../app/(app)/index';
import { useChoreStore, useProfileStore, useGamificationStore } from '../../src/stores';
import type { ChoreInstance } from '../../src/types';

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
  dueTime: '23:59',
  status: 'approved',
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

const parent = {
  id: 'p1',
  name: 'Parent',
  role: 'admin',
  pin: null,
  hasPinSet: false,
  pointsBalance: 0,
  totalXp: 0,
  earnedToday: 0,
  avatarUrl: null,
  avatarColor: null,
} as never;

/** The recap card starts collapsed — open it before asserting on its body. */
const expandRecap = () => fireEvent.press(screen.getByText("Yesterday's Recap"));

const setInstances = (instances: ChoreInstance[]) => {
  useProfileStore.setState({ profiles: [parent], activeProfile: parent });
  useGamificationStore.setState({ load: jest.fn() });
  useChoreStore.setState({
    chores: [],
    choreInstances: instances,
    loading: false,
    loaded: true,
    error: null,
    activeTab: 'today',
    sortBy: 'status',
  });
};

describe("Yesterday's Recap — credited points, one line", () => {
  it('reports the credited figure, not the nominal reward sum', () => {
    // A caught-up backlog: three approved instances worth 10 nominal each,
    // but the guard credited only one of them.
    setInstances([
      mkInstance({ id: 'i1', rewardPoints: 10, xpAwarded: 10 }),
      mkInstance({ id: 'i2', rewardPoints: 10, xpAwarded: 0 }),
      mkInstance({ id: 'i3', rewardPoints: 10, xpAwarded: 0 }),
    ]);
    render(<Home />);
    expandRecap();

    expect(screen.getByText('Points earned: 10 pts')).toBeTruthy();
    // 30 is the nominal sum — the number the kid never received.
    expect(screen.queryByText('Points earned: 30 pts')).toBeNull();
  });

  it('renders exactly one points line — no nominal/credited pair', () => {
    setInstances([mkInstance({ rewardPoints: 10, xpAwarded: 7 })]);
    render(<Home />);
    expandRecap();

    expect(screen.getAllByText(/pts$/)).toHaveLength(1);
    expect(screen.queryByText(/Points credited/)).toBeNull();
    // The relabel this followed: no user-facing "XP" on the recap.
    expect(screen.queryByText(/XP/)).toBeNull();
  });

  it('a fully-credited day shows the figure both fields agree on', () => {
    setInstances([
      mkInstance({ id: 'i1', rewardPoints: 10, xpAwarded: 10 }),
      mkInstance({ id: 'i2', rewardPoints: 5, xpAwarded: 5 }),
    ]);
    render(<Home />);
    expandRecap();

    expect(screen.getByText('Points earned: 15 pts')).toBeTruthy();
  });

  it('an approved-but-uncredited day reads 0, not the nominal total', () => {
    setInstances([mkInstance({ rewardPoints: 10, xpAwarded: 0 })]);
    render(<Home />);
    expandRecap();

    expect(screen.getByText('Points earned: 0 pts')).toBeTruthy();
    expect(screen.queryByText('Points earned: 10 pts')).toBeNull();
  });

  it('unapproved instances contribute nothing', () => {
    setInstances([
      mkInstance({ id: 'i1', status: 'approved', rewardPoints: 10, xpAwarded: 10 }),
      mkInstance({ id: 'i2', status: 'awaiting_approval', rewardPoints: 10, xpAwarded: 0 }),
      mkInstance({ id: 'i3', status: 'incomplete', rewardPoints: 10, xpAwarded: 0 }),
    ]);
    render(<Home />);
    expandRecap();

    expect(screen.getByText('Points earned: 10 pts')).toBeTruthy();
    expect(screen.getByText('Completed: 1/3 chores')).toBeTruthy();
  });
});
