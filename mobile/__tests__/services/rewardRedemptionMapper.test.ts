/**
 * Awaiting-delivery parser gap — the redemption mapper must normalize
 * scheduled_time to HH:mm, mirroring the chore mapper (due_time.slice(0, 5)).
 * DRF TimeField serializes HH:mm:ss; leaving the seconds in is what fed the
 * formatter its invalid "...T19:30:00:00" ISO string.
 */
import { listRedemptions } from '../../src/services/rewards';
import { api } from '../../src/services/api';

jest.mock('../../src/services/api', () => ({
  api: {
    get: jest.fn(),
  },
}));

const apiRedemption = (overrides: Record<string, unknown>) => ({
  id: 'rd1',
  reward: 'rw1',
  reward_name: 'Movie night',
  reward_icon: '🍿',
  profile: 'p1',
  points_spent: 50,
  status: 'approved',
  scheduled_date: '2026-05-21',
  scheduled_time: '19:30:00',
  approved_by: null,
  denial_reason: '',
  kid_comment: '',
  created_at: '2026-05-20T10:00:00Z',
  processed_at: null,
  delivered_at: null,
  ...overrides,
});

const mockList = (redemptions: unknown[]) => {
  (api.get as jest.Mock).mockResolvedValue({
    data: { results: redemptions, count: redemptions.length },
  });
};

describe('redemption mapper scheduledTime normalization', () => {
  beforeEach(() => jest.clearAllMocks());

  it('slices HH:mm:ss to HH:mm (matches the chore mapper)', async () => {
    mockList([apiRedemption({ scheduled_time: '19:30:00' })]);
    const [redemption] = await listRedemptions();
    expect(redemption.scheduledTime).toBe('19:30');
  });

  it('passes an already-HH:mm time through unchanged', async () => {
    mockList([apiRedemption({ scheduled_time: '19:30' })]);
    const [redemption] = await listRedemptions();
    expect(redemption.scheduledTime).toBe('19:30');
  });

  it('keeps a null scheduled_time as null (unscheduled / Ready now path)', async () => {
    mockList([apiRedemption({ scheduled_time: null, scheduled_date: null })]);
    const [redemption] = await listRedemptions();
    expect(redemption.scheduledTime).toBeNull();
  });
});
