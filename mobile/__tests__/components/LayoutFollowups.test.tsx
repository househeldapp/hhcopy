/**
 * Large-text layout follow-ups (layout audit batch 3, S-42 / S-44 / S-45).
 *
 * Found on an iPhone SE at Accessibility XL and a 320dp Android at font 1.3:
 *   - S-42: setup "Add chores" / "Add rewards" kept the title fixed above the
 *     suggestions, leaving the grid a sliver;
 *   - S-44: the calendar day panel's status chip broke mid-word ("Incom / plete");
 *   - S-45: the pending-payment date broke mid-word ("Mon, No / vember 9")
 *     beside Pay / Decline.
 *
 * Each test pins the layout contract that fixes one of them.
 */
import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text as RNText,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { render, screen, within } from '@testing-library/react-native';

import { Layout } from '../../src/constants';
import { ChoreStatusBadge } from '../../src/components/chores/ChoreStatusBadge';
import SetupChores from '../../app/(setup)/chores';
import SetupRewards from '../../app/(setup)/rewards';
import AllowanceLandingScreen from '../../app/(admin)/allowance/index';
import { useSetupStore } from '../../src/stores';
import { useAllowanceStore } from '../../src/stores/allowanceStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { AllowancePayment } from '../../src/services/allowance';

const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}) as Record<string, unknown>;

describe('S-42 — setup preset pickers', () => {
  beforeEach(() => {
    useSetupStore.setState({ chores: [], rewards: [] });
  });

  it('scrolls the "Add chores" title with the suggestions', () => {
    render(<SetupChores />);
    const scroll = screen.UNSAFE_getByType(ScrollView);
    expect(within(scroll).getByText('Add chores')).toBeTruthy();
    expect(within(scroll).getByLabelText('Create your own chore')).toBeTruthy();
  });

  it('scrolls the "Add rewards" title with the suggestions', () => {
    render(<SetupRewards />);
    const scroll = screen.UNSAFE_getByType(ScrollView);
    expect(within(scroll).getByText('Add rewards')).toBeTruthy();
  });
});

describe('S-44 — ChoreStatusBadge', () => {
  it('keeps its label on one line, shrinking to fit a narrow column', () => {
    render(<ChoreStatusBadge status="incomplete" />);
    const label = screen.UNSAFE_getAllByType(RNText).find(t => t.props.children === 'Incomplete');
    expect(label?.props.numberOfLines).toBe(1);
    expect(label?.props.adjustsFontSizeToFit).toBe(true);
    expect(flat(label?.parent?.parent?.props.style).maxWidth).toBe('100%');
  });
});

describe('S-45 — admin allowance pending payments', () => {
  const payment: AllowancePayment = {
    id: 'pay-1',
    profileId: 'kid-1',
    profileName: 'Lily',
    amount: 200,
    status: 'pending',
    periodLabel: 'Week of Nov 9',
    createdAt: '2026-11-09T12:00:00Z',
    processedAt: null,
    isEarly: false,
  };

  beforeEach(() => {
    useProfileStore.setState({ profiles: [] });
    useAllowanceStore.setState({
      pendingPayments: [payment],
      load: jest.fn(async () => {}),
      loading: false,
      loaded: true,
      error: null,
    });
  });

  it('wraps Pay / Decline below the text instead of squeezing the date', () => {
    render(<AllowanceLandingScreen />);
    const name = screen.UNSAFE_getAllByType(RNText).find(t => t.props.children === 'Lily');
    // Text (wrapper) → host Text → info column → row.
    const info = name?.parent?.parent;
    const infoStyle = flat(info?.props.style);
    expect(infoStyle.minWidth).toBe(Layout.minReadableTextWidth);
    expect(infoStyle.flexShrink).toBe(1);
    let row = info?.parent;
    while (row && flat(row.props.style).flexDirection !== 'row') row = row.parent;
    expect(flat(row?.props.style).flexWrap).toBe('wrap');
  });
});
