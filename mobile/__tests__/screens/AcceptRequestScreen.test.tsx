/**
 * Item 13 — AcceptRequestScreen: accepting a kid-requested chore opens a
 * points-config screen (pre-filled with the requesting kid) instead of
 * accepting immediately. Covers render, default points, accept call,
 * cancel (no API), and graceful stale-instance handling.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn() }),
  useLocalSearchParams: () => ({ instanceId: 'inst-1' }),
}));

import AcceptRequestScreen from '../../app/(admin)/requests/accept/[instanceId]';
import { useChoreStore, useProfileStore } from '../../src/stores';
import type { Chore, ChoreInstance } from '../../src/types';

const chore = {
  id: 'c1',
  name: 'Wash Car',
  icon: '🚗',
  description: 'Soap and rinse',
  defaultRequestPoints: 25,
} as unknown as Chore;

const instance = {
  id: 'inst-1',
  choreId: 'c1',
  assignedTo: 'kid-1',
  status: 'pending_request',
  dueDate: '2026-05-29',
  dueTime: '17:00',
  perInstanceRewardPoints: null,
} as unknown as ChoreInstance;

function seed(acceptKidRequest: jest.Mock) {
  useChoreStore.setState({
    chores: [chore],
    choreInstances: [instance],
    acceptKidRequest,
    load: jest.fn(() => Promise.resolve()),
  });
  useProfileStore.setState({
    profiles: [{ id: 'kid-1', name: 'Emma', role: 'member' } as never],
  });
}

beforeEach(() => {
  mockPush.mockClear();
  mockBack.mockClear();
});

describe('AcceptRequestScreen (Item 13)', () => {
  it('renders read-only chore + requesting kid info', () => {
    seed(jest.fn(() => Promise.resolve()));
    render(<AcceptRequestScreen />);
    expect(screen.getByText('Wash Car')).toBeTruthy();
    expect(screen.getByText('Requested by: Emma')).toBeTruthy();
    expect(screen.getByText('Soap and rinse')).toBeTruthy();
  });

  it('defaults the points stepper to chore.defaultRequestPoints', () => {
    seed(jest.fn(() => Promise.resolve()));
    render(<AcceptRequestScreen />);
    // The stepper's value display is an always-mounted TextInput
    // (POINTSTEPPER_DONE_BAR_SEQUEL_RECON).
    expect(screen.getByDisplayValue('25')).toBeTruthy();
  });

  it('Accept calls acceptKidRequest with the instance id and current points', async () => {
    const acceptKidRequest = jest.fn(() => Promise.resolve());
    seed(acceptKidRequest);
    render(<AcceptRequestScreen />);

    fireEvent.press(screen.getByText('Accept'));

    await waitFor(() => expect(acceptKidRequest).toHaveBeenCalledWith('inst-1', 25));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  it('Cancel navigates back without any API call', () => {
    const acceptKidRequest = jest.fn(() => Promise.resolve());
    seed(acceptKidRequest);
    render(<AcceptRequestScreen />);

    fireEvent.press(screen.getByText('Cancel'));

    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(acceptKidRequest).not.toHaveBeenCalled();
  });

  it('handles a stale instance (kid canceled → 404) gracefully — no crash, backs out', async () => {
    const acceptKidRequest = jest.fn(() => Promise.reject({ response: { status: 404 } }));
    seed(acceptKidRequest);
    render(<AcceptRequestScreen />);

    fireEvent.press(screen.getByText('Accept'));

    await waitFor(() => expect(acceptKidRequest).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mockBack).toHaveBeenCalledTimes(1));
  });
});
