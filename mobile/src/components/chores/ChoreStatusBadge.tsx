import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';
import type { DisplayStatus } from '../../stores/choreStore';

interface ChoreStatusBadgeProps {
  status: DisplayStatus;
}

interface StatusConfig {
  label: string;
  color: string;
}

const STATUS_MAP: Record<DisplayStatus, StatusConfig> = {
  upcoming: { label: 'Upcoming', color: Colors.textTertiary },
  incomplete: { label: 'Incomplete', color: Colors.error },
  overdue: { label: 'Overdue', color: Colors.error },
  awaiting_approval: { label: 'Pending', color: Colors.info },
  approved: { label: 'Complete', color: Colors.success },
  rejected: { label: 'Rejected', color: Colors.warning },
  pending_request: { label: 'Pending Request', color: Colors.secondary },
};

export const ChoreStatusBadge: React.FC<ChoreStatusBadgeProps> = ({ status }) => {
  const config = STATUS_MAP[status];

  const containerStyle: ViewStyle = {
    ...styles.container,
    backgroundColor: `${config.color}26`,
    ...(status === 'overdue' ? { borderWidth: 1, borderColor: config.color } : {}),
  };

  const textStyle: TextStyle = {
    ...Typography.caption,
    color: config.color,
  };

  return (
    <View style={containerStyle}>
      <Text style={textStyle}>{config.label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: BorderRadius.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
  },
});
