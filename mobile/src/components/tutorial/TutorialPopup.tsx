import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TouchableWithoutFeedback,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { useTutorialStore, useProfileStore } from '../../stores';
import { tutorialContent } from '../../mocks/tutorials';
import type { TutorialId } from '../../types';

interface TutorialPopupProps {
  tutorialId: TutorialId;
}

export const TutorialPopup: React.FC<TutorialPopupProps> = ({ tutorialId }) => {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const shouldShow = useTutorialStore(s => s.shouldShow);
  const markComplete = useTutorialStore(s => s.markComplete);
  const skipAll = useTutorialStore(s => s.skipAll);
  const [ready, setReady] = useState(false);

  const profileId = activeProfile?.id ?? '';
  const show = shouldShow(tutorialId, profileId);
  const content = tutorialContent.find(t => t.id === tutorialId);

  // Delay render so the screen's gesture system is fully initialized
  useEffect(() => {
    if (show && content) {
      const timer = setTimeout(() => setReady(true), 400);
      return () => clearTimeout(timer);
    }
    setReady(false);
  }, [show, content]);

  if (!ready || !show || !content) return null;

  const handleGotIt = () => {
    setReady(false);
    markComplete(tutorialId, profileId);
  };

  const handleSkipAll = () => {
    setReady(false);
    skipAll(profileId);
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleGotIt}
    >
      <TouchableWithoutFeedback onPress={handleGotIt}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={styles.card}>
              <TouchableOpacity
                onPress={handleGotIt}
                style={styles.closeButton}
                activeOpacity={0.6}
              >
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </TouchableOpacity>

              <View style={styles.content}>
                <Ionicons
                  name={content.icon as React.ComponentProps<typeof Ionicons>['name']}
                  size={56}
                  color={Colors.primary}
                  style={styles.icon}
                />
                <Text style={styles.title}>{content.title}</Text>
                <Text style={styles.body}>{content.body}</Text>

                <TouchableOpacity
                  onPress={handleGotIt}
                  style={styles.gotItButton}
                  activeOpacity={0.7}
                >
                  <Text style={styles.gotItText}>Got it</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleSkipAll}
                  style={styles.skipButton}
                  activeOpacity={0.7}
                >
                  <Text style={styles.skipText}>Skip All Tutorials</Text>
                </TouchableOpacity>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    width: '100%',
    maxWidth: 400,
  },
  closeButton: {
    alignSelf: 'flex-end',
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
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
  gotItButton: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  gotItText: {
    ...Typography.button,
    color: Colors.white,
  },
  skipButton: {
    marginTop: Spacing.sm,
    paddingVertical: Spacing.xs,
    minHeight: 44,
    justifyContent: 'center',
  },
  skipText: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
});
