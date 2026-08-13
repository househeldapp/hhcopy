import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';

import { ADMIN_MASTER_PIN_RECOVERY_HREF, Colors, Spacing } from '../../constants';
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
 * dismisses this gate and routes to `ADMIN_MASTER_PIN_RECOVERY_HREF` —
 * `/(admin)` with the `recover` flag, so that layout's gate opens directly on
 * email entry. The plain `/(admin)` push this used to do landed on the gate's
 * own PIN prompt instead: a second, identical-looking "Enter Master PIN"
 * screen with the same "Forgot Master PIN?" link, which reads as a no-op to
 * someone who has forgotten the PIN. The flag seeds only the recovery step —
 * it unlocks nothing (see the security note in that layout).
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

  // onCancel BEFORE the push: this gate renders inside a Modal (a native iOS
  // modal window), which would otherwise stay presented over `/(admin)` and
  // hide the recovery screen entirely.
  const handleForgot = useCallback(() => {
    onCancel();
    router.push(ADMIN_MASTER_PIN_RECOVERY_HREF as Href);
  }, [onCancel, router]);

  return (
    <Modal
      visible={visible}
      onClose={onCancel}
      title={title}
      // ★ Cancel sits in the footer, outside the scrolling body. This is the
      // surface the defect was actually reproduced on: the gate raises the PIN
      // keypad, and under KeyboardAvoidingView that shrinks the 80%-capped
      // card, so with Cancel as the last child the way out was reachable only
      // by scrolling for it. Worst here of all the PIN surfaces, because a
      // `description` (passed by the Guideline 1.3 call sites) plus an error
      // line plus "Forgot Master PIN?" is the tallest body of the four.
      footer={<Button title="Cancel" variant="ghost" fullWidth onPress={onCancel} />}
    >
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
});
