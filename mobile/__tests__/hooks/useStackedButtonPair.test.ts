/**
 * 50/50 footer button pairs (Edit Chore, Accept Request) stack only when their
 * labels can't fit side by side — never on a normal phone at default size.
 */
import { renderHook } from '@testing-library/react-native';

import { useStackedButtonPair } from '../../src/hooks';

const mockDims = { width: 375, height: 667, scale: 2, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockDims,
}));

const stackedFor = (width: number, fontScale: number) => {
  Object.assign(mockDims, { width, fontScale });
  return renderHook(() => useStackedButtonPair()).result.current;
};

describe('useStackedButtonPair', () => {
  it('keeps the pair side by side on normal phones at default text', () => {
    expect(stackedFor(375, 1)).toBe(false); // iPhone SE
    expect(stackedFor(402, 1)).toBe(false); // iPhone 17
    expect(stackedFor(360, 1)).toBe(false); // small Android
  });

  it('stacks on a 320pt window (Display Zoom), where "Save Changes" broke mid-word', () => {
    expect(stackedFor(320, 1)).toBe(true);
  });

  it('stacks at large Text Sizes on every width', () => {
    expect(stackedFor(375, 2.64)).toBe(true);
    expect(stackedFor(440, 2.64)).toBe(true);
  });
});
