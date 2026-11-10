import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Colors, BorderRadius } from '../../constants';
import { Text } from '../ui';
import type { DisplayStatus } from '../../stores/choreStore';

interface ChoreStatusBadgeProps {
  status: DisplayStatus;
}

interface StatusConfig {
  label: string;
  color: string;
}

// Exported so other surfaces (calendar cards, home row badges) can colour-code
// to the same 6-state palette without redefining it. Single source of truth.
export const CHORE_STATUS_MAP: Record<DisplayStatus, StatusConfig> = {
  upcoming: { label: 'Upcoming', color: Colors.textTertiary },
  incomplete: { label: 'Incomplete', color: Colors.error },
  overdue: { label: 'Overdue', color: Colors.error },
  awaiting_approval: { label: 'Pending', color: Colors.info },
  approved: { label: 'Complete', color: Colors.success },
  rejected: { label: 'Rejected', color: Colors.warning },
  pending_request: { label: 'Pending Request', color: Colors.secondary },
};

export function getChoreStatusColor(status: DisplayStatus): string {
  return CHORE_STATUS_MAP[status].color;
}

const STATUS_MAP = CHORE_STATUS_MAP;

export const ChoreStatusBadge: React.FC<ChoreStatusBadgeProps> = ({ status }) => {
  const config = STATUS_MAP[status];

  const containerStyle: ViewStyle = {
    ...styles.container,
    backgroundColor: `${config.color}26`,
    ...(status === 'overdue' ? { borderWidth: 1, borderColor: config.color } : {}),
  };

  return (
    <View style={containerStyle}>
      {/* One line, shrink-to-fit: in a narrow column (calendar day panel at
          large text) the label broke mid-word ("Incom / plete"). Where it
          fits, nothing changes. */}
      <Text
        variant="caption"
        color={config.color}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {config.label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: BorderRadius.circle,
    paddingHorizontal: 8,
    paddingVertical: 2,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
});
