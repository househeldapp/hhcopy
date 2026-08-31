/**
 * PlanCard — the `compact` picker variant (Apple 3.1.1 resubmit, item 2).
 *
 * The signup pay screen's scroll content was ~1.8× its viewport, so the clip
 * boundary landed mid-Annual-card directly above the pay CTA. The feature
 * bullet list is byte-identical across the two plans there (save annual's
 * "SAVE 58% vs monthly") and costs ~136pt per card — dropping it in the picker
 * is what gets both cards above the fold.
 *
 * ★ The load-bearing assertion in this file is that `compact` DEFAULTS OFF:
 * (admin)/subscription/index.tsx (manage) and subscribe.tsx (re-subscribe)
 * pass nothing and must keep rendering the full card, bullets included.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';

import { PlanCard } from '../../src/components/subscription/PlanCard';
import type { SubscriptionPlan } from '../../src/types';

const annualPlan: SubscriptionPlan = {
  id: 'plan-y',
  name: 'Annual',
  monthlyPrice: 0,
  yearlyPrice: 39.99,
  maxMembers: 0,
  maxChoresPerWeek: 0,
  features: ['Unlimited family members', 'Unlimited chores', 'SAVE 58% vs monthly'],
  isRecommended: true,
};

const monthlyPlan: SubscriptionPlan = {
  ...annualPlan,
  id: 'plan-m',
  name: 'Monthly',
  monthlyPrice: 7.99,
  yearlyPrice: 0,
  features: ['Unlimited family members', 'Unlimited chores'],
  isRecommended: false,
};

describe('compact defaults OFF — the manage/re-subscribe contexts are untouched', () => {
  it('renders every feature bullet when `compact` is not passed at all', () => {
    render(<PlanCard plan={annualPlan} billingCycle="yearly" isSelected={false} />);

    expect(screen.getByText('Unlimited family members')).toBeTruthy();
    expect(screen.getByText('Unlimited chores')).toBeTruthy();
    expect(screen.getByText('SAVE 58% vs monthly')).toBeTruthy();
  });

  it('renders every feature bullet in the picker shape too (onSelect, no compact)', () => {
    render(
      <PlanCard
        plan={monthlyPlan}
        billingCycle="monthly"
        isSelected
        onSelect={() => {}}
        // deliberately no `compact`
      />
    );

    expect(screen.getByText('Unlimited family members')).toBeTruthy();
    expect(screen.getByText('Unlimited chores')).toBeTruthy();
  });

  it('renders every feature bullet when compact is passed explicitly false', () => {
    render(<PlanCard plan={annualPlan} billingCycle="yearly" isSelected={false} compact={false} />);

    expect(screen.getByText('SAVE 58% vs monthly')).toBeTruthy();
  });
});

describe('compact ON — bullets dropped, plan identity intact', () => {
  it('drops the feature bullets', () => {
    render(<PlanCard plan={annualPlan} billingCycle="yearly" isSelected={false} compact />);

    expect(screen.queryByText('Unlimited family members')).toBeNull();
    expect(screen.queryByText('Unlimited chores')).toBeNull();
    expect(screen.queryByText('SAVE 58% vs monthly')).toBeNull();
  });

  it('keeps the name, the price, the per-month line and the BEST VALUE badge', () => {
    render(<PlanCard plan={annualPlan} billingCycle="yearly" isSelected={false} compact />);

    expect(screen.getByText('Annual')).toBeTruthy();
    // Price and interval are children of one Text, so the node's text is joined.
    expect(screen.getByText('$39.99/yr')).toBeTruthy();
    // Per-month equivalence is how a parent compares the two plans — it must
    // survive the trim.
    expect(screen.getByText('$3.33/mo')).toBeTruthy();
    expect(screen.getByText('BEST VALUE')).toBeTruthy();
  });

  it('keeps the monthly card selectable and announced as selected', () => {
    const onSelect = jest.fn();
    render(
      <PlanCard plan={monthlyPlan} billingCycle="monthly" isSelected onSelect={onSelect} compact />
    );

    expect(screen.getByText('Monthly')).toBeTruthy();
    expect(screen.getByText('$7.99/mo')).toBeTruthy();
    expect(screen.getByRole('button', { selected: true })).toBeTruthy();
  });
});
