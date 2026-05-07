import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  StyleSheet,
  ActionSheetIOS,
  Alert,
  Platform,
  type LayoutChangeEvent,
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  format,
  addDays,
  subDays,
  eachDayOfInterval,
  isToday,
  isBefore,
  startOfDay,
} from 'date-fns';
import { Colors, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import { EffortDots } from '../chores/EffortDots';
import { Avatar, Text } from '../ui';
import { ChoreStatusDot, type ChoreStatusDotStatus } from './ChoreStatusDot';
import { ChartSectionHeader, CHART_SECTION_HEADER_HEIGHT } from './ChartSectionHeader';
import { ChartSubRow, CHART_SUB_ROW_HEIGHT } from './ChartSubRow';
import type { ChoreInstance } from '../../types';
import type { Href } from 'expo-router';

const ROW_HEIGHT = CHART_SUB_ROW_HEIGHT;
const HEADER_ROW_HEIGHT = CHART_SECTION_HEADER_HEIGHT;
const DATE_HEADER_HEIGHT = 48;
const DAYS_BEFORE = 30;
const DAYS_AFTER = 30;

function instanceToStatus(instance: ChoreInstance | undefined): ChoreStatusDotStatus {
  if (!instance) return 'empty';
  if (instance.status === 'approved') return 'approved';
  if (instance.status === 'awaiting_approval') return 'awaiting_approval';
  return 'incomplete';
}

interface DotCellProps {
  instance: ChoreInstance | undefined;
  cellWidth: number;
  isPast: boolean;
  onPress?: (instance: ChoreInstance) => void;
}

// Cell wraps the entire grid slot in a Pressable so the press target
// is the full cellWidth × ROW_HEIGHT — matches the original DotCell
// behaviour. ChoreStatusDot is purely visual inside the cell.
function DotCell({ instance, cellWidth, isPast, onPress }: DotCellProps) {
  const status = instanceToStatus(instance);
  const handlePress = instance && onPress ? () => onPress(instance) : undefined;

  // Empty cells don't get a Pressable — nothing to press.
  if (!handlePress) {
    return (
      <View style={[dotStyles.cell, { width: cellWidth }, isPast && dotStyles.cellPast]}>
        <ChoreStatusDot status={status} />
      </View>
    );
  }

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        dotStyles.cell,
        { width: cellWidth },
        isPast && dotStyles.cellPast,
        pressed && dotStyles.cellPressed,
      ]}
      accessibilityRole="button"
    >
      <ChoreStatusDot status={status} />
    </Pressable>
  );
}

const dotStyles = StyleSheet.create({
  cell: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cellPast: {
    opacity: 0.6,
  },
  cellPressed: {
    opacity: 0.6,
  },
});

