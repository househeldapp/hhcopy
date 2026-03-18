import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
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
        <Ionicons name="notifications" size={48} color={Colors.primary} />
        <Text style={styles.heading}>Stay in the Loop!</Text>
        <Text style={styles.body}>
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
  heading: {
    ...Typography.h3,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  body: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  dismissWrapper: {
    marginTop: Spacing.xs,
    width: '100%',
  },
});
