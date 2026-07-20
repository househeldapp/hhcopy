/**
 * ScreenHero back-affordance contract (BACK_NAV_HOLISTIC criterion 4 — the
 * recurrence wall at component level):
 *   - omit onBack  → default back renders and uses history (goBackOrFallback),
 *   - omit onBack with no history → default back navigates to backFallback
 *     (APP_HOME when none given),
 *   - explicit onBack → override wins, default never fires,
 *   - onBack={null}  → no back button at all (tab roots).
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  navigate: jest.fn(),
  setParams: jest.fn(),
  canGoBack: jest.fn(),
};
jest.mock('expo-router', () => ({
  __esModule: true,
  useRouter: () => mockRouter,
}));

import { ScreenHero } from '../../src/components/ui/ScreenHero';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ScreenHero default back', () => {
  it('omitted onBack renders a back button that pops history when it exists', () => {
    mockRouter.canGoBack.mockReturnValue(true);
    render(<ScreenHero title="Any Screen" />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('omitted onBack falls back to backFallback when there is no history', () => {
    mockRouter.canGoBack.mockReturnValue(false);
    render(<ScreenHero title="Any Screen" backFallback="/(app)/rewards" />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(app)/rewards');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('omitted onBack and no backFallback lands on APP_HOME when there is no history', () => {
    mockRouter.canGoBack.mockReturnValue(false);
    render(<ScreenHero title="Any Screen" />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/(app)');
  });

  it('an explicit onBack overrides the default entirely', () => {
    mockRouter.canGoBack.mockReturnValue(true);
    const onBack = jest.fn();
    render(<ScreenHero title="Special Semantics" onBack={onBack} />);

    fireEvent.press(screen.getByLabelText('Back'));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.navigate).not.toHaveBeenCalled();
  });

  it('onBack={null} renders no back button (tab roots opt out explicitly)', () => {
    render(<ScreenHero title="Tab Root" onBack={null} />);
    expect(screen.queryByLabelText('Back')).toBeNull();
  });
});