export function ChoreChart() {
  const router = useRouter();
  const groupBy = useCalendarStore(s => s.groupBy);
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const profiles = useProfileStore(s => s.profiles);
  const completeChore = useChoreStore(s => s.completeChore);
  const markIncomplete = useChoreStore(s => s.markIncomplete);

  // Measure the chart container's actual width via onLayout. On web with
  // the iPhone-mockup frame, useWindowDimensions returns the full browser
  // width (~1400 px) while the chart only has ~390 px to render in.
  // containerWidth is the truthful "space the chart actually has".
  const [containerWidth, setContainerWidth] = useState(0);
  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    setContainerWidth(prev => (prev === w ? prev : w));
  }, []);

  // Sizing thresholds run off containerWidth, not the viewport. Pre-
  // measurement (containerWidth === 0) we fall through to safe defaults
  // so the first paint isn't wildly wrong; the post-layout re-render
  // snaps to the correct size.
  const nameColWidth = useMemo(() => {
    if (containerWidth === 0) return 160;
    if (containerWidth < 400) return 120;
    if (containerWidth < 600) return 160;
    return 220;
  }, [containerWidth]);

  const cellWidth = useMemo(() => {
    if (containerWidth === 0) return 40;
    const available = containerWidth - nameColWidth;
    const targetColumns = containerWidth < 600 ? 7 : 14;
    return Math.max(36, Math.floor(available / targetColumns));
  }, [containerWidth, nameColWidth]);

  const isAdmin = useProfileStore(s => s.activeProfile?.role) === 'admin';

  const handleDotPress = useCallback(
    (instance: ChoreInstance) => {
      const options = ['View details', 'Mark complete', 'Mark incomplete', 'Cancel'];
      const handle = (index: number) => {
        if (index === 0) {
          router.push(`/(app)/chores/${instance.id}` as Href);
        } else if (index === 1) {
          completeChore(instance.id, instance.checklistCompleted, instance.photos, {
            autoApprove: true,
          });
        } else if (index === 2) {
          markIncomplete(instance.id);
        }
      };
      if (Platform.OS === 'ios') {
        ActionSheetIOS.showActionSheetWithOptions(
          { options, cancelButtonIndex: 3, title: instance.choreName },
          handle
        );
      } else {
        Alert.alert(instance.choreName, undefined, [
          { text: 'View details', onPress: () => handle(0) },
          { text: 'Mark complete', onPress: () => handle(1) },
          { text: 'Mark incomplete', onPress: () => handle(2) },
          { text: 'Cancel', style: 'cancel' },
        ]);
      }
    },
    [router, completeChore, markIncomplete]
  );

  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const headerScrollRef = useRef<ScrollView>(null);
  const bodyScrollRef = useRef<ScrollView>(null);

  const today = useMemo(() => startOfDay(new Date()), []);
  const totalDays = DAYS_BEFORE + DAYS_AFTER + 1;

  const days = useMemo(
    () =>
      eachDayOfInterval({
        start: subDays(today, DAYS_BEFORE),
        end: addDays(today, DAYS_AFTER),
      }),
    [today]
  );

  const totalGridWidth = cellWidth * totalDays;

  // Initial scroll lands today flush against the left edge of the grid
  // window. Previously we offset by -60 to show a sliver of past, but
  // that always clipped the leftmost visible column.
  const initialScrollDone = useRef(false);
  useEffect(() => {
    if (!initialScrollDone.current) {
      const todayOffset = DAYS_BEFORE * cellWidth;
      setTimeout(() => {
        headerScrollRef.current?.scrollTo({ x: todayOffset, animated: false });
        bodyScrollRef.current?.scrollTo({ x: todayOffset, animated: false });
      }, 100);
      initialScrollDone.current = true;
    }
  }, [cellWidth]);

  const instanceMap = useMemo(() => {
    const map: Record<string, Record<string, Record<string, ChoreInstance>>> = {};
    for (const ci of choreInstances) {
      if (!map[ci.dueDate]) map[ci.dueDate] = {};
      if (!map[ci.dueDate][ci.assignedTo]) map[ci.dueDate][ci.assignedTo] = {};
      map[ci.dueDate][ci.assignedTo][ci.choreId] = ci;
    }
    return map;
  }, [choreInstances]);

  const findInstance = useCallback(
    (date: Date, profileId: string, choreId: string): ChoreInstance | undefined => {
      const dateStr = format(date, 'yyyy-MM-dd');
      return instanceMap[dateStr]?.[profileId]?.[choreId];
    },
    [instanceMap]
  );

  const toggleCollapse = useCallback((sectionId: string) => {
    setCollapsed(prev => ({ ...prev, [sectionId]: !prev[sectionId] }));
  }, []);

  const sections = useMemo(() => {
    const mode = groupBy === 'chore' ? 'chore' : 'child';

    if (mode === 'child') {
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

  const rows = useMemo(() => {
    const result: (
      | { type: 'section'; id: string; label: React.ReactNode }
      | { type: 'sub'; id: string; label: React.ReactNode; profileId: string; choreId: string }
    )[] = [];

    for (const section of sections) {
      const isExpanded = !collapsed[section.id];

      if (section.type === 'child') {
        const { profile, chores: assignedChores } = section;
        result.push({
          type: 'section',
          id: `sh-${section.id}`,
          label: (
            <ChartSectionHeader
              leading={
                <Avatar
                  name={profile.name}
                  imageUrl={profile.avatarUrl}
                  backgroundColor={profile.avatarColor ?? undefined}
                  size="xs"
                />
              }
              label={profile.name}
              expanded={isExpanded}
              onToggle={() => toggleCollapse(section.id)}
            />
          ),
        });
        if (isExpanded) {
          for (const chore of assignedChores) {
            result.push({
              type: 'sub',
              id: `sr-${profile.id}-${chore.id}`,
              label: (
                <ChartSubRow
                  leading={<EffortDots level={chore.effortLevel} size={6} />}
                  label={chore.name}
                  onPress={
                    isAdmin
                      ? () => router.push(`/(admin)/chores/detail/${chore.id}` as Href)
                      : undefined
                  }
                />
              ),
              profileId: profile.id,
              choreId: chore.id,
            });
          }
        }
      } else {
        const { chore, profiles: assignedProfiles } = section;
        result.push({
          type: 'section',
          id: `sh-${section.id}`,
          label: (
            <ChartSectionHeader
              leading={<EffortDots level={chore.effortLevel} size={6} />}
              label={chore.name}
              expanded={isExpanded}
              onToggle={() => toggleCollapse(section.id)}
            />
          ),
        });
        if (isExpanded) {
          for (const p of assignedProfiles) {
            result.push({
              type: 'sub',
              id: `sr-${p.id}-${chore.id}`,
              label: (
                <ChartSubRow
                  leading={
                    <Avatar
                      name={p.name}
                      imageUrl={p.avatarUrl}
                      backgroundColor={p.avatarColor ?? undefined}
                      size="xs"
                    />
                  }
                  label={p.name}
                />
              ),
              profileId: p.id,
              choreId: chore.id,
            });
          }
        }
      }
    }
    return result;
  }, [sections, collapsed, toggleCollapse, router, isAdmin]);

  const handleBodyScroll = useCallback((e: { nativeEvent: { contentOffset: { x: number } } }) => {
    headerScrollRef.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false });
  }, []);

  return (
    <View style={styles.container} onLayout={handleLayout}>
      <View style={styles.headerRow}>
        <View style={[styles.headerSpacer, { width: nameColWidth }]} />
        <ScrollView
          ref={headerScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEnabled={false}
          contentContainerStyle={{ width: totalGridWidth }}
        >
          {days.map(day => {
            const isT = isToday(day);
            const isPast = isBefore(day, today) && !isT;
            return (
              <View
                key={day.toISOString()}
                style={[
                  styles.dateCell,
                  { width: cellWidth },
                  isT && styles.dateCellToday,
                  isPast && styles.dateCellPast,
                ]}
              >
                <Text
                  variant="bodySmall"
                  weight="semiBold"
                  color={isT ? Colors.primary : Colors.textPrimary}
                >
                  {format(day, 'd')}
                </Text>
                <Text
                  variant="caption"
                  color={isT ? Colors.primary : Colors.textTertiary}
                  style={styles.dateDayAbbr}
                >
                  {format(day, 'EEE')}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        style={styles.bodyVertical}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
      >
        <View style={styles.bodyColumns}>
          <View style={[styles.nameColumn, { width: nameColWidth }]}>
            {rows.map(row => (
              <View
                key={row.id}
                style={row.type === 'section' ? styles.sectionNameCell : styles.subNameCell}
              >
                {row.label}
              </View>
            ))}
          </View>

          <ScrollView
            ref={bodyScrollRef}
            horizontal
            showsHorizontalScrollIndicator={false}
            onScroll={handleBodyScroll}
            scrollEventThrottle={16}
            contentContainerStyle={{ width: totalGridWidth }}
          >
            <View>
              {rows.map(row => {
                if (row.type === 'section') {
                  return <View key={row.id} style={styles.gridRowEmpty} />;
                }
                return (
                  <View key={row.id} style={styles.gridRow}>
                    {days.map(day => (
                      <DotCell
                        key={day.toISOString()}
                        instance={findInstance(day, row.profileId, row.choreId)}
                        cellWidth={cellWidth}
                        isPast={isBefore(day, today) && !isToday(day)}
                        onPress={handleDotPress}
                      />
                    ))}
                  </View>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
    ...Shadows.sm,
  },
  headerRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceSecondary,
  },
  headerSpacer: {
    height: DATE_HEADER_HEIGHT,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.border,
  },
  dateCell: {
    height: DATE_HEADER_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateCellToday: {
    backgroundColor: Colors.primary + '14',
  },
  dateCellPast: {
    opacity: 0.5,
  },
  dateDayAbbr: {
    marginTop: 1,
  },
  bodyVertical: {
    flex: 1,
  },
  bodyColumns: {
    flexDirection: 'row',
  },
  nameColumn: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.border,
  },
  sectionNameCell: {
    height: HEADER_ROW_HEIGHT,
  },
  subNameCell: {
    height: ROW_HEIGHT,
  },
  gridRow: {
    flexDirection: 'row',
    height: ROW_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  gridRowEmpty: {
    height: HEADER_ROW_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.surfaceSecondary,
  },
});
