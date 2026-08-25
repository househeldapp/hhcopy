import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BorderRadius, Colors, Spacing } from '../../constants';
import { Button, PortalSafeModal, Text } from '../ui';

interface Props {
  visible: boolean;
  onDismiss: () => void;
}

/**
 * Modal explaining the difference between scheduled (recurring) and
 * on-request chores. Rendered from the (i) info trigger placed next to
 * the "Schedule type" toggle in the three chore editors:
 *
 *   - mobile/src/components/setup/SetupChoreEditor.tsx
 *   - mobile/app/(admin)/chores/create.tsx
 *   - mobile/app/(admin)/chores/detail/[id].tsx (edit)
 *
 * Centralizing the modal here keeps the copy in one place and ensures
 * Bryson's QA-2 #10 fixes — visible backdrop, "Chore Scheduling" title,
 * tap-outside-to-dismiss — apply identically everywhere.
 *
 * Backdrop note: PortalSafeModal renders RN.Modal with transparent=true
 * and expects the caller to render its own dimmer. Previously this
 * modal's only wrapper was a `padding + gap` View, so the content
 * floated over an empty transparent overlay — exactly the "no
 * background" glitch Bryson reported.
 */
export function ChoreSchedulingExplainer({ visible, onDismiss }: Props) {
  return (
    <PortalSafeModal visible={visible} onRequestClose={onDismiss} animationType="fade">
      <View style={styles.backdrop}>
        {/* Tap-outside-to-dismiss. Sits below the card so taps on the
            card itself don't bubble through. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessibilityRole="button" />
        <View style={styles.card}>
          <Ionicons
            name="information-circle"
            size={40}
            color={Colors.primary}
            style={styles.icon}
          />
          <Text variant="h3" style={styles.title}>
            Chore Scheduling
          </Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.copy}>
            <Text weight="semiBold">Scheduled</Text> chores happen on the days you pick (e.g. Make
            Bed every weekday morning).{'\n\n'}
            <Text weight="semiBold">On-Request</Text> chores only occur when they are manually
            requested (e.g. Take Out Trash — done whenever the bin is full).
          </Text>
          <Button title="Got it" onPress={onDismiss} fullWidth />
        </View>
      </View>
    </PortalSafeModal>
  );
}

const styles = StyleSheet.create({
  // Full-screen dimmer. PortalSafeModal does not provide one, so we
  // render the dark semi-transparent background here. flex:1 fills the
  // RN.Modal window; justifyContent:'center' keeps the card vertically
  // centered as users expect a non-sheet modal to behave.
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  icon: {
    alignSelf: 'center',
  },
  title: {
    textAlign: 'center',
  },
  copy: {
    textAlign: 'center',
    paddingHorizontal: Spacing.sm,
  },
});
