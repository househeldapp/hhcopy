/**
 * Sweep S-12 — an On-Request chore could not be created.
 *
 * Create Chore → name → Schedule: On-Request → Create Chore ended in the toast
 * "Please assign this chore to at least one person." while the Assignees
 * section said on-request chores are assigned from Requests and showed no
 * picker. A new household could never have an on-request chore, so the whole
 * request feature was unreachable. Recurring chores keep the assignee gate.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()), dispatch: jest.fn() }),
  useFocusEffect: jest.fn(),
}));

import CreateChore from '../../app/(admin)/chores/create';
import { useChoreStore } from '../../src/stores/choreStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const dad = { id: 'dad', name: 'Dad', role: 'admin', avatarColor: '#22C55E' } as unknown as Profile;
const createChore = jest.fn(() => Promise.resolve());

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ activeProfile: dad, profiles: [dad] });
  useChoreStore.setState({ chores: [], createChore } as never);
});

function fillNameAndPick(schedule: 'On-Request' | 'Recurring') {
  render(<CreateChore />);
  fireEvent.changeText(screen.getByPlaceholderText('e.g. Clean Kitchen'), 'Wash the Car');
  fireEvent.press(screen.getByText(schedule));
  const buttons = screen.getAllByText('Create Chore');
  fireEvent.press(buttons[buttons.length - 1]);
}

describe('Create Chore — assignee gate', () => {
  it('creates an on-request chore with nobody assigned yet', async () => {
    fillNameAndPick('On-Request');
    await waitFor(() => expect(createChore).toHaveBeenCalledTimes(1));
    const created = (createChore.mock.calls[0] as unknown[])[0] as {
      scheduleType: string;
      assignments: unknown[];
    };
    expect(created.scheduleType).toBe('on_request');
    expect(created.assignments).toEqual([]);
    expect(screen.queryByText('Please assign this chore to at least one person.')).toBeNull();
  });

  it('still asks for an assignee on a recurring chore', async () => {
    fillNameAndPick('Recurring');
    expect(
      await screen.findByText('Please assign this chore to at least one person.')
    ).toBeTruthy();
    expect(createChore).not.toHaveBeenCalled();
  });
});

describe('Create Chore — header (layout audit S-46)', () => {
  it('labels the close glyph for screen readers', () => {
    render(<CreateChore />);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });
});
