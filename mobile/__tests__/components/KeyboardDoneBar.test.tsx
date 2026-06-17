/**
 * Shared <KeyboardDoneBar> — store-driven, app-wide keyboard dismiss bar.
 *
 * Verifies the bar shows only when a text input has registered (via the
 * keyboardBarStore) AND a keyboard is open, and dismisses on press. The
 * keyboard-listener-bar pattern avoids the RN ≥0.76 InputAccessoryView
 * shared-id regression (facebook/react-native#47865).
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';

import { KeyboardDoneBar } from '../../src/components/ui/KeyboardDoneBar';
import { useKeyboardBarStore } from '../../src/stores/keyboardBarStore';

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
    act(() => useKeyboardBarStore.setState({ activeCount: 0 }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    act(() => useKeyboardBarStore.setState({ activeCount: 0 }));
  });

  it('stays hidden when no input is registered, even with the keyboard open (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    render(<KeyboardDoneBar />);
    act(() => listeners.keyboardWillShow?.({ endCoordinates: { height: 300 } }));
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('shows when a text input registers + keyboard is open, and dismisses on press (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    render(<KeyboardDoneBar />);

    act(() => {
      useKeyboardBarStore.getState().acquire();
      listeners.keyboardWillShow?.({ endCoordinates: { height: 300 } });
    });
    fireEvent.press(screen.getByText('Done'));
    expect(dismissSpy).toHaveBeenCalled();

    act(() => listeners.keyboardWillHide?.({ endCoordinates: { height: 0 } }));
    expect(screen.queryByText('Done')).toBeNull();
  });

  it('hides once the registered input releases (iOS)', () => {
    if (Platform.OS !== 'ios') return;
    render(<KeyboardDoneBar />);

    act(() => {
      useKeyboardBarStore.getState().acquire();
      listeners.keyboardDidShow?.({ endCoordinates: { height: 250 } });
    });
    expect(screen.getByLabelText('Dismiss keyboard')).toBeTruthy();

    act(() => useKeyboardBarStore.getState().release());
    expect(screen.queryByText('Done')).toBeNull();
  });
});
