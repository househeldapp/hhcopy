/**
 * First-set PIN routing (FORCED_PIN_TOKEN_GAP fix) — profileStore.setProfilePin
 * must route a pinless ADMIN profile's first PIN through the JWT-authorized
 * set-initial-pin service (no admin token involved), while every other PIN
 * write keeps the admin-gated PATCH:
 *   1. pinless admin  → setInitialProfilePin (criterion 1/4: the trap save
 *      no longer depends on an admin token existing)
 *   2. admin WITH pin → patchProfile (criterion 2: overwrite stays gated)
 *   3. pinless member → patchProfile (the exemption is admin-first-set only)
 */
import { useProfileStore } from '../../src/stores/profileStore';
import * as auth from '../../src/services/auth';
import type { Profile } from '../../src/types';

jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/services/auth'),
  setInitialProfilePin: jest.fn(),
  patchProfile: jest.fn(),
}));

const mockedSetInitial = auth.setInitialProfilePin as jest.Mock;
const mockedPatch = auth.patchProfile as jest.Mock;

const mkProfile = (over: Partial<Profile> = {}): Profile =>
  ({
    id: 'p1',
    name: 'Mom',
    role: 'admin',
    pin: null,
    hasPinSet: false,
    avatarUrl: null,
    avatarColor: null,
    pointsBalance: 0,
    totalXp: 0,
    ...over,
  }) as unknown as Profile;

beforeEach(() => {
  jest.clearAllMocks();
  mockedSetInitial.mockResolvedValue({ hasPinSet: true });
  mockedPatch.mockResolvedValue({ hasPinSet: true });
});

describe('profileStore.setProfilePin — first-set routing (forced-PIN token gap)', () => {
  it('routes a pinless ADMIN first-set through setInitialProfilePin, not the admin-gated PATCH', async () => {
    const admin = mkProfile({ role: 'admin', hasPinSet: false });
    useProfileStore.setState({ profiles: [admin], activeProfile: null });

    await useProfileStore.getState().setProfilePin('p1', '1234', { silentOnAdminRequired: true });

    expect(mockedSetInitial).toHaveBeenCalledWith('p1', '1234');
    expect(mockedPatch).not.toHaveBeenCalled();
    expect(useProfileStore.getState().profiles[0].hasPinSet).toBe(true);
  });

  it('keeps the admin-gated PATCH for an admin whose PIN is already set (overwrite)', async () => {
    const admin = mkProfile({ hasPinSet: true });
    useProfileStore.setState({ profiles: [admin], activeProfile: null });

    await useProfileStore.getState().setProfilePin('p1', '9999');

    expect(mockedPatch).toHaveBeenCalledWith('p1', { pin: '9999' }, undefined);
    expect(mockedSetInitial).not.toHaveBeenCalled();
  });

  it('keeps the admin-gated PATCH for a pinless MEMBER (exemption is admin-only)', async () => {
    const kid = mkProfile({ role: 'member', hasPinSet: false });
    useProfileStore.setState({ profiles: [kid], activeProfile: null });

    await useProfileStore.getState().setProfilePin('p1', '2222');

    expect(mockedPatch).toHaveBeenCalledWith('p1', { pin: '2222' }, undefined);
    expect(mockedSetInitial).not.toHaveBeenCalled();
  });

  it('rolls back the optimistic update when the first-set call rejects', async () => {
    const admin = mkProfile({ role: 'admin', hasPinSet: false });
    useProfileStore.setState({ profiles: [admin], activeProfile: null });
    mockedSetInitial.mockRejectedValue(
      Object.assign(new Error('403'), { response: { status: 403 } })
    );

    await expect(useProfileStore.getState().setProfilePin('p1', '1234')).rejects.toBeTruthy();
    expect(useProfileStore.getState().profiles[0].hasPinSet).toBe(false);
  });
});
