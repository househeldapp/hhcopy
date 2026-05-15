import React from 'react';
import { Text } from '../ui';
import { Colors } from '../../constants';
import type { ChoreStatusSummary } from '../../types';

interface ChoreStatusTextProps {
  statusSummary: ChoreStatusSummary | null;
  variant?: 'caption' | 'bodySmall';
}

// Bryson #1 chore-level status text. Three states (Upcoming / Assigned /
// Needs Assignment) computed server-side via Chore.status_summary; this
// component renders the appropriate label + color per the three Bryson-
// specified formats.
//
// On-request chores receive null (server skips them) — caller falls back to
// the existing per-instance countdown row in those cases.
export const ChoreStatusText: React.FC<ChoreStatusTextProps> = ({
  statusSummary,
  variant = 'caption',
}) => {
  if (!statusSummary) return null;

  if (statusSummary.state === 'upcoming') {
    const { daysToDue } = statusSummary;
    if (daysToDue === 0) {
      return (
        <Text variant={variant} color={Colors.success} weight="semiBold">
          Due Today
        </Text>
      );
    }
    if (daysToDue === 1) {
      return (
        <Text variant={variant} color={Colors.success} weight="semiBold">
          Due Tomorrow
        </Text>
      );
    }
    // Yellow for >1 day out per Bryson spec — give a heads-up but not
    // alarming.
    return (
      <Text variant={variant} color={Colors.warning} weight="semiBold">
        Due in {daysToDue} days
      </Text>
    );
  }

  if (statusSummary.state === 'assigned') {
    const names = statusSummary.assigneeNames.join(', ');
    return (
      <Text variant={variant} color={Colors.textSecondary}>
        Assigned • {names}
      </Text>
    );
  }

  // needs_assignment
  return (
    <Text variant={variant} color={Colors.error} weight="semiBold">
      {statusSummary.daysOverdue} days overdue • Needs Assignment
    </Text>
  );
};
