import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  ScrollView,
  Pressable,
  StyleSheet,
  Dimensions,
  ActionSheetIOS,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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
import { Colors, Spacing, BorderRadius, Shadows } from '../../constants';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../stores';
import { EffortDots } from '../chores/EffortDots';
import { Text } from '../ui';
import type { ChoreInstance } from '../../types';
import type { Href } from 'expo-router';

const PROFILE_COLORS: Record<string, string> = {
  'p-001': Colors.accent,
  'p-002': Colors.primary,
  'p-003': Colors.warning,
  'p-004': Colors.success,
};

const ROW_HEIGHT = 44;
const HEADER_ROW_HEIGHT = 44;
const DATE_HEADER_HEIGHT = 48;
const DOT_SIZE = 22;
const DAYS_BEFORE = 30;
const DAYS_AFTER = 30;
const NAME_COL_WIDTH = Math.min(Math.max(Dimensions.get('window').width * 0.5, 160), 260);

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

function MiniAvatar({ name, profileId }: { name: string; profileId: string }) {
  const color = getProfileColor(profileId);
  return (
    <View style={[avatarStyles.circle, { backgroundColor: color }]}>
      <Text weight="bold" color={Colors.white} style={avatarStyles.text}>
        {getInitials(name)}
      </Text>
    </View>
  );
}

const avatarStyles = StyleSheet.create({
  circle: {
    width: 24,
    height: 24,
    borderRadius: BorderRadius.circle,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Avatar initials sit in a 24px circle, smaller than the caption token.
  text: {
    fontSize: 10,
  },
});

interface DotCellProps {
  instance: ChoreInstance | undefined;
  cellWidth: number;
  isPast: boolean;
  onPress?: (instance: ChoreInstance) => void;
}

function DotCell({ instance, cellWidth, isPast, onPress }: DotCellProps) {
  if (!instance) {
    return <View style={[dotStyles.cell, { width: cellWidth }, isPast && dotStyles.cellPast]} />;
  }

  const isApproved = instance.status === 'approved';
  const isPending = instance.status === 'awaiting_approval';

  let content: React.ReactNode;
  if (isApproved) {
    content = (
      <View style={[dotStyles.filledDot, { backgroundColor: Colors.success }]}>
        <Ionicons name="checkmark" size={12} color={Colors.white} />
      </View>
    );
  } else if (isPending) {
    content = (
      <View style={[dotStyles.filledDot, { backgroundColor: Colors.warning }]}>
        <Ionicons name="time" size={12} color={Colors.white} />
      </View>
    );
  } else {
    content = <View style={dotStyles.emptyDot} />;
  }

  return (
    <Pressable
      onPress={() => onPress?.(instance)}
      style={({ pressed }) => [
        dotStyles.cell,
        { width: cellWidth },
        isPast && dotStyles.cellPast,
        pressed && dotStyles.cellPressed,
      ]}
    >
      {content}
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

export function ChoreChart() {
  const router = useRouter();
  const groupBy = useCalendarStore(s => s.groupBy);
  const chores = useChoreStore(s => s.chores);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const profiles = useProfileStore(s => s.profiles);
  const completeChore = useChoreStore(s => s.completeChore);
  const markIncomplete = useChoreStore(s => s.markIncomplete);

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

  const cellWidth = 40;
  const totalGridWidth = cellWidth * totalDays;

  const initialScrollDone = useRef(false);
  useEffect(() => {
    if (!initialScrollDone.current) {
      const todayOffset = DAYS_BEFORE * cellWidth;
      setTimeout(() => {
        headerScrollRef.current?.scrollTo({ x: todayOffset - 60, animated: false });
        bodyScrollRef.current?.scrollTo({ x: todayOffset - 60, animated: false });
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
            <Pressable onPress={() => toggleCollapse(section.id)} style={styles.sectionHeader}>
              <MiniAvatar name={profile.name} profileId={profile.id} />
              <Text
                variant="bodySmall"
                weight="semiBold"
                style={styles.sectionHeaderText}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {profile.name}
              </Text>
              <Ionicons
                name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                size={14}
                color={Colors.textTertiary}
              />
            </Pressable>
          ),
        });
        if (isExpanded) {
          for (const chore of assignedChores) {
            result.push({
              type: 'sub',
              id: `sr-${profile.id}-${chore.id}`,
              label: (
                <Pressable
                  style={styles.subRowLabel}
                  onPress={() => router.push(`/(app)/chores/${chore.id}` as Href)}
                >
                  <EffortDots level={chore.effortLevel} size={6} />
                  <Text
                    variant="caption"
                    color={Colors.textSecondary}
                    style={styles.subRowText}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {chore.name}
                  </Text>
                </Pressable>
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
            <Pressable onPress={() => toggleCollapse(section.id)} style={styles.sectionHeader}>
              <EffortDots level={chore.effortLevel} size={6} />
              <Text
                variant="bodySmall"
                weight="semiBold"
                style={styles.sectionHeaderText}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {chore.name}
              </Text>
              <Ionicons
                name={isExpanded ? 'chevron-down' : 'chevron-forward'}
                size={14}
                color={Colors.textTertiary}
              />
            </Pressable>
          ),
        });
        if (isExpanded) {
          for (const p of assignedProfiles) {
            result.push({
              type: 'sub',
              id: `sr-${p.id}-${chore.id}`,
              label: (
                <View style={styles.subRowLabel}>
                  <MiniAvatar name={p.name} profileId={p.id} />
                  <Text
                    variant="caption"
                    color={Colors.textSecondary}
                    style={styles.subRowText}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {p.name}
                  </Text>
                </View>
              ),
              profileId: p.id,
              choreId: chore.id,
            });
          }
        }
      }
    }
    return result;
  }, [sections, collapsed, toggleCollapse, router]);

  const handleBodyScroll = useCallback((e: { nativeEvent: { contentOffset: { x: number } } }) => {
    headerScrollRef.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false });
  }, []);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerSpacer} />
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
          <View style={styles.nameColumn}>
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
    width: NAME_COL_WIDTH,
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
    fontSize: 9,
    marginTop: 1,
  },
  bodyVertical: {
    flex: 1,
  },
  bodyColumns: {
    flexDirection: 'row',
  },
  nameColumn: {
    width: NAME_COL_WIDTH,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: Colors.border,
  },
  sectionNameCell: {
    height: HEADER_ROW_HEIGHT,
  },
  subNameCell: {
    height: ROW_HEIGHT,
  },
  sectionHeader: {
    height: HEADER_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    gap: 4,
    backgroundColor: Colors.surfaceSecondary,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  sectionHeaderText: {
    flex: 1,
  },
  subRowLabel: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xs,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  subRowText: {
    flex: 1,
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
