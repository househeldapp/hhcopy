/**
 * Shared Toast — dismiss / pass-through / timer stability
 * (docs/sweeps/FINAL_POLISH_RECON.md §2, Group B).
 *
 * Three class-wide defects in the one shared component (12 call sites):
 *  1. the error variant's ✕-in-circle was a decorative ICON — no dismiss
 *     handler existed anywhere;
 *  2. the whole toast was pointerEvents="none", so taps aimed at the "X"
 *     fell THROUGH to the UI underneath (e.g. the Save button — re-running
 *     validation and re-raising the same toast);
 *  3. the 3s auto-hide effect depended on the `onHide` identity, and every
 *     call site passes an inline arrow — any parent re-render cleared and
 *     rescheduled the timer, so a busy screen's toast could never hide.
 *
 *   criterion 1: tapping the toast dismisses it (real onPress → onHide)
 *   criterion 2: the 3s auto-hide fires on schedule even when the parent
 *                re-renders repeatedly with a fresh onHide identity
 *   criterion 3: the root container is pointerEvents="box-none" — only the
 *                toast card itself captures taps; everywhere else passes
 *                through to the UI underneath
 */
import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react-native';

import { Toast } from '../../src/components/ui/Toast';

jest.useFakeTimers();

const advance = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('criterion 1 — tap to dismiss', () => {
  it('pressing the toast card calls onHide (after the fade-out)', () => {
    const onHide = jest.fn();
    render(<Toast message="Please assign this chore." type="error" visible onHide={onHide} />);

    fireEvent.press(screen.getByRole('button'));
    advance(400); // fade-out (250ms) completes

    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('the dismiss control is a labeled, accessible button', () => {
    render(<Toast message="Saved!" type="success" visible onHide={jest.fn()} />);

    const button = screen.getByRole('button');
    expect(button).toBeTruthy();
    expect(screen.getByText('Saved!')).toBeTruthy();
  });
});

describe('criterion 2 — auto-hide survives parent re-renders (the subtle one)', () => {
  it('hides ~3s after first show even with a fresh inline onHide every 500ms', () => {
    const onHide = jest.fn();
    const { rerender } = render(
      <Toast message="stuck?" type="error" visible onHide={() => onHide()} />
    );

    // Parent re-renders every 500ms for 2.5s — each passes a NEW inline
    // arrow (the real call-site pattern). Pre-fix this reset the timer
    // every time, pushing auto-hide out forever.
    for (let i = 0; i < 5; i++) {
      advance(500);
      rerender(<Toast message="stuck?" type="error" visible onHide={() => onHide()} />);
    }

    // 3s from FIRST show is now (2.5s + 0.6s) + fade — the timer must not
    // have restarted at the last re-render (2.5s mark).
    advance(600 + 400);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('a NEW message while visible deliberately restarts the 3s window', () => {
    const onHide = jest.fn();
    const { rerender } = render(<Toast message="first" type="info" visible onHide={onHide} />);

    advance(2000);
    rerender(<Toast message="second" type="info" visible onHide={onHide} />);

    advance(1500); // 3.5s after first show, only 1.5s after the new message
    expect(onHide).not.toHaveBeenCalled();

    advance(1500 + 400); // 3s after the new message + fade
    expect(onHide).toHaveBeenCalledTimes(1);
  });
});

describe('criterion 3 — taps outside the card still pass through', () => {
  it('root container is box-none; only the card is the tap target', () => {
    render(<Toast message="hello" type="info" visible onHide={jest.fn()} />);

    const root = screen.toJSON() as { props: { pointerEvents?: string } };
    // box-none: the container never swallows touches itself — only its
    // child card (the Pressable) does. Never "none" (taps fell through the
    // card) and never "auto" on a wrapper larger than the card.
    expect(root.props.pointerEvents).toBe('box-none');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('renders nothing at all when not visible (no invisible tap-blocker)', () => {
    render(<Toast message="gone" type="info" visible={false} onHide={jest.fn()} />);
    expect(screen.toJSON()).toBeNull();
  });
});
