import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Button } from '../../src/components/ui';
import { compliance } from '../../src/services';

// Native-only Stripe SDK import. On web this hook is stubbed — the screen
// below renders a "not available on web" message when Platform.OS === 'web'.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const useStripe: () => {
  initPaymentSheet: (opts: {
    merchantDisplayName: string;
    paymentIntentClientSecret: string;
    allowsDelayedPaymentMethods: boolean;
    returnURL: string;
  }) => Promise<{ error?: { message: string } }>;
  presentPaymentSheet: () => Promise<{ error?: { message: string; code?: string } }>;
} =
  Platform.OS === 'web'
    ? () => ({
        initPaymentSheet: async () => ({ error: { message: 'Stripe is not available on web.' } }),
        presentPaymentSheet: async () => ({ error: { message: 'Stripe is not available on web.' } }),
      })
    : require('@stripe/stripe-react-native').useStripe;

// VPC = Verifiable Parental Consent.
// We create a Stripe PaymentIntent for $0.50, open PaymentSheet, and on success
// the backend refunds + stamps the profile's coppa_consent_given.

export default function VPCVerification() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    profile_id?: string;
    name?: string;
    third_party?: string;
  }>();
  const profileId = params.profile_id ?? '';
  const thirdPartyConsent = params.third_party === '1';

  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  const [state, setState] = useState<
    'idle' | 'initiating' | 'ready' | 'presenting' | 'confirming' | 'verified' | 'error'
  >('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [amountCents, setAmountCents] = useState<number>(50);
  const [pendingIntentId, setPendingIntentId] = useState<string | null>(null);

  useEffect(() => {
    void prepare();
  }, [profileId]);

  async function prepare() {
    if (!profileId) {
      setErrorMsg('Missing profile id.');
      setState('error');
      return;
    }
    setState('initiating');
    setErrorMsg(null);
    try {
      const init = await compliance.initiateVPC(profileId);
      setAmountCents(init.amount_cents);
      setPendingIntentId(init.payment_intent_id);
      const { error } = await initPaymentSheet({
        merchantDisplayName: 'HouseHeld',
        paymentIntentClientSecret: init.client_secret,
        allowsDelayedPaymentMethods: false,
        returnURL: 'househeld://stripe-redirect',
      });
      if (error) {
        setErrorMsg(error.message);
        setState('error');
        return;
      }
      setState('ready');
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'response' in err
          ? // @ts-expect-error axios error shape
            err.response?.data?.detail || String(err)
          : String(err);
      setErrorMsg(message);
      setState('error');
    }
  }

  async function handleVerify() {
    if (state !== 'ready' || !pendingIntentId) return;
    setState('presenting');
    const { error } = await presentPaymentSheet();
    if (error) {
      if (error.code === 'Canceled') {
        setState('ready');
        return;
      }
      setErrorMsg(error.message);
      setState('error');
      return;
    }
    // Payment succeeded; confirm with backend (refund + stamp)
    setState('confirming');
    try {
      await compliance.confirmVPC(profileId, pendingIntentId, thirdPartyConsent);
      setState('verified');
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'response' in err
          ? // @ts-expect-error axios error shape
            err.response?.data?.detail || String(err)
          : String(err);
      setErrorMsg(message);
      setState('error');
    }
  }

  function handleContinue() {
    router.replace('/profile-select' as Href);
  }

  const amountDollars = (amountCents / 100).toFixed(2);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <View style={styles.header}>
          <Ionicons
            name={state === 'verified' ? 'checkmark-circle' : 'card'}
            size={64}
            color={state === 'verified' ? Colors.success : Colors.primary}
          />
          <Text style={styles.heading}>
            {state === 'verified' ? 'Verification Complete' : 'Verify You Are a Parent'}
          </Text>
          <Text style={styles.subheading}>
            {state === 'verified'
              ? `Thanks — ${params.name || 'your child'}'s profile is now active.`
              : `We'll authorize $${amountDollars} on your card to confirm you are an adult parent or guardian. The charge is refunded immediately. This satisfies the FTC's Verifiable Parental Consent requirement.`}
          </Text>
        </View>

        <View style={styles.infoBox}>
          <InfoRow icon="shield-checkmark-outline" text="FTC-approved verification method" />
          <InfoRow icon="refresh-outline" text={`$${amountDollars} refunded instantly`} />
          <InfoRow icon="lock-closed-outline" text="Payment processed by Stripe; we never see your card" />
        </View>

        {errorMsg ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {state === 'initiating' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.primary} />
            <Text style={styles.loadingText}>Preparing verification…</Text>
          </View>
        ) : null}

        {state === 'confirming' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.primary} />
            <Text style={styles.loadingText}>Recording consent + refunding charge…</Text>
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
            <Button
              title="Try again"
              onPress={prepare}
              variant="primary"
              fullWidth
            />
          ) : null}
          {state === 'verified' ? (
            <Button
              title="Continue"
              onPress={handleContinue}
              variant="primary"
              fullWidth
            />
          ) : null}
          {state === 'error' ? (
            <Button
              title="Cancel"
              onPress={() =>
                Alert.alert(
                  'Cancel verification?',
                  'Without verification, this profile cannot be used. You can try again later from the profile screen.',
                  [
                    { text: 'Keep trying', style: 'cancel' },
                    {
                      text: 'Cancel',
                      style: 'destructive',
                      onPress: () => router.replace('/profile-select' as Href),
                    },
                  ]
                )
              }
              variant="secondary"
              fullWidth
            />
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

function InfoRow({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={18} color={Colors.primary} />
      <Text style={styles.infoText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { flex: 1, padding: Spacing.md, justifyContent: 'center' },
  header: { alignItems: 'center', marginBottom: Spacing.lg },
  heading: {
    ...Typography.h1,
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    textAlign: 'center',
  },
  subheading: {
    ...Typography.body,
    color: Colors.textSecondary,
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
  infoText: { ...Typography.bodySmall, color: Colors.textPrimary, flex: 1 },
  errorBox: {
    backgroundColor: Colors.errorLight,
    padding: Spacing.sm,
    borderRadius: BorderRadius.sm,
    marginBottom: Spacing.md,
  },
  errorText: { ...Typography.bodySmall, color: Colors.error },
  loadingRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  loadingText: { ...Typography.body, color: Colors.textSecondary },
  actions: { marginTop: Spacing.sm },
});
