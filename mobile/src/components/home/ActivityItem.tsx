import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../constants';
import type { RecentActivity } from '../../types';

interface ActivityItemProps {
  activity: RecentActivity;
}

/** Map activity icon/text to a semantic color. */
function getActivityColor(activity: RecentActivity): string {
  const t = activity.text.toLowerCase();
  if (t.includes('rejected')) return Colors.error;
  if (t.includes('completed') || t.includes('approved')) return Colors.success;
  if (t.includes('badge') || t.includes('earned')) return Colors.secondary;
  if (t.includes('redeemed') || t.includes('reward')) return Colors.primary;
  if (t.includes('level')) return Colors.badgeEpic;
  if (t.includes('allowance') || t.includes('paid')) return Colors.success;
  if (t.includes('alert')) return Colors.info;
  return Colors.textTertiary;
}

export const ActivityItem: React.FC<ActivityItemProps> = ({ activity }) => {
  const iconColor = getActivityColor(activity);

  return (
    <View style={styles.container}>
      {/* Left icon */}
      <Ionicons
        name={activity.icon as React.ComponentProps<typeof Ionicons>['name']}
        size={20}
        color={iconColor}
      />

      {/* Middle text */}
      <Text style={styles.text} numberOfLines={2}>
        {activity.text}
      </Text>

      {/* Right timestamp */}
      <Text style={styles.timestamp}>{activity.timestamp}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    borderBottomWidth: 0.5,
    borderBottomColor: Colors.border,
  },
  text: {
    ...Typography.body,
    color: Colors.textPrimary,
    flex: 1,
    marginLeft: Spacing.sm,
  },
  timestamp: {
    ...Typography.caption,
    color: Colors.textTertiary,
    marginLeft: Spacing.xs,
  },
});
