/**
 * Perf PR 1 — Fix #5: gamification loads the ACTIVE profile only
 * (acceptance criterion 3).
 *
 * loadFromApi used to fan out progress + badges for EVERY household profile
 * (5 profiles = 11 requests, fired twice at login). Now it fetches the
 * leaderboard plus the active profile's data only, merging into existing
 * state; other profiles lazy-load one-shot via loadProfile when a screen
 * actually needs them.
 */
jest.mock('../../src/services/gamification', () => ({
  __esModule: true,
  getLeaderboard: jest.fn(),
  listProgress: jest.fn(),
  listBadges: jest.fn(),
}));

import * as gamificationApi from '../../src/services/gamification';
import { useGamificationStore } from '../../src/stores/gamificationStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const mocked = gamificationApi as jest.Mocked<typeof gamificationApi>;

const mkProfile = (id: string, name: string) =>
  ({ id, name, role: 'member', pointsBalance: 5 }) as unknown as Profile;

const p1 = mkProfile('p1', 'Ann');
const p2 = mkProfile('p2', 'Ben');
const p3 = mkProfile('p3', 'Cal');

const progressItem = (choreId: string) => ({
  choreId,
  choreName: `Chore ${choreId}`,
  room: 'Kitchen',
  completionCount: 3,
  currentTier: 1,
  currentStreak: 2,
  longestStreak: 4,
  lastCompletedDate: '2026-07-20',
});

const badgeItem = (profileId: string) => ({
  id: `b-${profileId}`,
  profileId,
  choreId: 'c1',
  choreName: 'Chore c1',
  tier: 1,
  tierName: 'Bronze',
  tierColor: '#cd7f32',
  awardedAt: '2026-07-20T00:00:00Z',
});

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [p1, p2, p3], activeProfile: p1 });
  useGamificationStore.setState({
    choreProgress: {},
    badges: {},
    streaks: {},
    leaderboard: [],
    loading: false,
    loaded: false,
    loadedProfiles: {},
    error: null,
  });
  mocked.getLeaderboard.mockResolvedValue([]);
  mocked.listProgress.mockImplementation(async () => [progressItem('c1')] as never);
  mocked.listBadges.mockImplementation(
    async (profileId?: string) => [badgeItem(profileId ?? '')] as never
  );
});

describe('loadFromApi — active profile only', () => {
  it('fetches leaderboard + progress/badges for the ACTIVE profile, not the whole household', async () => {
    await useGamificationStore.getState().loadFromApi();

    expect(mocked.getLeaderboard).toHaveBeenCalledTimes(1);
    expect(mocked.listProgress).toHaveBeenCalledTimes(1);
    expect(mocked.listProgress).toHaveBeenCalledWith('p1');
    expect(mocked.listBadges).toHaveBeenCalledTimes(1);
    expect(mocked.listBadges).toHaveBeenCalledWith('p1');

    const state = useGamificationStore.getState();
    expect(state.loaded).toBe(true);
    expect(state.loadedProfiles).toEqual({ p1: true });
    expect(state.choreProgress.p1).toHaveLength(1);
    expect(state.badges.p1).toHaveLength(1);
    expect(state.streaks.p1).toHaveLength(1);
  });

  it('with no active profile loads the leaderboard only', async () => {
    useProfileStore.setState({ activeProfile: null });

    await useGamificationStore.getState().loadFromApi();

    expect(mocked.getLeaderboard).toHaveBeenCalledTimes(1);
    expect(mocked.listProgress).not.toHaveBeenCalled();
    expect(mocked.listBadges).not.toHaveBeenCalled();
    expect(useGamificationStore.getState().loaded).toBe(true);
  });

  it('merges into existing state — a lazily-loaded profile keeps its data', async () => {
    useGamificationStore.setState({
      choreProgress: { p2: [progressItem('c9')] as never },
      loadedProfiles: { p2: true },
    });

    await useGamificationStore.getState().loadFromApi();

    const state = useGamificationStore.getState();
    expect(state.choreProgress.p2).toHaveLength(1);
    expect(state.choreProgress.p1).toHaveLength(1);
    expect(state.loadedProfiles).toEqual({ p1: true, p2: true });
  });
});

describe('loadProfile — one-shot lazy per-profile load', () => {
  it('fetches and stores a not-yet-loaded profile', async () => {
    await useGamificationStore.getState().loadProfile('p2');

    expect(mocked.listProgress).toHaveBeenCalledWith('p2');
    expect(mocked.listBadges).toHaveBeenCalledWith('p2');
    const state = useGamificationStore.getState();
    expect(state.choreProgress.p2).toHaveLength(1);
    expect(state.badges.p2).toHaveLength(1);
    expect(state.loadedProfiles.p2).toBe(true);
  });

  it('is a no-op for an already-loaded profile (dedupe)', async () => {
    await useGamificationStore.getState().loadProfile('p2');
    mocked.listProgress.mockClear();
    mocked.listBadges.mockClear();

    await useGamificationStore.getState().loadProfile('p2');

    expect(mocked.listProgress).not.toHaveBeenCalled();
    expect(mocked.listBadges).not.toHaveBeenCalled();
  });

  it('skips the profile the entry-point load already covered', async () => {
    await useGamificationStore.getState().loadFromApi();
    mocked.listProgress.mockClear();
    mocked.listBadges.mockClear();

    await useGamificationStore.getState().loadProfile('p1');

    expect(mocked.listProgress).not.toHaveBeenCalled();
    expect(mocked.listBadges).not.toHaveBeenCalled();
  });

  it('a failed lazy load leaves state untouched and does not mark the profile loaded', async () => {
    mocked.listProgress.mockRejectedValue(new Error('network'));

    await useGamificationStore.getState().loadProfile('p3');

    const state = useGamificationStore.getState();
    expect(state.choreProgress.p3).toBeUndefined();
    expect(state.loadedProfiles.p3).toBeUndefined();
  });
});
