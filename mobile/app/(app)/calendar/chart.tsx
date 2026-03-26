import React, { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { ChoreChart } from '../../../src/components/calendar';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../../src/stores';

type GroupBy = 'child' | 'chore';

const GROUP_OPTIONS: { key: GroupBy; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'child', label: 'By User', icon: 'people-outline' },
  { key: 'chore', label: 'By chore', icon: 'list-outline' },
];

export default function ChartScreen() {
  const router = useRouter();
  const groupBy = useCalendarStore(s => s.groupBy);
  const setGroupBy = useCalendarStore(s => s.setGroupBy);
  const chartZoom = useCalendarStore(s => s.chartZoom);
  const zoomIn = useCalendarStore(s => s.zoomIn);
  const zoomOut = useCalendarStore(s => s.zoomOut);
  const loadChores = useChoreStore(s => s.loadMockData);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const loadProfiles = useProfileStore(s => s.loadMockData);
  const profiles = useProfileStore(s => s.profiles);

  // Ensure mock data is loaded
  useEffect(() => {
    if (choreInstances.length === 0) loadChores();
    if (profiles.length === 0) loadProfiles();
  }, []);

  // Map groupBy to the two-option toggle (treat 'all' as 'child')
  const activeGroup: GroupBy = groupBy === 'chore' ? 'chore' : 'child';

  const handleGroupChange = (key: GroupBy) => {
    setGroupBy(key);
  };

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.screen}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.navigate('/(app)/calendar' as Href)}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={8}
          >
            <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <Text style={styles.title}>Chore Chart</Text>
        </View>

        {/* Controls row: group toggle + zoom */}
        <View style={styles.controlsRow}>
          {/* Group toggle */}
          <View style={styles.groupToggle}>
            {GROUP_OPTIONS.map(opt => {
              const isActive = activeGroup === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => handleGroupChange(opt.key)}
                  style={[styles.groupPill, isActive && styles.groupPillActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                >
                  <Ionicons
                    name={opt.icon}
                    size={14}
                    color={isActive ? Colors.white : Colors.textSecondary}
                  />
                  <Text style={[styles.groupPillText, isActive && styles.groupPillTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {/* Zoom controls */}
          <View style={styles.zoomControls}>
            <Pressable
              onPress={zoomIn}
              style={[styles.zoomButton, chartZoom <= 7 && styles.zoomButtonDisabled]}
              disabled={chartZoom <= 7}
              accessibilityRole="button"
              accessibilityLabel="Zoom in"
            >
              <Ionicons
                name="remove"
                size={18}
                color={chartZoom <= 7 ? Colors.textTertiary : Colors.textPrimary}
              />
            </Pressable>
            <Text style={styles.zoomLabel}>{chartZoom}d</Text>
            <Pressable
              onPress={zoomOut}
              style={[styles.zoomButton, chartZoom >= 30 && styles.zoomButtonDisabled]}
              disabled={chartZoom >= 30}
              accessibilityRole="button"
              accessibilityLabel="Zoom out"
            >
              <Ionicons
                name="add"
                size={18}
                color={chartZoom >= 30 ? Colors.textTertiary : Colors.textPrimary}
              />
            </Pressable>
          </View>
        </View>

        {/* Chart */}
        <View style={styles.chartContainer}>
          <ChoreChart />
        </View>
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

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    gap: Spacing.xs,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: -Spacing.xs,
  },
  title: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },

  // Controls row
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    gap: Spacing.sm,
  },
  groupToggle: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    padding: 3,
    flex: 1,
  },
  groupPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: BorderRadius.full,
    gap: 4,
    minHeight: 44,
  },
  groupPillActive: {
    backgroundColor: Colors.primary,
  },
  groupPillText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  groupPillTextActive: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Zoom
  zoomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  zoomButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.surface,
  },
  zoomButtonDisabled: {
    opacity: 0.4,
  },
  zoomLabel: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    minWidth: 28,
    textAlign: 'center',
  },

  // Chart
  chartContainer: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    paddingTop: Spacing.xs,
  },
});
