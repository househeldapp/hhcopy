/**
 * Sweep S-22 (iOS + Android) — the Leaderboard drew avatars in name-hash
 * colours (Jack teal, Mom green, Dad olive) instead of each profile's chosen
 * colour shown everywhere else, and printed roles as raw "admin"/"member".
 */
import { render, screen } from '@testing-library/react-native';

import { LeaderboardRow } from '../../src/components/gamification/LeaderboardRow';
import { LeaderboardPodium } from '../../src/components/gamification/LeaderboardPodium';
import { Avatar } from '../../src/components/ui';
import type { LeaderboardEntry } from '../../src/mocks/gamification';

const entry = (over: Partial<LeaderboardEntry>): LeaderboardEntry => ({
  profileId: 'mom',
  profileName: 'Mom',
  avatarUrl: null,
  avatarColor: '#EC4899',
  role: 'admin',
  totalXp: 420,
  currentLevel: 6,
  totalCompletions: 10,
  pointsBalance: 0,
  ...over,
});

it("a row uses the profile's own colour and says Parent / Child", () => {
  render(
    <>
      <LeaderboardRow
        entry={entry({})}
        rank={3}
        metricKey="totalXp"
        metricLabel="XP"
        isActive={false}
      />
      <LeaderboardRow
        entry={entry({
          profileId: 'jack',
          profileName: 'Jack',
          role: 'member',
          avatarColor: '#3B82F6',
        })}
        rank={2}
        metricKey="totalXp"
        metricLabel="XP"
        isActive={false}
      />
    </>
  );
  const colours = screen.UNSAFE_getAllByType(Avatar).map(a => a.props.backgroundColor);
  expect(colours).toEqual(['#EC4899', '#3B82F6']);
  expect(screen.getByText('Parent')).toBeTruthy();
  expect(screen.getByText('Child')).toBeTruthy();
  expect(screen.queryByText('admin')).toBeNull();
});

it("the podium uses each profile's own colour too", () => {
  render(
    <LeaderboardPodium
      entries={[
        entry({ profileId: 'emma', profileName: 'Emma', avatarColor: '#F59E0B' }),
        entry({ profileId: 'jack', profileName: 'Jack', avatarColor: '#3B82F6' }),
        entry({}),
      ]}
      metricKey="totalXp"
      metricLabel="XP"
    />
  );
  const colours = screen.UNSAFE_getAllByType(Avatar).map(a => a.props.backgroundColor);
  expect(colours.sort()).toEqual(['#3B82F6', '#EC4899', '#F59E0B']);
});
