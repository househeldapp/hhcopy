/**
 * ExternalCheckoutInterstitial — the pre-tap hand-off screen.
 *
 * ★ Why a screen and not just the caption. `ExternalCheckoutNotice` is
 * correct and well-placed, but it is a caption: it tells the user what will
 * happen, and relies on the app being visibly REPLACED by Safari to confirm
 * it did. On iPhone that is unmistakable. All three of our 3.1.1 rejections
 * were reviewed on an iPad Air in iPhone compatibility mode, where iPadOS 26
 * runs the app in a WINDOW — so Safari may open beside our still-visible
 * window rather than replacing it, and the hand-off a reviewer is supposed to
 * perceive may simply not read as one.
 *
 * We could not test that (no iPad available), so this removes the ambiguity
 * whether or not the ambiguity exists: the user must pass an explicit
 * "you are leaving HouseHeld" step before the browser opens. Cheaper than a
 * fourth rejection, and better UX on every device.
 *
 * ★ COPY IS IMPORTED, NOT RESTATED. externalCheckoutNotice() (one approved
 * string per platform: S-37/D-8) and EXTERNAL_CHECKOUT_HINT are pinned by
 * ExternalCheckoutNotice.test.tsx. This component adds only the destination
 * naming and the Continue / back affordance around them, so the disclosure
 * can never drift between the caption and this screen. Do not fork the text
 * here — extend the constants instead.
 *
 * Deliberately NOT included here: the "$1 today / non-refundable" line and
 * the after-trial price. Those live on (setup)/payment.tsx, whose literals are
 * pinned byte-for-byte by SetupFunnelChargeDisclosure.test.tsx (which also
 * asserts /free/i matches nothing anywhere in the funnel). Restating a price
 * on this screen would put a second, unpinned copy of legally-reviewed money
 * copy into the funnel.
 */
import React from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors, Spacing, Layout } from '../../constants';
import { Button, Text } from '../ui';
import { EXTERNAL_CHECKOUT_HINT, externalCheckoutNotice } from './ExternalCheckoutNotice';

/**
 * Names the destination without naming a host. "our website" matches the
 * imported notice copy, and "Stripe's secure checkout page" is what the user
 * actually lands on for a purchase. Pinned by test.
 */
export const INTERSTITIAL_TITLE = 'You’re leaving HouseHeld';
export const INTERSTITIAL_DESTINATION =
  'Payment is handled on our website, which opens Stripe’s secure checkout page in your browser.';

interface Props {
  visible: boolean;
  /** Fires after the user explicitly acknowledges the hand-off. */
  onContinue: () => void;
  /** Back / dismiss — must always be available (never a trap). */
  onCancel: () => void;
  /**
   * Optional override of the Continue label. Callers naming a price in their
   * CTA should keep that price OUT of here — see the file docstring.
   */
  continueLabel?: string;
}

export function ExternalCheckoutInterstitial({
  visible,
  onContinue,
  onCancel,
  continueLabel = 'Continue in browser',
}: Props) {
  return (
    <Modal
      visible={visible}
      animationType="slide"
      // presentationStyle is deliberately the default full-screen card rather
      // than a pageSheet: a sheet reads as in-app chrome, which is the exact
      // perception problem this screen exists to remove.
      onRequestClose={onCancel}
      accessibilityViewIsModal
    >
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {/* Scrolls at large Text Sizes so the copy never runs under the pinned
            buttons (it overlapped "Continue in browser" at Accessibility XL). */}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          alwaysBounceVertical={false}
        >
          <View style={styles.iconWrap}>
            <Ionicons
              name="open-outline"
              size={32}
              color={Colors.primary}
              // Decorative: the heading below carries the meaning.
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
          </View>

          <Text
            variant="h2"
            style={styles.centered}
            // Title cap: uncapped it broke mid-word ("HouseHel / d") at large text.
            maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}
          >
            {INTERSTITIAL_TITLE}
          </Text>

          <Text variant="body" color={Colors.textSecondary} style={styles.centered}>
            {INTERSTITIAL_DESTINATION}
          </Text>

          {/* The approved disclosure, imported verbatim — on iOS this is the
              sentence that states Apple does not process the payment. */}
          <View style={styles.noticeCard}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              {externalCheckoutNotice()}
            </Text>
          </View>
        </ScrollView>

        <View style={styles.actions}>
          <Button
            title={continueLabel}
            onPress={onContinue}
            fullWidth
            accessibilityHint={EXTERNAL_CHECKOUT_HINT}
          />
          {/* Text variant, full width, 44pt min — a real way back, not a
              decorative dismiss. */}
          <Button title="Not now" onPress={onCancel} variant="secondary" fullWidth />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  iconWrap: {
    alignSelf: 'center',
    width: 64,
    height: 64,
    borderRadius: BorderRadius.lg,
    backgroundColor: Colors.infoLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  centered: {
    textAlign: 'center',
  },
  noticeCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginTop: Spacing.xs,
  },
  actions: {
    paddingHorizontal: Spacing.lg,
    // Visible gap between the scrolling copy's clipped edge and the buttons.
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
});
