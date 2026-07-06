import { useMemo } from 'react';
import { format } from 'date-fns';
import { useChoreStore } from '../stores';

interface TodayStats {
  completed: number;
  total: number;
}

// Chore-completion counts for today's list. Points-earned-today no longer
// lives here (smoke #4): it summed chore DEFAULTS for chores DUE today,
// which drifted from the balance (missed backlog/allowance/adjustments,
// showed the default instead of the credited amount). The figure now comes
// from the server ledger via Profile.earnedToday.
export function useTodayStats(profileId?: string): TodayStats {
  const choreInstances = useChoreStore(s => s.choreInstances);

  return useMemo(() => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const todayInstances = choreInstances.filter(ci => {
      if (ci.dueDate !== today) return false;
      if (profileId && ci.assignedTo !== profileId) return false;
      return true;
    });
    const approved = todayInstances.filter(i => i.status === 'approved');
    return {
      completed: approved.length,
      total: todayInstances.length,
    };
  }, [choreInstances, profileId]);
}
