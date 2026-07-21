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

const AUTO_DISMISS_MS = 3000;

export const Toast: React.FC<ToastProps> = ({ message, type = 'info', visible, onHide }) => {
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
      // own 3s window) — never on the onHide identity (see ref above).
      const timer = setTimeout(dismiss, AUTO_DISMISS_MS);
      return () => clearTimeout(timer);
    } else {
      opacity.setValue(0);
      return undefined;
    }
  }, [visible, message, dismiss, opacity]);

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
        <Text style={styles.message} numberOfLines={2}>
          {message}
        </Text>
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
