import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import { AssignmentGrid } from '../../../src/components/chores';
import { Toast } from '../../../src/components/ui';
import type { Chore } from '../../../src/types';
import type { Href } from 'expo-router';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type TabKey = 'scheduled' | 'request_only';
type SortKey = 'alpha' | 'recently_used' | 'room' | 'category';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'request_only', label: 'Request Only' },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'alpha', label: 'Alphabetical' },
  { key: 'recently_used', label: 'Recently Used' },
  { key: 'room', label: 'By Room' },
  { key: 'category', label: 'By Category' },
];

// ---------------------------------------------------------------------------
// Sort helper
// ---------------------------------------------------------------------------
function sortChores(chores: Chore[], sortBy: SortKey): Chore[] {
  const sorted = [...chores];
  switch (sortBy) {
    case 'alpha':
      return sorted.sort((a, b) => a.name.localeCompare(b.name));
    case 'recently_used':
      return sorted.sort((a, b) => {
        const aDate = a.assignments[0]?.lastAssigned || '';
        const bDate = b.assignments[0]?.lastAssigned || '';
        return bDate.localeCompare(aDate) || a.name.localeCompare(b.name);
      });
    case 'room':
      return sorted.sort((a, b) => a.room.localeCompare(b.room) || a.name.localeCompare(b.name));
    case 'category':
      return sorted.sort(
        (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
      );
    default:
      return sorted;
  }
}

// ===========================================================================
// Screen
// ===========================================================================
export default function AssignChoresScreen() {
  const router = useRouter();

  // -- Store data -----------------------------------------------------------
  const chores = useChoreStore(s => s.chores);
  const loadChoreData = useChoreStore(s => s.loadMockData);
  const toggleAssignment = useChoreStore(s => s.toggleAssignment);
  const profiles = useProfileStore(s => s.profiles);
  const loadProfileData = useProfileStore(s => s.loadMockData);

  // -- Local state ----------------------------------------------------------
  const [activeTab, setActiveTab] = useState<TabKey>('scheduled');
  const [sortBy, setSortBy] = useState<SortKey>('alpha');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Track original assignments for visual state distinction
  const [originalAssignments] = useState<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {};
    for (const chore of chores) {
      map[chore.id] = chore.assignments.map(a => a.profileId);
    }
    return map;
  });

  // Ensure store has data
  useEffect(() => {
    if (chores.length === 0) loadChoreData();
    if (profiles.length === 0) loadProfileData();
  }, [chores.length, profiles.length, loadChoreData, loadProfileData]);

  // -- Derived data ---------------------------------------------------------
  const scheduledChores = useMemo(() => {
    const filtered = chores.filter(
      c => c.isActive && (c.scheduleType === 'recurring' || c.scheduleType === 'one_time')
    );
    return sortChores(filtered, sortBy);
  }, [chores, sortBy]);

  const requestOnlyChores = useMemo(() => {
    const filtered = chores.filter(c => c.isActive && c.scheduleType === 'on_request');
    return sortChores(filtered, sortBy);
  }, [chores, sortBy]);

  const activeChores = activeTab === 'scheduled' ? scheduledChores : requestOnlyChores;

  // -- Handlers -------------------------------------------------------------
  const handleToggleAssignment = useCallback(
    (choreId: string, profileId: string) => {
      toggleAssignment(choreId, profileId);
    },
    [toggleAssignment]
  );

  const handleCreateChore = useCallback(() => {
    router.push('/(admin)/chores/create' as Href);
  }, [router]);

  const handleApply = useCallback(() => {
    setToastMessage('Assignments saved successfully!');
    setToastVisible(true);
  }, []);

  const handleSortSelect = useCallback((key: SortKey) => {
    setSortBy(key);
    setShowSortMenu(false);
  }, []);

  // =========================================================================
  // Render
  // =========================================================================
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.headerButton} hitSlop={8}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Assign Chores</Text>
        <Pressable onPress={handleCreateChore} style={styles.newChoreButton} hitSlop={8}>
          <Ionicons name="add-circle-outline" size={20} color={Colors.white} />
          <Text style={styles.newChoreButtonText}>New Chore</Text>
        </Pressable>
      </View>

      {/* Tab Toggle */}
      <View style={styles.tabRow}>
        {TABS.map(tab => {
          const isActive = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => {
                setActiveTab(tab.key);
                setSortBy(tab.key === 'request_only' ? 'recently_used' : 'alpha');
              }}
              style={[styles.tab, isActive && styles.tabActive]}
            >
              <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{tab.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Sort Control */}
      <View style={styles.sortRow}>
        <Text style={styles.sortLabel}>Sort:</Text>
        <Pressable
          onPress={() => setShowSortMenu(prev => !prev)}
          style={styles.sortButton}
          hitSlop={4}
        >
          <Text style={styles.sortButtonText}>
            {SORT_OPTIONS.find(o => o.key === sortBy)?.label}
          </Text>
          <Ionicons
            name={showSortMenu ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={Colors.primary}
          />
        </Pressable>
      </View>

      {/* Sort Dropdown */}
      {showSortMenu && (
        <View style={styles.sortDropdown}>
          {SORT_OPTIONS.map(opt => (
            <Pressable
              key={opt.key}
              onPress={() => handleSortSelect(opt.key)}
              style={[styles.sortOption, sortBy === opt.key && styles.sortOptionActive]}
            >
              <Text
                style={[styles.sortOptionText, sortBy === opt.key && styles.sortOptionTextActive]}
              >
                {opt.label}
              </Text>
              {sortBy === opt.key && <Ionicons name="checkmark" size={18} color={Colors.primary} />}
            </Pressable>
          ))}
        </View>
      )}

      {/* Assignment Grid */}
      <View style={styles.gridContainer}>
        <AssignmentGrid
          chores={activeChores}
          profiles={profiles}
          onToggleAssignment={handleToggleAssignment}
          showTimesAssigned={activeTab === 'request_only'}
          originalAssignments={originalAssignments}
        />
      </View>

      {/* Apply Button */}
      <View style={styles.applyContainer}>
        <Pressable
          onPress={handleApply}
          style={({ pressed }) => [styles.applyButton, pressed && styles.applyButtonPressed]}
        >
          <Ionicons name="checkmark-circle-outline" size={22} color={Colors.white} />
          <Text style={styles.applyButtonText}>Apply</Text>
        </Pressable>
      </View>

      {/* Toast */}
      <Toast
        message={toastMessage}
        type="success"
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />
    </SafeAreaView>
  );
}

// ===========================================================================
// Styles
// ===========================================================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // -- Header ---------------------------------------------------------------
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  headerButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...Typography.h3,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  newChoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
  newChoreButtonText: {
    ...Typography.buttonSmall,
    color: Colors.white,
  },

  // -- Tabs -----------------------------------------------------------------
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    marginHorizontal: Spacing.md,
    padding: 4,
  },
  tab: {
    flex: 1,
    height: 44,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: Colors.surface,
    ...Shadows.sm,
  } as ViewStyle,
  tabText: {
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  tabTextActive: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // -- Sort control ----------------------------------------------------------
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
    gap: Spacing.xs,
  },
  sortLabel: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: Spacing.xs,
  },
  sortButtonText: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.primary,
  },

  // -- Sort dropdown ---------------------------------------------------------
  sortDropdown: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    ...Shadows.md,
  } as ViewStyle,
  sortOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  sortOptionActive: {
    backgroundColor: `${Colors.primary}10`,
  },
  sortOptionText: {
    ...Typography.body,
    color: Colors.textPrimary,
  },
  sortOptionTextActive: {
    color: Colors.primary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // -- Grid container --------------------------------------------------------
  gridContainer: {
    flex: 1,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },

  // -- Apply button ----------------------------------------------------------
  applyContainer: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.background,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  applyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    height: 52,
  },
  applyButtonPressed: {
    opacity: 0.7,
  },
  applyButtonText: {
    ...Typography.button,
    color: Colors.white,
  },
});
