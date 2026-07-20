/**
 * T-1 Phase B (Mobile P1) — profileStore.
 *
 * Covers the session/PIN-validation surface that was 0% tested:
 * loadFromApiUser, active-profile selection, the local PIN validators
 * (master + per-profile, with master-PIN override), the last-admin delete
 * guard, the points-balance floor, and changeMasterPin's commit-after-ack.
 */
import { useProfileStore } from '../../src/stores/profileStore';

jest.mock('../../src/services/auth', () => {
  const actual = jest.requireActual('../../src/services/auth');
  return {
    __esModule: true,
    ...actual,
    changeMasterPin: jest.fn(() => Promise.resolve()),
    patchProfile: jest.fn(() => Promise.resolve({})),
  };
});

jest.mock('../../src/services/compliance', () => ({
  __esModule: true,
  deleteProfileData: jest.fn(() =>
    Promise.resolve({ id: 'req1', status: 'completed', subject_profile_name: '', deletion_log: [] })
  ),
}));

import * as auth from '../../src/services/auth';
import { deleteProfileData } from '../../src/services/compliance';

const mkProfile = (over: Record<string, unknown> = {}) =>
  ({
    id: 'p1',
    name: 'Kid',
    role: 'member',
    pin: null,
    hasPinSet: false,
    pointsBalance: 0,
    totalXp: 0,
    ...over,
  }) as never;

const mkApiProfile = (over: Record<string, unknown> = {}) => ({
  id: 'ap1',
  household: 'h1',
  name: 'Parent',
  avatar_url: '',
  avatar_color: '#fff',
  role: 'admin',
  date_of_birth: null,
  coppa_consent_given: false,
  coppa_consent_date: null,
  total_xp: 0,
  current_level: 1,
  points_balance: 0,
  allowance_amount: 0,
  notifications_enabled: true,
  has_seen_notification_prompt: false,
  has_pin_set: false,
  is_admin: true,
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
  ...over,
});

const mkApiUser = (profiles: ReturnType<typeof mkApiProfile>[]) =>
  ({
    id: 'u1',
    email: 'p@example.com',
    household: {
      id: 'h1',
      name: 'The Smiths',
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      onboarding_completed_at: null,
      profiles,
    },
  }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [], activeProfile: null, household: null });
});

describe('profileStore — loadFromApiUser', () => {
  it('maps the API user into profiles + household', () => {
    useProfileStore.getState().loadFromApiUser(mkApiUser([mkApiProfile({ name: 'Mum' })]));
    const state = useProfileStore.getState();
    expect(state.profiles).toHaveLength(1);
    expect(state.profiles[0].name).toBe('Mum');
    expect(state.household?.name).toBe('The Smiths');
  });
});

describe('profileStore — active profile', () => {
  it('sets and clears the active profile', () => {
    const p = mkProfile();
    useProfileStore.getState().setActiveProfile(p);
    expect(useProfileStore.getState().activeProfile).toBe(p);
    useProfileStore.getState().clearActiveProfile();
    expect(useProfileStore.getState().activeProfile).toBeNull();
  });
});

describe('profileStore — PIN validation', () => {
  it('validateMasterPin matches the household master PIN only', () => {
    useProfileStore.setState({ household: { masterPin: '4321' } as never });
    expect(useProfileStore.getState().validateMasterPin('4321')).toBe(true);
    expect(useProfileStore.getState().validateMasterPin('0000')).toBe(false);
  });

  it('validateProfilePin accepts the profile PIN, the master PIN, and rejects others', () => {
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'p1', pin: '1111', hasPinSet: true })],
      household: { masterPin: '9999' } as never,
    });
    const { validateProfilePin } = useProfileStore.getState();
    expect(validateProfilePin('p1', '1111')).toBe(true); // own PIN
    expect(validateProfilePin('p1', '9999')).toBe(true); // master override
    expect(validateProfilePin('p1', '0000')).toBe(false); // wrong
    expect(validateProfilePin('missing', '1111')).toBe(false); // unknown profile
  });
});

