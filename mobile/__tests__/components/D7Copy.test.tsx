/**
 * D-7 (proposed copy, awaiting Leke) — sweep S-24 and S-26.
 *
 * S-24: the locked-badge modal said "Requirements hidden — keep completing
 *       chores!" right under "1/10 completions to Uncommon".
 * S-26: Payment History showed account events as payments — "Subscription
 *       will cancel at period end · $0.00 · Paid".
 */
import { render, screen } from '@testing-library/react-native';

import { lockedBadgeMessage } from '../../src/components/gamification/BadgeDetailModal';
import { TransactionRow } from '../../src/components/subscription/TransactionRow';

describe('S-24 locked badge', () => {
  it('says how many completions unlock the tapped tier', () => {
    expect(lockedBadgeMessage(2, 1)).toBe('Complete this chore 9 more times to unlock Uncommon.');
    expect(lockedBadgeMessage(3, 24)).toBe('Complete this chore 1 more time to unlock Rare.');
  });

  it('falls back to a plain line when the tier is unknown', () => {
    expect(lockedBadgeMessage(undefined, 5)).toBe('Keep completing this chore to unlock it.');
  });
});

describe('S-26 payment history', () => {
  it('shows an account event without an amount or a "Paid" badge', () => {
    render(
      <TransactionRow
        transaction={{
          id: 't1',
          description: 'Subscription will cancel at period end.',
          amount: 0,
          status: 'info',
          date: '2026-10-13T12:00:00Z',
        }}
      />
    );
    expect(screen.getByText('Subscription will cancel at period end.')).toBeTruthy();
    expect(screen.queryByText('Paid')).toBeNull();
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('still shows a real payment as Paid with its amount', () => {
    render(
      <TransactionRow
        transaction={{
          id: 't2',
          description: 'Parental consent verification',
          amount: 1,
          status: 'paid',
          date: '2026-10-13T12:00:00Z',
        }}
      />
    );
    expect(screen.getByText('Paid')).toBeTruthy();
    expect(screen.getByText('$1.00')).toBeTruthy();
  });
});
