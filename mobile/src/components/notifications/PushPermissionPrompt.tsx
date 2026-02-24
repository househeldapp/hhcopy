import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../constants';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';

interface PushPermissionPromptProps {
  visible: boolean;
  onEnable: () => void;
  onDismiss: () => void;
}

export const PushPermissionPrompt: React.FC<PushPermissionPromptProps> = ({
  visible,
  onEnable,
  onDismiss,
}) => {
  return (
    <Modal visible={visible} onClose={onDismiss}>
      <View style={styles.container}>
        {/* Bell icon */}
        <Ionicons
          name="notifications"
          size={64}
          color={Colors.primary}
          style={styles.icon}
        />

        {/* Heading */}
        <Text style={styles.heading}>Stay in the Loop!</Text>

        {/* Body */}
        <Text style={styles.body}>
          Get notified when chores are approved, rewards are earned, and more.
        </Text>

        {/* Enable button */}
        <Button title="Enable Notifications" onPress={onEnable} fullWidth />

        {/* Maybe Later */}
        <Pressable onPress={onDismiss} style={styles.dismissButton}>
          <Text style={styles.dismissText}>Maybe Later</Text>
        </Pressable>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: Spacing.xs,
  },
  icon: {
    marginBottom: Spacing.md,
  },
  heading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  body: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  dismissButton: {
    marginTop: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  dismissText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
