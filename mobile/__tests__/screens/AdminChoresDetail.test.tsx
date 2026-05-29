/**
 * QA-5 Item 3 (detail/[id]) — opening the chore detail/edit screen for a
 * chore with a CUSTOM room must NOT auto-focus the custom input (which
 * popped the keyboard unprompted). autoFocus is now gated on a
 * user-initiated "Custom" tap.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'c1' }),
}));

import ChoreDetailEditScreen from '../../app/(admin)/chores/detail/[id]';
import { useChoreStore, useProfileStore } from '../../src/stores';
import type { Chore } from '../../src/types';

const customRoomChore = {
  id: 'c1',
  name: 'Wash Car',
  icon: '🚗',
  description: '',
  room: 'Treehouse', // not a preset → loads into the Custom branch
  category: 'Cleaning',
  effortLevel: 2,
  rewardPoints: 15,
  defaultRequestPoints: 0,
  requiresPhoto: false,
  requiresApproval: true,
  checklist: [],
  scheduleType: 'recurring',
  recurrencePattern: 'weekly',
  recurrenceInterval: 1,
  recurrenceDays: [1],
  monthlyDays: [1],
  monthlyRules: [],
  completeByTime: '23:59',
  startDate: '2026-05-01',
  neverRecur: false,
  oneTimeDate: null,
  reminderInterval: 'weekly',
  isActive: true,
  assignments: [],
  createdAt: '2026-05-01T00:00:00Z',
  statusSummary: null,
} as unknown as Chore;

beforeEach(() => {
  useChoreStore.setState({
    chores: [customRoomChore],
    choreInstances: [],
    updateChore: jest.fn(() => Promise.resolve()),
    deleteChore: jest.fn(() => Promise.resolve()),
    load: jest.fn(() => Promise.resolve()),
  });
  useProfileStore.setState({ profiles: [] });
});

describe('ChoreDetailEditScreen — custom-room autofocus gating (QA-5 Item 3)', () => {
  it('renders the pre-filled custom room without autofocusing it', () => {
    render(<ChoreDetailEditScreen />);
    // Room lives in the collapsed "Name & Description" accordion — expand it
    // (user action) so the pre-filled custom input mounts.
    fireEvent.press(screen.getByText('Name & Description'));
    const input = screen.getByDisplayValue('Treehouse');
    // Expanding to view ≠ choosing Custom — the input must NOT request focus
    // (no unprompted keyboard). Gated on a real Custom-pill tap.
    expect(input.props.autoFocus).toBeFalsy();
  });

  // QA-6 Issue 2: the Schedule explainer (i) existed but lived in a
  // collapsed-by-default accordion, so it wasn't visible at rest. The
  // Schedule section now defaults open → the (i) renders on mount.
  it('shows the Schedule (i) explainer trigger at mount (Schedule open)', () => {
    render(<ChoreDetailEditScreen />);
    expect(screen.getByLabelText('What does Schedule mean?')).toBeTruthy();
  });
});
