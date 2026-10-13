/**
 * Sweep S-06 / S-10 / S-21 — the picker decides who is acting.
 *
 * On the installed client a parent's cached admin token survived into a
 * kid's session and was sent with every request, so the kid could promote
 * itself to parent or delete itself. Entering a kid's profile must now drop
 * that token and name the kid as the acting profile; entering a parent's
 * names the parent; and the picker itself acts as nobody (Add User and
 * Household Settings are opened from here).
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const router = {
    replace: jest.fn(),
    push: jest.fn(),
    back: jest.fn(),
    navigate: jest.fn(),
    setParams: jest.fn(),
  };
  return { __esModule: true, useRouter: () => router, __router: router };
});
jest.mock('../../src/services/push', () => ({
  __esModule: true,
  shouldShowNotificationPrompt: () => false,
}));
const mockClearAdminToken = jest.fn(() => Promise.resolve());
jest.mock('../../src/services/adminToken', () => ({
  __esModule: true,
  clearAdminToken: () => mockClearAdminToken(),
  getAdminToken: () => Promise.resolve(null),
  setAdminToken: () => Promise.resolve(),
}));

import ProfileSelect from '../../app/profile-select';
import { getActingProfile, setActingProfile } from '../../src/services/actingProfile';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const profile = (over: Partial<Profile>) =>
  ({
    pin: null,
    hasPinSet: false,
    avatarUrl: null,
    avatarColor: '#B39CD0',
    currentLevel: 1,
    pointsBalance: 0,
    totalXp: 0,
    ...over,
  }) as unknown as Profile;

const kid = profile({ id: 'kid-1', name: 'Jack', role: 'member' });
const parent = profile({ id: 'parent-1', name: 'Dad', role: 'admin', hasPinSet: true });

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, loading: false, user: null });
  useProfileStore.setState({
    profiles: [parent, kid],
    activeProfile: null,
    household: { id: 'h1', name: 'Johnson Family' } as never,
  });
});

afterEach(() => setActingProfile(null));

describe('profile picker — acting profile', () => {
  it('acts as nobody while the picker is showing, whoever acted last', () => {
    setActingProfile({ id: 'kid-1', isMember: true });
    render(<ProfileSelect />);
    expect(getActingProfile()).toBeNull();
  });

  it("entering a kid's profile names the kid and drops any cached parent token", () => {
    render(<ProfileSelect />);
    fireEvent.press(screen.getByText('Jack'));
    expect(getActingProfile()).toEqual({ id: 'kid-1', isMember: true });
    expect(mockClearAdminToken).toHaveBeenCalledTimes(1);
  });
});
