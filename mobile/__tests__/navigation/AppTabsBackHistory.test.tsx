/**
 * BACK-NAV HOLISTIC — acceptance criteria 1–4
 * (docs/sweeps/BACK_NAV_HOLISTIC_RECON.md).
 *
 * The (app) group is one flat Tabs navigator whose sub-screens are hidden
 * tabs, so before backBehavior="fullHistory" every router.back() inside it
 * degraded to TabRouter's 'firstRoute' → Home/Dashboard. These tests run the
 * REAL app/(app)/_layout.tsx inside expo-router's testing router (unmocked),
 * so they also prove the backBehavior prop passes through expo-router's
 * <Tabs> wrapper to the live TabRouter:
 *   1. calendar → chore detail → back returns to the CALENDAR (smoke bug),
 *   2. back retraces the true origin (rewards → notifications → back;
 *      notification-settings entered from profile-select bubbles to the
 *      root stack when tab history is exhausted),
 *   3. deep-link / cold start with no history → ScreenHero's default back
 *      lands on the fallback, no crash / dead end,
 *   4. a screen using ScreenHero with NO explicit onBack gets correct
 *      history-back by default (the recurrence wall).
 */
import React from 'react';
import { Text } from 'react-native';

jest.unmock('expo-router');

jest.mock('../../src/services/push', () => ({
  __esModule: true,
  registerActiveProfileForPush: jest.fn(),
  shouldShowNotificationPrompt: () => false,
}));

import { renderRouter, testRouter, screen, fireEvent } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import type { Href } from 'expo-router';
import AppLayout from '../../app/(app)/_layout';
import { ScreenHero } from '../../src/components/ui/ScreenHero';

const Plain = (label: string) => {
  const C = () => <Text>{label}</Text>;
  C.displayName = `Fixture(${label})`;
  return C;
};

// Detail fixture mirroring how (app) screens consume the hero: no onBack —
// the DEFAULT back (history, else fallback) is what's under test.
const ChoreDetailFixture = () => (
  <>
    <ScreenHero title="Chore Detail" backFallback={'/(app)/chores' as Href} />
    <Text>ChoreDetailBody</Text>
  </>
);

const RootLayout = () => <Stack screenOptions={{ headerShown: false }} />;

// The REAL (app) layout registers every one of these as a Tabs.Screen, so
// the fixture route map must cover them all.
const routes = {
  _layout: RootLayout,
  'profile-select': Plain('ProfileSelectFixture'),
  '(app)/_layout': AppLayout,
  '(app)/index': Plain('HomeFixture'),
  '(app)/chores/index': Plain('MyChoresFixture'),
  '(app)/calendar/index': Plain('CalendarFixture'),
  '(app)/rewards/index': Plain('RewardsFixture'),
  '(app)/profile/index': Plain('ProfileTabFixture'),
  '(app)/notifications': Plain('NotificationsFixture'),
  '(app)/notification-settings': Plain('NotificationSettingsFixture'),
  '(app)/chores/[id]': ChoreDetailFixture,
  '(app)/chores/daily-overview': Plain('DailyOverviewFixture'),
  '(app)/chores/request': Plain('RequestFixture'),
  '(app)/calendar/chart': Plain('ChartFixture'),
  '(app)/rewards/[id]': Plain('RewardDetailFixture'),
  '(app)/rewards/history': Plain('RewardHistoryFixture'),
  '(app)/profile/edit': Plain('ProfileEditFixture'),
  '(app)/profile/badges': Plain('BadgesFixture'),
  '(app)/profile/streaks': Plain('StreaksFixture'),
  '(app)/profile/leaderboard': Plain('LeaderboardFixture'),
  '(app)/profile/tutorials': Plain('TutorialsFixture'),
};

describe('(app) Tabs back history (backBehavior="fullHistory")', () => {
  it('criterion 1: calendar → chore detail → back returns to the calendar, not Dashboard', () => {
    renderRouter(routes, { initialUrl: '/' });
    testRouter.push('/calendar');
    testRouter.push('/chores/abc-123');
    expect(screen.getByText('ChoreDetailBody')).toBeTruthy();

    // Before this fix, GO_BACK resolved via 'firstRoute' → '/' (Dashboard).
    testRouter.back('/calendar');
    expect(screen.getByText('CalendarFixture')).toBeTruthy();
  });

  it('criterion 2: back retraces the true origin — notifications opened from the Rewards tab', () => {
    renderRouter(routes, { initialUrl: '/' });
    testRouter.push('/rewards');
    testRouter.push('/notifications');

    testRouter.back('/rewards');
    expect(screen.getByText('RewardsFixture')).toBeTruthy();

    // ...and keeps retracing: next back is Home, the actual first screen.
    testRouter.back('/');
    expect(screen.getByText('HomeFixture')).toBeTruthy();
  });

  it('criterion 2: notification-settings entered from profile-select — exhausted tab history bubbles to the root stack', () => {
    renderRouter(routes, { initialUrl: '/profile-select' });
    testRouter.push('/notification-settings');
    expect(screen.getByText('NotificationSettingsFixture')).toBeTruthy();

    testRouter.back('/profile-select');
    expect(screen.getByText('ProfileSelectFixture')).toBeTruthy();
  });

  it('criterion 3: deep-link cold start with no history — default back lands on the fallback, no dead end', () => {
    renderRouter(routes, { initialUrl: '/chores/abc-123' });
    expect(screen.getByText('ChoreDetailBody')).toBeTruthy();
    expect(testRouter.canGoBack()).toBe(false);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(screen.getByText('MyChoresFixture')).toBeTruthy();
  });

  it('criterion 4: ScreenHero with NO explicit onBack pops real history by default (the wall)', () => {
    renderRouter(routes, { initialUrl: '/' });
    testRouter.push('/calendar');
    testRouter.push('/chores/abc-123');

    // Press the hero's default back chevron — not testRouter.back() — so the
    // component's default path itself is what navigates.
    fireEvent.press(screen.getByLabelText('Back'));
    expect(screen.getByText('CalendarFixture')).toBeTruthy();
  });
});