describe('profileStore — setProfilePin', () => {
  // FORCED-PIN fix Part 2: the forced-creation modal opts its PATCH out of
  // the admin re-prompt (which can't present over a native modal on iOS).
  // The store must forward that flag to the auth service unchanged.
  //
  // First-set exemption (FORCED_PIN_TOKEN_GAP): a pinless ADMIN now routes
  // via setInitialProfilePin instead of the gated PATCH — these fixtures
  // use hasPinSet: true so they keep pinning the PATCH (overwrite) path;
  // the first-set routing has its own suite (profileStoreFirstSetPin).
  it('forwards request opts (silentOnAdminRequired) to patchProfile', async () => {
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'a1', role: 'admin', hasPinSet: true })],
    });
    await useProfileStore.getState().setProfilePin('a1', '1234', { silentOnAdminRequired: true });
    expect(auth.patchProfile).toHaveBeenCalledWith(
      'a1',
      { pin: '1234' },
      { silentOnAdminRequired: true }
    );
  });

  it('omits opts when none are passed (existing call sites unchanged)', async () => {
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'a1', role: 'admin', hasPinSet: true })],
    });
    await useProfileStore.getState().setProfilePin('a1', '1234');
    expect(auth.patchProfile).toHaveBeenCalledWith('a1', { pin: '1234' }, undefined);
  });

  it('rolls back the optimistic update and rethrows when the PATCH fails', async () => {
    (auth.patchProfile as jest.Mock).mockRejectedValueOnce(new Error('403'));
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'a1', role: 'admin', pin: '1111', hasPinSet: true })],
    });
    await expect(useProfileStore.getState().setProfilePin('a1', '1234')).rejects.toThrow('403');
    const profile = useProfileStore.getState().profiles.find(p => p.id === 'a1');
    // Rollback restores the ORIGINAL pinned state, not hasPinSet: true from
    // the optimistic write.
    expect(profile?.pin).toBe('1111');
  });
});

describe('profileStore — deleteProfile (server-first compliance deletion)', () => {
  it('calls the compliance endpoint and removes the profile only after it resolves', async () => {
    useProfileStore.setState({
      profiles: [mkProfile({ id: 'p1' }), mkProfile({ id: 'p2', name: 'Sib' })],
    });
    await useProfileStore.getState().deleteProfile('p1');
    expect(deleteProfileData).toHaveBeenCalledWith('p1');
    expect(useProfileStore.getState().profiles.map(p => p.id)).toEqual(['p2']);
  });

  it('clears the active profile when it is the one deleted', async () => {
    const p = mkProfile({ id: 'p1' });
    useProfileStore.setState({ profiles: [p], activeProfile: p });
    await useProfileStore.getState().deleteProfile('p1');
    expect(useProfileStore.getState().activeProfile).toBeNull();
  });

  it('keeps the profile and rethrows when the server rejects (e.g. last-admin guard)', async () => {
    (deleteProfileData as jest.Mock).mockRejectedValueOnce(
      new Error('Cannot delete the last admin profile.')
    );
    useProfileStore.setState({ profiles: [mkProfile({ id: 'a1', role: 'admin' })] });
    await expect(useProfileStore.getState().deleteProfile('a1')).rejects.toThrow('last admin');
    expect(useProfileStore.getState().profiles).toHaveLength(1);
  });
});

describe('profileStore — updatePointsBalance', () => {
  it('floors the balance at zero', () => {
    useProfileStore.setState({ profiles: [mkProfile({ id: 'p1', pointsBalance: 10 })] });
    useProfileStore.getState().updatePointsBalance('p1', -50);
    expect(useProfileStore.getState().profiles[0].pointsBalance).toBe(0);
  });

  it('adds a positive delta', () => {
    useProfileStore.setState({ profiles: [mkProfile({ id: 'p1', pointsBalance: 10 })] });
    useProfileStore.getState().updatePointsBalance('p1', 15);
    expect(useProfileStore.getState().profiles[0].pointsBalance).toBe(25);
  });
});

describe('profileStore — changeMasterPin', () => {
  it('commits the new PIN locally only after the backend acks', async () => {
    useProfileStore.setState({ household: { masterPin: '0000' } as never });
    await useProfileStore.getState().changeMasterPin('5678');
    expect(auth.changeMasterPin).toHaveBeenCalledWith('5678');
    expect(useProfileStore.getState().household?.masterPin).toBe('5678');
  });

  it('does not change the local PIN when the backend rejects', async () => {
    (auth.changeMasterPin as jest.Mock).mockRejectedValueOnce(new Error('server'));
    useProfileStore.setState({ household: { masterPin: '0000' } as never });
    await expect(useProfileStore.getState().changeMasterPin('5678')).rejects.toThrow('server');
    expect(useProfileStore.getState().household?.masterPin).toBe('0000');
  });
});
