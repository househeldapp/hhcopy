import { useMemo } from 'react';
import { format } from 'date-fns';
import { useChoreStore } from '../stores';

interface TodayStats {
  completed: number;
  total: number;
  pointsEarnedToday: number;
  dollarsEarnedToday: number;
}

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
    const pointsEarnedToday = approved.reduce((sum, i) => sum + (i.rewardPoints ?? 0), 0);
    return {
      completed: approved.length,
      total: todayInstances.length,
      pointsEarnedToday,
      dollarsEarnedToday: pointsEarnedToday / 10,
    };
  }, [choreInstances, profileId]);
}
