import React, { useEffect, useMemo } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, ViewStyle, StatusBar } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, isToday, isTomorrow, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius } from '../../../src/constants';
import { EmptyState } from '../../../src/components/ui';
import { ChoreCard } from '../../../src/components/chores';
import { useChoreStore, useProfileStore } from '../../../src/stores';
import { getDisplayStatus, type DisplayStatus } from '../../../src/stores/choreStore';

import type { ChoreInstance } from '../../../src/types';

type SubTab = 'today' | 'upcoming' | 'completed';
type SortMode = 'status' | 'room' | 'category' | 'all';

// ---------------------------------------------------------------------------
// Progress Bar
// ---------------------------------------------------------------------------
const ProgressBar: React.FC<{ completed: number; total: number }> = ({ completed, total }) => {
  const progress = total > 0 ? completed / total : 0;
  return (
    <View style={progressStyles.track}>
      <View
        style={[progressStyles.fill, { width: `${Math.round(progress * 100)}%` } as ViewStyle]}
      />
    </View>
  );
};

const progressStyles = StyleSheet.create({
  track: {
    height: 8,
    backgroundColor: Colors.border,
    borderRadius: BorderRadius.circle,
    overflow: 'hidden',
  },
  fill: {
    height: 8,
    backgroundColor: Colors.success,
    borderRadius: BorderRadius.circle,
  },
});

