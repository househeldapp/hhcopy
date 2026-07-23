/**
 * Perf PR 1 — Fix #4: Home + My Chores render cached data immediately on
 * focus (acceptance criterion 2).
 *
 * The spinner shows ONLY while the chore store has never successfully
 * loaded (`loading && !loaded`). Once loaded, a focus refetch revalidates
 * silently behind the cached list — the old `length === 0` guard hid real
 * (or genuinely-empty) content behind a spinner on every tab switch.
 * The focus-refetch itself is preserved (symmetric-refresh rule); the jest
 * expo-router mock no-ops useFocusEffect, so these tests pin the render
 * gate, and the store side is unchanged.
 */
import React from 'react';
import { ActivityIndicator } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { format } from 'date-fns';

import Home from '../../app/(app)/index';
import MyChoresScreen from '../../app/(app)/chores/index';
import { useChoreStore, useProfileStore, useGamificationStore } from '../../src/stores';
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

const spinnerCount = () => screen.UNSAFE_queryAllByType(ActivityIndicator).length;

beforeEach(() => {
  useProfileStore.setState({ profiles: [parent], activeProfile: parent });
  useGamificationStore.setState({ load: jest.fn() });
  useChoreStore.setState({
    chores: [],
    choreInstances: [],
    loading: false,
    loaded: false,
    error: null,
    activeTab: 'today',
    sortBy: 'status',
  });
});

describe('Home — spinner only when never-loaded', () => {
  it('shows the spinner on the true first load', () => {
    useChoreStore.setState({ loading: true, loaded: false });
    render(<Home />);
    expect(spinnerCount()).toBeGreaterThan(0);
  });

  it('keeps cached chores visible while a focus refetch is in flight', () => {
    useChoreStore.setState({ loading: true, loaded: true, choreInstances: [mkInstance()] });
    render(<Home />);
    expect(spinnerCount()).toBe(0);
    expect(screen.getByText('Trash')).toBeTruthy();
  });

  it('an empty-but-loaded household shows its empty state during a refetch, not a spinner', () => {
    useChoreStore.setState({ loading: true, loaded: true, choreInstances: [] });
    render(<Home />);
    expect(spinnerCount()).toBe(0);
    expect(screen.getByText('No chores today!')).toBeTruthy();
  });
});

describe('My Chores — spinner only when never-loaded', () => {
  it('shows the spinner on the true first load', () => {
    useChoreStore.setState({ loading: true, loaded: false });
    render(<MyChoresScreen />);
    expect(spinnerCount()).toBeGreaterThan(0);
  });

  it('keeps cached chores visible while a focus refetch is in flight', () => {
    useChoreStore.setState({ loading: true, loaded: true, choreInstances: [mkInstance()] });
    render(<MyChoresScreen />);
    expect(spinnerCount()).toBe(0);
    expect(screen.getByText('Trash')).toBeTruthy();
  });
});
