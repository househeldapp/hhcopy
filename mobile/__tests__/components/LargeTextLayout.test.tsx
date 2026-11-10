/**
 * Large-text / narrow-window layout contracts (layout audit batch 2).
 *
 * Found on an iPhone SE at Accessibility XL (~2.6× text) and a 320pt-wide
 * window (iPhone 17 with Display Zoom):
 *   - header titles filled half the screen and broke mid-word;
 *   - tab-bar labels broke mid-word ("Ho / me");
 *   - segmented-toggle labels truncated to "Lowe…" in fixed-height cells;
 *   - quick-action captions ran together ("RequestCalendarRewards");
 *   - fixed-height text inputs clipped their text;
 *   - rows with no wrap pushed their trailing item off the right edge;
 *   - the admin master-PIN gate (fixed 320 card, not scrollable) pushed its
 *     title off the top and "Forgot Master PIN?" / Cancel off the bottom.
 *
 * Each test pins the layout contract that fixes one of them. Only tight,
 * fixed-size elements are text-capped; body copy keeps full Dynamic Type.
 */
import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text as RNText,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { render, screen, waitFor, within } from '@testing-library/react-native';
import { Layout } from '../../src/constants';
import { ScreenHero } from '../../src/components/ui/ScreenHero';
import { SegmentedToggle } from '../../src/components/ui/SegmentedToggle';
import { TextInput } from '../../src/components/ui/TextInput';
import { QuickActionCircle } from '../../src/components/ui/QuickActionCircle';
import { PointsBalanceBar } from '../../src/components/rewards/PointsBalanceBar';
import AdminLayout from '../../app/(admin)/_layout';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

// jest.mock calls below are hoisted above these imports by babel-jest.

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  setParams: jest.fn(),
  canGoBack: jest.fn(() => true),
};
jest.mock('expo-router', () => {
  const actual = jest.requireActual('expo-router');
  return {
    ...actual,
    __esModule: true,
    useRouter: () => mockRouter,
    useGlobalSearchParams: () => ({}),
  };
});
jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  // No cached token → the layout renders the master-PIN gate.
  getAdminToken: jest.fn(() => Promise.resolve(null)),
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

const flat = (style: unknown): Record<string, unknown> =>
  (StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}) as Record<string, unknown>;

describe('ScreenHero', () => {
  it('caps the title (not the subtitle) so it cannot fill the screen', () => {
    render(<ScreenHero title="Household Settings" subtitle="The Johnson Family" />);
    expect(screen.getByText('Household Settings').props.maxFontSizeMultiplier).toBe(
      Layout.headerTitleMaxFontScale
    );
    expect(screen.getByText('The Johnson Family').props.maxFontSizeMultiplier).toBeUndefined();
  });
});

describe('SegmentedToggle', () => {
  it('shrinks labels to fit and lets cells grow instead of clipping', () => {
    render(
      <SegmentedToggle
        options={[
          { value: 'low', label: 'Lowest Cost' },
          { value: 'high', label: 'Highest Cost' },
        ]}
        value="low"
        onChange={jest.fn()}
      />
    );
    const label = screen.getByText('Lowest Cost');
    expect(label.props.adjustsFontSizeToFit).toBe(true);
    expect(label.props.maxFontSizeMultiplier).toBe(Layout.controlLabelMaxFontScale);
    const cell = flat(screen.getByRole('button', { name: 'Lowest Cost' }).props.style);
    expect(cell.minHeight as number).toBeGreaterThan(0);
    expect(cell.height).toBeUndefined();
  });
});

describe('TextInput', () => {
  it('uses a minimum (not fixed) height so large text is not clipped', () => {
    render(<TextInput placeholder="your@email.com" value="" onChangeText={jest.fn()} />);
    const input = screen.getByPlaceholderText('your@email.com');
    const container = input.parent?.parent;
    // Walk up to the bordered row and check none of the ancestors pins a fixed height.
    let node = input.parent;
    let sawMin = false;
    while (node && node !== container?.parent) {
      const s = flat(node.props.style);
      if (s.minHeight === 48) sawMin = true;
      expect(s.height).toBeUndefined();
      node = node.parent;
    }
    expect(sawMin).toBe(true);
    expect(flat(input.props.style).height).toBeUndefined();
  });
});

describe('QuickActionCircle', () => {
  it('keeps its caption on one line, shrinking to fit the tile', () => {
    render(<QuickActionCircle icon={null} label="Calendar" onPress={jest.fn()} />);
    const caption = screen.getByText('Calendar');
    expect(caption.props.numberOfLines).toBe(1);
    expect(caption.props.adjustsFontSizeToFit).toBe(true);
    expect(caption.props.maxFontSizeMultiplier).toBe(Layout.controlLabelMaxFontScale);
  });
});

describe('PointsBalanceBar', () => {
  it('wraps the dollar value under the points instead of overflowing', () => {
    render(<PointsBalanceBar points={150} />);
    const row = screen.getByText('(= $15.00 value)').parent?.parent;
    // The row holding icon + points + value wraps.
    const wraps = [row, row?.parent].some(n => n && flat(n.props.style).flexWrap === 'wrap');
    expect(wraps).toBe(true);
  });
});

describe('(admin)/_layout — master-PIN gate', () => {
  const admin = {
    id: 'p1',
    name: 'Dad',
    role: 'admin',
    hasPinSet: true,
    pointsBalance: 0,
    totalXp: 0,
    currentLevel: 1,
    avatarUrl: null,
    avatarColor: '#ff0000',
    dateOfBirth: null,
    notificationsEnabled: true,
  } as unknown as Profile;

  beforeEach(() => {
    useProfileStore.setState({
      profiles: [admin],
      activeProfile: admin,
      household: { id: 'h1', name: 'Benmore House' } as never,
    });
  });

  it('puts title, Forgot Master PIN? and Cancel in a ScrollView, on a fluid card', async () => {
    render(<AdminLayout />);
    await waitFor(() => expect(screen.getByText('Enter Master PIN')).toBeTruthy());
    const scroll = screen.UNSAFE_getByType(ScrollView);
    expect(within(scroll).getByText('Enter Master PIN')).toBeTruthy();
    expect(within(scroll).getByText('Forgot Master PIN?')).toBeTruthy();
    expect(within(scroll).getByText('Cancel')).toBeTruthy();
    // The card is fluid (was a fixed width: 320).
    const card = screen
      .UNSAFE_getAllByType(RNText)
      .find(t => t.props.children === 'Enter Master PIN')?.parent?.parent;
    const cardStyle = flat(card?.props.style);
    expect(cardStyle.width).toBe('100%');
    expect(cardStyle.maxWidth).toBe(320);
  });
});
