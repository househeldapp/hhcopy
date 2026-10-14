import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  View,
  ScrollView,
  StyleSheet,
  ViewStyle,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, Href } from 'expo-router';
import { format, isToday, isTomorrow, parseISO } from 'date-fns';

import { Colors, Spacing, BorderRadius, Shadows } from '../../../src/constants';
import {
  ConfirmDialog,
  EmptyState,
  IconButton,
  SegmentedToggle,
  TabHeader,
  Text,
} from '../../../src/components/ui';
import { ChoreCard, OverdueGroupCard } from '../../../src/components/chores';
import { useChoreStore, useProfileStore, useToastStore } from '../../../src/stores';
import { apiErrorAlert } from '../../../src/utils/apiErrorAlert';
import {
  getDisplayStatus,
  groupOverdueByChore,
  type DisplayStatus,
  type OverdueGroup,
} from '../../../src/stores/choreStore';

import type { ChoreInstance } from '../../../src/types';

// PERF-2: sections carry their precomputed overdue groups so the grouping
// runs inside the screen's useMemo (stable group identity for the memoized
// OverdueGroupCard) instead of on every render.
interface Section {
  title: string;
  data: ChoreInstance[];
  isOverdue?: boolean;
  overdueGroups?: OverdueGroup[];
}

type SubTab = 'today' | 'upcoming' | 'completed';
type SortMode = 'status' | 'room' | 'category';

const SUB_TABS: { value: SubTab; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
];

const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'status', label: 'By Status' },
  { value: 'room', label: 'By Room' },
  { value: 'category', label: 'By Category' },
];

// ---------------------------------------------------------------------------
// Grouping helpers
// ---------------------------------------------------------------------------

// CATCHUP-BATCH Part 2 (option b): a kid may batch-submit an overdue group
// only when its chore carries no proof requirement — photo/checklist chores
// keep the per-instance complete flow, whose proof gate (client + server)
// the batch must not bypass. A group is one chore, so the first instance
// speaks for all of them.
function isKidBatchable(group: OverdueGroup): boolean {
  const first = group.instances[0];
  return !!first && !first.requiresPhoto && first.checklist.length === 0;
}

function groupBy(instances: ChoreInstance[], key: 'room' | 'category') {
  const map = new Map<string, ChoreInstance[]>();
  for (const inst of instances) {
    const group = inst[key] || 'Other';
    if (!map.has(group)) map.set(group, []);
    map.get(group)!.push(inst);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([title, data]) => ({ title, data }));
}

const STATUS_ORDER: DisplayStatus[] = [
  'overdue',
  'incomplete',
  'upcoming',
  'awaiting_approval',
  'rejected',
  'approved',
];

const STATUS_LABELS: Record<DisplayStatus, string> = {
  overdue: 'Overdue',
  incomplete: 'Incomplete',
  upcoming: 'Upcoming',
  awaiting_approval: 'Pending',
  rejected: 'Rejected',
  approved: 'Complete',
  pending_request: 'Pending Request',
};

function groupByStatus(instances: ChoreInstance[]) {
  const map = new Map<DisplayStatus, ChoreInstance[]>();
  for (const inst of instances) {
    const ds = getDisplayStatus(inst);
    if (!map.has(ds)) map.set(ds, []);
    map.get(ds)!.push(inst);
  }
  return STATUS_ORDER.filter(s => map.has(s)).map(s => {
    const data = map.get(s)!.sort((a, b) => {
      const da = `${a.dueDate}T${a.dueTime}`;
      const db = `${b.dueDate}T${b.dueTime}`;
      return da.localeCompare(db);
    });
    return { title: `${STATUS_LABELS[s]} (${data.length})`, data, isOverdue: s === 'overdue' };
  });
}

function groupByDate(instances: ChoreInstance[]) {
  const map = new Map<string, ChoreInstance[]>();
  for (const inst of instances) {
    if (!map.has(inst.dueDate)) map.set(inst.dueDate, []);
    map.get(inst.dueDate)!.push(inst);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dateStr, data]) => {
      const parsed = parseISO(dateStr);
      let title: string;
      if (isToday(parsed)) title = 'Today';
      else if (isTomorrow(parsed)) title = 'Tomorrow';
      else title = format(parsed, 'EEEE, MMM d');
      return { title, data };
    });
}

