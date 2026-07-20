/**
 * /payment-return — BOTH halves of the external-checkout return handoff
 * (Path A, docs/sweeps/PATH_A_RETURN_HANDOFF_RECON.md), branched on
 * Platform.OS like the rest of the payment code:
 *
 * WEB (this repo's Expo web export on househeld-web.vercel.app — Stripe's
 * success_url/cancel_url target): acts as the BOUNCE PAGE. Immediately
 * attempts `househeld://payment-return?…` and renders a large tappable
 * "Open HouseHeld" button — real-browser auto-redirects to custom schemes
 * can be silently blocked; the user-gesture button is the guarantee.
 *
 * NATIVE (opened via the househeld:// scheme): acts as the RETURN HANDLER.
 * Deliberately a ROOT-LEVEL, PARENS-FREE route: `househeld://payment-return`
 * extracts to router path `payment-return` (diagnose-confirmed against
 * expo-router's extractExpoPathFromURL), whereas group paths like
 * `(setup)/complete` are unreachable from a scheme URL. Cold-start safe
 * (recon criterion 8d): flow/status come from the URL, never warm state.
 * The coordinator store polls entitlement for success returns; this screen
 * then navigates ONCE with outcome params and resets the store. The
 * originating screens consume those params — they never navigate for
 * deep-link returns, so deep link + foreground firing together can't
 * double-route.
 */
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter, Href } from 'expo-router';

import { Colors, Spacing } from '../src/constants';
import { Button, Text } from '../src/components/ui';
import { useExternalCheckoutStore, type CheckoutFlow } from '../src/stores/externalCheckoutStore';

const isWeb = Platform.OS === 'web';

export default function PaymentReturn() {
  const router = useRouter();
  const params = useLocalSearchParams<{ flow?: string; status?: string }>();
  const flow: CheckoutFlow = params.flow === 'resubscribe' ? 'resubscribe' : 'setup';
  const status: 'success' | 'cancel' = params.status === 'cancel' ? 'cancel' : 'success';

  const phase = useExternalCheckoutStore(s => s.phase);
  const source = useExternalCheckoutStore(s => s.source);
  const outcome = useExternalCheckoutStore(s => s.outcome);
  const navigatedRef = useRef(false);

  const appSchemeUrl = `househeld://payment-return?flow=${flow}&status=${status}`;

  // WEB: bounce — attempt the scheme redirect once, immediately.
  useEffect(() => {
    if (!isWeb) return;
    if (typeof window !== 'undefined') window.location.href = appSchemeUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NATIVE: hand the return to the coordinator (idempotent — the store
  // dedupes duplicate deep links and supersedes a racing foreground check).
  useEffect(() => {
    if (isWeb) return;
    void useExternalCheckoutStore.getState().handleDeepLinkReturn(flow, status);
    // Run once per mount — a duplicate redirect updates params on this same
    // route instance and the store dedupes it anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NATIVE: navigate exactly once when the coordinator settles.
  useEffect(() => {
    if (isWeb) return;
    if (phase !== 'done' || source !== 'deeplink' || navigatedRef.current) return;
    navigatedRef.current = true;
    useExternalCheckoutStore.getState().reset();

    if (flow === 'setup') {
      if (outcome === 'success' || outcome === 'success_pending') {
        // complete.tsx is self-sufficient: it commits the file-persisted
        // setup draft and has its own pending/retry UI, so it absorbs both
        // the entitled and webhook-lag cases (built household preserved).
        router.replace('/(setup)/complete' as Href);
      } else {
        router.replace('/(setup)/payment?externalReturn=cancel' as Href);
      }
      return;
    }
    // resubscribe
    if (outcome === 'success' || outcome === 'success_pending') {
      const result = outcome === 'success' ? 'success' : 'pending';
      router.replace(`/(admin)/subscription/subscribe?externalReturn=${result}` as Href);
    } else {
      router.replace('/(admin)/subscription/subscribe?externalReturn=cancel' as Href);
    }
  }, [phase, source, outcome, flow, router]);

  if (isWeb) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.content}>
          <Text variant="h2" style={styles.copy}>
            {status === 'cancel' ? 'Checkout cancelled' : 'Payment complete!'}
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
            {status === 'cancel'
              ? 'Return to the HouseHeld app to try again or pick a different plan.'
              : 'Return to the HouseHeld app to finish setting up.'}
          </Text>
          <View style={styles.buttonWrap}>
            <Button
              title="Open HouseHeld"
              fullWidth
              onPress={() => {
                if (typeof window !== 'undefined') window.location.href = appSchemeUrl;
              }}
            />
          </View>
          <Text variant="caption" color={Colors.textTertiary} style={styles.copy}>
            If the app didn&apos;t open automatically, tap the button above.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <ActivityIndicator size="large" color={Colors.primary} />
        <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
          {status === 'cancel' ? 'Taking you back…' : 'Confirming your payment…'}
        </Text>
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
