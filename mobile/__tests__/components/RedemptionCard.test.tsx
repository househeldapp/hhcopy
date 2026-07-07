/**
 * Bryson QA — history rows render every date/time in the long form
 * ("Sat, Jul 4, 2026 at 7:00 AM") via the shared scheduled-date util.
 */
import { render, screen } from '@testing-library/react-native';

import { RedemptionCard } from '../../src/components/rewards/RedemptionCard';
import { Redemption } from '../../src/mocks/rewards';

const baseRedemption: Redemption = {
  id: 'rd-test',
  rewardId: 'rw-001',
  rewardName: 'Movie Night',
  rewardIcon: '🎬',
  profileId: 'p-1',
  pointsSpent: 50,
  status: 'fulfilled',
  scheduledDate: '2026-07-04',
  scheduledTime: '07:00',
  denialReason: '',
  kidComment: '',
  createdAt: '2026-07-01T18:30:00',
  processedAt: null,
  deliveredAt: '2026-07-04T07:15:00',
};

describe('RedemptionCard long dates', () => {
  it('renders created, scheduled, and delivered timestamps in long form', () => {
    render(<RedemptionCard redemption={baseRedemption} />);
    // createdAt — 2026-07-01 is a Wednesday.
    expect(screen.getByText(/Wed, Jul 1, 2026 at 6:30 PM/)).toBeTruthy();
    expect(screen.getByText('Scheduled: Sat, Jul 4, 2026 at 7:00 AM')).toBeTruthy();
    expect(screen.getByText('Delivered: Sat, Jul 4, 2026 at 7:15 AM')).toBeTruthy();
  });

  it('omits scheduled/delivered rows when those fields are null', () => {
    render(
      <RedemptionCard
        redemption={{
          ...baseRedemption,
          status: 'pending',
          scheduledDate: null,
          scheduledTime: null,
          deliveredAt: null,
        }}
      />
    );
    expect(screen.queryByText(/Scheduled:/)).toBeNull();
    expect(screen.queryByText(/Delivered:/)).toBeNull();
  });
});
