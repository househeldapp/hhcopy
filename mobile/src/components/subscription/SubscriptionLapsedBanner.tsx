/**
 * Lapsed-subscription banner.
 *
 * Mounted globally inside the admin layout (so kids never see it — kids
 * keep read-only access regardless of household entitlement). Driven by
 * `useEntitlementStore.isEntitled`:
 *   - null: pre-load, render nothing
 *   - true: entitled, render nothing
 *   - false: render banner with "Subscribe to continue" CTA →
 *     routes to /(admin)/subscription/subscribe
 *
 * Copy clarified in Phase 3 hotfix 6 (Item 8): the original "Renew"
 * CTA didn't make clear WHY the banner was up (trial ended? sub
 * cancelled? trial-pending pre-webhook?), so Bryson kept dismissing
 * it as confusing chrome. Banner now leads with state ("Your trial
 * has ended" / "Subscription required") and CTA is action-oriented.
 * A full-screen blocking modal is the next iteration — see
 * DEFERRED.md.
 *
 * The trigger is the 402 interceptor in api.ts which sets `isEntitled=false`
 * on the first lapsed response, OR the subscriptionStore.load() pass on
 * launch which seeds the flag from /subscriptions/me/.
 */

import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, usePathname, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Layout, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';
import { useEntitlementStore } from '../../stores/entitlementStore';
import { useSubscriptionStore } from '../../stores/subscriptionStore';

/**
 * ★ The one route the banner must NOT appear on: its own destination.
 *
 * Suffix-matched, not compared for equality, because whether expo-router
 * includes the `(admin)` group segment in `usePathname()` is the uncertain
 * part — groups are normally excluded, giving `/subscription/subscribe`, but
 * an exact comparison that guessed wrong would fail SILENTLY, leaving the
 * banner up with nothing to indicate the guard never fired. The suffix holds
 * under either representation. Proven by the pair of assertions in
 * `SubscriptionLapsedBannerRouteScope.test.tsx` — the suppression AND a
 * positive control on another admin route — and confirmed on the rendered
 * screen, not just in the test.
 */
const SUBSCRIBE_ROUTE_SUFFIX = '/subscription/subscribe';

export const SubscriptionLapsedBanner: React.FC = () => {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const isEntitled = useEntitlementStore(s => s.isEntitled);
  // Heading variant. The hotfix-6 note above promised two states but only
  // ever shipped one, so a household that NEVER trialled (e.g. signup
  // abandoned before checkout, then a 402 on the first admin write) was told
  // "Your trial has ended" — a statement about them that isn't true.
  // `trialEndsAt` is the only durable evidence a trial existed; when the
  // subscription mirror hasn't loaded it's null and we fall back to the
  // neutral heading, which is true in every case.
  const hadTrial = useSubscriptionStore(s => Boolean(s.subscription?.trialEndsAt));

  if (isEntitled !== false) return null;

  // ★ Route-scoped suppression, and ONLY this route. On the subscribe screen
  // the banner's "Subscribe to continue" CTA pushes another copy of the screen
  // you are already on — odd in production, and worse in the App Store review
  // screenshot cut from this screen, where two competing subscribe affordances
  // are exactly the ambiguity that has cost four review rounds. Every other
  // admin screen is unaffected: the banner is still mounted once, globally, in
  // (admin)/_layout.tsx, and its position there is load-bearing (#670) — this
  // suppresses the render, it does NOT move the mount.
  if (pathname.endsWith(SUBSCRIBE_ROUTE_SUFFIX)) return null;

  const onSubscribe = () => {
    router.push('/(admin)/subscription/subscribe' as Href);
  };

  return (
    // The banner is mounted ABOVE the admin <Stack> in a bare View, so it is
    // the first thing in the window and nothing above it reserves the status
    // bar / Dynamic Island. Every admin SCREEN wraps itself in
    // `SafeAreaView edges={['top']}`, but this banner is not inside any of
    // them — pre-fix its only offset was a flat `marginTop: Spacing.sm` (12),
    // which parks it under the notch on every notched device. Own the inset
    // here rather than in the layout: the component returns null when
    // entitled, so an inset applied here costs nothing in the (overwhelmingly
    // common) non-lapsed case, whereas a SafeAreaView wrapper in the layout
    // would reserve a dead status-bar strip above the Stack at all times.
    // testID, not `accessible`: marking the container accessible would fold
    // the Subscribe CTA into the container's a11y node and make the button
    // unreachable by VoiceOver. The inset guard queries this id instead.
    <View
      testID="subscription-lapsed-banner"
      style={[styles.container, { marginTop: insets.top + Spacing.sm }]}
      accessibilityRole="alert"
    >
      <Ionicons name="warning" size={20} color={Colors.warning} style={styles.icon} />
      <View style={styles.copy}>
        <Text
          variant="bodySmall"
          weight="semiBold"
          maxFontSizeMultiplier={Layout.pinnedBannerMaxFontScale}
        >
          {hadTrial ? 'Your trial has ended' : 'Subscription required'}
        </Text>
        <Text
          variant="caption"
          color={Colors.textSecondary}
          maxFontSizeMultiplier={Layout.pinnedBannerMaxFontScale}
        >
          Subscribe to keep using chores, rewards, and allowance.
        </Text>
      </View>
      <Pressable
        onPress={onSubscribe}
        style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}
        accessibilityRole="button"
        accessibilityLabel="Subscribe to continue"
      >
        <Text
          variant="bodySmall"
          weight="semiBold"
          color={Colors.surface}
          maxFontSizeMultiplier={Layout.pinnedBannerMaxFontScale}
        >
          Subscribe to continue
        </Text>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    // Large text: the CTA wraps below the copy instead of running off-screen.
    flexWrap: 'wrap',
    gap: Spacing.sm,
    backgroundColor: Colors.warningLight,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.sm,
    marginHorizontal: Spacing.md,
    // marginTop is applied inline from the safe-area inset — see the render.
  },
  icon: {
    flexShrink: 0,
  },
  copy: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
  },
  cta: {
    backgroundColor: Colors.primary,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    flexShrink: 0,
    marginLeft: 'auto',
  },
  ctaPressed: {
    opacity: 0.85,
  },
});
