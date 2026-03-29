import React from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';
import { useChoreStore, useProfileStore, useCalendarStore } from '../../stores';
import { EffortDots, ChoreStatusBadge } from '../chores';
import type { ChoreInstance } from '../../types';

const PROFILE_COLORS: Record<string, string> = {
  'p-001': '#ec4899',
  'p-002': '#2563EB',
  'p-003': '#f59e0b',
  'p-004': '#22c55e',
};

interface DayDetailPanelProps {
  dateString: string;
  onClose?: () => void;
}

export const DayDetailPanel: React.FC<DayDetailPanelProps> = ({ dateString, onClose }) => {
  const router = useRouter();
  const getInstancesForDate = useChoreStore(s => s.getInstancesForDate);
  const selectedProfileIds = useCalendarStore(s => s.selectedProfileIds);
  const profiles = useProfileStore(s => s.profiles);
  const allInstances = getInstancesForDate(dateString);
  const instances =
    selectedProfileIds.length > 0
      ? allInstances.filter(ci => selectedProfileIds.includes(ci.assignedTo))
      : allInstances;

  const dateObj = parseISO(dateString);
  const formattedDate = format(dateObj, 'EEEE, MMMM d, yyyy');

  const getProfile = (profileId: string) => profiles.find(p => p.id === profileId);

  const formatTime = (time: string) => {
    const [h, m] = time.split(':');
    const hour = parseInt(h, 10);
    const ampm = hour >= 12 ? 'PM' : 'AM';
    const display = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${display}:${m} ${ampm}`;
  };

  const handleChorePress = (instance: ChoreInstance) => {
    router.push(`/(app)/chores/${instance.id}` as Href);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.dateHeading}>{formattedDate}</Text>
        {onClose && (
          <Pressable
            onPress={onClose}
            style={styles.closeButton}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close panel"
          >
            <Ionicons name="close" size={20} color={Colors.textSecondary} />
          </Pressable>
        )}
      </View>

      {instances.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="calendar-outline" size={32} color={Colors.textTertiary} />
          <Text style={styles.emptyText}>No chores scheduled for this day</Text>
        </View>
      ) : (
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false} nestedScrollEnabled>
          {instances.map(instance => {
            const profile = getProfile(instance.assignedTo);
            const profileColor = PROFILE_COLORS[instance.assignedTo] || Colors.textTertiary;

            return (
              <Pressable
                key={instance.id}
                style={[styles.choreRow, { borderLeftColor: profileColor }]}
                onPress={() => handleChorePress(instance)}
                accessibilityRole="button"
                accessibilityLabel={`${instance.choreName}, ${instance.status}`}
              >
                <View style={styles.choreTimeCol}>
                  <Text style={styles.choreTime}>{formatTime(instance.dueTime)}</Text>
                </View>
                <View style={styles.choreInfoCol}>
                  <Text style={styles.choreName} numberOfLines={1}>
                    {instance.choreName}
                  </Text>
                  <View style={styles.choreMetaRow}>
                    <ChoreStatusBadge status={instance.status} />
                    <EffortDots level={instance.effortLevel} size={6} />
                    <Text style={styles.pointsText}>{instance.rewardPoints} pts</Text>
                  </View>
                </View>
                <View style={styles.avatarCol}>
                  <View style={[styles.miniAvatar, { backgroundColor: profileColor }]}>
                    <Text style={styles.miniAvatarText}>
                      {(profile?.name || '?').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    ...Shadows.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  dateHeading: {
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
  },
  closeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
    gap: Spacing.xs,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.textTertiary,
  },
  list: {
    maxHeight: 300,
  },
  choreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    paddingLeft: Spacing.sm,
    paddingRight: Spacing.xs,
    borderLeftWidth: 3,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.surfaceSecondary,
    marginBottom: Spacing.xs,
    minHeight: 56,
  },
  choreTimeCol: {
    width: 58,
    marginRight: 4,
  },
  choreTime: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  choreInfoCol: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  choreName: {
    ...Typography.body,
    fontFamily: Typography.fontFamily.semiBold,
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  choreMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flexWrap: 'wrap',
  },
  pointsText: {
    ...Typography.caption,
    color: Colors.textSecondary,
  },
  avatarCol: {
    marginLeft: Spacing.xs,
  },
  miniAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAvatarText: {
    color: Colors.white,
    fontSize: 12,
    fontFamily: Typography.fontFamily.bold,
  },
});
