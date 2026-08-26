/**
 * BANNER_DOUBLE_INSET_RECON option (a) — structural guard for the nested
 * SafeAreaProvider in app/(admin)/_layout.tsx.
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS CAN AND CANNOT PROVE — read before trusting it.
 * ---------------------------------------------------------------------------
 * jest runs NO Yoga layout and NO UIKit. `RNCSafeAreaProvider` is a native
 * view, and jest.setup.ts replaces it with a pass-through
 * (`({children}) => children`) plus `useSafeAreaInsets → all zeros`.
 *
 * ★ Therefore an assertion like `expect(paddingTop).toBe(0)` here would be
 * asserting THE MOCK, not the fix. It would pass identically with and without
 * the provider, and it would pass on a build where the gap is still 59pt. No
 * such assertion appears in this file, and none should be added.
 *
 * PROVES (tree shape, which is exactly where the regression lives):
 *   - a nested SafeAreaProvider exists inside the admin layout
 *   - the <Stack> is a DESCENDANT of it — otherwise the screens' own
 *     `SafeAreaView edges={['top']}` keeps resolving to the ROOT provider and
 *     double-counts insets.top, which is the defect
 *   - ★ SubscriptionLapsedBanner is NOT a descendant of it. This is the one
 *     mistake that silently re-breaks #670: inside the provider the banner
 *     reads top: 0 instead of the window's 59 and goes straight back under the
 *     Dynamic Island. TopOverlayInsets.test.tsx renders the banner in
 *     ISOLATION with a mocked hook, so it passes either way — it cannot catch
 *     this. This file is the only guard.
 *
 * DOES NOT PROVE:
 *   - that the 59pt gap actually closes (needs UIKit frame-relative insets)
 *   - that the nested provider reports top: 0 below the banner
 *   - the one-frame 59→0 correction on entering admin while lapsed
 *   - that a nested provider composes correctly inside the native stack
 * Those four are Leke's device gate. There is no jest assertion for them.
 */
import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';

jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  getAdminToken: jest.fn(() => Promise.resolve('cached-admin-token')),
  setAdminToken: jest.fn(() => Promise.resolve()),
  clearAdminToken: jest.fn(() => Promise.resolve()),
}));

import AdminLayout from '../../app/(admin)/_layout';
import { SubscriptionLapsedBanner } from '../../src/components/subscription/SubscriptionLapsedBanner';
import { useProfileStore } from '../../src/stores/profileStore';
import { useEntitlementStore } from '../../src/stores/entitlementStore';
import { useSubscriptionStore } from '../../src/stores/subscriptionStore';
import type { Profile } from '../../src/types';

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

/**
 * Render the admin layout in its UNLOCKED state (cached admin token).
 *
 * ★ Every assertion below compares a COUNT, never an array of test instances.
 * react-test-renderer instances are deeply circular; `expect(instances).toHaveLength(0)`
 * makes jest serialise them to build the failure diff, which exhausts the heap
 * and kills the worker — the guard then "fails" with a V8 stack trace instead
 * of telling you the banner moved. Verified: asserting on instances OOM'd the
 * process under the exact regression this file exists to catch.
 */
async function renderUnlockedAdmin() {
  const view = render(<AdminLayout />);
  // The gate resolves asynchronously off getAdminToken; wait for the Stack to
  // exist before asserting on tree shape.
  await waitFor(() => expect(view.UNSAFE_root.findAllByType(Stack).length).toBe(1));
  return view;
}

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({
    profiles: [admin],
    activeProfile: admin,
    household: { id: 'h1', name: 'Benmore House' } as never,
  });
  // ★ Lapsed — the banner must be genuinely rendering, so the configuration
  // under test is the defective one, not a null component.
  useEntitlementStore.setState({ isEntitled: false, lapsedDetail: null });
  useSubscriptionStore.setState({ subscription: null } as never);
});

describe('(admin)/_layout — nested SafeAreaProvider placement', () => {
  it('mounts exactly one nested SafeAreaProvider', async () => {
    const view = await renderUnlockedAdmin();
    // One, not two: a second nested provider would re-zero insets for a
    // subtree that has already been corrected.
    expect(view.UNSAFE_root.findAllByType(SafeAreaProvider).length).toBe(1);
  });

  it('wraps the <Stack> in the nested provider', async () => {
    const view = await renderUnlockedAdmin();
    const provider = view.UNSAFE_root.findByType(SafeAreaProvider);
    // If the Stack sat OUTSIDE, every screen's SafeAreaView would keep
    // resolving to the root provider and double-count insets.top.
    expect(provider.findAllByType(Stack).length).toBe(1);
  });

  it('★ keeps SubscriptionLapsedBanner OUTSIDE the nested provider (#670 guard)', async () => {
    const view = await renderUnlockedAdmin();
    const provider = view.UNSAFE_root.findByType(SafeAreaProvider);

    // The banner exists in the tree...
    expect(view.UNSAFE_root.findAllByType(SubscriptionLapsedBanner).length).toBe(1);
    // ...but NOT under the provider. Inside it, the banner reads top: 0 and
    // loses its Dynamic Island clearance.
    const insideProvider = provider.findAllByType(SubscriptionLapsedBanner).length;
    expect(insideProvider).toBe(0);
  });

  it('★ orders the banner BEFORE the provider, so it renders above the Stack', async () => {
    const view = await renderUnlockedAdmin();
    const banner = view.UNSAFE_root.findByType(SubscriptionLapsedBanner);
    const provider = view.UNSAFE_root.findByType(SafeAreaProvider);

    // Both are children of the same layout root. Sibling ORDER is what puts
    // the banner visually above the screens rather than overlapping them —
    // swapping them would put the Stack's opaque background over the banner.
    // Compared as booleans/indices, never as instances (see renderUnlockedAdmin).
    expect(banner.parent === provider.parent).toBe(true);
    const siblings = banner.parent!.children;
    const bannerIdx = siblings.indexOf(banner);
    const providerIdx = siblings.indexOf(provider);
    expect(bannerIdx).toBeGreaterThanOrEqual(0);
    expect(providerIdx).toBeGreaterThan(bannerIdx);
  });
});
