import React from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useTutorialStore, useProfileStore } from '../../../src/stores';
import { Button } from '../../../src/components/ui';
import { tutorialContent } from '../../../src/mocks/tutorials';

export default function TutorialSettings() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profileId = activeProfile?.id ?? '';
  const completedTutorials = useTutorialStore(s => s.completedTutorials);
  const profileCompleted = completedTutorials[profileId] ?? {};
  const resetAll = useTutorialStore(s => s.resetAll);
  const resetOne = useTutorialStore(s => s.resetOne);
  const skipAll = useTutorialStore(s => s.skipAll);

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Tutorial Settings</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {tutorialContent.map(tutorial => {
          const isSeen = !!profileCompleted[tutorial.id];
          return (
            <View key={tutorial.id} style={styles.row}>
              <Ionicons
                name={tutorial.icon as React.ComponentProps<typeof Ionicons>['name']}
                size={24}
                color={Colors.primary}
              />
              <View style={styles.rowInfo}>
                <Text style={styles.rowLabel}>{tutorial.screenLabel}</Text>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: isSeen ? Colors.successLight : Colors.surfaceSecondary },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: isSeen ? Colors.success : Colors.textTertiary },
                    ]}
                  >
                    {isSeen ? 'Seen' : 'Not Seen'}
                  </Text>
                </View>
              </View>
              {isSeen && (
                <Pressable
                  onPress={() => resetOne(tutorial.id, profileId)}
                  style={styles.resetButton}
                >
                  <Ionicons name="refresh" size={20} color={Colors.primary} />
                </Pressable>
              )}
            </View>
          );
        })}

        <View style={styles.actions}>
          <Button
            title="Reset All Tutorials"
            onPress={() => resetAll(profileId)}
            variant="secondary"
            fullWidth
          />
          <View style={styles.actionSpacer} />
          <Button
            title="Skip All Tutorials"
            onPress={() => skipAll(profileId)}
            variant="ghost"
            fullWidth
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.xs,
    gap: Spacing.sm,
    minHeight: 52,
    ...Shadows.sm,
  },
  rowInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowLabel: {
    ...Typography.body,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.medium,
  },
  statusPill: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  statusText: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
  },
  resetButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    marginTop: Spacing.lg,
  },
  actionSpacer: {
    height: Spacing.sm,
  },
});
