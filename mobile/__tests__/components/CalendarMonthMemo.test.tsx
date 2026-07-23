/**
 * Perf PR 3 — Fix #8: CalendarMonth cell data comes from a memoized
 * Map<dateStr, DayCellData> (acceptance criterion 3).
 *
 * The map is keyed off choreInstances + selectedProfileIds + the profile
 * lookup map, so these tests drive each dependency through a store write
 * and assert the cells show correct per-day data — including the new
 * explicit choreInstances subscription (the old code leaned on parent
 * re-renders to pick up instance changes).
 */
import React from 'react';
import { render, screen, act } from '@testing-library/react-native';

import { CalendarMonth } from '../../src/components/calendar/CalendarMonth';
import { useCalendarStore } from '../../src/stores/calendarStore';
import { useChoreStore } from '../../src/stores/choreStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { ChoreInstance, Profile } from '../../src/types';

const mkInstance = (id: string, assignedTo: string): ChoreInstance =>
  ({
    id,
    choreId: 'c1',
    choreName: 'Trash',
    assignedTo,
    dueDate: '2030-05-10',
    dueTime: '09:00',
    status: 'incomplete',
    checklist: [],
    checklistCompleted: {},
    photos: [],
    xpAwarded: 0,
    rewardPoints: 10,
    perInstanceRewardPoints: null,
    requestedBy: null,
  }) as unknown as ChoreInstance;

const kid1 = {
  id: 'kid1',
  name: 'Ada',
  avatarColor: '#f00',
  avatarUrl: null,
} as unknown as Profile;
const kid2 = {
  id: 'kid2',
  name: 'Sam',
  avatarColor: '#0f0',
  avatarUrl: null,
} as unknown as Profile;

beforeEach(() => {
  // Fixed month far from the real clock so no grid day is "today" and
  // no cell picks up the ", selected" label suffix.
  useCalendarStore.setState({
    currentMonth: { year: 2030, month: 5 },
    selectedDate: '',
    selectedProfileIds: [],
  });
  useProfileStore.setState({ profiles: [kid1, kid2] });
  useChoreStore.setState({ choreInstances: [mkInstance('a', 'kid1'), mkInstance('b', 'kid2')] });
});

describe('CalendarMonth — memoized day-cell map', () => {
  it('shows the per-day instance count and leaves empty days empty', () => {
    render(<CalendarMonth />);
    expect(screen.getByLabelText('Day 10, 2 chores')).toBeTruthy();
    expect(screen.getByLabelText('Day 11')).toBeTruthy();
  });

  it('profile filtering recomputes the cells', () => {
    render(<CalendarMonth />);
    act(() => {
      useCalendarStore.setState({ selectedProfileIds: ['kid1'] });
    });
    expect(screen.getByLabelText('Day 10, 1 chores')).toBeTruthy();

    act(() => {
      useCalendarStore.setState({ selectedProfileIds: [] });
    });
    expect(screen.getByLabelText('Day 10, 2 chores')).toBeTruthy();
  });

  it('an instance change in the store updates the cells (explicit choreInstances subscription)', () => {
    render(<CalendarMonth />);
    act(() => {
      useChoreStore.setState(state => ({
        choreInstances: [...state.choreInstances, mkInstance('c', 'kid1')],
      }));
    });
    expect(screen.getByLabelText('Day 10, 3 chores')).toBeTruthy();
  });

  it('month paging moves the data to the right grid', () => {
    render(<CalendarMonth />);
    expect(screen.getByText('May 2030')).toBeTruthy();
    act(() => {
      useCalendarStore.setState({ currentMonth: { year: 2030, month: 6 } });
    });
    expect(screen.getByText('June 2030')).toBeTruthy();
    // The May-10 instances don't bleed into June cells.
    expect(screen.queryByLabelText('Day 10, 2 chores')).toBeNull();
  });
});
