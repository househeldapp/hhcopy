/**
 * Perf PR 3 — Fix #7: admin chore list + approvals rewards tab converted
 * from ScrollView + .map() to FlatList + memo'd rows (acceptance
 * criterion 2).
 *
 * These tests pin the BEHAVIOR that must survive the conversion: rows
 * render, search filters, empty states show, section headers/footers stay
 * (Quick Add suggestions, Delivery History link, reward group headers),
 * and onPress still opens the right thing. Virtualized scroll feel itself
 * is the device-gate item — jsdom can't cover it.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

// The swipe container needs the real gesture runtime — swipe actions are
// device-verified; here rows just pass through.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => children,
}));

import ManageChoresScreen from '../../app/(admin)/chores/index';
import ApprovalsScreen from '../../app/(admin)/approvals/index';
import { useChoreStore, useProfileStore, useRewardStore } from '../../src/stores';
import type { Chore } from '../../src/types';
import type { Redemption } from '../../src/stores/rewardStore';

const mkChore = (over: Record<string, unknown> = {}): Chore =>
  ({
    id: 'c1',
    name: 'Trash',
    description: '',
    icon: null,
    effortLevel: 1,
    rewardPoints: 10,
    requiresPhoto: false,
    requiresApproval: false,
    scheduleType: 'recurring',
    recurrencePattern: 'daily',
    room: 'Kitchen',
    category: 'Cleaning',
    isActive: true,
    assignments: [],
    checklist: [],
    statusSummary: null,
    ...over,
  }) as unknown as Chore;

const mkRedemption = (over: Record<string, unknown> = {}): Redemption =>
  ({
    id: 'rd1',
    rewardId: 'rw1',
    rewardName: 'Movie Night',
    rewardIcon: '🎬',
    profileId: 'kid1',
    pointsSpent: 50,
    status: 'pending',
    scheduledDate: null,
    scheduledTime: null,
    denialReason: '',
    kidComment: '',
    createdAt: '2026-07-20T10:00:00Z',
    processedAt: null,
    deliveredAt: null,
    ...over,
  }) as Redemption;

const parent = {
  id: 'parent1',
  name: 'Parent',
  role: 'admin',
  pointsBalance: 0,
  totalXp: 0,
} as never;
const kid = { id: 'kid1', name: 'Kid', role: 'member', pointsBalance: 0, totalXp: 0 } as never;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [parent, kid], activeProfile: parent });
});

describe('Manage Chores — FlatList conversion keeps list behavior', () => {
  const seed = (chores: Chore[]) =>
    useChoreStore.setState({ chores, load: jest.fn(), choreInstances: [] });

  it('renders every chore row plus the Quick Add suggestions footer', () => {
    seed([mkChore(), mkChore({ id: 'c2', name: 'Dishes', scheduleType: 'on_request' })]);
    render(<ManageChoresScreen />);
    expect(screen.getByText('Trash')).toBeTruthy();
    expect(screen.getByText('Dishes')).toBeTruthy();
    expect(screen.getByText('Quick Add from Suggestions')).toBeTruthy();
  });

  it('search filters rows per keystroke', () => {
    seed([mkChore(), mkChore({ id: 'c2', name: 'Dishes' })]);
    render(<ManageChoresScreen />);
    fireEvent.changeText(screen.getByPlaceholderText('Search chores...'), 'Tra');
    expect(screen.getByText('Trash')).toBeTruthy();
    expect(screen.queryByText('Dishes')).toBeNull();
  });

  it('no-match search shows the empty state and keeps the suggestions footer', () => {
    seed([mkChore()]);
    render(<ManageChoresScreen />);
    fireEvent.changeText(screen.getByPlaceholderText('Search chores...'), 'zzz');
    expect(screen.getByText('No chores found')).toBeTruthy();
    expect(screen.getByText('No chores match your search. Try a different query.')).toBeTruthy();
    expect(screen.getByText('Quick Add from Suggestions')).toBeTruthy();
  });

  it('the Paused filter tab still applies (empty-state copy for no paused chores)', () => {
    seed([mkChore()]);
    render(<ManageChoresScreen />);
    fireEvent.press(screen.getByText('Paused'));
    expect(screen.getByText('No paused chores. All chores are active!')).toBeTruthy();
  });
});

describe('Approvals rewards tab — FlatList conversion keeps list behavior', () => {
  const seedApprovals = (redemptions: Redemption[]) => {
    useChoreStore.setState({
      choreInstances: [],
      loadFromApi: jest.fn(() => Promise.resolve()),
    });
    useRewardStore.setState({
      redemptions,
      rewards: [],
      loadFromApi: jest.fn(() => Promise.resolve()),
      checkLimit: jest.fn(() => null) as never,
    });
  };

  const pendingRd = mkRedemption();
  const deliveryRd = mkRedemption({
    id: 'rd2',
    rewardName: 'Ice Cream',
    rewardIcon: '🍦',
    status: 'approved',
    scheduledDate: '2026-08-01',
    scheduledTime: '10:00',
  });

  it('renders both groups with headers, rows, and the Delivery History link', () => {
    seedApprovals([pendingRd, deliveryRd]);
    render(<ApprovalsScreen />);
    fireEvent.press(screen.getByText('Rewards (2)'));

    expect(screen.getByText('Delivery History')).toBeTruthy();
    expect(screen.getByText('Awaiting Approval')).toBeTruthy();
    expect(screen.getByText('Movie Night')).toBeTruthy();
    expect(screen.getByText('Awaiting Delivery')).toBeTruthy();
    expect(screen.getByText('Ice Cream')).toBeTruthy();
  });

  it('search filters rows and drops the emptied group header', () => {
    seedApprovals([pendingRd, deliveryRd]);
    render(<ApprovalsScreen />);
    fireEvent.press(screen.getByText('Rewards (2)'));
    fireEvent.changeText(screen.getByPlaceholderText('Search rewards…'), 'Movie');

    expect(screen.getByText('Movie Night')).toBeTruthy();
    expect(screen.queryByText('Ice Cream')).toBeNull();
    expect(screen.queryByText('Awaiting Delivery')).toBeNull();
    // Tab count stays on the unfiltered total.
    expect(screen.getByText('Rewards (2)')).toBeTruthy();
  });

  it('empty rewards tab shows the empty state below the history link', () => {
    seedApprovals([]);
    render(<ApprovalsScreen />);
    fireEvent.press(screen.getByText('Rewards (0)'));
    expect(screen.getByText('Delivery History')).toBeTruthy();
    expect(screen.getByText('No pending rewards')).toBeTruthy();
  });

  it('tapping a row still opens the redemption detail popup', () => {
    seedApprovals([pendingRd]);
    render(<ApprovalsScreen />);
    fireEvent.press(screen.getByText('Rewards (1)'));
    fireEvent.press(screen.getByText('Movie Night'));
    expect(screen.getByText('Purchase Date')).toBeTruthy();
  });
});
