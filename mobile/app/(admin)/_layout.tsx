import { useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { useProfileStore } from '../../src/stores';
import { PinInput, TextInput, Button } from '../../src/components/ui';
import * as auth from '../../src/services/auth';

export default function AdminLayout() {
  const router = useRouter();
  const { activeProfile, validateMasterPin, validateProfilePin, changeMasterPin } =
    useProfileStore();

  // Admin profiles skip the PIN gate entirely
  const isAdminProfile = activeProfile?.role === 'admin';
  const [isUnlocked, setIsUnlocked] = useState(isAdminProfile ?? false);
  const [error, setError] = useState<string | undefined>(undefined);
  const errorCounter = useRef(0);

  // Recovery flow
  const [recoveryStep, setRecoveryStep] = useState<'idle' | 'email' | 'token' | 'new'>('idle');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  const requestRecovery = async () => {
    if (!recoveryEmail.trim()) return;
    setRecoveryBusy(true);
    try {
      await auth.requestMasterPinRecovery(recoveryEmail.trim());
      setRecoveryStep('token');
    } catch (err) {
      Alert.alert('Could not send', 'Try again in a moment.');
      console.warn(err);
    } finally {
      setRecoveryBusy(false);
    }
  };

  const confirmRecovery = async (newPin: string) => {
    setRecoveryBusy(true);
    try {
      await auth.confirmMasterPinRecovery(recoveryEmail.trim(), recoveryToken.trim(), newPin);
      await changeMasterPin(newPin); // sync local fallback
      setRecoveryStep('idle');
      setRecoveryEmail('');
      setRecoveryToken('');
      Alert.alert('PIN updated', 'Your new master PIN is active.');
      setIsUnlocked(true);
    } catch (err) {
      Alert.alert('Invalid or expired code', 'Request a new code and try again.');
      console.warn(err);
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handlePinComplete = async (pin: string) => {
    // Master PIN check — backend is the source of truth (client never stores it).
    let ok = false;
    try {
      ok = await auth.verifyMasterPin(pin);
    } catch {
      ok = validateMasterPin(pin); // offline fallback
    }
    if (ok) {
      setError(undefined);
      setIsUnlocked(true);
      return;
    }
    // Accept active admin's personal PIN too
    if (activeProfile?.role === 'admin' && activeProfile.hasPinSet) {
      let profileOk = false;
      try {
        profileOk = await auth.verifyProfilePin(activeProfile.id, pin);
      } catch {
        profileOk = validateProfilePin(activeProfile.id, pin);
      }
      if (profileOk) {
        setError(undefined);
        setIsUnlocked(true);
        return;
      }
    }
    errorCounter.current += 1;
    setError('Incorrect PIN');
  };

  if (!isUnlocked) {
    const inRecovery = recoveryStep !== 'idle';
    return (
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.centered}>
          <View style={styles.card}>
            <Ionicons name="lock-closed" size={48} color={Colors.primary} />

            {recoveryStep === 'idle' ? (
              <>
                <Text style={styles.heading}>Enter Master PIN</Text>
                <View style={styles.pinArea}>
                  <PinInput
                    key={errorCounter.current}
                    onComplete={handlePinComplete}
                    error={error}
                  />
                </View>
                <Pressable onPress={() => setRecoveryStep('email')}>
                  <Text style={styles.forgotText}>Forgot Master PIN?</Text>
                </Pressable>
              </>
            ) : recoveryStep === 'email' ? (
              <>
                <Text style={styles.heading}>Reset Master PIN</Text>
                <Text style={styles.recoveryHint}>
                  Enter the household owner&apos;s email. We&apos;ll send a 6-digit reset code.
                </Text>
                <TextInput
                  value={recoveryEmail}
                  onChangeText={setRecoveryEmail}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
                <Button
                  title={recoveryBusy ? 'Sending…' : 'Send reset code'}
                  onPress={requestRecovery}
                  disabled={!recoveryEmail.trim() || recoveryBusy}
                />
              </>
            ) : recoveryStep === 'token' ? (
              <>
                <Text style={styles.heading}>Enter reset code</Text>
                <Text style={styles.recoveryHint}>
                  Check the email for a 6-digit code. It expires in 15 minutes.
                </Text>
                <TextInput
                  value={recoveryToken}
                  onChangeText={setRecoveryToken}
                  placeholder="123456"
                  keyboardType="number-pad"
                  maxLength={6}
                />
                <Button
                  title="Continue"
                  onPress={() => setRecoveryStep('new')}
                  disabled={recoveryToken.trim().length !== 6}
                />
              </>
            ) : (
              <>
                <Text style={styles.heading}>Set new master PIN</Text>
                <View style={styles.pinArea}>
                  <PinInput onComplete={confirmRecovery} />
                </View>
              </>
            )}

            <Pressable
              onPress={() => {
                if (inRecovery) {
                  setRecoveryStep('idle');
                  setRecoveryEmail('');
                  setRecoveryToken('');
                } else {
                  router.back();
                }
              }}
            >
              <Text style={styles.cancelText}>{inRecovery ? 'Back' : 'Cancel'}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="placeholder" />
      <Stack.Screen name="chores/index" />
      <Stack.Screen name="chores/create" />
      <Stack.Screen name="chores/edit/[id]" />
      <Stack.Screen name="chores/assign" />
      <Stack.Screen name="chores/detail/[id]" />
      <Stack.Screen name="profiles/index" />
      <Stack.Screen name="profiles/edit" />
      <Stack.Screen name="approvals/index" />
      <Stack.Screen name="notifications/compose" />
      <Stack.Screen name="subscription/index" />
      <Stack.Screen name="subscription/subscribe" />
      <Stack.Screen name="subscription/history" />
      <Stack.Screen name="allowance/index" />
      <Stack.Screen name="allowance/distribute" />
      <Stack.Screen name="allowance/adjust" />
      <Stack.Screen name="allowance/settings" />
      <Stack.Screen name="allowance/history/[profileId]" />
      <Stack.Screen name="rewards/index" />
      <Stack.Screen name="rewards/create" />
      <Stack.Screen name="rewards/edit/[id]" />
      <Stack.Screen name="requests/index" />
      <Stack.Screen name="requests/[choreId]" />
      <Stack.Screen name="requests/[choreId]/new" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    width: 320,
    alignItems: 'center',
  },
  heading: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
  },
  pinArea: {
    marginTop: Spacing.md,
  },
  forgotText: {
    ...Typography.body,
    color: Colors.primary,
    marginTop: Spacing.md,
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
  },
  recoveryHint: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginVertical: Spacing.sm,
  },
});
