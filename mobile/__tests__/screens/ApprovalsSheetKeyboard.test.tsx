/**
 * Sweep S-35 (Android) — Approvals → chore → Reject → "Reason for rejection":
 * the keyboard covered the field AND "Submit Rejection"; the sheet didn't
 * lift and typing was blind. Under Android edge-to-edge (targetSdk 36) every
 * KeyboardAvoidingView is a no-op, so the sheet is lifted by the keyboard's
 * own height. iOS keeps KeyboardAvoidingView and must not double-count.
 * Asserts on the style the real overlay receives.
 */
import { Keyboard, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import ApprovalsScreen from '../../app/(admin)/approvals/index';
import { useChoreStore, useProfileStore, useRewardStore } from '../../src/stores';
import type { ChoreInstance } from '../../src/types';

const laundry = {
  id: 'i1',
  choreId: 'c1',
  choreName: 'Laundry',
  choreDescription: '',
  icon: null,
  effortLevel: 2,
  rewardPoints: 30,
  requiresPhoto: false,
  requiresApproval: true,
  assignedTo: 'emma',
  dueDate: '2026-10-13',
  dueTime: '17:00',
  status: 'awaiting_approval',
  room: 'Laundry',
  category: 'Laundry',
  checklist: [],
  checklistCompleted: {},
  photos: [],
  rejectionFeedback: '',
  xpAwarded: 0,
  completedAt: '2026-10-13T20:00:00Z',
  approvedAt: null,
  currentStreak: 0,
  perInstanceRewardPoints: null,
  requestedBy: null,
} as ChoreInstance;
const dad = {
  id: 'dad',
  name: 'Dad',
  role: 'admin',
  pointsBalance: 0,
  totalXp: 0,
  avatarUrl: null,
  avatarColor: null,
} as never;
const emma = {
  id: 'emma',
  name: 'Emma',
  role: 'member',
  pointsBalance: 0,
  totalXp: 0,
  avatarUrl: null,
  avatarColor: null,
} as never;

const listeners: Record<string, ((e: unknown) => void)[]> = {};
const ORIGINAL_OS = Platform.OS;
const setPlatform = (os: 'ios' | 'android') =>
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

beforeEach(() => {
  for (const k of Object.keys(listeners)) delete listeners[k];
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((
    event: string,
    cb: (e: unknown) => void
  ) => {
    (listeners[event] ??= []).push(cb);
    return { remove: () => {} };
  }) as unknown as typeof Keyboard.addListener);
  useProfileStore.setState({ profiles: [dad, emma], activeProfile: dad });
  useChoreStore.setState({
    choreInstances: [laundry],
    loadFromApi: jest.fn(() => Promise.resolve()),
  });
  useRewardStore.setState({
    redemptions: [],
    rewards: [],
    loadFromApi: jest.fn(() => Promise.resolve()),
  });
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => setPlatform(ORIGINAL_OS as 'ios' | 'android'));

function sheetPaddingWithKeyboard(height: number): number {
  render(<ApprovalsScreen />);
  fireEvent.press(screen.getByText('Laundry'));
  act(() => {
    (listeners.keyboardDidShow ?? []).forEach(cb => cb({ endCoordinates: { height } }));
  });
  const sheets = screen.UNSAFE_getAllByType(KeyboardAvoidingView);
  const flat = StyleSheet.flatten(sheets[sheets.length - 1].props.style) ?? {};
  return (flat as { paddingBottom?: number }).paddingBottom ?? 0;
}

it('Android: the sheet is lifted by the keyboard height', () => {
  setPlatform('android');
  expect(sheetPaddingWithKeyboard(300)).toBe(300);
});

it('iOS: untouched (KeyboardAvoidingView already lifts it)', () => {
  setPlatform('ios');
  expect(sheetPaddingWithKeyboard(300)).toBe(0);
});
