/**
 * Large-text layout follow-ups (layout audit batch 3, S-42 / S-44 / S-45).
 *
 * Found on an iPhone SE at Accessibility XL and a 320dp Android at font 1.3:
 *   - S-42: setup "Add chores" / "Add rewards" kept the title fixed above the
 *     suggestions, leaving the grid a sliver;
 *   - S-44: the calendar day panel's status chip broke mid-word ("Incom / plete")
 *     beside a fixed time column;
 *   - S-45: the pending-payment date broke mid-word ("Mon, No / vember 9")
 *     beside Pay / Decline.
 *
 * Each test pins the layout contract that fixes one of them.
 */
import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text as RNText,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { Layout, Spacing } from '../../src/constants';
import { DayDetailPanel } from '../../src/components/calendar/DayDetailPanel';
import SetupChores from '../../app/(setup)/chores';
import SetupRewards from '../../app/(setup)/rewards';
import AllowanceLandingScreen from '../../app/(admin)/allowance/index';
import { useCalendarStore, useChoreStore, useSetupStore } from '../../src/stores';
import { useAllowanceStore } from '../../src/stores/allowanceStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { AllowancePayment } from '../../src/services/allowance';
import type { ChoreInstance, Profile } from '../../src/types';

const mockDims = { width: 375, height: 667, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockDims,
}));

const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}) as Record<string, unknown>;

describe('S-42 — setup preset pickers', () => {
  beforeEach(() => {
    useSetupStore.setState({ chores: [], rewards: [] });
  });

  it('scrolls the "Add chores" title with the suggestions', () => {
    render(<SetupChores />);
    const scroll = screen.UNSAFE_getByType(ScrollView);
    expect(within(scroll).getByText('Add chores')).toBeTruthy();
    expect(within(scroll).getByLabelText('Create your own chore')).toBeTruthy();
  });

  it('keeps the preset sections spaced as before (PresetCardGrid renders siblings)', () => {
    render(<SetupChores />);
    // The scroll content used to space the grid's sibling sections with its own
    // gap; with the title now inside it, a wrapper carries that gap instead.
    let node = screen.getByLabelText('Create your own chore').parent;
    while (node && flat(node.props.style).gap !== Spacing.md) node = node.parent;
    expect(node).toBeTruthy();
    expect(within(node!).queryByText('Add chores')).toBeNull();
  });

  it('scrolls the "Add rewards" title with the suggestions', () => {
    render(<SetupRewards />);
    const scroll = screen.UNSAFE_getByType(ScrollView);
    expect(within(scroll).getByText('Add rewards')).toBeTruthy();
  });
});

describe('S-44 — calendar day panel rows', () => {
  const chore = {
    id: 'i1',
    choreId: 'c1',
    choreName: 'Feed the Dog',
    assignedTo: 'jack',
    dueDate: '2026-11-12',
    dueTime: '18:00',
    status: 'incomplete',
    effortLevel: 1,
    rewardPoints: 5,
  } as unknown as ChoreInstance;

  beforeEach(() => {
    useChoreStore.setState({ getInstancesForDate: () => [chore] });
    useCalendarStore.setState({ selectedProfileIds: [] });
    useProfileStore.setState({
      profiles: [{ id: 'jack', name: 'Jack', role: 'member' } as Profile],
      activeProfile: null,
    });
  });

  // The time and the chore name share a parent only in the compact row.
  const timeSharesNameColumn = () => {
    const texts = screen.UNSAFE_getAllByType(RNText);
    const name = texts.find(t => t.props.children === 'Feed the Dog');
    const time = texts.find(t => t.props.children === '6:00 PM');
    expect(name && time).toBeTruthy();
    return name?.parent?.parent === time?.parent?.parent;
  };
  const layOut = (width: number) =>
    fireEvent(screen.UNSAFE_getByType(ScrollView), 'layout', {
      nativeEvent: { layout: { width, height: 300, x: 0, y: 0 } },
    });

  it('keeps the time column on a normal-width row', () => {
    render(<DayDetailPanel dateString="2026-11-12" />);
    layOut(295); // iPhone SE at default text: window 375 minus the calendar's padding
    expect(timeSharesNameColumn()).toBe(false);
  });

  it('moves the time under the chore name at large text on a normal width', () => {
    mockDims.fontScale = 1.6;
    render(<DayDetailPanel dateString="2026-11-12" />);
    layOut(295);
    expect(timeSharesNameColumn()).toBe(true);
    mockDims.fontScale = 1;
  });

  it('moves the time under the chore name when the row is narrow ("Incom / plete")', () => {
    render(<DayDetailPanel dateString="2026-11-12" />);
    layOut(240); // 320pt window (Display Zoom, small Android)
    expect(timeSharesNameColumn()).toBe(true);
  });
});

describe('S-45 — admin allowance pending payments', () => {
  const payment: AllowancePayment = {
    id: 'pay-1',
    profileId: 'kid-1',
    profileName: 'Lily',
    amount: 200,
    status: 'pending',
    periodLabel: 'Week of Nov 9',
    createdAt: '2026-11-09T12:00:00Z',
    processedAt: null,
    isEarly: false,
  };

  beforeEach(() => {
    useProfileStore.setState({ profiles: [] });
    useAllowanceStore.setState({
      pendingPayments: [payment],
      load: jest.fn(async () => {}),
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('wraps Pay / Decline below the text instead of squeezing the date', () => {
    render(<AllowanceLandingScreen />);
    const name = screen.UNSAFE_getAllByType(RNText).find(t => t.props.children === 'Lily');
    // Text (wrapper) → host Text → info column → row.
    const info = name?.parent?.parent;
    const infoStyle = flat(info?.props.style);
    expect(infoStyle.minWidth).toBe(Layout.minReadableTextWidth);
    expect(infoStyle.flexShrink).toBe(1);
    let row = info?.parent;
    while (row && flat(row.props.style).flexDirection !== 'row') row = row.parent;
    expect(flat(row?.props.style).flexWrap).toBe('wrap');
  });
});
