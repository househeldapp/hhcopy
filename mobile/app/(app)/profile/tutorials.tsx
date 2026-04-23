import React from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useTutorialStore, useProfileStore } from '../../../src/stores';
import { Button, Chip, EmojiIcon, ScreenHero, Text } from '../../../src/components/ui';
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

  const goBack = () => router.navigate('/(app)/profile' as Href);

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'bottom']}>
      <ScreenHero title="Tutorials" subtitle="Replay any tutorial" onBack={goBack} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {tutorialContent.length === 0 ? (
          <Text variant="body" color={Colors.textTertiary}>
            No tutorials available.
          </Text>
        ) : (
          <View style={styles.list}>
            {tutorialContent.map(tutorial => {
              const isSeen = !!profileCompleted[tutorial.id];
              return (
                <View key={tutorial.id} style={styles.row}>
                  <EmojiIcon
                    emoji="💡"
                    size="sm"
                    containerBg={Colors.navBarActiveBg}
                    containerRadius="md"
                  />
                  <View style={styles.info}>
                    <Text variant="body" weight="semiBold" numberOfLines={1}>
                      {tutorial.screenLabel}
                    </Text>
                    <Text variant="bodySmall" color={Colors.textSecondary} numberOfLines={2}>
                      {tutorial.body}
                    </Text>
                  </View>
                  {isSeen ? (
                    <Chip variant="success" size="sm" label="Seen" />
                  ) : (
                    <Chip variant="primary" size="sm" label="New" />
                  )}
                  {isSeen && (
                    <Pressable
                      onPress={() => resetOne(tutorial.id, profileId)}
                      style={styles.resetButton}
                      accessibilityRole="button"
                      accessibilityLabel={`Reset ${tutorial.screenLabel} tutorial`}
                    >
                      <Ionicons name="refresh" size={20} color={Colors.primary} />
                    </Pressable>
                  )}
                </View>
              );
            })}
          </View>
        )}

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
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  list: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    ...Shadows.sm,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  resetButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    marginTop: Spacing.xs,
  },
  actionSpacer: {
    height: Spacing.sm,
  },
});
