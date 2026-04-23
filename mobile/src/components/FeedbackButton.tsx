import React, { useState } from 'react';
import {
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../constants';
import { Modal, Button } from './ui';
import { feedback } from '../services';
import { useAuthStore } from '../stores';

type State = 'idle' | 'submitting' | 'success' | 'error';

const TAB_ROOTS = new Set(['/', '/chores', '/rewards', '/profile']);

export function FeedbackButton() {
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [state, setState] = useState<State>('idle');
  const [error, setError] = useState<string | null>(null);
  const pathname = usePathname();

  if (!isAuthenticated) return null;
  // Hide on every tab root; keep visible on nested sub-routes so users can
  // still report bugs contextual to a specific flow.
  if (TAB_ROOTS.has(pathname)) return null;

  const handleSubmit = async () => {
    const trimmed = body.trim();
    if (!trimmed) return;
    setState('submitting');
    setError(null);

    const pageUrl =
      Platform.OS === 'web' && typeof window !== 'undefined'
        ? window.location.href
        : `househeld://${pathname}`;

    try {
      await feedback.submitFeedback({ body: trimmed, pageUrl });
      setState('success');
      setBody('');
      setTimeout(() => {
        setOpen(false);
        setState('idle');
      }, 1400);
    } catch (err: unknown) {
      const message =
        err && typeof err === 'object' && 'response' in err
          ? // @ts-expect-error axios error shape
            err.response?.data?.detail || 'Could not send feedback. Please try again.'
          : 'Could not send feedback. Please try again.';
      setError(message);
      setState('error');
    }
  };

  const handleClose = () => {
    if (state === 'submitting') return;
    setOpen(false);
    setState('idle');
    setError(null);
  };

  return (
    <>
      <Pressable
        style={styles.fab}
        onPress={() => setOpen(true)}
        accessibilityLabel="Send feedback"
        hitSlop={8}
      >
        <Ionicons name="chatbubble-ellipses" size={20} color="#fff" />
      </Pressable>

      <Modal visible={open} onClose={handleClose} title="Send feedback">
        {state === 'success' ? (
          <View style={styles.successBox}>
            <Ionicons name="checkmark-circle" size={48} color={Colors.success} />
            <Text style={styles.successText}>Thanks! Feedback sent.</Text>
          </View>
        ) : (
          <View style={styles.body}>
            <Text style={styles.label}>What&apos;s up?</Text>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="Describe the issue or idea…"
              placeholderTextColor={Colors.textTertiary}
              multiline
              numberOfLines={5}
              style={styles.textarea}
              editable={state !== 'submitting'}
              autoFocus
            />
            <Text style={styles.meta}>
              Sending from: <Text style={styles.metaBold}>{pathname || '/'}</Text>
            </Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <Button
                title={state === 'submitting' ? 'Sending…' : 'Send feedback'}
                onPress={handleSubmit}
                disabled={!body.trim() || state === 'submitting'}
                fullWidth
              />
              {state === 'submitting' ? (
                <ActivityIndicator style={{ marginTop: Spacing.sm }} color={Colors.primary} />
              ) : null}
            </View>
          </View>
        )}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fab: {
    position: 'absolute',
    right: Spacing.md,
    bottom: Spacing.md + 60, // above tab bar on native
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.md,
    zIndex: 1000,
  },
  body: { gap: Spacing.sm },
  label: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
  },
  textarea: {
    ...Typography.body,
    minHeight: 120,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    padding: Spacing.sm,
    textAlignVertical: 'top',
    color: Colors.textPrimary,
    backgroundColor: Colors.surface,
  },
  meta: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  metaBold: {
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.medium,
  },
  error: {
    ...Typography.bodySmall,
    color: Colors.error,
  },
  actions: {
    marginTop: Spacing.sm,
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    gap: Spacing.sm,
  },
  successText: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
});
