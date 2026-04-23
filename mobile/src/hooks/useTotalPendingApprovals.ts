import { useMemo } from 'react';
import { useChoreStore, useRewardStore, useAllowanceStore } from '../stores';

export function useTotalPendingApprovals(): number {
  const choreInstances = useChoreStore(s => s.choreInstances);
  const redemptions = useRewardStore(s => s.redemptions);
  const pendingPayments = useAllowanceStore(s => s.pendingPayments);

  return useMemo(() => {
    const pendingChores = choreInstances.filter(i => i.status === 'awaiting_approval').length;
    const pendingRedemptions = redemptions.filter(r => r.status === 'pending').length;
    return pendingChores + pendingRedemptions + pendingPayments.length;
  }, [choreInstances, redemptions, pendingPayments]);
}
