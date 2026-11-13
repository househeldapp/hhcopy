/**
 * QA-5 — admin chore EDIT screen (edit/[id].tsx):
 *  Item 2: 'Outdoor' present in the room presets
 *  Item 7: Schedule explainer (i) trigger present
 *  Item 4: sticky footer Save + Delete; Delete → confirm → deleteChore + back
 *  Item 3: pre-filled custom room does NOT autofocus on load
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'c1' }),
  // useUnsavedChangesGuard (used by the edit screen) calls useNavigation().
  useNavigation: () => ({ addListener: () => () => {} }),
}));

import EditChoreScreen from '../../app/(admin)/chores/edit/[id]';
import { useChoreStore, useProfileStore } from '../../src/stores';
import type { Chore } from '../../src/types';

const customRoomChore = {
  id: 'c1',
  name: 'Wash Car',
  icon: '🚗',
  description: '',
  room: 'Treehouse', // non-preset → Custom branch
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

let deleteChore: jest.Mock;

beforeEach(() => {
  mockBack.mockClear();
  deleteChore = jest.fn(() => Promise.resolve());
  useChoreStore.setState({
    chores: [customRoomChore],
    choreInstances: [],
    updateChore: jest.fn(() => Promise.resolve()),
    deleteChore,
    load: jest.fn(() => Promise.resolve()),
  });
  useProfileStore.setState({ profiles: [] });
});

describe('EditChoreScreen (QA-5)', () => {
  it("Item 2: 'Outdoor' appears in the room presets (room + category = 2 nodes)", () => {
    render(<EditChoreScreen />);
    // 'Outdoor' was already a CATEGORY; Item 2 adds it to ROOMS → 2 nodes.
    expect(screen.getAllByText('Outdoor')).toHaveLength(2);
  });

  it('labels the header close glyph for screen readers (layout audit S-46)', () => {
    render(<EditChoreScreen />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('Item 7: the Schedule explainer (i) trigger is present', () => {
    render(<EditChoreScreen />);
    expect(screen.getByLabelText('What does Schedule mean?')).toBeTruthy();
  });

  it('Item 3: pre-filled custom room does not autofocus on load', () => {
    render(<EditChoreScreen />);
    expect(screen.getByDisplayValue('Treehouse').props.autoFocus).toBeFalsy();
  });

  it('Item 4: footer Save + Delete; Delete → confirm → deleteChore + back', async () => {
    render(<EditChoreScreen />);
    expect(screen.getByText('Save Changes')).toBeTruthy();
    // Only the footer Delete exists before opening the dialog.
    expect(screen.getAllByText('Delete')).toHaveLength(1);

    fireEvent.press(screen.getByText('Delete'));
    // Confirm dialog now open.
    expect(screen.getByText("Delete this chore? This can't be undone.")).toBeTruthy();

    // Footer Delete + dialog confirm Delete → press the dialog one (last).
    const deletes = screen.getAllByText('Delete');
    fireEvent.press(deletes[deletes.length - 1]);

    await waitFor(() => expect(deleteChore).toHaveBeenCalledWith('c1'));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });
});

/**
 * Smoke nav Item A (NAV_DOUBLE_TRANSITION_RECON) — the form's first
 * meaningful paint is the POPULATED form, never the empty one. The pre-fill
 * effect used to land after first paint, so the pushed screen presented
 * empty then snapped to the loaded chore — reading as a second transition.
 * (The one-frame gate itself is a paint-order property — device gate; these
 * pin the user-visible contract jest can see.)
 */
describe('EditChoreScreen — pre-fill gate (smoke nav Item A)', () => {
  it('renders the populated form, fields carrying the chore values', () => {
    render(<EditChoreScreen />);
    expect(screen.getByDisplayValue('Wash Car')).toBeTruthy();
    expect(screen.getByDisplayValue('Treehouse')).toBeTruthy();
  });

  it('an unknown id shows the not-found state, not an empty form', () => {
    useChoreStore.setState({ chores: [] });
    render(<EditChoreScreen />);
    expect(screen.getByText('Chore not found')).toBeTruthy();
    expect(screen.queryByText('Save Changes')).toBeNull();
  });
});
