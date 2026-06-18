/**
 * Reward Delivery re-arch (decision 1) — the /approvals reward groupings.
 *
 * Two derived groups, no new status:
 *  - Awaiting Approval = still PENDING.
 *  - Awaiting Delivery = APPROVED but not yet delivered — scheduled and
 *    non-scheduled alike. They drop out once a parent marks them delivered
 *    (status → 'fulfilled', delivered_at set). Non-approval rewards never
 *    appear: they're auto-fulfilled at purchase.
 */
import type { Redemption } from '../mocks/rewards';

type RedemptionGroupFields = Pick<Redemption, 'status' | 'deliveredAt'>;

export function isAwaitingApproval(r: RedemptionGroupFields): boolean {
  return r.status === 'pending';
}

export function isAwaitingDelivery(r: RedemptionGroupFields): boolean {
  return r.status === 'approved' && !r.deliveredAt;
}
