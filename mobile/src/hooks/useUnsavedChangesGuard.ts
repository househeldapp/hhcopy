/**
 * useUnsavedChangesGuard — intercept back-navigation when there are
 * unsaved edits, prompt the user to confirm discard.
 *
 * Wires into react-navigation's `beforeRemove` event (expo-router uses
 * react-navigation under the hood). When `isDirty` is true and the
 * user triggers any navigation that pops the current screen, the event
 * is preventDefault'd, a Cancel/Discard confirm is shown via the
 * platform-aware `showConfirm` helper (Alert.alert with buttons silently
 * no-ops on react-native-web — same rationale as `showAlert`).
 *
 * Usage:
 *   const isDirty = name !== profile.name || role !== profile.role;
 *   useUnsavedChangesGuard(isDirty);
 *
 * The hook is "fire-and-forget" — components don't need to manage
 * pending-navigation state. The successful Discard branch dispatches the
 * original action through `navigation.dispatch(e.data.action)` which is
 * the canonical react-navigation pattern for resuming an intercepted
 * navigation.
 */

import { useEffect } from 'react';
import { useNavigation } from 'expo-router';
import { showConfirm } from '../utils/apiErrorAlert';

export function useUnsavedChangesGuard(
  isDirty: boolean,
  options?: { title?: string; message?: string }
): void {
  const navigation = useNavigation();

  useEffect(() => {
    if (!isDirty) return;
    // navigation.addListener typings on expo-router pass through
    // react-navigation's CommonActions event. The 'beforeRemove' event
    // fires for any pop / replace / parent-navigator removal.
    const unsubscribe = navigation.addListener('beforeRemove', e => {
      e.preventDefault();
      showConfirm(
        options?.title ?? 'Discard changes?',
        options?.message ?? 'You have unsaved changes. If you leave now, your edits will be lost.',
        () => {
          // User confirmed discard — replay the original navigation
          // action that we previously intercepted.
          navigation.dispatch(e.data.action);
        },
        { confirmLabel: 'Discard', cancelLabel: 'Keep editing', destructive: true }
      );
    });
    return unsubscribe;
  }, [navigation, isDirty, options?.title, options?.message]);
}
