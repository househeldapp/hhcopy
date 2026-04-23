import React, { useEffect, useCallback } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing, BorderRadius } from '../../../src/constants';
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

      {/* Profile filter chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={styles.filterContent}
      >
        <Pressable
          onPress={handleSelectAll}
          style={[
            styles.filterChip,
            selectedProfileIds.length === 0 && styles.filterChipActive,
          ]}
          accessibilityRole="button"
        >
          <Text
            variant="caption"
            weight={selectedProfileIds.length === 0 ? 'semiBold' : 'regular'}
            color={selectedProfileIds.length === 0 ? Colors.white : Colors.textSecondary}
          >
            All
          </Text>
        </Pressable>
        {profiles.map(profile => {
          const isSelected = selectedProfileIds.includes(profile.id);
          return (
            <Pressable
              key={profile.id}
              onPress={() => handleToggleProfile(profile.id)}
              style={[styles.filterChip, isSelected && styles.filterChipActive]}
              accessibilityRole="button"
            >
              <Avatar
                name={profile.name}
                size="xs"
                backgroundColor={profile.avatarColor ?? undefined}
                imageUrl={profile.avatarUrl}
              />
              <Text
                variant="caption"
                weight={isSelected ? 'semiBold' : 'regular'}
                color={isSelected ? Colors.white : Colors.textSecondary}
              >
                {profile.name.split(' ')[0]}
              </Text>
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
    maxHeight: 48,
  },
  filterContent: {
    paddingHorizontal: Spacing.md,
    gap: Spacing.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: 36,
  },
  filterChipActive: {
    backgroundColor: Colors.primary,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
