import React, { useEffect, useCallback, useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import { CalendarMonth, CalendarWeekView } from '../../../src/components/calendar';
import { Avatar, Chip, PortalSafeModal, ScreenHero, Text } from '../../../src/components/ui';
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
  const [sheetVisible, setSheetVisible] = useState(false);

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

  const filterActive = selectedProfileIds.length > 0;
  const filterLabel = (() => {
    if (selectedProfileIds.length === 0) return 'All members';
    if (selectedProfileIds.length === 1) {
      return profiles.find(p => p.id === selectedProfileIds[0])?.name ?? '1 member';
    }
    return `${selectedProfileIds.length} members`;
  })();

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

      {/* Profile filter — single dropdown chip → bottom-sheet multi-select (Bryson #17 Option B) */}
      <View style={styles.filterChipRow}>
        <Pressable
          onPress={() => setSheetVisible(true)}
          style={[styles.filterChip, filterActive && styles.filterChipActive]}
          accessibilityRole="button"
          accessibilityLabel={`Filter: ${filterLabel}`}
        >
          <Text
            variant="bodySmall"
            weight="semiBold"
            color={filterActive ? Colors.white : Colors.textSecondary}
          >
            {filterLabel}
          </Text>
          <Ionicons
            name="chevron-down"
            size={16}
            color={filterActive ? Colors.white : Colors.textSecondary}
          />
        </Pressable>
      </View>

      <ScrollView
        style={styles.scrollContainer}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {viewMode === 'month' && <CalendarMonth />}
        {viewMode === 'week' && <CalendarWeekView />}
      </ScrollView>

      {/* Bottom-sheet member filter */}
      <PortalSafeModal
        visible={sheetVisible}
        animationType="slide"
        onRequestClose={() => setSheetVisible(false)}
      >
        <View style={styles.sheetOverlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text variant="h4">Filter by member</Text>
              <Pressable
                onPress={() => setSheetVisible(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Close filter"
              >
                <Ionicons name="close" size={24} color={Colors.textSecondary} />
              </Pressable>
            </View>

            <Pressable
              onPress={handleSelectAll}
              style={styles.sheetRow}
              accessibilityRole="button"
              accessibilityLabel="Show all members"
            >
              <View style={styles.allCircle}>
                <Text variant="bodySmall" weight="semiBold" color={Colors.textPrimary}>
                  All
                </Text>
              </View>
              <Text variant="body" weight="semiBold" style={styles.sheetRowLabel}>
                All members
              </Text>
              {selectedProfileIds.length === 0 ? (
                <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
              ) : (
                <Ionicons name="ellipse-outline" size={22} color={Colors.textTertiary} />
              )}
            </Pressable>

            <View style={styles.sheetDivider} />

            {profiles.map(profile => {
              const checked = selectedProfileIds.includes(profile.id);
              return (
                <Pressable
                  key={profile.id}
                  onPress={() => handleToggleProfile(profile.id)}
                  style={styles.sheetRow}
                  accessibilityRole="button"
                  accessibilityLabel={`Toggle ${profile.name}`}
                >
                  <Avatar
                    name={profile.name}
                    size="sm"
                    backgroundColor={profile.avatarColor ?? undefined}
                    imageUrl={profile.avatarUrl}
                  />
                  <Text variant="body" weight="medium" style={styles.sheetRowLabel}>
                    {profile.name}
                  </Text>
                  {checked ? (
                    <Ionicons name="checkmark-circle" size={22} color={Colors.primary} />
                  ) : (
                    <Ionicons name="ellipse-outline" size={22} color={Colors.textTertiary} />
                  )}
                </Pressable>
              );
            })}

            <Pressable
              onPress={() => setSheetVisible(false)}
              style={styles.sheetDoneBtn}
              accessibilityRole="button"
            >
              <Text variant="button" color={Colors.white}>
                Done
              </Text>
            </Pressable>
          </View>
        </View>
      </PortalSafeModal>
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
  filterChipRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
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

  // Bottom-sheet filter
  sheetOverlay: {
    flex: 1,
    backgroundColor: Colors.modalBackdrop,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: BorderRadius.lg,
    borderTopRightRadius: BorderRadius.lg,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.xs,
    maxHeight: '80%',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm,
    minHeight: 52,
  },
  sheetRowLabel: {
    flex: 1,
  },
  sheetDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Spacing.xs,
  },
  allCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetDoneBtn: {
    marginTop: Spacing.md,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
});
