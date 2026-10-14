/**
 * In-period progress indicator.
 *
 * The point of this component is that it is NOT LevelProgress. XP settles once
 * a week, so without a separate live indicator the profile card would sit
 * frozen for six days — but repointing LevelProgress's bar at the period ratio
 * would contradict its own "N / M XP to Level L" label. These tests pin the
 * split and the effort-weighted semantics.
 */
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';

import {
  PeriodProgressCard,
  periodFraction,
} from '../../src/components/gamification/PeriodProgressCard';

const p = (numerator: number, denominator: number, periodStart = '2026-08-17') => ({
  numerator,
  denominator,
  periodStart,
});

describe('periodFraction', () => {
  it('is the plain ratio', () => {
    expect(periodFraction(p(1, 4))).toBe(0.25);
    expect(periodFraction(p(3, 4))).toBe(0.75);
    expect(periodFraction(p(4, 4))).toBe(1);
  });

  it('reads FULL when nothing is assigned', () => {
    // denominator 0 settles as a full award ("nothing assigned levels
    // anyway"), so an empty bar would misinform.
    expect(periodFraction(p(0, 0))).toBe(1);
  });

  it('clamps rather than exceeding 1', () => {
    expect(periodFraction(p(9, 4))).toBe(1);
  });

  it('never returns a negative fraction', () => {
    expect(periodFraction(p(-2, 4))).toBe(0);
  });
});

describe('PeriodProgressCard', () => {
  it('reports effort, not chore count', () => {
    // 3 of 4 is effort-weighted — a High chore (3) done out of High+Low (4).
    // Saying "3 of 4 chores" would be wrong for any mixed list.
    render(<PeriodProgressCard progress={p(3, 4)} />);
    expect(screen.getByText('3 of 4 effort done')).toBeTruthy();
    expect(screen.getByText('75%')).toBeTruthy();
  });

  it('shows the nothing-assigned state instead of 0%', () => {
    render(<PeriodProgressCard progress={p(0, 0)} />);
    expect(screen.getByText('All clear')).toBeTruthy();
    expect(screen.getByText(/Nothing assigned/)).toBeTruthy();
    expect(screen.queryByText('0%')).toBeNull();
  });

  it('renders a zero week as 0%, not as all-clear', () => {
    render(<PeriodProgressCard progress={p(0, 6)} />);
    expect(screen.getByText('0%')).toBeTruthy();
    expect(screen.getByText('0 of 6 effort done')).toBeTruthy();
    expect(screen.queryByText('All clear')).toBeNull();
  });

  it('compact mode drops the caption but keeps the figure', () => {
    render(<PeriodProgressCard progress={p(2, 4)} compact />);
    expect(screen.getByText('50%')).toBeTruthy();
    expect(screen.queryByText('2 of 4 effort done')).toBeNull();
  });

  it('exposes progressbar a11y with the real counts', () => {
    render(<PeriodProgressCard progress={p(2, 5)} />);
    const bar = screen.getByRole('progressbar');
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 5, now: 2 });
  });

  it('describes the empty week in a11y text rather than as 0 of 0', () => {
    render(<PeriodProgressCard progress={p(0, 0)} />);
    const bar = screen.getByRole('progressbar');
    expect(bar.props.accessibilityValue).toEqual({ text: 'No chores assigned this week' });
  });

  // Re-walk 2026-10-14: on Android the header read just "This" — the label,
  // sized to its own text in a space-between row, was measured a hair narrow
  // and "week" wrapped onto a line that never showed. Layout can't be seen in
  // a unit test; this pins the fix (label takes the free width, the figure
  // never shrinks). The device re-walk is the real check.
  it('lets "This week" take the free width so Android cannot wrap it', () => {
    render(<PeriodProgressCard progress={p(12, 40)} />);
    const label = StyleSheet.flatten(screen.getByText('This week').props.style);
    const figure = StyleSheet.flatten(screen.getByText('30%').props.style);
    expect(label.flex).toBe(1);
    expect(figure.flexShrink).toBe(0);
  });
});
