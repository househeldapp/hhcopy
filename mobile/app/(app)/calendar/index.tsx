import React, { useEffect, useCallback } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing } from '../../../src/constants';
import { CalendarMonth, CalendarWeekView } from '../../../src/components/calendar';
import { Avatar, Chip, ScreenHero, Text } from '../../../src/components/ui';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../../src/stores';

type ViewMode = 'month' | 'week';
const BASE_VIEW_MODES: { key: ViewMode | 'chart'; label: string }[] = [
  { key: 'month' as const, label: 'Month' },
  { key: 'week' as const, label: 'Week' },
];

export default function CalendarScreen() {
  const router = useRouter();
  const viewMode = useCalendarStore(s => s.viewMode);
  const setViewMode = useCalendarStore(s => s.setViewMode);
  const load = useChoreStore(s => s.load);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const activeProfile = useProfileStore(s => s.activeProfile);
  const profiles = useProfileStore(s => s.profiles);
  const selectedProfileIds = useCalendarStore(s => s.selectedProfileIds);
  const setSelectedProfileIds = useCalendarStore(s => s.setSelectedProfileIds);

  const isAdmin = activeProfile?.role === 'admin';

  const handleToggleProfile = useCallback(
    (profileId: string) => {
      if (selectedProfileIds.includes(profileId)) {
        setSelectedProfileIds(selectedProfileIds.filter(id => id !== profileId));
      } else {
        setSelectedProfileIds([...selectedProfileIds, profileId]);
      }
    },
    [selectedProfileIds, setSelectedProfileIds]
  );

  const handleSelectAll = useCallback(() => {
    setSelectedProfileIds([]);
  }, [setSelectedProfileIds]);

  const viewModes = isAdmin
    ? [...BASE_VIEW_MODES, { key: 'chart' as const, label: 'Chart' }]
    : BASE_VIEW_MODES;

  useEffect(() => {
    if (choreInstances.length === 0) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScreenHero
        title="Chore Calendar"
        subtitle="View your upcoming chores"
        onBack={() => router.back()}
      />

      {/* View mode chips */}
      <View style={styles.chipRow}>
        {viewModes.map(mode => {
          const isActive = mode.key !== 'chart' && viewMode === mode.key;
          return (
            <Chip
              key={mode.key}
              label={mode.label}
              size="sm"
              variant={isActive ? 'primary' : 'subtle'}
              onPress={() => {
                if (mode.key === 'chart') {
                  router.push('/(app)/calendar/chart' as Href);
                } else {
                  setViewMode(mode.key);
                }
              }}
            />
          );
        })}
      </View>

      {/* Profile filter — avatar circles, no pill chips (Bryson #17) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={styles.filterContent}
      >
        <Pressable
          onPress={handleSelectAll}
          style={[
            styles.filterAvatarBtn,
            selectedProfileIds.length === 0 && styles.filterAvatarActive,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Show all profiles"
        >
          <View style={styles.allCircle}>
            <Text variant="caption" weight="semiBold" color={Colors.textPrimary}>
              All
            </Text>
          </View>
        </Pressable>
        {profiles.map(profile => {
          const isSelected = selectedProfileIds.includes(profile.id);
          return (
            <Pressable
              key={profile.id}
              onPress={() => handleToggleProfile(profile.id)}
              style={[styles.filterAvatarBtn, isSelected && styles.filterAvatarActive]}
              accessibilityRole="button"
              accessibilityLabel={`Filter by ${profile.name}`}
            >
              <Avatar
                name={profile.name}
                size="sm"
                backgroundColor={profile.avatarColor ?? undefined}
                imageUrl={profile.avatarUrl}
              />
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {viewMode === 'month' && <CalendarMonth />}
        {viewMode === 'week' && <CalendarWeekView />}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  filterRow: {
    maxHeight: 56,
  },
  filterContent: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    gap: Spacing.sm,
    alignItems: 'center',
  },
  filterAvatarBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
    opacity: 0.5,
  },
  filterAvatarActive: {
    borderColor: Colors.primary,
    opacity: 1,
    transform: [{ scale: 1.05 }],
  },
  allCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
