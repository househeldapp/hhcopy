/**
 * The App Store subscription disclosure block.
 *
 * ★ Apple requires, ON THE SCREEN THAT SELLS THE SUBSCRIPTION: the title, the
 * length, the price, the price-per-unit, that it auto-renews, and FUNCTIONAL
 * links to the privacy policy and terms. Not in Settings, not on a previous
 * screen — on the purchase screen itself. This component is that requirement in
 * one place so the two purchase surfaces cannot drift apart.
 *
 * ★ Price-per-unit is why annual carries a second figure. On monthly the price
 * and the per-unit price are the same number, so restating it would be noise;
 * on annual they differ ($39.99/year is $3.33/month) and Apple asks for both.
 *
 * ★ What is deliberately NOT here: "manage your subscription in Settings".
 * That is post-purchase guidance and reads oddly on the screen that sells the
 * thing — nothing exists to manage yet. Cancellation guidance belongs on the
 * management screen, which already carries it.
 *
 * ★ D-6 (app sweep): "if eligible". This block is shown to RETURNING households
 * on the resubscribe screen too, and whether an Apple ID gets the introductory
 * trial is Apple's call (one per subscription group), not ours. Promising a
 * trial unconditionally was promising something we don't control.
 *
 * ★ The strings are pinned byte-exact in
 * `__tests__/screens/SetupFunnelChargeDisclosure.test.tsx`, the same way the
 * four approved $1 literals are. They are legal copy: a refactor must not be
 * able to reword them with a green suite.
 */
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Colors, PRIVACY_URL, Spacing, TERMS_URL } from '../../constants';
import { Text } from '../ui';

export type DisclosureInterval = 'monthly' | 'yearly';

/** Monthly: price and price-per-unit coincide, so it is stated once. */
export const MONTHLY_DISCLOSURE =
  '7-day trial if eligible, then $7.99 per month. Renews automatically until cancelled.';

/** ★ Annual: price AND price-per-unit, because they differ. */
export const ANNUAL_DISCLOSURE =
  '7-day trial if eligible, then $39.99 per year ($3.33 per month). Renews automatically until cancelled.';

export const MONTHLY_TITLE = 'HouseHeld Family — Monthly';
export const ANNUAL_TITLE = 'HouseHeld Family — Annual';

interface Props {
  interval: DisclosureInterval;
}

export function SubscriptionLegalDisclosure({ interval }: Props) {
  const isAnnual = interval === 'yearly';
  return (
    <View style={styles.block}>
      <Text variant="body" weight="semiBold">
        {isAnnual ? ANNUAL_TITLE : MONTHLY_TITLE}
      </Text>
      <Text variant="caption" color={Colors.textSecondary}>
        {isAnnual ? ANNUAL_DISCLOSURE : MONTHLY_DISCLOSURE}
      </Text>
      {/* ★ Must be FUNCTIONAL from this screen, not merely present — Apple
          checks them on the purchase screen. Both 302 to iubenda and were
          verified to resolve 200 with real content (72KB / 62KB).
          Plain `Linking.openURL`, matching the setup funnel's own pattern in
          (setup)/account.tsx — deliberately NOT the profile screen's
          parental-gated variant: a grown-up has already passed the BirthYearGate
          to reach a purchase screen, and gating the legal links Apple requires
          to be reachable would be the wrong trade. */}
      <View style={styles.links}>
        <Pressable
          onPress={() => Linking.openURL(PRIVACY_URL)}
          hitSlop={8}
          accessibilityRole="link"
          accessibilityLabel="Privacy Policy"
        >
          <Text variant="caption" weight="medium" color={Colors.primary}>
            Privacy Policy
          </Text>
        </Pressable>
        <Text variant="caption" color={Colors.textSecondary}>
          ·
        </Text>
        <Pressable
          onPress={() => Linking.openURL(TERMS_URL)}
          hitSlop={8}
          accessibilityRole="link"
          accessibilityLabel="Terms of Use"
        >
          <Text variant="caption" weight="medium" color={Colors.primary}>
            Terms of Use
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
  },
  // Wraps at large text: "Terms of Use" ran off the right edge at Accessibility XL.
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.xs },
});
