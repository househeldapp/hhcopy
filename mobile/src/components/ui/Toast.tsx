import React, { useCallback, useEffect, useRef } from 'react';
import { View, Text, Animated, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

type ToastType = 'success' | 'error' | 'info';

interface ToastProps {
  message: string;
  type?: ToastType;
  visible: boolean;
  onHide: () => void;
  /**
   * Auto-dismiss window. Omit for the 3s default — pass
   * `TOAST_DURATION_LONG` for a multi-sentence notice the user has to
   * actually read (see the constant's note).
   */
  durationMs?: number;
}

const TOAST_ICONS: Record<ToastType, React.ComponentProps<typeof Ionicons>['name']> = {
  success: 'checkmark-circle',
  error: 'alert-circle',
  info: 'information-circle',
};

const TOAST_COLORS: Record<ToastType, string> = {
  success: Colors.success,
  error: Colors.error,
  info: Colors.primary,
};

// Default auto-dismiss. Almost every toast is a few words ("Saved!",
// "Master PIN updated") and 3s reads comfortably, so this stays put.
const AUTO_DISMISS_MS = 3000;

// Opt-in window for a long, multi-sentence notice: 3s is not enough time
// to read one (Bryson — the master-PIN recovery notice "shows up too
// fast"). ~26 words at a conservative 180wpm is ~9s of reading, plus a
// beat to notice the toast arriving. The toast stays tap-to-dismiss, so a
// longer window costs the user nothing.
export const TOAST_DURATION_LONG = 10000;

export const Toast: React.FC<ToastProps> = ({
  message,
  type = 'info',
  visible,
  onHide,
  durationMs = AUTO_DISMISS_MS,
}) => {
  const opacity = useRef(new Animated.Value(0)).current;

  // Every call site passes an inline arrow as onHide, so its identity
  // changes on every parent re-render. The auto-hide effect must NOT
  // depend on it — pre-fix, each re-render cleared and rescheduled the 3s
  // timer, so on a busy screen the toast could never hide. Track the
  // latest callback in a ref instead.
  const onHideRef = useRef(onHide);
  onHideRef.current = onHide;

  const dismiss = useCallback(() => {
    Animated.timing(opacity, {
      toValue: 0,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      onHideRef.current();
    });
  }, [opacity]);

  useEffect(() => {
    if (visible) {
      // Fade in
      Animated.timing(opacity, {
        toValue: 1,
        duration: 250,
        useNativeDriver: true,
      }).start();

      // Auto-dismiss. Keyed on message (a replacement message restarts its
      // own window) — never on the onHide identity (see ref above).
      const timer = setTimeout(dismiss, durationMs);
      return () => clearTimeout(timer);
    } else {
      opacity.setValue(0);
      return undefined;
    }
  }, [visible, message, durationMs, dismiss, opacity]);

  if (!visible) return null;

  return (
    // box-none: the wrapper never swallows touches itself — only the card
    // Pressable does, so taps outside the pill still reach the UI
    // underneath. Pre-fix the whole toast was pointerEvents="none": taps
    // aimed at the "X" fell through to the controls below it (e.g. Save,
    // which re-ran validation and re-raised the same toast).
    <Animated.View style={[styles.container, { opacity }]} pointerEvents="box-none">
      <Pressable
        onPress={dismiss}
        style={[styles.card, { backgroundColor: TOAST_COLORS[type] }]}
        accessibilityRole="button"
        accessibilityHint="Dismisses this message"
      >
        <Ionicons name={TOAST_ICONS[type]} size={20} color={Colors.white} style={styles.icon} />
        {/* No numberOfLines: the card grows to the message's natural
            height. A 2-line clamp silently truncated anything longer than
            a short sentence — the master-PIN recovery notice lost its
            second half entirely. The pill is bottom-anchored, so extra
            lines expand upward and short toasts look identical. */}
        <Text style={styles.message}>{message}</Text>
        <View style={styles.closeWrapper}>
          <Ionicons name="close" size={18} color={Colors.white} />
        </View>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 100,
    left: Spacing.md,
    right: Spacing.md,
    alignSelf: 'center',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    minHeight: 44,
  },
  icon: {
    marginRight: Spacing.xs,
  },
  message: {
    ...Typography.body,
    color: Colors.white,
    flex: 1,
  },
  closeWrapper: {
    marginLeft: Spacing.xs,
  },
});
