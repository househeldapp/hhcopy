import React, { useMemo, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import { format, addDays, startOfWeek, isToday, isSameDay } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import type { ChoreInstance } from '../../types';

// ---------------------------------------------------------------------------
// Time grouping
// ---------------------------------------------------------------------------

type TimeGroup = 'morning' | 'afternoon' | 'evening' | 'anytime';

function getTimeGroup(dueTime: string | undefined): TimeGroup {
  if (!dueTime || dueTime === '23:59') return 'anytime';
  const hour = parseInt(dueTime.split(':')[0], 10);
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

const TIME_GROUPS: { key: TimeGroup; label: string; emoji: string }[] = [
  { key: 'morning', label: 'MORNING', emoji: '\u{1F305}' },
  { key: 'afternoon', label: 'AFTERNOON', emoji: '\u{2600}\u{FE0F}' },
  { key: 'evening', label: 'EVENING', emoji: '\u{1F319}' },
  { key: 'anytime', label: 'ANYTIME', emoji: '\u{23F0}' },
];

const DAY_ABBREVS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CalendarWeekView() {
  const router = useRouter();

  const selectedDate = useCalendarStore(s => s.selectedDate);
  const navigateWeek = useCalendarStore(s => s.navigateWeek);
  const setSelectedDate = useCalendarStore(s => s.setSelectedDate);
  const selectedProfileIds = useCalendarStore(s => s.selectedProfileIds);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const completeChore = useChoreStore(s => s.completeChore);
  const profiles = useProfileStore(s => s.profiles);

  const selected = useMemo(() => new Date(selectedDate + 'T00:00:00'), [selectedDate]);
  const weekStart = useMemo(() => startOfWeek(selected, { weekStartsOn: 0 }), [selected]);
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const monthLabel = useMemo(() => {
    const first = weekDays[0];
    const last = weekDays[6];
    if (first.getMonth() === last.getMonth()) return format(first, 'MMMM yyyy');
    return `${format(first, 'MMM')} - ${format(last, 'MMM yyyy')}`;
  }, [weekDays]);

  const dayInstances = useMemo(() => {
    let instances = choreInstances.filter(ci => ci.dueDate === selectedDate);
    if (selectedProfileIds.length > 0) {
      instances = instances.filter(ci => selectedProfileIds.includes(ci.assignedTo));
    }
    return instances;
  }, [selectedDate, choreInstances, selectedProfileIds]);

  const grouped = useMemo(() => {
    const groups: Record<TimeGroup, ChoreInstance[]> = {
      morning: [],
      afternoon: [],
      evening: [],
      anytime: [],
    };
    for (const ci of dayInstances) {
      groups[getTimeGroup(ci.dueTime)].push(ci);
    }
    return groups;
  }, [dayInstances]);

  const handleQuickComplete = useCallback(
    (instanceId: string) => {
      completeChore(instanceId, {}, []);
    },
    [completeChore]
  );

  const activeProfile = useProfileStore(s => s.activeProfile);
  const isAdmin = activeProfile?.role === 'admin';

  const handleChorePress = useCallback(
    (instanceId: string, assignedTo: string) => {
      const isOwn = assignedTo === activeProfile?.id;
      if (!isAdmin && !isOwn) return;
      router.push(`/(app)/chores/${instanceId}` as Href);
    },
    [router, activeProfile?.id, isAdmin]
  );

  const getAssigneeName = (profileId: string) => {
    return profiles.find(p => p.id === profileId)?.name ?? 'Unknown';
  };

  return (
    <View style={styles.container}>
      {/* Month label + nav arrows */}
      <View style={styles.navRow}>
        <Pressable
          onPress={() => navigateWeek(-1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Previous week"
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={22} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.monthLabel}>{monthLabel}</Text>
        <Pressable
          onPress={() => navigateWeek(1)}
          style={styles.navButton}
          accessibilityRole="button"
          accessibilityLabel="Next week"
          hitSlop={8}
        >
          <Ionicons name="chevron-forward" size={22} color={Colors.textPrimary} />
        </Pressable>
      </View>

      {/* Week day strip */}
      <View style={styles.weekStrip}>
        {weekDays.map((day, index) => {
          const todayDay = isToday(day);
          const isSelected = isSameDay(day, selected);
          const dateStr = format(day, 'yyyy-MM-dd');

          return (
            <Pressable
              key={index}
              style={styles.dayColumn}
              onPress={() => setSelectedDate(dateStr)}
              accessibilityRole="button"
              accessibilityLabel={format(day, 'EEEE, MMMM d')}
            >
              <Text style={[styles.dayAbbrev, isSelected && styles.dayAbbrevSelected]}>
                {DAY_ABBREVS[index]}
              </Text>
              <View
                style={[
                  styles.dateCircle,
                  todayDay && !isSelected && styles.dateCircleToday,
                  isSelected && styles.dateCircleSelected,
                ]}
              >
                <Text
                  style={[
                    styles.dateNumber,
                    todayDay && !isSelected && styles.dateNumberToday,
                    isSelected && styles.dateNumberSelected,
                  ]}
                >
                  {format(day, 'd')}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Chore list grouped by time */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {dayInstances.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="calendar-outline" size={40} color={Colors.textTertiary} />
            <Text style={styles.emptyText}>No chores for this day</Text>
          </View>
        ) : (
          TIME_GROUPS.map(group => {
            const items = grouped[group.key];
            if (items.length === 0) return null;

            return (
              <View key={group.key} style={styles.groupSection}>
                {/* Group header */}
                <View style={styles.groupHeader}>
                  <Text style={styles.groupEmoji}>{group.emoji}</Text>
                  <Text style={styles.groupLabel}>{group.label}</Text>
                  <View style={styles.groupBadge}>
                    <Text style={styles.groupBadgeText}>{items.length}</Text>
                  </View>
                </View>

                {/* Chore cards */}
                {items.map(ci => {
                  const assigneeName = getAssigneeName(ci.assignedTo);
                  const subtitle = [ci.room, assigneeName].filter(Boolean).join(' · ');
                  const isApproved = ci.status === 'approved';
                  const isAwaiting = ci.status === 'awaiting_approval';
                  const isComplete = isApproved || isAwaiting;

                  return (
                    <View key={ci.id} style={styles.choreCard}>
                      {/* Tappable area for navigation (icon + name) */}
                      <Pressable
                        style={styles.choreCardTappable}
                        onPress={() => handleChorePress(ci.id, ci.assignedTo)}
                        accessibilityRole="button"
                        accessibilityLabel={`${ci.choreName}, ${ci.status}`}
                      >
                        {/* Left: icon */}
                        <View style={styles.choreIconContainer}>
                          {ci.icon ? (
                            <Text style={styles.choreIconEmoji}>{ci.icon}</Text>
                          ) : (
                            <Ionicons
                              name="checkbox-outline"
                              size={22}
                              color={Colors.textSecondary}
                            />
                          )}
                        </View>

                        {/* Center: name + subtitle */}
                        <View style={styles.choreInfo}>
                          <Text style={styles.choreName} numberOfLines={1}>
                            {ci.choreName}
                          </Text>
                          {subtitle ? (
                            <Text style={styles.choreSubtitle} numberOfLines={1}>
                              {subtitle}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>

                      {/* Right: completion circle (separate tap zone) */}
                      <View style={styles.choreRight}>
                        <Pressable
                          style={[
                            styles.completionCircle,
                            isApproved && styles.completionCircleApproved,
                            isAwaiting && styles.completionCircleAwaiting,
                          ]}
                          onPress={() => {
                            if (!isComplete) handleQuickComplete(ci.id);
                          }}
                          accessibilityRole="checkbox"
                          accessibilityLabel={
                            isApproved
                              ? 'Approved'
                              : isAwaiting
                                ? 'Awaiting approval'
                                : 'Mark complete'
                          }
                          hitSlop={12}
                        >
                          {isApproved && (
                            <Ionicons name="checkmark" size={14} color={Colors.white} />
                          )}
                          {isAwaiting && (
                            <Ionicons name="hourglass-outline" size={14} color={Colors.white} />
                          )}
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
  },

  // Nav row
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    marginBottom: 4,
  },
  navButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },

  // Week strip
  weekStrip: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  dayColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  dayAbbrev: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
  },
  dayAbbrevSelected: {
    color: Colors.primaryDark,
    fontFamily: Typography.fontFamily.semiBold,
  },
  dateCircle: {
    width: 30,
    height: 30,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCircleToday: {
    backgroundColor: Colors.primary,
  },
  dateCircleSelected: {
    backgroundColor: Colors.primaryDark,
  },
  dateNumber: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.medium,
    color: Colors.textPrimary,
  },
  dateNumberToday: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
  },
  dateNumberSelected: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
  },

  // Scroll
  scrollContent: {
    paddingHorizontal: Spacing.xs,
    paddingBottom: Spacing.lg,
  },

  // Empty state
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: Spacing.xl,
    gap: Spacing.xs,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },

  // Time group
  groupSection: {
    marginBottom: Spacing.sm,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    marginBottom: 4,
  },
  groupEmoji: {
    fontSize: 14,
    lineHeight: 18,
  },
  groupLabel: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
    flex: 1,
    letterSpacing: 0.5,
  },
  groupBadge: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.circle,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupBadgeText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.semiBold,
  },

  // Chore card
  choreCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingRight: Spacing.sm,
  },
  choreCardTappable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.sm,
    paddingVertical: 10,
    marginBottom: 8,
    gap: Spacing.xs,
    ...Shadows.sm,
  },
  choreIconContainer: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choreIconEmoji: {
    fontSize: 20,
    lineHeight: 24,
    fontFamily: 'System',
  },
  choreInfo: {
    flex: 1,
    gap: 2,
  },
  choreName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  choreSubtitle: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  choreRight: {
    alignItems: 'center',
    gap: 6,
  },
  pointsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  pointsText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    fontFamily: Typography.fontFamily.medium,
  },
  completionCircle: {
    width: 26,
    height: 26,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  completionCircleApproved: {
    backgroundColor: Colors.success,
    borderColor: Colors.success,
  },
  completionCircleAwaiting: {
    backgroundColor: Colors.info,
    borderColor: Colors.info,
  },
});
