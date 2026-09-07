/**
 * Test helper for the pre-tap hand-off interstitial.
 *
 * ★ Apple 3.1.1: both checkout link-outs now raise
 * `ExternalCheckoutInterstitial` before opening the browser, so a user must
 * explicitly acknowledge leaving HouseHeld. All three rejections were reviewed
 * on an iPad Air in iPhone compatibility mode, where iPadOS 26 runs the app in
 * a window and Safari may open beside it rather than replacing it — so the
 * hand-off a reviewer is meant to perceive may not read as one. The screen
 * removes that ambiguity whether or not it exists.
 *
 * Existing suites drove `tap CTA → (parental gate) → Linking.openURL`. That
 * chain now has one more step, and it belongs in a helper so the label lives
 * in exactly one place — the same reason the disclosure copy is a constant.
 */
import { fireEvent, screen } from '@testing-library/react-native';

/** The interstitial's default Continue label (see ExternalCheckoutInterstitial). */
export const INTERSTITIAL_CONTINUE = 'Continue in browser';

/**
 * Acknowledge the hand-off screen. Call between the CTA tap (and parental
 * gate, where there is one) and any assertion on `Linking.openURL`.
 */
export async function passExternalCheckoutInterstitial(): Promise<void> {
  fireEvent.press(await screen.findByText(INTERSTITIAL_CONTINUE));
}
