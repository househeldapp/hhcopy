import React, { useEffect, useCallback } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { CalendarMonth, CalendarWeekView } from '../../../src/components/calendar';
import { Avatar } from '../../../src/components/ui';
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
  const loadMockData = useChoreStore(s => s.loadMockData);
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

  // Ensure mock data is loaded
  useEffect(() => {
    if (choreInstances.length === 0) {
      loadMockData();
    }
  }, []);

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.screen}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={8}>
              <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Chore Calendar</Text>
              <Text style={styles.subtitle}>View your upcoming chores</Text>
            </View>
          </View>
        </View>

        {/* View mode segmented control */}
        <View style={styles.segmentedControl}>
          {viewModes.map(mode => {
            const isActive = mode.key !== 'chart' && viewMode === mode.key;
            return (
              <Pressable
                key={mode.key}
                onPress={() => {
                  if (mode.key === 'chart') {
                    router.push('/(app)/calendar/chart' as Href);
                  } else {
                    setViewMode(mode.key);
                  }
                }}
                style={[styles.segment, isActive && styles.segmentActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
              >
                <Text style={[styles.segmentText, isActive && styles.segmentTextActive]}>
                  {mode.label}
                </Text>
              </Pressable>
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
            style={[styles.filterChip, selectedProfileIds.length === 0 && styles.filterChipActive]}
          >
            <Text
              style={[
                styles.filterChipText,
                selectedProfileIds.length === 0 && styles.filterChipTextActive,
              ]}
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
              >
                <Avatar
                  name={profile.name}
                  size="xs"
                  backgroundColor={profile.avatarColor ?? undefined}
                  imageUrl={profile.avatarUrl}
                />
                <Text style={[styles.filterChipText, isSelected && styles.filterChipTextActive]}>
                  {profile.name.split(' ')[0]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Calendar content */}
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {viewMode === 'month' && <CalendarMonth />}
          {viewMode === 'week' && <CalendarWeekView />}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  // Segmented control
  segmentedControl: {
    flexDirection: 'row',
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    padding: 3,
  },
  segment: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: BorderRadius.full,
    minHeight: 44,
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: Colors.primary,
  },
  segmentText: {
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  segmentTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Filter chips
  filterRow: {
    marginTop: Spacing.xs,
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
  filterChipText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Scroll content
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
