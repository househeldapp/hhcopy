import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing } from '../constants';
import { Button, Modal, PinInput, Text } from './ui';
import * as auth from '../services/auth';
import { useAdminPinPromptStore } from '../stores/adminPinPromptStore';
import { PinLockoutError, formatLockoutMessage } from '../utils/pinLockout';

// Renders once at the app root. Subscribes to adminPinPromptStore.visible
// and pops a modal when the axios interceptor needs a fresh admin token.
//
// On success: calls verify-master-pin → store the returned token via the
// auth service (which calls setAdminToken internally) → resolve the
// mutex promise so all in-flight admin requests can retry.
//
// On cancel: resolve mutex with null → in-flight requests propagate the
// original 403 to their callers (which apiErrorAlert with a clear message).

export function AdminPinPrompt() {
  const visible = useAdminPinPromptStore(s => s.visible);
  const resolveWithToken = useAdminPinPromptStore(s => s.resolveWithToken);
  const resolveCancelled = useAdminPinPromptStore(s => s.resolveCancelled);
  const [error, setError] = useState<string | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  // Bumped on every failed attempt to remount PinInput so the dots reset.
  const [attemptKey, setAttemptKey] = useState(0);

  const handlePinComplete = async (pin: string) => {
    if (submitting) return;
    setSubmitting(true);
    setError(undefined);
    try {
      const result = await auth.verifyMasterPin(pin);
      if (result.valid && result.admin_token) {
        resolveWithToken(result.admin_token);
        setSubmitting(false);
        return;
      }
      setError('Wrong PIN');
      setSubmitting(false);
      setAttemptKey(k => k + 1);
    } catch (e) {
      setError(
        e instanceof PinLockoutError
          ? formatLockoutMessage(e.retryAfterSeconds)
          : 'Could not verify PIN. Try again.'
      );
      setSubmitting(false);
      setAttemptKey(k => k + 1);
    }
  };

  const handleCancel = () => {
    if (submitting) return;
    setError(undefined);
    setAttemptKey(k => k + 1);
    resolveCancelled();
  };

  return (
    <Modal
      visible={visible}
      onClose={handleCancel}
      title="Enter Master PIN"
      // ★ Cancel sits in the footer, outside the scrolling body — same defect
      // class as MasterPinGate. This one pops from the axios interceptor over
      // whatever the user was doing, so an unreachable Cancel strands them
      // mid-action with in-flight admin requests still blocked on the mutex.
      footer={<Button title="Cancel" variant="ghost" fullWidth onPress={handleCancel} />}
    >
      <View style={styles.body}>
        <Text variant="bodySmall" color={Colors.textSecondary} style={styles.message}>
          Re-enter the master PIN to continue with this admin action.
        </Text>
        <PinInput key={attemptKey} onComplete={handlePinComplete} error={error} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: {
    paddingTop: Spacing.xs,
    gap: Spacing.md,
  },
  message: {
    textAlign: 'center',
  },
});
