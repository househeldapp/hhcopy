/**
 * Sweep S-22 re-walk: the leaderboard showed Jack teal and Mom green while the
 * rest of the app showed each profile's own colour.
 *
 * #804 passed `entry.avatarColor` to the row and podium, and its test fed the
 * component directly. On the device the colour never arrived: the store's
 * `mapLeaderboard` rebuilt each row from the API entry and dropped
 * `avatarColor`, so the Avatar fell back to a name-hash colour. This test goes
 * through the store.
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

const mocked = gamificationApi as jest.Mocked<typeof gamificationApi>;

const apiEntry = (profileId: string, avatarColor: string) => ({
  profileId,
  profileName: profileId,
  avatarUrl: null,
  avatarColor,
  role: 'member',
  totalXp: 10,
  currentLevel: 1,
  rank: 1,
});

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [], activeProfile: null });
  useGamificationStore.setState({ leaderboard: [], leaderboardLoading: false, error: null });
});

it("keeps each profile's own colour on the leaderboard rows", async () => {
  mocked.getLeaderboard.mockResolvedValue([
    apiEntry('jack', '#3B82F6'),
    apiEntry('mom', '#EC4899'),
  ]);

  await useGamificationStore.getState().loadLeaderboard('allTime');

  const colours = useGamificationStore
    .getState()
    .leaderboard.map(e => [e.profileId, e.avatarColor]);
  expect(colours).toEqual([
    ['jack', '#3B82F6'],
    ['mom', '#EC4899'],
  ]);
});

it('leaves the colour unset when the profile has none, so the Avatar picks one', async () => {
  mocked.getLeaderboard.mockResolvedValue([apiEntry('lily', '')]);

  await useGamificationStore.getState().loadLeaderboard('allTime');

  expect(useGamificationStore.getState().leaderboard[0].avatarColor).toBeUndefined();
});
