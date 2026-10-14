/**
 * Sweep S-03 (iOS + Android) — Review → Edit (Chores) → Continue went on to
 * "Step 3 of 5 Add rewards" and every later step again, instead of back to
 * Review. Review now opens a step with ?from=review and Continue pops back.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

let mockFrom: string | undefined;
const mockRouter = {
  push: jest.fn(),
  back: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: () => true,
};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => (mockFrom ? { from: mockFrom } : {}),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
  useFocusEffect: jest.fn(),
}));

import SetupChores from '../../app/(setup)/chores';
import SetupAllowance from '../../app/(setup)/allowance';
import { useSetupStore } from '../../src/stores/setupStore';

beforeEach(() => {
  jest.clearAllMocks();
  mockFrom = undefined;
  useSetupStore.setState({
    chores: [{ name: 'Brush Teeth (AM)', assignees: ['Kai'] }] as never,
    members: [
      { name: 'Pat', role: 'admin' },
      { name: 'Kai', role: 'kid' },
    ] as never,
    allowance: { period: 'disabled' } as never,
  });
});

const pressContinue = () => {
  const all = screen.getAllByText('Continue');
  fireEvent.press(all[all.length - 1]);
};

describe('Edit from Review', () => {
  it('Chores → Continue goes back to Review', () => {
    mockFrom = 'review';
    render(<SetupChores />);
    pressContinue();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('in the normal flow Chores → Continue still goes on to Rewards', () => {
    render(<SetupChores />);
    pressContinue();
    expect(mockRouter.push).toHaveBeenCalledWith('/(setup)/rewards');
  });

  it("Allowance → 'Set up later' from Review goes back, not to a second Review", () => {
    mockFrom = 'review';
    render(<SetupAllowance />);
    fireEvent.press(screen.getByText('Set up later'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});
