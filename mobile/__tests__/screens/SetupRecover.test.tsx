/**
 * (setup)/recover — the paid-but-profileless household's exit.
 *
 * It exists because `commit-setup` structurally requires one `role='admin'`
 * member (backend CommitSetupSerializer), so a household whose local draft is
 * gone cannot create its admin profile without a name. Collecting that name is
 * the whole job.
 *
 * ★ The copy assertion is deliberate, not decorative. Whoever lands here has
 * already paid; a line reassuring them their payment went through is the first
 * thing that would make them doubt it. The screen must not mention payment,
 * subscriptions, trials or the $1 at all.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: mockReplace, push: jest.fn(), back: jest.fn() }),
}));

const mockMe = jest.fn(() => Promise.reject(new Error('offline')));
jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  completeOnboarding: jest.fn(() => Promise.resolve({})),
  me: () => mockMe(),
}));

import SetupRecover from '../../app/(setup)/recover';
import { useProfileStore, useSetupStore } from '../../src/stores';
import type { Household, Profile } from '../../src/types';

const admin = { id: 'a1', name: 'Kemi', role: 'admin', hasPinSet: false } as Profile;

const mkHousehold = (over: Partial<Household> = {}): Household =>
  ({
    id: 'h1',
    name: 'The Setup Walk Family',
    masterPin: '',
    createdAt: '2026-09-17T00:00:00Z',
    onboardingCompletedAt: '2026-09-17T00:00:00Z',
    timezone: 'UTC',
    timezoneManuallySet: false,
    dailyCheckinHour: 8,
    ...over,
  }) as Household;

let mockPatch: jest.Mock;
let mockCommit: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockPatch = jest.fn();
  mockCommit = jest.fn(() => Promise.resolve('committed'));
  useProfileStore.setState({ profiles: [], activeProfile: null, household: mkHousehold() });
  useSetupStore.setState({
    patch: mockPatch,
    commitSetup: mockCommit,
    clearLocal: jest.fn(() => Promise.resolve()),
  } as never);
});

describe('(setup)/recover', () => {
  it('renders one field and asks for a name', () => {
    render(<SetupRecover />);
    expect(screen.getByText('Welcome back — what should we call you?')).toBeTruthy();
    expect(screen.getByPlaceholderText('Your name')).toBeTruthy();
  });

  it('★ never mentions payment, subscriptions, trials or the $1', () => {
    const { toJSON } = render(<SetupRecover />);
    const rendered = JSON.stringify(toJSON()).toLowerCase();
    for (const forbidden of [
      'payment',
      'paid',
      'subscription',
      'subscribe',
      'trial',
      'charge',
      'billing',
      '$1',
      '7.99',
      '39.99',
    ]) {
      expect(rendered).not.toContain(forbidden);
    }
    // Positive control: the assertion above can actually fail — the string it
    // searches really does contain the screen's own copy.
    expect(rendered).toContain('what should we call you');
  });

  it('Continue is disabled until a name is entered', () => {
    render(<SetupRecover />);
    const cta = screen.getByText('Continue');
    fireEvent.press(cta);
    expect(mockCommit).not.toHaveBeenCalled();
  });

  it('commits one admin member and routes out of the setup funnel', async () => {
    render(<SetupRecover />);
    fireEvent.changeText(screen.getByPlaceholderText('Your name'), 'Kemi');
    fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockCommit).toHaveBeenCalled());
    expect(mockPatch).toHaveBeenCalledWith({ members: [{ name: 'Kemi', role: 'admin' }] });
    // Empty store + failed re-read ⇒ the gate still sees zero profiles, so the
    // destination here is the honest one. The committed case is below.
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
  });

  it('routes to profile-select once the committed profile is visible', async () => {
    mockCommit = jest.fn(() => {
      // commitSetup re-hydrates profileStore from /auth/me/ on success.
      useProfileStore.setState({ profiles: [admin] });
      return Promise.resolve('committed');
    });
    useSetupStore.setState({ commitSetup: mockCommit } as never);

    render(<SetupRecover />);
    fireEvent.changeText(screen.getByPlaceholderText('Your name'), 'Kemi');
    fireEvent.press(screen.getByText('Continue'));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/profile-select'));
    expect(mockReplace).not.toHaveBeenCalledWith('/(setup)/payment');
  });

  it('surfaces a retryable error without leaving the screen', async () => {
    useSetupStore.setState({
      commitSetup: jest.fn(() => Promise.reject(new Error('boom'))),
    } as never);

    render(<SetupRecover />);
    fireEvent.changeText(screen.getByPlaceholderText('Your name'), 'Kemi');
    fireEvent.press(screen.getByText('Continue'));

    await waitFor(() =>
      expect(screen.getByText('We couldn’t finish setting up. Please try again.')).toBeTruthy()
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('SetupRecover — UI polish', () => {
  it('the name tag illustration fills in as the parent types', () => {
    render(<SetupRecover />);
    const hidden = { includeHiddenElements: true } as const;
    expect(screen.getByTestId('recover-hero', hidden)).toBeTruthy();
    expect(screen.getByTestId('name-tag-blank', hidden)).toBeTruthy();

    fireEvent.changeText(screen.getByPlaceholderText('Your name'), 'Ada');

    expect(screen.getByTestId('name-tag-name', hidden).props.children).toBe('Ada');
    // The heading is still the one interactive question on the screen.
    expect(
      screen.getByRole('header', { name: 'Welcome back — what should we call you?' })
    ).toBeTruthy();
  });
});
