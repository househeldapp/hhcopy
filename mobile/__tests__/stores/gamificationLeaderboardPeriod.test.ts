/**
 * The leaderboard period filter reports SERVER-computed window XP.
 *
 * It used to fetch `period: 'all'` once and multiply the all-time total by
 * invented per-period constants (daily 0.05, weekly 0.15, monthly 0.35,
 * yearly 0.8). Every period except All Time therefore showed a fixed
 * fraction of lifetime XP rather than XP earned in the window — while the
 * backend had always computed the real figure from XPTransaction rows.
 *
 * These tests pin: the period reaches the API, the returned numbers are
 * passed through untouched, and a slow response for an abandoned period
 * cannot overwrite a newer one.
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

const entry = (id: string, name: string, totalXp: number, currentLevel: number) => ({
  profileId: id,
  profileName: name,
  avatarUrl: null,
  avatarColor: '#000',
  role: 'member',
  totalXp,
  currentLevel,
  rank: 1,
});

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({
    profiles: [
      { id: 'p1', name: 'Emma', role: 'member', pointsBalance: 285 } as unknown as Profile,
    ],
    activeProfile: null,
  });
  useGamificationStore.setState({
    leaderboard: [],
    leaderboardPeriod: 'allTime',
    leaderboardSort: 'xp',
    leaderboardLoading: false,
    loaded: false,
    error: null,
  });
});

describe('period reaches the API', () => {
  it.each([
    ['daily', 'daily'],
    ['weekly', 'weekly'],
    ['monthly', 'monthly'],
    ['yearly', 'yearly'],
  ] as const)('setLeaderboardPeriod(%s) fetches period=%s', async (period, apiPeriod) => {
    mocked.getLeaderboard.mockResolvedValue([]);
    useGamificationStore.getState().setLeaderboardPeriod(period);
    await Promise.resolve();
    expect(mocked.getLeaderboard).toHaveBeenCalledWith(apiPeriod);
  });

  it("maps allTime to the API's 'all'", async () => {
    mocked.getLeaderboard.mockResolvedValue([]);
    useGamificationStore.setState({ leaderboardPeriod: 'weekly' });
    useGamificationStore.getState().setLeaderboardPeriod('allTime');
    await Promise.resolve();
    expect(mocked.getLeaderboard).toHaveBeenCalledWith('all');
  });

  it('does not refetch when the period is unchanged', () => {
    useGamificationStore.setState({ leaderboardPeriod: 'weekly' });
    useGamificationStore.getState().setLeaderboardPeriod('weekly');
    expect(mocked.getLeaderboard).not.toHaveBeenCalled();
  });
});

describe('server figures are not rescaled', () => {
  it('reports weekly XP exactly as returned', async () => {
    // The server says Emma earned 40 XP this week. The old code would have
    // shown round(1280 * 0.15) = 192.
    mocked.getLeaderboard.mockResolvedValue([entry('p1', 'Emma', 40, 13)]);
    await useGamificationStore.getState().loadLeaderboard('weekly');

    const rows = useGamificationStore.getState().getSortedLeaderboard();
    expect(rows).toHaveLength(1);
    expect(rows[0].totalXp).toBe(40);
    expect(rows[0].totalXp).not.toBe(192);
    expect(rows[0].currentLevel).toBe(13);
  });

  it('keeps a zero-XP window at zero rather than inventing a fraction', async () => {
    // The six-days-of-zeros case: one award a week means most days are 0.
    // A multiplier could never produce 0 from a non-zero lifetime total.
    mocked.getLeaderboard.mockResolvedValue([entry('p1', 'Emma', 0, 13)]);
    await useGamificationStore.getState().loadLeaderboard('daily');
    expect(useGamificationStore.getState().getSortedLeaderboard()[0].totalXp).toBe(0);
  });

  it('joins pointsBalance from the profile store', async () => {
    mocked.getLeaderboard.mockResolvedValue([entry('p1', 'Emma', 40, 13)]);
    await useGamificationStore.getState().loadLeaderboard('weekly');
    expect(useGamificationStore.getState().getSortedLeaderboard()[0].pointsBalance).toBe(285);
  });
});

describe('stale responses cannot win', () => {
  it('drops a slow earlier period in favour of the later one', async () => {
    let resolveSlow: (v: unknown) => void = () => {};
    const slow = new Promise(res => {
      resolveSlow = res;
    });

    mocked.getLeaderboard
      .mockImplementationOnce(() => slow as never) // daily — slow
      .mockResolvedValueOnce([entry('p1', 'Emma', 1280, 13)]); // allTime — fast

    const dailyPromise = useGamificationStore.getState().loadLeaderboard('daily');
    const allPromise = useGamificationStore.getState().loadLeaderboard('allTime');
    await allPromise;

    // allTime landed first and owns the list.
    expect(useGamificationStore.getState().getSortedLeaderboard()[0].totalXp).toBe(1280);

    // Now the abandoned daily request arrives late — it must be ignored.
    resolveSlow([entry('p1', 'Emma', 5, 13)]);
    await dailyPromise;
    expect(useGamificationStore.getState().getSortedLeaderboard()[0].totalXp).toBe(1280);
    expect(useGamificationStore.getState().leaderboardLoading).toBe(false);
  });
});

describe('loading state', () => {
  it('clears rows while a switch is in flight so stale figures are not shown', async () => {
    mocked.getLeaderboard.mockResolvedValue([entry('p1', 'Emma', 1280, 13)]);
    await useGamificationStore.getState().loadLeaderboard('allTime');
    expect(useGamificationStore.getState().leaderboard).toHaveLength(1);

    let resolveNext: (v: unknown) => void = () => {};
    mocked.getLeaderboard.mockImplementationOnce(
      () =>
        new Promise(res => {
          resolveNext = res;
        }) as never
    );
    const pending = useGamificationStore.getState().loadLeaderboard('daily');

    expect(useGamificationStore.getState().leaderboard).toHaveLength(0);
    expect(useGamificationStore.getState().leaderboardLoading).toBe(true);

    resolveNext([entry('p1', 'Emma', 5, 13)]);
    await pending;
    expect(useGamificationStore.getState().leaderboardLoading).toBe(false);
    expect(useGamificationStore.getState().leaderboard[0].totalXp).toBe(5);
  });

  it('surfaces an error and stops loading when the fetch fails', async () => {
    mocked.getLeaderboard.mockRejectedValue(new Error('offline'));
    await useGamificationStore.getState().loadLeaderboard('weekly');
    expect(useGamificationStore.getState().leaderboardLoading).toBe(false);
    expect(useGamificationStore.getState().error).toBeTruthy();
  });
});
