/**
 * Sweep S-29 (iOS + Android, intermittent) — after "Incorrect PIN" the four
 * dots stayed filled and every further digit was ignored (nothing reached
 * the server) until Backspace ×4. The first wrong PIN reset the pad; the
 * SECOND one — same "Incorrect PIN" text — didn't, because the reset nonce
 * lived in a ref and an identical error string doesn't re-render.
 */
import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('expo-router', () => {
  const router = { replace: jest.fn(), push: jest.fn(), back: jest.fn(), navigate: jest.fn() };
  return { __esModule: true, useRouter: () => router, __router: router };
});
jest.mock('../../src/services/push', () => ({
  __esModule: true,
  shouldShowNotificationPrompt: () => false,
}));
const mockVerify = jest.fn();
jest.mock('../../src/services/auth', () => {
  const actual = jest.requireActual('../../src/services/auth');
  return { __esModule: true, ...actual, verifyProfilePin: (...a: unknown[]) => mockVerify(...a) };
});

import ProfileSelect from '../../app/profile-select';
import { useAuthStore } from '../../src/stores/authStore';
import { useProfileStore } from '../../src/stores/profileStore';
import type { Profile } from '../../src/types';

const emma = {
  id: 'emma',
  name: 'Emma',
  role: 'member',
  pin: null,
  hasPinSet: true,
  avatarUrl: null,
  avatarColor: '#F59E0B',
  currentLevel: 1,
  pointsBalance: 0,
  totalXp: 0,
} as unknown as Profile;

const enter = (digits: string) =>
  digits.split('').forEach(d => fireEvent.press(screen.getByText(d)));

beforeEach(() => {
  jest.clearAllMocks();
  useAuthStore.setState({ isAuthenticated: false, loading: false, user: null });
  useProfileStore.setState({ profiles: [emma], activeProfile: null } as never);
});

it('a second wrong PIN is checked too, and the right one then gets in', async () => {
  mockVerify.mockResolvedValue(false);
  render(<ProfileSelect />);
  fireEvent.press(screen.getByText('Emma'));

  enter('1111');
  await screen.findByText('Incorrect PIN');
  enter('1111');
  await waitFor(() => expect(mockVerify).toHaveBeenCalledTimes(2));
  // Let the rejection's state updates land (they run after the await).
  await act(async () => {});

  mockVerify.mockResolvedValue(true);
  enter('2222');
  await waitFor(() => expect(mockVerify).toHaveBeenCalledTimes(3));
  expect(mockVerify).toHaveBeenLastCalledWith('emma', '2222');
});
