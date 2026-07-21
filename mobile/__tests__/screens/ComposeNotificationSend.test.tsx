/**
 * Admin "Send Notification" — real send wiring
 * (docs/sweeps/FINAL_POLISH_RECON.md §5 #2).
 *
 * The compose screen was a complete no-op with a false success: it wrote
 * only to the SENDER's local notification store and toasted "sent to N
 * recipients" — no API call existed. Now it calls the real send endpoint.
 *
 *   criterion 1: Select All → POST with the all-members contract; the
 *                success toast fires only AFTER the endpoint confirms,
 *                with the server-confirmed count
 *   criterion 2: specific selection → only those profile ids in the payload
 *   criterion 4: a send failure surfaces a REAL error — no false success
 *                toast, no local-store write
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: mockBack, replace: jest.fn() }),
}));

jest.mock('../../src/services/notifications', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/notifications'),
  sendNotification: jest.fn(),
}));

jest.mock('../../src/utils/apiErrorAlert', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/utils/apiErrorAlert'),
  apiErrorAlert: jest.fn(),
}));

import ComposeNotification from '../../app/(admin)/notifications/compose';
import { sendNotification } from '../../src/services/notifications';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';
import { useProfileStore, useNotificationStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const mkProfile = (id: string, name: string, role: 'admin' | 'member'): Profile =>
  ({ id, name, role, avatarColor: null }) as unknown as Profile;

const PROFILES = [
  mkProfile('p-mom', 'Mom', 'admin'),
  mkProfile('p-kid1', 'Kid One', 'member'),
  mkProfile('p-kid2', 'Kid Two', 'member'),
];

const mockedSend = sendNotification as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: PROFILES });
});

const fillTitle = () =>
  fireEvent.changeText(screen.getByPlaceholderText('Notification title'), 'Dinner at 6');

// "Send Notification" is both the ScreenHero title and the button label —
// the button renders last in the tree.
const pressSend = () => {
  const nodes = screen.getAllByText('Send Notification');
  fireEvent.press(nodes[nodes.length - 1]);
};

describe('criterion 1 — send to all, success only after confirmation', () => {
  it('Select All sends the all-members contract and toasts the confirmed count', async () => {
    mockedSend.mockResolvedValue(3);
    render(<ComposeNotification />);

    fillTitle();
    fireEvent.changeText(screen.getByPlaceholderText('Add a message...'), 'Wash up first.');
    fireEvent.press(screen.getByText('Select All'));
    pressSend();

    await waitFor(() =>
      expect(mockedSend).toHaveBeenCalledWith({
        title: 'Dinner at 6',
        body: 'Wash up first.',
        recipientIds: undefined, // all-members contract
      })
    );
    // Server-confirmed count, only after the promise resolved.
    await screen.findByText('Notification sent to 3 recipients');
  });
});

describe('criterion 2 — specific recipients only', () => {
  it('a single selected profile sends exactly that id', async () => {
    mockedSend.mockResolvedValue(1);
    render(<ComposeNotification />);

    fillTitle();
    fireEvent.press(screen.getByText('Kid One'));
    pressSend();

    await waitFor(() =>
      expect(mockedSend).toHaveBeenCalledWith({
        title: 'Dinner at 6',
        body: '',
        recipientIds: ['p-kid1'],
      })
    );
    await screen.findByText('Notification sent to 1 recipient');
  });
});

describe('criterion 4 — failure surfaces a real error, never a false success', () => {
  it('a rejected send shows the error alert and NO success toast', async () => {
    mockedSend.mockRejectedValue(new Error('Network Error'));
    render(<ComposeNotification />);

    fillTitle();
    fireEvent.press(screen.getByText('Select All'));
    pressSend();

    await waitFor(() => expect(apiErrorAlert).toHaveBeenCalled());
    expect(screen.queryByText(/Notification sent to/)).toBeNull();
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('never writes to the sender-local notification store (the old no-op path)', async () => {
    mockedSend.mockResolvedValue(3);
    const addSpy = jest.spyOn(useNotificationStore.getState(), 'addNotification');
    render(<ComposeNotification />);

    fillTitle();
    fireEvent.press(screen.getByText('Select All'));
    pressSend();

    await screen.findByText(/Notification sent to/);
    expect(addSpy).not.toHaveBeenCalled();
  });
});
