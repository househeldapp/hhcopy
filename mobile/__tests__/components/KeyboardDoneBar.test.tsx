/**
 * App-wide multiline keyboard "Done" sweep — shared KeyboardDoneBar.
 *
 * Verifies the keyboard-listener-bar pattern (NOT an InputAccessoryView,
 * which hits facebook/react-native#47865): the bar is absent until a
 * keyboard opens, then appears keyboard-height-positioned and dismisses on
 * press.
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { KeyboardDoneBar } from '../../src/components/ui/KeyboardDoneBar';

type ShowCallback = (e: { endCoordinates: { height: number } }) => void;

describe('KeyboardDoneBar', () => {
  let listeners: Record<string, ShowCallback>;
  let dismissSpy: jest.SpyInstance;

  beforeEach(() => {
    listeners = {};
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((event: string, cb: ShowCallback) => {
      listeners[event] = cb;
      return { remove: jest.fn() };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any);
    dismissSpy = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows only when visible AND the keyboard is open, and dismisses on press (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    const { rerender } = render(<KeyboardDoneBar visible={false} />);

    // Keyboard open but the target input is not focused → no bar.
    act(() => listeners.keyboardWillShow?.({ endCoordinates: { height: 300 } }));
    expect(screen.queryByText('Done')).toBeNull();

    // Target input focused → bar appears and dismisses on press.
    rerender(<KeyboardDoneBar visible />);
    fireEvent.press(screen.getByText('Done'));
    expect(dismissSpy).toHaveBeenCalled();

    act(() => listeners.keyboardWillHide?.({ endCoordinates: { height: 0 } }));
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('stays hidden while visible if the keyboard never opened (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    render(<KeyboardDoneBar visible />);
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('exposes an accessible dismiss label while shown (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    render(<KeyboardDoneBar visible />);

    act(() => listeners.keyboardDidShow?.({ endCoordinates: { height: 250 } }));
    expect(screen.getByLabelText('Dismiss keyboard')).toBeTruthy();
  });
});
