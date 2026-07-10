import React, { useId, useState } from 'react';
import { View, Pressable, TextInput, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows } from '../constants';
import { Button, KeyboardDoneAccessory, Modal, Text } from './ui';
import { feedback } from '../services';
import { useAuthStore } from '../stores';

type State = 'idle' | 'submitting' | 'success' | 'error';

// Routes that show the floating pill tab bar — FAB needs the larger
// bottom offset to clear it. Exact-match against usePathname() output;
// route groups (e.g. (app), (admin)) are stripped from URLs by
// expo-router, so /, /chores, /rewards, /profile here matches the
// member-side (app) tab routes. Note: admin (admin)/chores and
// (admin)/rewards return the same pathname so they'll get the larger
// offset too — minor cosmetic residual; safe-area-aligned bottom is the
// fix for the dominant case (all sub-routes + admin routes with no tabs).
const TAB_BAR_ROUTES: readonly string[] = ['/', '/chores', '/rewards', '/profile'];

export function FeedbackButton() {
  const isAuthenticated = useAuthStore(s => s.isAuthenticated);
  // The FAB is also shown to unauthenticated setup visitors so they can file
  // feedback pre-account. R2 retired the AnonymousSession, so there's no
  // session id to tag — pre-account feedback is submitted without one (the
  // backend accepts a null anonSessionId).
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [state, setState] = useState<State>('idle');
  // The multiline textarea has no iOS Return "Done" key, so it pairs with its
  // own per-instance native Done accessory (attaches to the keyboard even
  // over the RNModal window; never a shared ID — RN #47865).
  const textareaAccessoryId = useId();
  const [error, setError] = useState<string | null>(null);
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  // Tab-bar routes need ~90px to clear the floating pill nav. Everything
  // else sits just above the safe-area home indicator. Previously the
  // larger offset was used on every screen, leaving the FAB visibly
  // floating in empty space on every screen without a tab bar (admin
  // routes, all (app) sub-routes with tabBarStyle: display:none).
  // Exact-match (=== via .some) rather than .includes() substring,
  // so /chores doesn't match /chores/abc (chore detail has no tab bar).
  const hasTabBar = TAB_BAR_ROUTES.some(route => route === pathname);
  const bottomOffset = hasTabBar ? Spacing.xl * 2 + Spacing.xs : insets.bottom + Spacing.lg;

  // Phase 3 hotfix 4: anonymous setup-flow visitors can submit now too.
  // Skip the auth check — the request will tag the submission with
  // anonSessionId if !isAuthenticated, which the backend handles.
  void isAuthenticated;
  // Hide the FAB on screens whose own bottom CTAs would overlap. The
  // /requests and /subscription routes have prominent action buttons
  // near the bottom of the scroll; the chat-bubble FAB collides with
  // them visually. Pre-meeting design polish.
  if (pathname.includes('/requests') || pathname.includes('/subscription')) return null;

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
      await feedback.submitFeedback({
        body: trimmed,
        pageUrl,
        anonSessionId: undefined,
      });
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
        style={[styles.fab, { bottom: bottomOffset }]}
        onPress={() => setOpen(true)}
        accessibilityLabel="Send feedback"
        accessibilityRole="button"
        hitSlop={8}
      >
        <Ionicons name="chatbubble-ellipses" size={20} color={Colors.white} />
      </Pressable>

      <Modal visible={open} onClose={handleClose} title="Send feedback">
        {state === 'success' ? (
          <View style={styles.successBox}>
            <Ionicons name="checkmark-circle" size={48} color={Colors.success} />
            <Text variant="body">Thanks! Feedback sent.</Text>
          </View>
        ) : (
          <View style={styles.body}>
            <Text variant="bodySmall" weight="semiBold" color={Colors.textSecondary}>
              What&apos;s up?
            </Text>
            <TextInput
              value={body}
              onChangeText={setBody}
              placeholder="Describe the issue or idea…"
              placeholderTextColor={Colors.textTertiary}
              multiline
              numberOfLines={5}
              style={styles.textarea}
              editable={state !== 'submitting'}
              inputAccessoryViewID={textareaAccessoryId}
              autoFocus
            />
            <KeyboardDoneAccessory nativeID={textareaAccessoryId} />
            <Text variant="caption" color={Colors.textTertiary}>
              Sending from:{' '}
              <Text variant="caption" weight="medium" color={Colors.textSecondary}>
                {pathname || '/'}
              </Text>
            </Text>
            {error ? (
              <Text variant="bodySmall" color={Colors.error}>
                {error}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Button
                title={state === 'submitting' ? 'Sending…' : 'Send feedback'}
                onPress={handleSubmit}
                disabled={!body.trim() || state === 'submitting'}
                fullWidth
              />
              {state === 'submitting' ? (
                <ActivityIndicator style={styles.activitySpacer} color={Colors.primary} />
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
    // `bottom` is set dynamically from the component — see bottomOffset
    // computation. Static value here would always be overridden.
    position: 'absolute',
    right: Spacing.md,
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Shadows.md,
    zIndex: 1000,
  },
  body: { gap: Spacing.sm },
  textarea: {
    // RN TextInput can't use <Text variant>; literal 14/20 matches the body text style.
    fontSize: 14,
    lineHeight: 20,
    minHeight: 120,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    padding: Spacing.sm,
    textAlignVertical: 'top',
    color: Colors.textPrimary,
    backgroundColor: Colors.surface,
  },
  actions: {
    marginTop: Spacing.sm,
  },
  activitySpacer: {
    marginTop: Spacing.sm,
  },
  successBox: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    gap: Spacing.sm,
  },
});
