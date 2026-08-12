/**
 * CI wall — every Household Settings row must go somewhere real.
 *
 * `app/(admin)/index.tsx` dispatches a menu row through a `routes` record and
 * falls back to `/(admin)/placeholder` for any title it doesn't recognise. That
 * fallback screen renders "Coming Soon" and "Coming in Sprint ??" — a
 * Guideline 2.1 pattern if App Review ever reaches it.
 *
 * Today it is unreachable: all of ADMIN_SECTIONS is mapped. Nothing enforced
 * that, though — adding a twelfth section without a route would have shipped a
 * "Coming Soon" screen silently. This test presses every section the app
 * actually renders and fails if any lands on the placeholder, so the omission
 * becomes a red build instead of a review finding.
 *
 * Driven off the exported ADMIN_SECTIONS rather than a hardcoded list on
 * purpose: a new section joins this loop automatically. A hardcoded copy would
 * pass forever while the real menu grew past it.
 *
 * COPPA_PLACEHOLDER_SWEEP §1 hit 3. The route file is deliberately NOT deleted
 * (post-launch decision) — this wall makes keeping it safe.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    setParams: jest.fn(),
  }),
  useLocalSearchParams: () => ({}),
  useGlobalSearchParams: () => ({}),
  useSegments: () => [],
  usePathname: () => '/',
  useFocusEffect: jest.fn(),
  Stack: Object.assign(() => null, { Screen: () => null }),
}));

jest.mock('../../src/services/auth', () => ({
  updateHouseholdSettings: jest.fn(),
}));

import AdminHome, { ADMIN_SECTIONS } from '../../app/(admin)/index';
import { useProfileStore } from '../../src/stores';
import type { Household } from '../../src/types';

const PLACEHOLDER_ROUTE = '/(admin)/placeholder';

function household(): Household {
  return {
    id: 'hh-1',
    name: 'Test Fam',
    masterPin: '',
    createdAt: '2026-01-01T00:00:00Z',
    onboardingCompletedAt: '2026-01-02T00:00:00Z',
    timezone: 'America/New_York',
    timezoneManuallySet: false,
    dailyCheckinHour: 8,
  };
}

beforeEach(() => {
  mockPush.mockReset();
  useProfileStore.setState({ profiles: [], household: household() });
});

describe('admin settings rows never fall through to the placeholder screen', () => {
  it('has at least one section to check (guards against a vacuous pass)', () => {
    expect(ADMIN_SECTIONS.length).toBeGreaterThan(0);
  });

  it.each(ADMIN_SECTIONS.map(s => s.title))('%s routes to a real screen', title => {
    render(<AdminHome />);

    fireEvent.press(screen.getByLabelText(title));

    expect(mockPush).toHaveBeenCalledTimes(1);
    const target = mockPush.mock.calls[0][0];
    // A mapped section pushes a plain route string; the fallback pushes an
    // object with { pathname, params }. Assert on both shapes so neither form
    // of a placeholder push slips through.
    const pathname = typeof target === 'string' ? target : target?.pathname;
    expect(pathname).not.toBe(PLACEHOLDER_ROUTE);
    expect(pathname).toBeTruthy();
  });

  it('every section title is dispatchable — none silently does nothing', () => {
    for (const { title } of ADMIN_SECTIONS) {
      mockPush.mockReset();
      render(<AdminHome />);
      fireEvent.press(screen.getByLabelText(title));
      expect(mockPush).toHaveBeenCalled();
      screen.unmount();
    }
  });
});
