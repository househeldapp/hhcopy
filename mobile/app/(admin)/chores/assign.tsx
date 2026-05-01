import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import { AssignmentGrid } from '../../../src/components/chores';
import { EmojiIcon, Toast } from '../../../src/components/ui';
import type { Chore } from '../../../src/types';
import type { Href } from 'expo-router';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
type TabKey = 'scheduled' | 'request_only';
type SortKey = 'alpha' | 'recently_used' | 'room' | 'category';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'scheduled', label: 'Scheduled' },
  { key: 'request_only', label: 'On-Request' },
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
  const choreInstances = useChoreStore(s => s.choreInstances);
  const loadChoreData = useChoreStore(s => s.load);
  const toggleAssignment = useChoreStore(s => s.toggleAssignment);
  const profiles = useProfileStore(s => s.profiles);
  const loadProfileData = useProfileStore(s => s.load);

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

  // Always refetch on mount so newly-created chores show up immediately.
  useEffect(() => {
    loadChoreData();
    if (profiles.length === 0) loadProfileData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // -- Derived data ---------------------------------------------------------
  const scheduledChores = useMemo(() => {
    const filtered = chores.filter(c => c.isActive && c.scheduleType === 'recurring');
    return sortChores(filtered, sortBy);
  }, [chores, sortBy]);

  const requestOnlyChores = useMemo(() => {
    const filtered = chores.filter(c => c.isActive && c.scheduleType === 'on_request');
    return sortChores(filtered, sortBy);
  }, [chores, sortBy]);

  const completionCountsByChore = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ci of choreInstances) {
      if (ci.status === 'approved') counts[ci.choreId] = (counts[ci.choreId] ?? 0) + 1;
    }
    return counts;
  }, [choreInstances]);

  const activeChores = activeTab === 'scheduled' ? scheduledChores : requestOnlyChores;

  // -- Handlers -------------------------------------------------------------
  const handleToggleAssignment = useCallback(
    (choreId: string, profileId: string) => {
      toggleAssignment(choreId, profileId);
    },
    [toggleAssignment]
  );

  const handleCreateChore = useCallback(() => {
    const href =
      activeTab === 'request_only'
        ? '/(admin)/chores/create?scheduleType=on_request'
        : '/(admin)/chores/create';
    router.push(href as Href);
  }, [router, activeTab]);

  const handleRequestChorePress = useCallback(
    (choreId: string) => {
      router.push({
        pathname: '/(admin)/requests/[choreId]/new',
        params: { choreId },
      } as unknown as Href);
    },
    [router]
  );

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
                setSortBy('alpha');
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

      {/* Body — grid for Scheduled, list for On-Request */}
      {activeTab === 'scheduled' ? (
        <View style={styles.gridContainer}>
          <AssignmentGrid
            chores={activeChores}
            profiles={profiles}
            onToggleAssignment={handleToggleAssignment}
            showTimesAssigned={false}
            originalAssignments={originalAssignments}
          />
        </View>
      ) : (
        <ScrollView
          style={styles.listContainer}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {requestOnlyChores.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>No on-request chores yet</Text>
              <Text style={styles.emptyMessage}>Tap + New Chore to create one</Text>
            </View>
          ) : (
            requestOnlyChores.map(chore => {
              const count = completionCountsByChore[chore.id] ?? 0;
              const countLabel =
                count === 0
                  ? 'Not yet completed'
                  : `Completed ${count} time${count === 1 ? '' : 's'} by family`;
              return (
                <Pressable
                  key={chore.id}
                  onPress={() => handleRequestChorePress(chore.id)}
                  style={({ pressed }) => [styles.choreRow, pressed && styles.choreRowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Request ${chore.name}. ${countLabel}.`}
                >
                  {chore.icon ? (
                    <EmojiIcon
                      emoji={chore.icon}
                      size="sm"
                      containerBg={Colors.surfaceSecondary}
                      containerRadius="md"
                    />
                  ) : (
                    <View style={styles.choreRowIconFallback}>
                      <Ionicons name="hand-left" size={20} color={Colors.primary} />
                    </View>
                  )}
                  <View style={styles.choreRowText}>
                    <Text style={styles.choreRowName} numberOfLines={1}>
                      {chore.name}
                    </Text>
                    <Text style={styles.choreRowMeta} numberOfLines={1}>
                      {countLabel}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                </Pressable>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Apply Button — only meaningful for Scheduled (assignment edits) */}
      {activeTab === 'scheduled' && (
        <View style={styles.applyContainer}>
          <Pressable
            onPress={handleApply}
            style={({ pressed }) => [styles.applyButton, pressed && styles.applyButtonPressed]}
          >
            <Ionicons name="checkmark-circle-outline" size={22} color={Colors.white} />
            <Text style={styles.applyButtonText}>Apply</Text>
          </Pressable>
        </View>
      )}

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
    fontSize: 20,
    lineHeight: 28,
    fontFamily: 'Inter_600SemiBold',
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
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Inter_500Medium',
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
    fontSize: 14,
    lineHeight: 18,
    fontFamily: 'Inter_500Medium',
    color: Colors.textSecondary,
  },
  tabTextActive: {
    color: Colors.primary,
    fontFamily: 'Inter_600SemiBold',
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
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Inter_400Regular',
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
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Inter_600SemiBold',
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
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Inter_400Regular',
    color: Colors.textPrimary,
  },
  sortOptionTextActive: {
    color: Colors.primary,
    fontFamily: 'Inter_600SemiBold',
  },

  // -- Grid container --------------------------------------------------------
  gridContainer: {
    flex: 1,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },

  // -- On-Request list -------------------------------------------------------
  listContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xl,
    gap: Spacing.sm,
  },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    gap: Spacing.sm,
    minHeight: 64,
    ...Shadows.sm,
  } as ViewStyle,
  choreRowPressed: {
    opacity: 0.7,
  },
  choreRowIconFallback: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choreRowText: {
    flex: 1,
    minWidth: 0,
  },
  choreRowName: {
    fontSize: 16,
    lineHeight: 22,
    fontFamily: 'Inter_600SemiBold',
    color: Colors.textPrimary,
  },
  choreRowMeta: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Inter_400Regular',
    color: Colors.textSecondary,
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.xs,
  },
  emptyTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Inter_500Medium',
    color: Colors.textSecondary,
  },
  emptyMessage: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Inter_400Regular',
    color: Colors.textTertiary,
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
    fontSize: 16,
    lineHeight: 20,
    fontFamily: 'Inter_600SemiBold',
    color: Colors.white,
  },
});
