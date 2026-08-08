import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ActivityIndicator, Platform, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { Button, ConfirmDialog, Text } from '../../src/components/ui';
import { compliance } from '../../src/services';
import { useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';
import { extractApiErrorMessage } from '../../src/utils/apiErrorAlert';
import { stripeSheetErrorMessage } from '../../src/utils/stripeErrorMessage';
// Metro resolves stripeHook.native.ts or stripeHook.web.ts per platform,
// so stripe-react-native is never touched on web.
import { useStripeVpc } from '../../src/services/stripeHook';
import { hasParentalGateProof } from '../../src/utils/parentalGate';

const IS_WEB = Platform.OS === 'web';

// VPC = Verifiable Parental Consent.
// We create a Stripe PaymentIntent for $0.50, open PaymentSheet, and on success
// the backend refunds + stamps the profile's coppa_consent_given.

export default function VPCVerification() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    profile_id?: string;
    name?: string;
    third_party?: string;
    remaining_ids?: string;
    remaining_names?: string;
    total?: string;
  }>();
  const profileId = params.profile_id ?? '';
  const thirdPartyConsent = params.third_party === '1';
  const remainingIds = (params.remaining_ids ?? '').split(',').filter(Boolean);
  const remainingNames = (params.remaining_names ?? '').split(',').filter(Boolean);
  const hasRemaining = remainingIds.length > 0;
  const total = Math.max(1, Number(params.total ?? '1') || 1);
  const step = total - remainingIds.length;
  const isChain = total > 1;

  const { initPaymentSheet, presentPaymentSheet } = useStripeVpc();

  const [state, setState] = useState<
    'idle' | 'initiating' | 'ready' | 'presenting' | 'confirming' | 'verified' | 'error' | 'blocked'
  >('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [amountCents, setAmountCents] = useState<number>(50);
  const [pendingIntentId, setPendingIntentId] = useState<string | null>(null);
  const [cancelConfirmVisible, setCancelConfirmVisible] = useState(false);

  useEffect(() => {
    void prepare();
  }, [profileId]);

  async function prepare() {
    if (!profileId) {
      setErrorMsg('Missing profile id.');
      setState('error');
      return;
    }
    // ★ Apple 1.3 belt-and-braces: this screen is the last thing before a live
    // card / Apple Pay sheet, so it does not trust its caller. profile-select's
    // MasterPinGate mints a session proof; without one, refuse to initiate.
    // A future caller that pushes here directly cannot reopen GAP-1 — it gets
    // this wall instead of a PaymentSheet.
    if (!hasParentalGateProof()) {
      setErrorMsg(
        'For your child’s safety, parental consent verification must be started from the profile screen by a parent.'
      );
      setState('blocked');
      return;
    }
    setState('initiating');
    setErrorMsg(null);

    if (IS_WEB) {
      setState('ready');
      return;
    }

    try {
      const init = await compliance.initiateVPC(profileId);
      setAmountCents(init.amount_cents);
      setPendingIntentId(init.payment_intent_id);
      if (init.client_secret === 'dev_bypass') {
        setState('ready');
        return;
      }
      const { error } = await initPaymentSheet({
        merchantDisplayName: 'HouseHeld',
        paymentIntentClientSecret: init.client_secret,
        allowsDelayedPaymentMethods: false,
        returnURL: 'househeld://stripe-redirect',
      });
      if (error) {
        setErrorMsg(
          stripeSheetErrorMessage(error, 'Could not prepare verification. Please try again.')
        );
        setState('error');
        return;
      }
      setState('ready');
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Could not prepare verification. Please try again.'));
      setState('error');
    }
  }

  async function handleVerify() {
    if (state !== 'ready') return;

    if (IS_WEB) {
      setState('presenting');
      try {
        const origin =
          typeof window !== 'undefined'
            ? window.location.origin
            : 'https://househeld-web.vercel.app';
        let successUrl: string;
        if (hasRemaining) {
          const [nextId, ...restIds] = remainingIds;
          const [nextName, ...restNames] = remainingNames;
          const nextQuery = new URLSearchParams({
            profile_id: nextId,
            name: nextName ?? '',
            third_party: thirdPartyConsent ? '1' : '0',
            remaining_ids: restIds.join(','),
            remaining_names: restNames.join(','),
            total: String(total),
          }).toString();
          successUrl = `${origin}/(auth)/vpc-verification?${nextQuery}`;
        } else {
          // Last child in the COPPA chain. Land on a gate-aware route
          // instead of /profile-select directly — vpc-complete runs
          // nextRouteAfterAuth so households still mid-onboarding go to
          // the chore step rather than skipping past it.
          successUrl = `${origin}/(auth)/vpc-complete?profile=${profileId}`;
        }
        const cancelUrl = `${origin}/profile-select?vpc=cancel`;
        const resp = await compliance.initiateVPCCheckout(profileId, successUrl, cancelUrl);
        if (typeof window !== 'undefined' && resp.url) {
          window.location.href = resp.url;
          return;
        }
        setErrorMsg('Could not open checkout URL.');
        setState('error');
      } catch (err) {
        setErrorMsg(extractApiErrorMessage(err, 'Could not start verification. Please try again.'));
        setState('error');
      }
      return;
    }

    if (!pendingIntentId) return;
    const isDevBypass = pendingIntentId.startsWith('pi_dev_');
    if (!isDevBypass) {
      setState('presenting');
      const { error } = await presentPaymentSheet();
      if (error) {
        if (error.code === 'Canceled') {
          setState('ready');
          return;
        }
        setErrorMsg(
          stripeSheetErrorMessage(error, 'Your payment could not be completed. Please try again.')
        );
        setState('error');
        return;
      }
    }
    setState('confirming');
    try {
      await compliance.confirmVPC(profileId, pendingIntentId, thirdPartyConsent);
      setState('verified');
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err, 'Could not record consent. Please try again.'));
      setState('error');
    }
  }

  async function handleContinue() {
    try {
      const me = await auth.me();
      useProfileStore.getState().loadFromApiUser(me);
    } catch {
      /* fall through — next screen will still render */
    }
    if (hasRemaining) {
      const [nextId, ...restIds] = remainingIds;
      const [nextName, ...restNames] = remainingNames;
      const query = new URLSearchParams({
        profile_id: nextId,
        name: nextName ?? '',
        third_party: thirdPartyConsent ? '1' : '0',
        remaining_ids: restIds.join(','),
        remaining_names: restNames.join(','),
        total: String(total),
      }).toString();
      router.replace(`/(auth)/vpc-verification?${query}` as Href);
      return;
    }
    // Last child verified. Onboarding gate decides where next.
    const { household, profiles } = useProfileStore.getState();
    const gate = nextRouteAfterAuth(household, profiles);
    if (gate.shouldStampCompletion) {
      try {
        await auth.completeOnboarding();
      } catch {
        // Stamp failure is best-effort — re-route still works.
      }
    }
    router.replace(gate.href);
  }

  const amountDollars = (amountCents / 100).toFixed(2);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/profile-select' as Href)
          }
          style={styles.backButton}
          hitSlop={12}
          accessibilityRole="button"
        >
          <Ionicons name="chevron-back" size={26} color={Colors.textPrimary} />
          <Text variant="body" weight="medium">
            Back
          </Text>
        </Pressable>
      </View>
      <View style={styles.content}>
        <View style={styles.header}>
          {isChain && state !== 'verified' ? (
            <Text variant="caption" color={Colors.textSecondary} style={styles.stepIndicator}>
              Step {step} of {total} — Verifying {params.name || 'your child'}
            </Text>
          ) : null}
          <Ionicons
            name={
              state === 'verified'
                ? 'checkmark-circle'
                : state === 'blocked'
                  ? 'lock-closed'
                  : 'card'
            }
            size={64}
            color={state === 'verified' ? Colors.success : Colors.primary}
          />
          <Text variant="h1" style={styles.headingSpacing}>
            {state === 'verified'
              ? 'Verification Complete'
              : state === 'blocked'
                ? 'Parents Only'
                : 'Verify You Are a Parent'}
          </Text>
          {/* Blocked deliberately shows NO charge copy — the point is that a
              child who reached this route sees a wall, not a price. */}
          {state === 'blocked' ? null : (
            <Text variant="body" color={Colors.textSecondary} style={styles.subheadingSpacing}>
              {state === 'verified'
                ? hasRemaining
                  ? `Thanks — ${params.name || 'your child'}'s profile is now active. ${remainingIds.length} more child${remainingIds.length === 1 ? '' : 'ren'} to verify next.`
                  : `Thanks — ${params.name || 'your child'}'s profile is now active.`
                : `We'll authorize $${amountDollars} on your card to confirm you are an adult parent or guardian. The charge is refunded immediately. This satisfies the FTC's Verifiable Parental Consent requirement.`}
            </Text>
          )}
        </View>

        {state === 'blocked' ? null : (
          <View style={styles.infoBox}>
            <InfoRow icon="shield-checkmark-outline" text="FTC-approved verification method" />
            <InfoRow icon="refresh-outline" text={`$${amountDollars} refunded instantly`} />
            <InfoRow
              icon="lock-closed-outline"
              text="Payment processed by Stripe; we never see your card"
            />
          </View>
        )}

        {errorMsg ? (
          <View style={styles.errorBox}>
            <Text variant="bodySmall" color={Colors.error}>
              {errorMsg}
            </Text>
          </View>
        ) : null}

        {state === 'initiating' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.primary} />
            <Text variant="body" color={Colors.textSecondary}>
              Preparing verification…
            </Text>
          </View>
        ) : null}

        {state === 'confirming' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.primary} />
            <Text variant="body" color={Colors.textSecondary}>
              Recording consent + refunding charge…
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {state === 'ready' || state === 'presenting' ? (
            <Button
              title="Verify with $0.50 refunded charge"
              onPress={handleVerify}
              disabled={state === 'presenting'}
              variant="primary"
              fullWidth
            />
          ) : null}
          {state === 'error' ? (
            <Button title="Try again" onPress={prepare} variant="primary" fullWidth />
          ) : null}
          {/* Blocked has no "Try again" — retrying without a gate proof would
              fail identically. The only way forward is back to the gated
              entry point on profile-select. */}
          {state === 'blocked' ? (
            <Button
              title="Back to profiles"
              onPress={() => router.replace('/profile-select' as Href)}
              variant="primary"
              fullWidth
            />
          ) : null}
          {state === 'verified' ? (
            <Button
              title={hasRemaining ? `Verify ${remainingNames[0] || 'next child'}` : 'Continue'}
              onPress={handleContinue}
              variant="primary"
              fullWidth
            />
          ) : null}
          {state === 'error' ? (
            <Button
              title="Cancel"
              onPress={() => setCancelConfirmVisible(true)}
              variant="secondary"
              fullWidth
            />
          ) : null}
        </View>
      </View>
      <ConfirmDialog
        visible={cancelConfirmVisible}
        title="Cancel verification?"
        message="Without verification, this profile cannot be used. You can try again later from the profile screen."
        confirmLabel="Cancel"
        cancelLabel="Keep trying"
        destructive
        onConfirm={() => {
          setCancelConfirmVisible(false);
          router.replace('/profile-select' as Href);
        }}
        onCancel={() => setCancelConfirmVisible(false)}
      />
    </SafeAreaView>
  );
}

function InfoRow({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={18} color={Colors.primary} />
      <Text variant="bodySmall" style={styles.infoText}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
  content: { flex: 1, padding: Spacing.md, justifyContent: 'center' },
  header: { alignItems: 'center', marginBottom: Spacing.lg },
  stepIndicator: {
    marginBottom: Spacing.xs,
    textAlign: 'center',
  },
  headingSpacing: {
    marginTop: Spacing.md,
    textAlign: 'center',
  },
  subheadingSpacing: {
    marginTop: Spacing.sm,
    textAlign: 'center',
    paddingHorizontal: Spacing.sm,
  },
  infoBox: {
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: Spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginVertical: 4,
  },
  infoText: { flex: 1 },
  errorBox: {
    backgroundColor: Colors.errorLight,
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
    marginBottom: Spacing.md,
  },
  loadingRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  actions: { marginTop: Spacing.sm },
});
