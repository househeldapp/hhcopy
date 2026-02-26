import React from 'react';
import { View, Text, StyleSheet, ViewStyle, TextStyle } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';
import type { ChoreStatus } from '../../types';

type ExtendedStatus = ChoreStatus | 'overdue';

interface ChoreStatusBadgeProps {
  status: ExtendedStatus;
}

interface StatusConfig {
  label: string;
  color: string;
}

const STATUS_MAP: Record<ExtendedStatus, StatusConfig> = {
  pending: { label: 'Pending', color: Colors.textTertiary },
  in_progress: { label: 'In Progress', color: Colors.primary },
  awaiting_approval: { label: 'Pending Approval', color: Colors.warning },
  approved: { label: 'Completed', color: Colors.success },
  rejected: { label: 'Redo', color: Colors.error },
  overdue: { label: 'Overdue', color: Colors.accent },
};

export const ChoreStatusBadge: React.FC<ChoreStatusBadgeProps> = ({ status }) => {
  const config = STATUS_MAP[status];

  const containerStyle: ViewStyle = {
    ...styles.container,
    backgroundColor: `${config.color}26`, // 15% opacity (hex 26 ≈ 15%)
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
