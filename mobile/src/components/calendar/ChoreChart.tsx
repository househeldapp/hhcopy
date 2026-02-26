import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  Dimensions,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, addDays, eachDayOfInterval, isSameDay, isToday } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import type { Chore, ChoreInstance, Profile } from '../../types';

// ---------------------------------------------------------------------------
// Profile color map
// ---------------------------------------------------------------------------

const PROFILE_COLORS: Record<string, string> = {
  'p-001': '#ec4899',
  'p-002': '#2563EB',
  'p-003': '#f59e0b',
  'p-004': '#22c55e',
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const LEFT_COL_WIDTH = 120;
const ROW_HEIGHT = 44;
const HEADER_ROW_HEIGHT = 44;
const DATE_HEADER_HEIGHT = 48;
const DOT_SIZE = 22;

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getProfileColor(profileId: string): string {
  return PROFILE_COLORS[profileId] ?? Colors.textTertiary;
}

function getInitials(name: string): string {
  return name
    .split(' ')
    .map(w => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

/** Renders effort dots (1-3) for a chore. */
function EffortIndicator({ level }: { level: number }) {
  return (
    <View style={effortStyles.container}>
      {[1, 2, 3].map(i => (
        <View
          key={i}
          style={[effortStyles.dot, i <= level ? effortStyles.dotFilled : effortStyles.dotEmpty]}
        />
      ))}
    </View>
  );
}

const effortStyles = StyleSheet.create({
  container: { flexDirection: 'row', gap: 2 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  dotFilled: { backgroundColor: Colors.primary },
  dotEmpty: { backgroundColor: Colors.border },
});

/** A small inline avatar circle. */
function MiniAvatar({ name, profileId }: { name: string; profileId: string }) {
  const color = getProfileColor(profileId);
  return (
    <View style={[avatarStyles.circle, { backgroundColor: color }]}>
      <Text style={avatarStyles.text}>{getInitials(name)}</Text>
    </View>
  );
}

const avatarStyles = StyleSheet.create({
  circle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: {
    color: Colors.white,
    fontSize: 10,
    fontFamily: Typography.fontFamily.bold,
  },
});

// ---------------------------------------------------------------------------
// Dot cell: represents one chore instance on a date
// ---------------------------------------------------------------------------

interface DotCellProps {
  instance: ChoreInstance | undefined;
  cellWidth: number;
}

function DotCell({ instance, cellWidth }: DotCellProps) {
  if (!instance) {
    return <View style={[dotStyles.cell, { width: cellWidth }]} />;
  }

  const isCompleted = instance.status === 'approved' || instance.status === 'awaiting_approval';

  return (
    <View style={[dotStyles.cell, { width: cellWidth }]}>
      {isCompleted ? (
        <View style={[dotStyles.filledDot, { backgroundColor: Colors.success }]}>
          <Ionicons name="checkmark" size={12} color={Colors.white} />
        </View>
      ) : (
        <View style={dotStyles.emptyDot} />
      )}
    </View>
  );
}

const dotStyles = StyleSheet.create({
  cell: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyDot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    borderWidth: 2,
    borderColor: Colors.border,
    backgroundColor: 'transparent',
  },
  filledDot: {
    width: DOT_SIZE,
    height: DOT_SIZE,
    borderRadius: DOT_SIZE / 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

// ---------------------------------------------------------------------------
// ChoreChart Component
// ---------------------------------------------------------------------------

export function ChoreChart() {
  const chartZoom = useCalendarStore(s => s.chartZoom);
  const groupBy = useCalendarStore(s => s.groupBy);
  const selectedDate = useCalendarStore(s => s.selectedDate);
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const profiles = useProfileStore(s => s.profiles);

  // Collapse state: key = section id (profile id or chore id)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // Scroll sync refs
  const headerScrollRef = useRef<ScrollView>(null);
  const bodyScrollRef = useRef<ScrollView>(null);

  // Date range
  const startDate = useMemo(() => {
    const d = new Date(selectedDate + 'T00:00:00');
    return d;
  }, [selectedDate]);

  const days = useMemo(
    () =>
      eachDayOfInterval({
        start: startDate,
        end: addDays(startDate, chartZoom - 1),
      }),
    [startDate, chartZoom]
  );

  // Cell width based on zoom
  const gridWidth = SCREEN_WIDTH - LEFT_COL_WIDTH;
  const cellWidth = Math.max(gridWidth / chartZoom, 32);
  const totalGridWidth = cellWidth * chartZoom;

  // Instance lookup: date -> profileId -> choreId -> instance
  const instanceMap = useMemo(() => {
    const map: Record<string, Record<string, Record<string, ChoreInstance>>> = {};
    for (const ci of choreInstances) {
      if (!map[ci.dueDate]) map[ci.dueDate] = {};
      if (!map[ci.dueDate][ci.assignedTo]) map[ci.dueDate][ci.assignedTo] = {};
      map[ci.dueDate][ci.assignedTo][ci.choreId] = ci;
    }
    return map;
  }, [choreInstances]);

  // Find instance for a given date, profileId, choreId
  const findInstance = useCallback(
    (date: Date, profileId: string, choreId: string): ChoreInstance | undefined => {
      const dateStr = format(date, 'yyyy-MM-dd');
      return instanceMap[dateStr]?.[profileId]?.[choreId];
    },
    [instanceMap]
  );

  // Toggle collapse for a section
  const toggleCollapse = useCallback((sectionId: string) => {
    setCollapsed(prev => ({ ...prev, [sectionId]: !prev[sectionId] }));
  }, []);

  // Sync horizontal scroll between header and body
  const handleBodyScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const x = event.nativeEvent.contentOffset.x;
    headerScrollRef.current?.scrollTo({ x, animated: false });
  }, []);

  // Build sections based on groupBy mode
  const sections = useMemo(() => {
    // Use 'child' mode when groupBy is 'child' or 'all'
    const mode = groupBy === 'chore' ? 'chore' : 'child';

    if (mode === 'child') {
      // Group by child: each profile section contains their assigned chores
      return profiles.map(profile => {
        const assignedChores = chores.filter(c =>
          c.assignments.some(a => a.profileId === profile.id)
        );
        return {
          id: profile.id,
          type: 'child' as const,
          profile,
          chores: assignedChores,
        };
      });
    }

    // Group by chore: each chore section contains its assigned profiles
    return chores
      .filter(c => c.assignments.length > 0)
      .map(chore => {
        const assignedProfiles = profiles.filter(p =>
          chore.assignments.some(a => a.profileId === p.id)
        );
        return {
          id: chore.id,
          type: 'chore' as const,
          chore,
          profiles: assignedProfiles,
        };
      });
  }, [groupBy, profiles, chores]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <View style={styles.container}>
      {/* Fixed header row: left label + scrollable dates */}
      <View style={styles.headerRow}>
        {/* Corner cell */}
        <View style={styles.cornerCell}>
          <Text style={styles.cornerText}>{groupBy === 'chore' ? 'Chore' : 'Person'}</Text>
        </View>

        {/* Scrollable date headers */}
        <ScrollView
          ref={headerScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEnabled={false}
          style={styles.headerScroll}
          contentContainerStyle={{ width: totalGridWidth }}
        >
          {days.map(day => {
            const today = isToday(day);
            return (
              <View
                key={day.toISOString()}
                style={[styles.dateCell, { width: cellWidth }, today && styles.dateCellToday]}
              >
                <Text style={[styles.dateDayNum, today && styles.dateDayNumToday]}>
                  {format(day, 'd')}
                </Text>
                <Text style={[styles.dateDayAbbr, today && styles.dateDayAbbrToday]}>
                  {format(day, 'EEE')}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>

      {/* Body: pinned left column + scrollable grid */}
      <ScrollView
        style={styles.bodyVertical}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        <View style={styles.bodyRow}>
          {/* Pinned left column */}
          <View style={styles.leftColumn}>
            {sections.map(section => {
              const isExpanded = !collapsed[section.id];

              if (section.type === 'child') {
                const { profile, chores: assignedChores } = section;
                return (
                  <React.Fragment key={section.id}>
                    {/* Profile header */}
                    <Pressable
                      onPress={() => toggleCollapse(section.id)}
                      style={styles.sectionHeader}
                      accessibilityRole="button"
                      accessibilityLabel={`${profile.name}, ${isExpanded ? 'collapse' : 'expand'}`}
                    >
                      <MiniAvatar name={profile.name} profileId={profile.id} />
                      <Text style={styles.sectionHeaderText} numberOfLines={1}>
                        {profile.name}
                      </Text>
                      <Ionicons
                        name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                        size={14}
                        color={Colors.textTertiary}
                      />
                    </Pressable>

                    {/* Chore rows under this profile */}
                    {isExpanded &&
                      assignedChores.map(chore => (
                        <View key={chore.id} style={styles.subRow}>
                          <Text style={styles.subRowText} numberOfLines={1}>
                            {chore.name}
                          </Text>
                        </View>
                      ))}
                  </React.Fragment>
                );
              }

              // chore mode
              const { chore, profiles: assignedProfiles } = section;
              return (
                <React.Fragment key={section.id}>
                  {/* Chore header */}
                  <Pressable
                    onPress={() => toggleCollapse(section.id)}
                    style={styles.sectionHeader}
                    accessibilityRole="button"
                    accessibilityLabel={`${chore.name}, ${isExpanded ? 'collapse' : 'expand'}`}
                  >
                    <Text style={styles.sectionHeaderText} numberOfLines={1}>
                      {chore.name}
                    </Text>
                    <EffortIndicator level={chore.effortLevel} />
                    <Ionicons
                      name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                      size={14}
                      color={Colors.textTertiary}
                    />
                  </Pressable>

                  {/* Profile rows under this chore */}
                  {isExpanded &&
                    assignedProfiles.map(p => (
                      <View key={p.id} style={styles.subRow}>
                        <MiniAvatar name={p.name} profileId={p.id} />
                        <Text style={styles.subRowText} numberOfLines={1}>
                          {p.name}
                        </Text>
                      </View>
                    ))}
                </React.Fragment>
              );
            })}
          </View>

          {/* Scrollable grid */}
          <ScrollView
            ref={bodyScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            onScroll={handleBodyScroll}
            scrollEventThrottle={16}
            style={styles.gridScroll}
            contentContainerStyle={{ width: totalGridWidth }}
          >
            <View>
              {sections.map(section => {
                const isExpanded = !collapsed[section.id];

                if (section.type === 'child') {
                  const { profile, chores: assignedChores } = section;
                  return (
                    <React.Fragment key={section.id}>
                      {/* Header row placeholder (matches height of left column header) */}
                      <View style={styles.gridHeaderRow}>
                        {days.map(day => (
                          <View
                            key={day.toISOString()}
                            style={[styles.gridCell, { width: cellWidth }]}
                          />
                        ))}
                      </View>

                      {/* Chore dot rows */}
                      {isExpanded &&
                        assignedChores.map(chore => (
                          <View key={chore.id} style={styles.gridRow}>
                            {days.map(day => (
                              <DotCell
                                key={day.toISOString()}
                                instance={findInstance(day, profile.id, chore.id)}
                                cellWidth={cellWidth}
                              />
                            ))}
                          </View>
                        ))}
                    </React.Fragment>
                  );
                }

                // chore mode
                const { chore, profiles: assignedProfiles } = section;
                return (
                  <React.Fragment key={section.id}>
                    {/* Header row placeholder */}
                    <View style={styles.gridHeaderRow}>
                      {days.map(day => (
                        <View
                          key={day.toISOString()}
                          style={[styles.gridCell, { width: cellWidth }]}
                        />
                      ))}
                    </View>

                    {/* Profile dot rows */}
                    {isExpanded &&
                      assignedProfiles.map(p => (
                        <View key={p.id} style={styles.gridRow}>
                          {days.map(day => (
                            <DotCell
                              key={day.toISOString()}
                              instance={findInstance(day, p.id, chore.id)}
                              cellWidth={cellWidth}
                            />
                          ))}
                        </View>
                      ))}
                  </React.Fragment>
                );
              })}
            </View>
          </ScrollView>
        </View>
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
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
    ...Shadows.sm,
  },

  // --- Header row (date strip) ---
  headerRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceSecondary,
  },
  cornerCell: {
    width: LEFT_COL_WIDTH,
    height: DATE_HEADER_HEIGHT,
    justifyContent: 'center',
    paddingLeft: Spacing.xs,
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
  cornerText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  headerScroll: {
    flex: 1,
  },
  dateCell: {
    height: DATE_HEADER_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateCellToday: {
    backgroundColor: Colors.primary + '14',
  },
  dateDayNum: {
    ...Typography.bodySmall,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
  },
  dateDayNumToday: {
    color: Colors.primary,
  },
  dateDayAbbr: {
    ...Typography.caption,
    color: Colors.textTertiary,
    fontSize: 9,
    marginTop: 1,
  },
  dateDayAbbrToday: {
    color: Colors.primary,
  },

  // --- Body ---
  bodyVertical: {
    flex: 1,
  },
  bodyRow: {
    flexDirection: 'row',
  },

  // --- Left pinned column ---
  leftColumn: {
    width: LEFT_COL_WIDTH,
    borderRightWidth: 1,
    borderRightColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  sectionHeader: {
    height: HEADER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    gap: 6,
    backgroundColor: Colors.surfaceSecondary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  sectionHeaderText: {
    ...Typography.caption,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    flex: 1,
  },
  subRow: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.sm,
    gap: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  subRowText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    flex: 1,
  },

  // --- Grid ---
  gridScroll: {
    flex: 1,
  },
  gridHeaderRow: {
    flexDirection: 'row',
    height: HEADER_ROW_HEIGHT,
    backgroundColor: Colors.surfaceSecondary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  gridRow: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  gridCell: {
    height: HEADER_ROW_HEIGHT,
  },
});
