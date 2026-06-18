/**
 * Reward Delivery re-arch (decision 1) — /approvals reward grouping.
 * Awaiting Delivery must surface BOTH scheduled and non-scheduled
 * approved-undelivered rewards, and exclude delivered/fulfilled/denied.
 */
import { isAwaitingApproval, isAwaitingDelivery } from '../../src/utils/redemptionGroups';
import type { Redemption } from '../../src/mocks/rewards';

const mk = (over: Partial<Redemption>): Redemption =>
  ({
    id: 'r',
    rewardId: 'rw',
    rewardName: 'Reward',
    rewardIcon: null,
    profileId: 'p',
    pointsSpent: 10,
    status: 'approved',
    scheduledDate: null,
    scheduledTime: null,
    denialReason: '',
    kidComment: '',
    createdAt: '2026-06-18T10:00:00Z',
    deliveredAt: null,
    ...over,
  }) as Redemption;

describe('redemption grouping (decision 1)', () => {
  it('Awaiting Approval = pending only', () => {
    expect(isAwaitingApproval(mk({ status: 'pending' }))).toBe(true);
    expect(isAwaitingApproval(mk({ status: 'approved' }))).toBe(false);
    expect(isAwaitingApproval(mk({ status: 'fulfilled' }))).toBe(false);
  });

  it('Awaiting Delivery surfaces scheduled AND non-scheduled approved-undelivered', () => {
    expect(isAwaitingDelivery(mk({ status: 'approved', scheduledDate: '2026-12-25' }))).toBe(true);
    expect(isAwaitingDelivery(mk({ status: 'approved', scheduledDate: null }))).toBe(true);
  });

  it('Awaiting Delivery excludes delivered, fulfilled, pending, and denied', () => {
    expect(
      isAwaitingDelivery(mk({ status: 'approved', deliveredAt: '2026-06-18T11:00:00Z' }))
    ).toBe(false);
    expect(
      isAwaitingDelivery(mk({ status: 'fulfilled', deliveredAt: '2026-06-18T11:00:00Z' }))
    ).toBe(false);
    expect(isAwaitingDelivery(mk({ status: 'pending' }))).toBe(false);
    expect(isAwaitingDelivery(mk({ status: 'denied' }))).toBe(false);
  });
});
