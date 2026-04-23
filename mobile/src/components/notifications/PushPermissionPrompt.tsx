import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../constants';
import { Button, Modal, Text } from '../ui';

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
        <Ionicons name="notifications" size={48} color={Colors.primary} />
        <Text variant="h3" style={styles.headingSpacing}>
          Stay in the Loop!
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.bodySpacing}>
          Get notified when chores are approved, badges are earned, and more!
        </Text>
        <Button title="Enable Notifications" onPress={onEnable} fullWidth />
        <View style={styles.dismissWrapper}>
          <Button title="Maybe Later" onPress={onDismiss} variant="ghost" fullWidth />
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: Spacing.xs,
  },
  headingSpacing: {
    textAlign: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  bodySpacing: {
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  dismissWrapper: {
    marginTop: Spacing.xs,
    width: '100%',
  },
});
