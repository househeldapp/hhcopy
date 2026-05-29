/**
 * QA-3 Item 4 — the "Start over" button on the intro screen is gated on
 * an in-progress session (uuid set) and calls setupStore.discard() after
 * the confirm dialog.
 *
 * ConfirmDialog is stubbed to a simple visible-gated pressable so the
 * test isn't confused by the dialog's own "Start over" confirm label.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../../src/components/ui', () => {
  const actual = jest.requireActual('../../src/components/ui');
  const { Pressable, Text } = jest.requireActual('react-native');
  return {
    ...actual,
    ConfirmDialog: ({ visible, onConfirm }: { visible: boolean; onConfirm: () => void }) =>
      visible ? (
        <Pressable onPress={onConfirm}>
          <Text>confirm-discard</Text>
        </Pressable>
      ) : null,
  };
});

import SetupIntro from '../../app/(setup)/intro';
import { useSetupStore } from '../../src/stores';

describe('Setup intro — Start over (QA-3 Item 4)', () => {
  it('hides "Start over" when there is no in-progress session', () => {
    useSetupStore.setState({ uuid: null });
    render(<SetupIntro />);
    expect(screen.queryByText('Start over')).toBeNull();
  });

  it('shows "Start over" for a returning session and discards on confirm', async () => {
    const discard = jest.fn(() => Promise.resolve());
    useSetupStore.setState({ uuid: 'session-abc', discard });
    render(<SetupIntro />);

    fireEvent.press(screen.getByText('Start over')); // opens confirm dialog
    fireEvent.press(screen.getByText('confirm-discard')); // confirm

    await waitFor(() => expect(discard).toHaveBeenCalledTimes(1));
  });
});
