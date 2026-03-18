import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../constants';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { useTutorialStore, useProfileStore } from '../../stores';
import { tutorialContent } from '../../mocks/tutorials';
import type { TutorialId } from '../../types';

interface TutorialPopupProps {
  tutorialId: TutorialId;
}

export const TutorialPopup: React.FC<TutorialPopupProps> = ({ tutorialId }) => {
  const activeProfile = useProfileStore((s) => s.activeProfile);
  const shouldShow = useTutorialStore((s) => s.shouldShow);
  const markComplete = useTutorialStore((s) => s.markComplete);
  const skipAll = useTutorialStore((s) => s.skipAll);

  const profileId = activeProfile?.id ?? '';
  const visible = shouldShow(tutorialId, profileId);
  const content = tutorialContent.find((t) => t.id === tutorialId);

  if (!visible || !content) return null;

  const handleGotIt = () => {
    markComplete(tutorialId, profileId);
  };

  const handleSkipAll = () => {
    skipAll(profileId);
  };

  return (
    <Modal visible={visible} onClose={handleGotIt}>
      <View style={styles.container}>
        <Ionicons
          name={content.icon as React.ComponentProps<typeof Ionicons>['name']}
          size={56}
          color={Colors.primary}
          style={styles.icon}
        />
        <Text style={styles.title}>{content.title}</Text>
        <Text style={styles.body}>{content.body}</Text>
        <Button title="Got it" onPress={handleGotIt} fullWidth />
        <Pressable onPress={handleSkipAll} style={styles.skipButton}>
          <Text style={styles.skipText}>Skip All Tutorials</Text>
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
  title: {
    ...Typography.h2,
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  body: {
    ...Typography.body,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
  },
  skipButton: {
    marginTop: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  skipText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
