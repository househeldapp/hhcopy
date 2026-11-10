import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  ViewStyle,
  BackHandler,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Spacing, BorderRadius, Shadows, Layout } from '../../../src/constants';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import { AssignmentGrid } from '../../../src/components/chores';
import { ConfirmDialog, EmojiIcon, TextInput, Toast } from '../../../src/components/ui';
import { extractApiErrorMessage } from '../../../src/utils/apiErrorAlert';
import type { Chore, ChoreAssignment } from '../../../src/types';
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
  const updateChore = useChoreStore(s => s.updateChore);
  const profiles = useProfileStore(s => s.profiles);
  const loadProfileData = useProfileStore(s => s.load);

  // -- Local state ----------------------------------------------------------
  const [activeTab, setActiveTab] = useState<TabKey>('scheduled');
  const [sortBy, setSortBy] = useState<SortKey>('alpha');
  // Decision 5: client-side search over the active tab's chore list.
  const [searchQuery, setSearchQuery] = useState('');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  // The unsaved-changes guard parks the user's intended navigation here when
  // they have pending changes. Confirming the dialog runs it; cancelling
  // clears it. Storing a callback (rather than a boolean + duplicate handler
  // logic) lets every navigation trigger feed into the same dialog.
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  // -- Saved vs pending state for the 4-state assignment circles ----------
  // savedMap = committed-to-backend assignments (mirrors store's chore.assignments)
  // pendingMap = staged assignments. Tap mutates pendingMap only.
  // Apply diffs them and persists each changed chore via updateChore.
  const [savedMap, setSavedMap] = useState<Record<string, string[]>>({});
  const [pendingMap, setPendingMap] = useState<Record<string, string[]>>({});

  // Always refetch on mount so newly-created chores show up immediately.
  useEffect(() => {
    loadChoreData();
    if (profiles.length === 0) loadProfileData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hydrate savedMap + pendingMap from the store. Re-runs when chores reload
  // (e.g., after a successful Apply or when a new chore was just created).
  // We only re-seed pendingMap for chores not already tracked locally — that
  // way in-flight edits aren't clobbered by store reloads.
  useEffect(() => {
    const next: Record<string, string[]> = {};
    for (const c of chores) next[c.id] = c.assignments.map(a => a.profileId);
    setSavedMap(next);
    setPendingMap(prev => {
      const merged: Record<string, string[]> = { ...next };
      for (const id of Object.keys(prev)) {
        if (Object.prototype.hasOwnProperty.call(merged, id)) merged[id] = prev[id];
      }
      return merged;
    });
  }, [chores]);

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
  // Decision 5: narrow the visible list by name (assignment save logic is
  // keyed by chore id across the full set, so filtering display is safe).
  const choreQuery = searchQuery.trim().toLowerCase();
  const visibleChores = choreQuery
    ? activeChores.filter(c => c.name.toLowerCase().includes(choreQuery))
    : activeChores;

  // -- Pending diff helpers -------------------------------------------------
  const changedChoreIds = useMemo(() => {
    const changed: string[] = [];
    for (const id of Object.keys(pendingMap)) {
      const saved = savedMap[id] ?? [];
      const pending = pendingMap[id] ?? [];
      if (
        saved.length !== pending.length ||
        saved.some(p => !pending.includes(p)) ||
        pending.some(p => !saved.includes(p))
      ) {
        changed.push(id);
      }
    }
    return changed;
  }, [pendingMap, savedMap]);

  const pendingChangeCount = useMemo(() => {
    let count = 0;
    for (const id of changedChoreIds) {
      const saved = savedMap[id] ?? [];
      const pending = pendingMap[id] ?? [];
      for (const p of pending) if (!saved.includes(p)) count++;
      for (const p of saved) if (!pending.includes(p)) count++;
    }
    return count;
  }, [changedChoreIds, pendingMap, savedMap]);

  const hasPendingChanges = changedChoreIds.length > 0;

  // -- Unsaved-changes guard ------------------------------------------------
  // Single entry point for "user wants to navigate away from this screen".
  // If there are pending assignment changes, park the action and prompt;
  // otherwise just run it. Defined here (above the handlers) because every
  // navigation trigger threads through it.
  const guardNav = useCallback(
    (action: () => void) => {
      if (hasPendingChanges) {
        // useState callable shorthand stores () => action, not action itself,
        // so wrap it in another arrow.
        setPendingNavAction(() => action);
        return;
      }
      action();
    },
    [hasPendingChanges]
  );

  // -- Handlers -------------------------------------------------------------
  const handleToggleAssignment = useCallback((choreId: string, profileId: string) => {
    setPendingMap(prev => {
      const current = prev[choreId] ?? [];
      const next = current.includes(profileId)
        ? current.filter(id => id !== profileId)
        : [...current, profileId];
      return { ...prev, [choreId]: next };
    });
  }, []);

  const handleCreateChore = useCallback(() => {
    const href =
      activeTab === 'request_only'
        ? '/(admin)/chores/create?scheduleType=on_request'
        : '/(admin)/chores/create';
    guardNav(() => router.push(href as Href));
  }, [router, activeTab, guardNav]);

  const handleRequestChorePress = useCallback(
    (choreId: string) => {
      router.push({
        pathname: '/(admin)/requests/[choreId]/new',
        params: { choreId },
      } as unknown as Href);
    },
    [router]
  );

  // Build a full ChoreAssignment[] for a chore from its pending profile-id list.
  // Preserves existing rotationOrder / timesAssigned / lastAssigned for profiles
  // that were already assigned; new entries get reasonable defaults.
  const buildAssignmentsForChore = useCallback(
    (choreId: string, pendingIds: string[]): ChoreAssignment[] => {
      const chore = chores.find(c => c.id === choreId);
      if (!chore) return [];
      return pendingIds.map((profileId, index) => {
        const existing = chore.assignments.find(a => a.profileId === profileId);
        return (
          existing ?? {
            profileId,
            rotationOrder: index,
            timesAssigned: 0,
            lastAssigned: null,
          }
        );
      });
    },
    [chores]
  );

  // Optimistic Apply:
  //   1. Snapshot current savedMap (rollback target)
  //   2. Settle savedMap = pendingMap immediately so the grid + Apply button
  //      update without waiting on the network
  //   3. Show success toast right away (assume success — common case)
  //   4. Fire updateChore calls in parallel in the background
  //   5. On any rejection, roll back BOTH savedMap and pendingMap for the
  //      failed chores to the snapshot, and show an error toast naming them
  //
  // Snapshot is captured at tap time as a local const, so subsequent state
  // changes can't poison the rollback target.
  const handleApply = useCallback(() => {
    if (changedChoreIds.length === 0) return;
    const idsAtTap = changedChoreIds.slice();
    const snapshotSaved: Record<string, string[]> = {};
    for (const id of idsAtTap) {
      snapshotSaved[id] = (savedMap[id] ?? []).slice();
    }
    const payloads = idsAtTap.map(id => ({
      choreId: id,
      assignments: buildAssignmentsForChore(id, pendingMap[id] ?? []),
    }));

    // Optimistic settle: savedMap catches up to pendingMap for these chores.
    setSavedMap(prev => {
      const next = { ...prev };
      for (const id of idsAtTap) next[id] = (pendingMap[id] ?? []).slice();
      return next;
    });
    setToastMessage(`Saved ${idsAtTap.length} chore${idsAtTap.length === 1 ? '' : 's'}.`);
    setToastType('success');
    setToastVisible(true);

    // Background save — no await blocking the UI.
    void Promise.allSettled(
      payloads.map(({ choreId, assignments }) => updateChore(choreId, { assignments }))
    ).then(results => {
      const failedIds: string[] = [];
      const failureReasons: string[] = [];
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.status === 'rejected') {
          failedIds.push(idsAtTap[i]);
          // QA Wave 3 #16/#17: surface the backend's specific error detail
          // (e.g. "Assigned profile must belong to same household") instead
          // of just showing "failed". Generic fallback when backend gave
          // no useful body.
          const detail = extractApiErrorMessage(r.reason, '');
          if (detail) failureReasons.push(detail);
        }
      }
      if (failedIds.length === 0) return;
      // Roll back both maps for failed chores. snapshotSaved is the
      // pre-Apply baseline; both maps revert to it so the user sees their
      // original-saved state, not a half-staged middle.
      setSavedMap(prev => {
        const next = { ...prev };
        for (const id of failedIds) next[id] = snapshotSaved[id] ?? [];
        return next;
      });
      // Sweep S-20: back to the SAVED baseline — reverting to the pre-Apply
      // pending map left the cell showing "To Add" after a "Reverted" toast.
      setPendingMap(prev => {
        const next = { ...prev };
        for (const id of failedIds) next[id] = (snapshotSaved[id] ?? []).slice();
        return next;
      });
      const failedNames = failedIds.map(id => chores.find(c => c.id === id)?.name ?? id).join(', ');
      const uniqueReasons = Array.from(new Set(failureReasons));
      // Server details end in a period; don't print "blank.. Reverted".
      const reasonSuffix =
        uniqueReasons.length === 1 ? ` — ${uniqueReasons[0].replace(/\.+$/, '')}` : '';
      setToastMessage(`Failed to save: ${failedNames}${reasonSuffix}. Reverted.`);
      setToastType('error');
      setToastVisible(true);
    });
  }, [changedChoreIds, savedMap, pendingMap, chores, buildAssignmentsForChore, updateChore]);

  const handleSortSelect = useCallback((key: SortKey) => {
    setSortBy(key);
    setShowSortMenu(false);
  }, []);

  const requestBack = useCallback(() => {
    guardNav(() => router.back());
  }, [guardNav, router]);

  const handleDiscardConfirm = useCallback(() => {
    setPendingMap(() => {
      const reset: Record<string, string[]> = {};
      for (const c of chores) reset[c.id] = c.assignments.map(a => a.profileId);
      return reset;
    });
    const action = pendingNavAction;
    setPendingNavAction(null);
    action?.();
  }, [chores, pendingNavAction]);

  // Android hardware back button — feeds the same guard.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!hasPendingChanges) return false;
      setPendingNavAction(() => () => router.back());
      return true;
    });
    return () => sub.remove();
  }, [hasPendingChanges, router]);

  // =========================================================================
  // Render
  // =========================================================================
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={requestBack}
          style={styles.headerButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle} maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
          Assign Chores
        </Text>
        <Pressable onPress={handleCreateChore} style={styles.newChoreButton} hitSlop={8}>
          <Ionicons name="add-circle-outline" size={20} color={Colors.white} />
          <Text
            style={styles.newChoreButtonText}
            maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}
          >
            New Chore
          </Text>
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
              <Text
                style={[styles.tabText, isActive && styles.tabTextActive]}
                // Two-cell toggle: labels collided ("ScheduleOn-Requ") at large text.
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.7}
                maxFontSizeMultiplier={Layout.controlLabelMaxFontScale}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Search (decision 5) */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={18} color={Colors.textTertiary} />
        <TextInput
          bare
          style={styles.searchInput}
          placeholder="Search chores…"
          value={searchQuery}
          onChangeText={setSearchQuery}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {searchQuery.length > 0 && (
          <Pressable
            onPress={() => setSearchQuery('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
          </Pressable>
        )}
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
            chores={visibleChores}
            profiles={profiles}
            onToggleAssignment={handleToggleAssignment}
            showTimesAssigned={false}
            savedMap={savedMap}
            pendingMap={pendingMap}
          />
        </View>
      ) : (
        <ScrollView
          style={styles.listContainer}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        >
          {visibleChores.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="hand-left-outline" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>
                {choreQuery ? 'No matches' : 'No on-request chores yet'}
              </Text>
              <Text style={styles.emptyMessage}>
                {choreQuery ? 'Try a different search.' : 'Tap + New Chore to create one'}
              </Text>
            </View>
          ) : (
            visibleChores.map(chore => {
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

      {/* Apply Button — only on Scheduled tab AND only when pending changes
          differ from saved. Label shows the count of staged add+remove ops. */}
      {activeTab === 'scheduled' && hasPendingChanges && (
        <View style={styles.applyContainer}>
          <Pressable
            onPress={handleApply}
            style={({ pressed }) => [styles.applyButton, pressed && styles.applyButtonPressed]}
          >
            <Ionicons name="checkmark-circle-outline" size={22} color={Colors.white} />
            <Text style={styles.applyButtonText}>Apply ({pendingChangeCount})</Text>
          </Pressable>
        </View>
      )}

      {/* Toast */}
      <Toast
        message={toastMessage}
        type={toastType}
        visible={toastVisible}
        onHide={() => setToastVisible(false)}
      />

      {/* Unsaved-changes guard — single dialog handles every nav trigger
          (back arrow, hardware back, '+ New Chore' button, etc.) by way of
          the parked pendingNavAction. */}
      <ConfirmDialog
        visible={pendingNavAction !== null}
        title="Discard pending changes?"
        message={`You have ${pendingChangeCount} unsaved assignment change${pendingChangeCount === 1 ? '' : 's'}. Leaving will discard ${pendingChangeCount === 1 ? 'it' : 'them'}.`}
        confirmLabel="Discard"
        cancelLabel="Stay"
        destructive
        onConfirm={handleDiscardConfirm}
        onCancel={() => setPendingNavAction(null)}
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
    // Large text: "New Chore" wraps below rather than squeezing the title to one
    // letter per line ("A / ss / ig / n").
    flexWrap: 'wrap',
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
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: Layout.minReadableTextWidth,
    minWidth: Layout.minReadableTextWidth,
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
    fontFamily: 'Nunito_500Medium',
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
    minHeight: 44,
    paddingHorizontal: Spacing.xxs,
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
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  tabTextActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
  },

  // -- Sort control ----------------------------------------------------------
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    height: 44,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
    paddingVertical: 0,
  },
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
    fontFamily: 'Nunito_400Regular',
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
    fontFamily: 'Nunito_600SemiBold',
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
    fontFamily: 'Nunito_400Regular',
    color: Colors.textPrimary,
  },
  sortOptionTextActive: {
    color: Colors.primary,
    fontFamily: 'Nunito_600SemiBold',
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
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.textPrimary,
  },
  choreRowMeta: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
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
    fontFamily: 'Nunito_500Medium',
    color: Colors.textSecondary,
  },
  emptyMessage: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: 'Nunito_400Regular',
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
    fontFamily: 'Nunito_600SemiBold',
    color: Colors.white,
  },
});
