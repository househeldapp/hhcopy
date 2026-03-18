import React, { useEffect } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { CalendarMonth, CalendarWeek, CalendarDay } from '../../../src/components/calendar';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../../src/stores';


type ViewMode = 'month' | 'week' | 'day';
type GroupBy = 'all' | 'child' | 'chore';

const BASE_VIEW_MODES: { key: ViewMode | 'chart'; label: string }[] = [
  { key: 'month', label: 'Month' },
  { key: 'week', label: 'Week' },
  { key: 'day', label: 'Day' },
];

const GROUP_OPTIONS: { key: GroupBy; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'child', label: 'Child' },
  { key: 'chore', label: 'Chore' },
];

export default function CalendarScreen() {
  const router = useRouter();
  const viewMode = useCalendarStore(s => s.viewMode);
  const setViewMode = useCalendarStore(s => s.setViewMode);
  const groupBy = useCalendarStore(s => s.groupBy);
  const setGroupBy = useCalendarStore(s => s.setGroupBy);
  const loadMockData = useChoreStore(s => s.loadMockData);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const activeProfile = useProfileStore(s => s.activeProfile);

  const isAdmin = activeProfile?.role === 'admin';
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
      <View style={styles.screen}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.title}>Chore Calendar</Text>
          <Text style={styles.subtitle}>View your upcoming chores</Text>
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

        {/* Group by toggle (admin only) */}
        {isAdmin && (
          <View style={styles.groupByRow}>
            <Text style={styles.groupByLabel}>Group by:</Text>
            <View style={styles.groupByControl}>
              {GROUP_OPTIONS.map(opt => {
                const isActive = groupBy === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setGroupBy(opt.key)}
                    style={[styles.groupByPill, isActive && styles.groupByPillActive]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isActive }}
                  >
                    <Text
                      style={[styles.groupByPillText, isActive && styles.groupByPillTextActive]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* Calendar content */}
        <ScrollView
          style={styles.scrollContainer}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {viewMode === 'month' && <CalendarMonth />}
          {viewMode === 'week' && <CalendarWeek />}
          {viewMode === 'day' && <CalendarDay />}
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

  // Group by
  groupByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.sm,
  },
  groupByLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginRight: Spacing.xs,
  },
  groupByControl: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    padding: 2,
    flex: 1,
  },
  groupByPill: {
    flex: 1,
    paddingVertical: 6,
    alignItems: 'center',
    borderRadius: BorderRadius.full,
    minHeight: 32,
    justifyContent: 'center',
  },
  groupByPillActive: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  groupByPillText: {
    ...Typography.caption,
    color: Colors.textTertiary,
  },
  groupByPillTextActive: {
    color: Colors.textPrimary,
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