// ---------------------------------------------------------------------------
// Progress bar
// ---------------------------------------------------------------------------

const ProgressBar: React.FC<{ completed: number; total: number }> = ({ completed, total }) => {
  const progress = total > 0 ? completed / total : 0;
  return (
    <View style={styles.progressTrack}>
      <View
        style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` } as ViewStyle]}
      />
    </View>
  );
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function MyChoresScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const loading = useChoreStore(s => s.loading);
  const loaded = useChoreStore(s => s.loaded);
  // Stale-while-revalidate: the spinner shows only while the store has NEVER
  // successfully loaded. Once `loaded` flips, focus refetches revalidate
  // silently behind the cached list — the old `length === 0` guard re-showed
  // the spinner on every focus for a genuinely-empty household.
  const isInitialLoad = loading && !loaded;
  // QA-6 Issue 6: explicit pull-to-refresh so a kid can force a refetch
  // (e.g. after a parent accepts their request) without relying solely on
  // the focus reload.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await useChoreStore.getState().loadFromApi();
    } finally {
      setRefreshing(false);
    }
  }, []);
  const activeTab = useChoreStore(s => s.activeTab);
  const setActiveTab = useChoreStore(s => s.setActiveTab);
  const sortBy = useChoreStore(s => s.sortBy);
  const setSortBy = useChoreStore(s => s.setSortBy);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);
  const getUpcomingInstances = useChoreStore(s => s.getUpcomingInstances);
  const getCompletedInstances = useChoreStore(s => s.getCompletedInstances);

  const isAdmin = activeProfile?.role === 'admin';
  const profileFilter = activeProfile?.id;

  // Reload on every focus so navigating back from chore-create / detail
  // shows fresh data without a manual refresh (symmetric-refresh rule) —
  // but never block render on it: cached data stays visible while the
  // refetch lands. Self-heal still admin-gated, and un-awaited: it's a
  // background repair that must not extend the loading window.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      const run = async () => {
        await useChoreStore.getState().loadFromApi();
        if (!cancelled && activeProfile?.role === 'admin') {
          void useChoreStore.getState().generateInstancesIfNeeded();
        }
      };

      run();

      return () => {
        cancelled = true;
      };
    }, [activeProfile?.role])
  );

  const todayInstances = useMemo(
    () => getTodayInstances(profileFilter),
    [getTodayInstances, profileFilter, choreInstances]
  );
  const upcomingInstances = useMemo(
    () => getUpcomingInstances(profileFilter),
    [getUpcomingInstances, profileFilter, choreInstances]
  );
  const completedInstances = useMemo(
    () => getCompletedInstances(profileFilter),
    [getCompletedInstances, profileFilter, choreInstances]
  );

  const approvedCount = todayInstances.filter(i => i.status === 'approved').length;
  const totalToday = todayInstances.length;

  // PERF-2: one stable handler shared by every card — a fresh per-card
  // closure here defeated ChoreCard's React.memo.
  const handleCardPress = useCallback(
    (instance: ChoreInstance) => {
      router.push(`/(app)/chores/${instance.id}` as Href);
    },
    [router]
  );

  // PR-CATCHUP: "you're all caught up?" — the popup is screen-owned so the
  // memoized OverdueGroupCard only receives a stable handler (PERF-2
  // discipline). CATCHUP-BATCH: parents bulk-COMPLETE (direct credit, option
  // d — implicit approval); kids bulk-SUBMIT (everything routes to parent
  // approval, proof-free chores only — option b).
  const bulkCompleteOverdue = useChoreStore(s => s.bulkCompleteOverdue);
  const bulkSubmitOverdue = useChoreStore(s => s.bulkSubmitOverdue);
  const [catchUpGroup, setCatchUpGroup] = useState<OverdueGroup | null>(null);
  const handleCatchUp = useCallback((group: OverdueGroup) => setCatchUpGroup(group), []);
  const handleConfirmCatchUp = useCallback(async () => {
    const group = catchUpGroup;
    if (!group) return;
    setCatchUpGroup(null);
    try {
      if (isAdmin) {
        const { credited, creditedPoints } = await bulkCompleteOverdue(
          group.instances.map(i => i.id)
        );
        // Option d: every instance direct-credits (queued is always 0), so
        // the toast only needs the credited figure — points shown when the
        // batch actually carried any (UR #6: latest-due-only).
        useToastStore
          .getState()
          .show(
            creditedPoints > 0
              ? `${credited} marked done (+${creditedPoints} pts)`
              : `${credited} marked done`,
            'success'
          );
      } else {
        // Catch-up revision (Bryson #2): the kid batch splits server-side —
        // no-approval chores auto-catch-up (direct credit), approval-required
        // ones still queue. Groups are per-chore so a real batch lands in one
        // bucket; the mixed line is a belt-and-braces fallback.
        const { queued, credited, creditedPoints } = await bulkSubmitOverdue(
          group.instances.map(i => i.id)
        );
        const doneLabel =
          creditedPoints > 0
            ? `${credited} marked done (+${creditedPoints} pts)`
            : `${credited} marked done`;
        useToastStore
          .getState()
          .show(
            credited > 0 && queued > 0
              ? `${doneLabel}, ${queued} sent for parent approval`
              : credited > 0
                ? doneLabel
                : `${queued} sent for parent approval`,
            'success'
          );
      }
    } catch (err) {
      apiErrorAlert(err, 'Could not catch up');
    }
  }, [catchUpGroup, bulkCompleteOverdue, bulkSubmitOverdue, isAdmin]);

  // PERF-2: section grouping (incl. the QA-9 #6+#7 overdue collapse) runs
  // only when the underlying instances or sort mode change, not on every
  // render. The time-derived overdue bucketing still recomputes on every
  // focus reload because loadFromApi replaces the instance objects.
  const todaySections = useMemo<Section[]>(() => {
    const sections: Section[] =
      sortBy === 'status'
        ? groupByStatus(todayInstances)
        : groupBy(todayInstances, sortBy === 'room' ? 'room' : 'category');
    return sections.map(s =>
      s.isOverdue ? { ...s, overdueGroups: groupOverdueByChore(s.data) } : s
    );
  }, [todayInstances, sortBy]);

  const upcomingSections = useMemo<Section[]>(
    () => groupByDate(upcomingInstances),
    [upcomingInstances]
  );

  const dateLabel = format(new Date(), 'EEEE, MMMM d');

  const renderSections = (sections: Section[]) => (
    <View style={styles.sectionStack}>
      {sections.map(section => (
        <View key={section.title}>
          <Text variant="h4" style={styles.sectionHeader}>
            {section.title}
          </Text>
          <View style={styles.cardList}>
            {section.overdueGroups
              ? // QA-9 #6+#7: collapse same-chore overdue instances into one
                // expandable row instead of a wall of duplicates.
                section.overdueGroups.map(group => (
                  <OverdueGroupCard
                    key={group.choreId}
                    group={group}
                    onCardPress={handleCardPress}
                    showAssignee={isAdmin}
                    // CATCHUP-BATCH Part 2: kids get the affordance too, but
                    // only on proof-free groups (option b) — photo/checklist
                    // chores keep the per-instance flow, which enforces proof.
                    onCatchUp={isAdmin || isKidBatchable(group) ? handleCatchUp : undefined}
                  />
                ))
              : section.data.map(instance => (
                  <ChoreCard
                    key={instance.id}
                    instance={instance}
                    onPress={handleCardPress}
                    showAssignee={isAdmin}
                  />
                ))}
          </View>
        </View>
      ))}
    </View>
  );

  const renderTodayContent = () => {
    if (todayInstances.length === 0) {
      return (
        <EmptyState
          icon="calendar-outline"
          title="No chores scheduled today"
          message="Enjoy your free day!"
        />
      );
    }

    const allDone = approvedCount === totalToday;
    if (allDone) {
      return (
        <View style={styles.centeredEmpty}>
          <EmptyState
            icon="checkmark-circle-outline"
            title="All done for today!"
            message={`You completed all ${totalToday} chores. Great job!`}
          />
        </View>
      );
    }

    const progress = (
      <View style={styles.progressCard}>
        <Text variant="bodySmall" color={Colors.textSecondary} style={styles.progressText}>
          {approvedCount} of {totalToday} complete
        </Text>
        <ProgressBar completed={approvedCount} total={totalToday} />
      </View>
    );

    return (
      // PR-FIX-7: gap so the first section header ("Overdue (N)") doesn't sit
      // flush under the progress card.
      <View style={styles.todayStack}>
        {progress}
        {renderSections(todaySections)}
      </View>
    );
  };

  const renderUpcomingContent = () => {
    if (upcomingInstances.length === 0) {
      return (
        <EmptyState
          icon="calendar-outline"
          title="Nothing scheduled this week"
          message="No upcoming chores for the next 7 days."
        />
      );
    }
    return renderSections(upcomingSections);
  };

  const renderCompletedContent = () => {
    if (completedInstances.length === 0) {
      return (
        <EmptyState
          icon="clipboard-outline"
          title="No history yet"
          message="Complete some chores to see your history here."
        />
      );
    }
    return (
      <View style={styles.cardList}>
        {completedInstances.map(instance => (
          <ChoreCard
            key={instance.id}
            instance={instance}
            onPress={handleCardPress}
            showAssignee={isAdmin}
          />
        ))}
      </View>
    );
  };

  const renderTabContent = () => {
    if (isInitialLoad) {
      return (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      );
    }
    switch (activeTab) {
      case 'today':
        return renderTodayContent();
      case 'upcoming':
        return renderUpcomingContent();
      case 'completed':
        return renderCompletedContent();
      default:
        return null;
    }
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[0, 2]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        <TabHeader />

        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroText}>
            <Text variant="h2">My Chores</Text>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              {dateLabel}
            </Text>
          </View>
          {!isAdmin && (
            <IconButton
              icon="add-circle-outline"
              size={40}
              color={Colors.primary}
              onPress={() => router.push('/(app)/chores/request' as Href)}
              accessibilityLabel="Request a chore"
            />
          )}
        </View>

        {/* Sticky filter region — sub-tabs + conditional sort */}
        <View style={styles.stickyFilters}>
          <SegmentedToggle options={SUB_TABS} value={activeTab} onChange={setActiveTab} size="sm" />
          {activeTab === 'today' && (
            <SegmentedToggle options={SORT_OPTIONS} value={sortBy} onChange={setSortBy} size="sm" />
          )}
        </View>

        {/* Content */}
        <View style={styles.contentArea}>{renderTabContent()}</View>
      </ScrollView>

      {/* PR-CATCHUP confirm. CATCHUP-BATCH copy split: the parent batch
          direct-credits everything (option d — no approval line, even for
          approval-required chores). Catch-up revision (Bryson #2): the kid
          batch only promises parent approval for approval-required groups —
          no-approval groups auto-catch-up. UR #6: no "points credited right
          away" promise — past-due backlogs only credit the latest-due
          instance. */}
      <ConfirmDialog
        visible={catchUpGroup !== null}
        title="You're all caught up?"
        message={
          catchUpGroup
            ? `Mark all ${catchUpGroup.instances.length} missed "${catchUpGroup.choreName}" as complete?` +
              (isAdmin || !catchUpGroup.instances[0]?.requiresApproval
                ? ''
                : " They'll be sent for parent approval.")
            : ''
        }
        confirmLabel="Mark all done"
        onConfirm={handleConfirmCatchUp}
        onCancel={() => setCatchUpGroup(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.lg,
    gap: Spacing.smPlus,
  },

  // Hero
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroText: {
    flexShrink: 1,
  },

  // Sticky filter region — opaque so scrolled content doesn't bleed through.
  stickyFilters: {
    backgroundColor: Colors.background,
    gap: Spacing.smPlus,
    paddingBottom: Spacing.xs,
  },

  // Content
  contentArea: {
    minHeight: 240,
  },
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionStack: {
    gap: Spacing.md,
  },
  todayStack: {
    gap: Spacing.md,
  },
  sectionHeader: {
    marginBottom: Spacing.xs,
  },
  cardList: {
    gap: Spacing.xs,
  },

  // Progress card
  progressCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  progressText: {
    marginBottom: Spacing.xs,
  },
  progressTrack: {
    height: 6,
    backgroundColor: Colors.border,
    borderRadius: BorderRadius.circle,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.circle,
  },

  centeredEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
  },
});
