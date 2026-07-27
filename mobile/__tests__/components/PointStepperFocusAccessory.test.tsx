/**
 * Reward-limit Done-bar race (RECON reward-limit-done-bar) — PointStepper's
 * inline editors are the only numeric inputs that conditionally MOUNT at tap
 * time. With autoFocus, a freshly-mounted input can become first responder
 * before iOS registers its InputAccessoryView link, so the numeric keypad
 * appears with NO Done bar (intermittent; number pads have no return key to
 * fall back on; all 11 call sites affected identically).
 *
 * Contract pinned here: the editor mounts WITHOUT autoFocus, its accessory
 * link is present at mount, and focus is dispatched via ref on the frame
 * AFTER mount — accessory attached before the keyboard can appear.
 */
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { PointStepper } from '../../src/components/ui/PointStepper';

describe('PointStepper — mount-then-focus ordering (Done-bar race)', () => {
  let rafCallbacks: FrameRequestCallback[];
  let rafSpy: jest.SpyInstance;
  let cancelSpy: jest.SpyInstance;

  beforeEach(() => {
    rafCallbacks = [];
    rafSpy = jest.spyOn(global, 'requestAnimationFrame').mockImplementation(cb => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    cancelSpy = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });

  it('mounts the points editor WITHOUT autoFocus, accessory link already set', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    fireEvent.press(screen.getByText('10'));
    const input = screen.getByDisplayValue('10');
    expect(input.props.autoFocus).toBeUndefined();
    expect(input.props.inputAccessoryViewID).toBeTruthy();
  });

  it('mounts the dollar editor WITHOUT autoFocus, accessory link already set', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    fireEvent.press(screen.getByText('$1.00'));
    const input = screen.getByDisplayValue('1.00');
    expect(input.props.autoFocus).toBeUndefined();
    expect(input.props.inputAccessoryViewID).toBeTruthy();
  });

  it('defers focus to the frame AFTER the editor mounts (mount-then-focus)', () => {
    render(<PointStepper value={10} onChange={jest.fn()} />);
    expect(rafCallbacks).toHaveLength(0);
    fireEvent.press(screen.getByText('10'));
    // The editor — with its accessory link — is fully mounted while the
    // focus dispatch is still pending on the next frame.
    expect(screen.getByDisplayValue('10').props.inputAccessoryViewID).toBeTruthy();
    expect(rafCallbacks).toHaveLength(1);
    act(() => {
      rafCallbacks.forEach(cb => cb(0));
    });
    // Editor still mounted and editable after the deferred focus lands.
    expect(screen.getByDisplayValue('10')).toBeTruthy();
  });

  it('re-arms the deferred focus when switching points → dollars', () => {
    render(<PointStepper value={10} onChange={jest.fn()} showConversion />);
    fireEvent.press(screen.getByText('10'));
    expect(rafCallbacks).toHaveLength(1);
    act(() => {
      rafCallbacks.forEach(cb => cb(0));
    });
    fireEvent.press(screen.getByText('$1.00'));
    expect(rafCallbacks).toHaveLength(2);
  });
});
