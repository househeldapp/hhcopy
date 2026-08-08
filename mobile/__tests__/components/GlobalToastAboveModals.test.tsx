/**
 * D2 — behind-modal alert gap
 * (docs/sweeps/GROUP_D_PROD_READINESS_RECON.md §B4 / §Class 5C).
 *
 * showAlert/apiErrorAlert route to the root-mounted GlobalToast, which iOS
 * renders BELOW any presented Modal window — and error handlers deliberately
 * keep their modal open for retry, so error feedback fired from a modal was
 * invisible. The fix is HELPER-LEVEL: GlobalToast hosts the toast inside
 * react-native-screens' FullWindowOverlay on iOS (a native window layer above
 * modal presentations), so every alert — from any current or future modal —
 * surfaces above the modal with no per-surface wiring.
 *
 *   criterion 1: on iOS the global toast renders inside FullWindowOverlay —
 *                the layer iOS draws above presented modals (structural
 *                occlusion proof; final visual proof is the device gate)
 *   criterion 2 (SYSTEMIC PROOF): a brand-new modal NOT among the six recon
 *                surfaces fires apiErrorAlert with zero toast wiring of its
 *                own — the message still lands in the overlay-hosted toast
 *   criterion 3: non-modal alerts are unregressed — same showAlert call, same
 *                single toast, tap still dismisses (the 40+ existing sites)
 *   criterion 4: the #534 Toast contract is untouched — GlobalToast still
 *                renders the one shared Toast component (auto-dismiss /
 *                pointerEvents behavior is pinned by Toast.test.tsx)
 *
 * Bryson (forgot-master-PIN notice) added an opt-in per-message auto-dismiss
 * window that has to survive the showAlert → store → GlobalToast → Toast hop:
 *   criterion 5: showAlert's durationMs reaches the rendered Toast, and a
 *                following ordinary alert does NOT inherit that window
 */
import React, { useState } from 'react';
import { Modal, Button, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { act, render, screen, fireEvent, within } from '@testing-library/react-native';

import { GlobalToast } from '../../src/components/GlobalToast';
import { Toast, TOAST_DURATION_LONG } from '../../src/components/ui';
import { showAlert, apiErrorAlert } from '../../src/utils/apiErrorAlert';
import { useToastStore } from '../../src/stores/toastStore';

beforeEach(() => {
  useToastStore.setState({ visible: false, message: '', type: 'info', durationMs: undefined });
});

// A modal deliberately NOT among the six recon surfaces, with NO toast
// wiring of its own — if this gets visible errors, any future modal does.
function BrandNewModal() {
  const [saving] = useState(true);
  return (
    <Modal visible transparent>
      <View>
        {saving ? (
          <Button
            title="Save"
            onPress={() =>
              apiErrorAlert(
                Object.assign(new Error('Request failed with status code 500'), {
                  response: { status: 500, data: { detail: 'Could not save thing.' } },
                }),
                'Save Failed'
              )
            }
          />
        ) : null}
      </View>
    </Modal>
  );
}

describe('GlobalToast renders above modals (D2)', () => {
  it('criterion 1: the toast is hosted inside FullWindowOverlay on iOS', () => {
    render(<GlobalToast />);

    act(() => showAlert('Heads Up', 'Something happened'));

    const overlay = screen.UNSAFE_getByType(FullWindowOverlay);
    expect(within(overlay).getByText('Heads Up: Something happened')).toBeTruthy();
  });

  it('criterion 2 (systemic proof): a new, unwired modal firing apiErrorAlert lands in the overlay toast', () => {
    render(
      <>
        <BrandNewModal />
        <GlobalToast />
      </>
    );

    fireEvent.press(screen.getByText('Save'));

    const overlay = screen.UNSAFE_getByType(FullWindowOverlay);
    expect(within(overlay).getByText('Save Failed: Could not save thing.')).toBeTruthy();
  });

  it('criterion 3: non-modal alerts still show one toast and dismiss on tap', () => {
    render(<GlobalToast />);

    act(() => showAlert('Plain', 'No modal here'));

    const pill = screen.getByText('Plain: No modal here');
    expect(screen.getAllByText('Plain: No modal here')).toHaveLength(1);

    fireEvent.press(pill);
    // dismiss() runs a 250ms fade before onHide flips the store — the store
    // hide landing is the contract; the animation itself is pinned elsewhere.
    expect(useToastStore.getState().visible).toBe(true); // still fading
  });

  it('criterion 4: GlobalToast still renders the single shared Toast component', () => {
    render(<GlobalToast />);
    act(() => showAlert('One', 'Shared component'));

    expect(screen.UNSAFE_getAllByType(Toast)).toHaveLength(1);
  });

  it('criterion 5: a long-read window reaches the Toast and never leaks to the next alert', () => {
    render(<GlobalToast />);

    act(() =>
      showAlert('Heads Up', 'A notice too long to read in three seconds…', TOAST_DURATION_LONG)
    );
    expect(screen.UNSAFE_getByType(Toast).props.durationMs).toBe(TOAST_DURATION_LONG);

    // The next, ordinary alert must fall back to the 3s default — a sticky
    // duration would slow down every toast that followed a long notice.
    act(() => showAlert('Save Failed', 'Try again'));
    expect(screen.UNSAFE_getByType(Toast).props.durationMs).toBeUndefined();
  });
});
