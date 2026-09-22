/**
 * /checkout — the forwarding page for Android link-outs.
 *
 * ★ Why it exists: under Play's external content links programme the app hands
 * Play a `linkUri`, and **Play displays that URL to the parent** on its
 * user-choice screen, beside "the developer will be responsible for all aspects
 * of payments including refunds". Pointing it at Stripe directly puts a wall of
 * `checkout.stripe.com/c/pay/cs_live_…` there — different every attempt, so it
 * can never become familiar — on the most trust-sensitive screen in the funnel.
 * The app now sends Play *this* page, which exchanges a short code for the
 * Stripe URL and forwards.
 *
 * ★ It is the mirror image of `payment-return.tsx`: that one is the bounce on
 * the way BACK from Stripe, this one is the bounce on the way OUT. The lesson
 * it inherits is the same one that file learned the hard way — a real browser
 * can silently block a programmatic redirect, so the user-gesture button is the
 * guarantee, not a nicety.
 *
 * ★ Uses plain `fetch`, never `src/services/api`. That client carries token
 * refresh, an admin-PIN prompt and the entitlement store, all of which assume a
 * signed-in app. This page runs unauthenticated in a browser Play just opened.
 *
 * ★ And it takes its URL from `publicApiUrl`, NOT from that client's exported
 * base. #754 used `API_BASE_URL` and shipped broken: on the web export it
 * resolved to `undefined`, so the redeem went to a RELATIVE path on the Vercel
 * origin, 503'd, and showed the error screen. See that module for why it is
 * standalone.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams } from 'expo-router';

import { Colors, Spacing } from '../src/constants';
import { Button, Text } from '../src/components/ui';
import { CHECKOUT_HANDOFF_REDEEM_URL } from '../src/utils/publicApiUrl';

const isWeb = Platform.OS === 'web';

type Phase =
  /** Redeeming the code. The common case, and near-instant. */
  | 'resolving'
  /** We have the Stripe URL and have asked the browser to go there. */
  | 'forwarding'
  /** Unknown, expired, or past its retry window. A real state, not an error. */
  | 'expired'
  /** Network or server failure — distinct from `expired` because it retries. */
  | 'error';

export default function CheckoutHandoff() {
  const params = useLocalSearchParams<{ c?: string }>();
  const code = typeof params.c === 'string' ? params.c : '';

  const [phase, setPhase] = useState<Phase>('resolving');
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  const forward = useCallback((url: string) => {
    if (typeof window !== 'undefined') window.location.replace(url);
  }, []);

  const redeem = useCallback(async () => {
    if (!code) {
      setPhase('expired');
      return;
    }

    setPhase('resolving');
    try {
      const response = await fetch(CHECKOUT_HANDOFF_REDEEM_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });

      if (response.status === 410 || response.status === 404 || response.status === 400) {
        // All three mean the same thing to a parent and have the same fix.
        setPhase('expired');
        return;
      }
      if (!response.ok) {
        setPhase('error');
        return;
      }

      const data = (await response.json()) as { url?: string };
      if (!data.url) {
        setPhase('error');
        return;
      }

      setCheckoutUrl(data.url);
      setPhase('forwarding');
      forward(data.url);
    } catch {
      // Offline, DNS, CORS — all recoverable by trying again, and the backend's
      // grace window is what makes a retry actually work after a redeem that
      // burned the code but lost its response.
      setPhase('error');
    }
  }, [code, forward]);

  useEffect(() => {
    if (!isWeb) return;
    void redeem();
    // Once per mount: a re-run would redeem a second time for no gain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // This route only ever exists to be served as a web page. Reaching it on
  // native means something structural went wrong; send the parent somewhere
  // real rather than stranding them on a page with nothing to do.
  if (!isWeb) return <Redirect href="/" />;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        {(phase === 'resolving' || phase === 'forwarding') && (
          <>
            <ActivityIndicator size="large" color={Colors.primary} />
            <Text variant="h2" style={styles.copy}>
              Taking you to secure checkout
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
              Payments are handled by Stripe on HouseHeld&apos;s behalf.
            </Text>
          </>
        )}

        {phase === 'forwarding' && checkoutUrl && (
          <>
            <View style={styles.buttonWrap}>
              <Button
                title="Continue to secure checkout"
                fullWidth
                onPress={() => forward(checkoutUrl)}
              />
            </View>
            <Text variant="caption" color={Colors.textTertiary} style={styles.copy}>
              If checkout didn&apos;t open automatically, tap the button above.
            </Text>
          </>
        )}

        {phase === 'expired' && (
          <>
            <Text variant="h2" style={styles.copy}>
              This checkout link has expired
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
              Checkout links are single-use and last 30 minutes. Open the HouseHeld app and tap
              Subscribe again to get a fresh one.
            </Text>
          </>
        )}

        {phase === 'error' && (
          <>
            <Text variant="h2" style={styles.copy}>
              We couldn&apos;t start checkout
            </Text>
            <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
              Check your connection and try again.
            </Text>
            <View style={styles.buttonWrap}>
              <Button title="Try again" fullWidth onPress={() => void redeem()} />
            </View>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  buttonWrap: {
    width: '100%',
    maxWidth: 360,
    marginTop: Spacing.sm,
  },
  copy: { textAlign: 'center' },
});