// ---------------------------------------------------------------------------
// Segmented Control (Sub-tab bar)
// ---------------------------------------------------------------------------
const SegmentedControl: React.FC<{
  tabs: { key: SubTab; label: string }[];
  activeTab: SubTab;
  onTabChange: (tab: SubTab) => void;
}> = ({ tabs, activeTab, onTabChange }) => (
  <View style={segStyles.row}>
    {tabs.map(tab => {
      const isActive = tab.key === activeTab;
      return (
        <Pressable
          key={tab.key}
          onPress={() => onTabChange(tab.key)}
          style={[segStyles.pill, isActive && segStyles.pillActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: isActive }}
        >
          <Text style={[segStyles.pillText, isActive && segStyles.pillTextActive]}>
            {tab.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

const segStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.full,
    padding: 4,
    gap: 4,
  },
  pill: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: BorderRadius.full,
    minHeight: 44,
  },
  pillActive: {
    backgroundColor: Colors.primary,
  },
  pillText: {
    ...Typography.buttonSmall,
    color: Colors.textSecondary,
  },
  pillTextActive: {
    color: Colors.white,
  },
});

// ---------------------------------------------------------------------------
// Sort Pills
// ---------------------------------------------------------------------------
const SORT_OPTIONS: { key: SortMode; label: string }[] = [
  { key: 'status', label: 'By Status' },
  { key: 'room', label: 'By Room' },
  { key: 'category', label: 'By Category' },
  { key: 'all', label: 'All' },
];

const SortPills: React.FC<{
  active: SortMode;
  onChange: (mode: SortMode) => void;
}> = ({ active, onChange }) => (
  <View style={sortStyles.row}>
    {SORT_OPTIONS.map(opt => {
      const isActive = opt.key === active;
      return (
        <Pressable
          key={opt.key}
          onPress={() => onChange(opt.key)}
          style={[sortStyles.pill, isActive && sortStyles.pillActive]}
          accessibilityRole="tab"
          accessibilityState={{ selected: isActive }}
        >
          <Text style={[sortStyles.pillText, isActive && sortStyles.pillTextActive]}>
            {opt.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

const sortStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  pill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surface,
    minHeight: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillActive: {
    backgroundColor: Colors.primaryLight,
  },
  pillText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  pillTextActive: {
    color: Colors.white,
  },
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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
  // Sort groups by status order, within groups by dueDate+dueTime
  return STATUS_ORDER.filter(s => map.has(s)).map(s => {
    const data = map.get(s)!.sort((a, b) => {
      const da = `${a.dueDate}T${a.dueTime}`;
      const db = `${b.dueDate}T${b.dueTime}`;
      return da.localeCompare(db);
    });
    return { title: `${STATUS_LABELS[s]} (${data.length})`, data };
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
      if (isToday(parsed)) {
        title = 'Today';
      } else if (isTomorrow(parsed)) {
        title = 'Tomorrow';
      } else {
        title = format(parsed, 'EEEE, MMM d');
      }
      return { title, data };
    });
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), 'MMM d, h:mm a');
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Main Screen
// ---------------------------------------------------------------------------

export default function MyChoresScreen() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const load = useChoreStore(s => s.load);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const activeTab = useChoreStore(s => s.activeTab);
  const setActiveTab = useChoreStore(s => s.setActiveTab);
  const sortBy = useChoreStore(s => s.sortBy);
  const setSortBy = useChoreStore(s => s.setSortBy);
  const getTodayInstances = useChoreStore(s => s.getTodayInstances);
  const getUpcomingInstances = useChoreStore(s => s.getUpcomingInstances);
  const getCompletedInstances = useChoreStore(s => s.getCompletedInstances);

  const isAdmin = activeProfile?.role === 'admin';
  const profileFilter = activeProfile?.id;

  useEffect(() => {
    load();
  }, [load]);

  // ---- Data ----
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

  // ---- Progress stats (Today tab) ----
  const approvedCount = todayInstances.filter(i => i.status === 'approved').length;
  const totalToday = todayInstances.length;

  // ---- Navigation helper ----
  const handleCardPress = (instance: ChoreInstance) => {
    router.push(`/(app)/chores/${instance.id}` as Href);
  };

  // ---- Render content per tab ----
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

    if (sortBy === 'status' || sortBy === 'room' || sortBy === 'category') {
      const sections =
        sortBy === 'status'
          ? groupByStatus(todayInstances)
          : groupBy(todayInstances, sortBy === 'room' ? 'room' : 'category');
      return (
        <View>
          {/* Progress summary */}
          <View style={styles.progressSection}>
            <Text style={styles.progressText}>
              {approvedCount} of {totalToday} complete
            </Text>
            <ProgressBar completed={approvedCount} total={totalToday} />
          </View>

          {sections.map(section => (
            <View key={section.title} style={styles.groupSection}>
              <Text style={styles.groupHeader}>{section.title}</Text>
              <View style={styles.cardList}>
                {section.data.map(instance => (
                  <ChoreCard
                    key={instance.id}
                    instance={instance}
                    onPress={() => handleCardPress(instance)}
                    showAssignee={isAdmin}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      );
    }

    // Flat list (sort="all")
    return (
      <View>
        <View style={styles.progressSection}>
          <Text style={styles.progressText}>
            {approvedCount} of {totalToday} complete
          </Text>
          <ProgressBar completed={approvedCount} total={totalToday} />
        </View>
        <View style={styles.cardList}>
          {todayInstances.map(instance => (
            <ChoreCard
              key={instance.id}
              instance={instance}
              onPress={() => handleCardPress(instance)}
              showAssignee={isAdmin}
            />
          ))}
        </View>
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

    const sections = groupByDate(upcomingInstances);
    return (
      <View>
        {sections.map(section => (
          <View key={section.title} style={styles.groupSection}>
            <Text style={styles.groupHeader}>{section.title}</Text>
            <View style={styles.cardList}>
              {section.data.map(instance => (
                <ChoreCard
                  key={instance.id}
                  instance={instance}
                  onPress={() => handleCardPress(instance)}
                  showAssignee={isAdmin}
                />
              ))}
            </View>
          </View>
        ))}
      </View>
    );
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
          <Pressable
            key={instance.id}
            style={({ pressed }) => [styles.completedCard, pressed && styles.pressed]}
            onPress={() => handleCardPress(instance)}
          >
            <View style={styles.completedRow}>
              <View style={styles.completedLeft}>
                <Text style={styles.completedName} numberOfLines={1}>
                  {instance.choreName}
                </Text>
                <Text style={styles.completedTimestamp}>
                  {formatTimestamp(instance.completedAt)}
                </Text>
              </View>
              <View style={styles.completedRight}>
                <Text style={styles.completedPoints}>+{instance.rewardPoints} pts</Text>
                {instance.status === 'approved' && (
                  <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
                )}
                {instance.status === 'rejected' && (
                  <Ionicons name="close-circle" size={20} color={Colors.error} />
                )}
              </View>
            </View>
          </Pressable>
        ))}
      </View>
    );
  };

  const renderTabContent = () => {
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
      <StatusBar barStyle="dark-content" />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>My Chores</Text>
          <View style={styles.headerActions}>
            {!isAdmin && (
              <Pressable
                onPress={() => router.push('/(app)/chores/request' as Href)}
                style={styles.gearButton}
                accessibilityLabel="Request a chore"
                accessibilityRole="button"
              >
                <Ionicons name="hand-left-outline" size={22} color={Colors.primary} />
              </Pressable>
            )}
            {isAdmin && (
              <Pressable
                onPress={() => router.push('/(admin)' as Href)}
                style={styles.gearButton}
                accessibilityLabel="Admin settings"
                accessibilityRole="button"
              >
                <Ionicons name="settings-outline" size={22} color={Colors.textSecondary} />
              </Pressable>
            )}
          </View>
        </View>

        {/* Sub-tab bar */}
        <SegmentedControl
          tabs={[
            { key: 'today', label: 'Today' },
            { key: 'upcoming', label: 'Upcoming' },
            { key: 'completed', label: 'Completed' },
          ]}
          activeTab={activeTab}
          onTabChange={setActiveTab}
        />

        {/* Sort controls (only for Today tab) */}
        {activeTab === 'today' && <SortPills active={sortBy} onChange={setSortBy} />}

        {/* Tab content */}
        <View style={styles.contentArea}>{renderTabContent()}</View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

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
    paddingBottom: Spacing.lg,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
  },
  headerTitle: {
    ...Typography.h2,
    color: Colors.textPrimary,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  gearButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.circle,
  },

  // Content area below tabs
  contentArea: {
    marginTop: Spacing.md,
    minHeight: 300,
  },

  // Progress section (Today tab)
  progressSection: {
    marginBottom: Spacing.md,
  },
  progressText: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },

  // Card list
  cardList: {
    gap: Spacing.xs,
  },

  // Group sections (room/category/date headers)
  groupSection: {
    marginBottom: Spacing.md,
  },
  groupHeader: {
    ...Typography.h4,
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },

  // Centered empty state wrapper
  centeredEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xl,
  },

  // Completed tab cards
  completedCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    minHeight: 44,
  },
  pressed: {
    opacity: 0.85,
  },
  completedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  completedLeft: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  completedName: {
    ...Typography.bodyLarge,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  completedTimestamp: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  completedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  completedPoints: {
    ...Typography.caption,
    color: Colors.secondary,
  },
});
