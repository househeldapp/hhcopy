import { useMemo } from 'react';
import { useChoreStore } from '../stores';

export function useTotalPendingRequests(): number {
  const choreInstances = useChoreStore(s => s.choreInstances);
  return useMemo(
    () => choreInstances.filter(i => i.status === 'pending_request').length,
    [choreInstances]
  );
}
