import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing } from '../../constants';
import { useProfileStore } from '../../stores';
import * as auth from '../../services/auth';
import { Button } from './Button';
import { Modal } from './Modal';
import { PinInput } from './PinInput';
import { Text } from './Text';
import { PinLockoutError, formatLockoutMessage } from '../../utils/pinLockout';

interface MasterPinGateProps {
  visible: boolean;
  onSuccess: () => void;
  onCancel: () => void;
  title?: string;
  description?: string;
}

/**
 * Modal master-PIN gate. Used to authorize household-level actions
 * (e.g. Add Profile) initiated from outside the admin route group, where
 * the established `(admin)/_layout.tsx` PIN gate doesn't apply.
 *
 * Only accepts the master PIN — admin profile PINs are intentionally NOT
 * accepted here. Household management actions warrant the master credential.
 *
 * Recovery flow lives in `(admin)/_layout.tsx`. Tapping "Forgot Master PIN?"
 * dismisses this gate and routes to `/(admin)`, which presents the same
 * gate plus the email/token reset flow.
 *
 * `description` renders a line under the title. Apple Guideline 1.3 asks for a
 * *designated* parental gate, not merely an action that happens to sit behind
 * authentication — call sites fronting a purchase or a link-out pass copy that
 * names the gate as parents-only, so App Review has something to point at.
 */
export const MasterPinGate: React.FC<MasterPinGateProps> = ({
  visible,
  onSuccess,
  onCancel,
  title = 'Enter master PIN',
  description,
}) => {
  const router = useRouter();
  const validateMasterPin = useProfileStore(s => s.validateMasterPin);
  const [error, setError] = useState<string | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  // Reset error/attempt counters whenever the gate is shown so a fresh
  // open after a previous failure starts clean.
  useEffect(() => {
    if (visible) {
      setError(undefined);
      setAttempt(0);
    }
  }, [visible]);

  const handleComplete = useCallback(
    async (pin: string) => {
      let ok = false;
      try {
        const result = await auth.verifyMasterPin(pin);
        ok = result.valid;
      } catch (e) {
        // A server lockout (429) must NOT fall back to local validation —
        // that would bypass the backend brute-force protection (S1b).
        if (e instanceof PinLockoutError) {
          setAttempt(prev => prev + 1);
          setError(formatLockoutMessage(e.retryAfterSeconds));
          return;
        }
        ok = validateMasterPin(pin);
      }
      if (ok) {
        setError(undefined);
        onSuccess();
        return;
      }
      setAttempt(prev => prev + 1);
      setError('Incorrect PIN');
    },
    [validateMasterPin, onSuccess]
  );

  const handleForgot = useCallback(() => {
    onCancel();
    router.push('/(admin)' as Href);
  }, [onCancel, router]);

  return (
    <Modal visible={visible} onClose={onCancel} title={title}>
      <View style={styles.content}>
        {description ? (
          <Text variant="bodySmall" color={Colors.textSecondary} style={styles.description}>
            {description}
          </Text>
        ) : null}
        <PinInput key={`master-${attempt}`} onComplete={handleComplete} error={error} />
        <Pressable
          onPress={handleForgot}
          accessibilityRole="button"
          style={styles.forgotPressable}
          hitSlop={8}
        >
          <Text variant="body" color={Colors.primary}>
            Forgot Master PIN?
          </Text>
        </Pressable>
        <View style={styles.cancelWrap}>
          <Button title="Cancel" variant="ghost" fullWidth onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  content: {
    alignItems: 'center',
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  description: {
    textAlign: 'center',
  },
  forgotPressable: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelWrap: {
    width: '100%',
  },
});
