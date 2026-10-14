/**
 * ExternalCheckoutNotice — the pre-tap disclosure that a payment CTA leaves
 * the app (Apple 3.1.1 / Path A link-out).
 *
 * ★ Why this exists: until now the word "browser" appeared on the pay screens
 * only AFTER the tap (the redirecting button title and the abandonment note),
 * so a full-width blue "Pay $1 and start trial" was visually indistinguishable
 * from an in-app-purchase button. 1.0.12 was rejected under 3.1.1; App Review
 * pattern-matches on that visual.
 *
 * ★ One component, both link-out sites — the only two callers of
 * openExternalCheckout: (setup)/payment.tsx and
 * (admin)/subscription/subscribe.tsx. The copy is exported as a constant and
 * pinned by test so the two surfaces can never drift apart.
 *
 * ★ Copy is APPROVED as-is (Option A). Two hard constraints before editing it:
 *   1. It must not contain the substring "free" in any form —
 *      SetupFunnelChargeDisclosure.test.tsx asserts queryByText(/free/i) is
 *      null across the whole signup funnel, because the first week costs $1.
 *   2. It deliberately does NOT reproduce Apple's External Purchase Link
 *      Entitlement sheet wording. We do not hold that entitlement and argue we
 *      need none on the US storefront (3.1.1(a)); near-template text would read
 *      as operating under one. These are our own words, same substance.
 *
 * ★ S-37 / Leke's decision D-8 (2026-10-14): ANDROID never mentions Apple or the
 * App Store. A Google Play user was told "this is not an App Store purchase.
 * Apple doesn't process it". Android gets its own sentence; the iOS string
 * above is unchanged, character for character. Both rules above apply to it.
 */
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

/** Visible caption on iOS (and web). Pinned by ExternalCheckoutNotice.test.tsx. */
export const EXTERNAL_CHECKOUT_NOTICE =
  'Opens your web browser to complete payment on our website — this is not an App Store purchase. Apple doesn’t process it, and you’ll manage or cancel the subscription in HouseHeld.';

/** Visible caption on Android: no Apple, no App Store (D-8). Pinned by the same test. */
export const EXTERNAL_CHECKOUT_NOTICE_ANDROID =
  'Opens your web browser to complete payment on our website — this is not a Google Play purchase. You’ll manage or cancel the subscription in HouseHeld.';

/**
 * The caption for this platform. Read at render, not at import, so the one
 * component serves both platforms (and a test can switch `Platform.OS`).
 */
export function externalCheckoutNotice(): string {
  return Platform.OS === 'android' ? EXTERNAL_CHECKOUT_NOTICE_ANDROID : EXTERNAL_CHECKOUT_NOTICE;
}

/**
 * Screen-reader equivalent, passed to the CTA's accessibilityHint. A hint
 * rather than a label so the button still announces its own title (and its
 * price) first, then the consequence.
 */
export const EXTERNAL_CHECKOUT_HINT = 'Opens your web browser to complete payment on our website.';

export function ExternalCheckoutNotice() {
  return (
    <View style={styles.row}>
      <Ionicons
        name="open-outline"
        size={14}
        color={Colors.textSecondary}
        // Decorative: the caption beside it carries the whole meaning.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.icon}
      />
      <Text variant="caption" color={Colors.textSecondary} style={styles.text}>
        {externalCheckoutNotice()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.xxs,
    // Top-aligned, not centred: the caption wraps to 2-3 lines and the icon
    // belongs beside the first one.
    alignItems: 'flex-start',
    paddingBottom: Spacing.xs,
  },
  icon: {
    // Optical alignment with the caption's 14pt line box.
    marginTop: 1,
  },
  text: {
    flex: 1,
  },
});
