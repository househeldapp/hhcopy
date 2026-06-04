import { requireOptionalNativeModule } from 'expo-modules-core';

import { isImageManipulatorAvailable, isExpoImageAvailable } from '../../src/utils/nativeImage';

jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn() }));

const mockReq = requireOptionalNativeModule as jest.Mock;

describe('native-module availability guards (Sprint B Lock 2)', () => {
  beforeEach(() => jest.clearAllMocks());

  it('image-manipulator available only when ExpoImageManipulator native module is present', () => {
    mockReq.mockImplementation((name: string) => (name === 'ExpoImageManipulator' ? {} : null));
    expect(isImageManipulatorAvailable()).toBe(true);
  });

  it('image-manipulator UNavailable on a binary without it (the 1.0.4 case)', () => {
    mockReq.mockReturnValue(null);
    expect(isImageManipulatorAvailable()).toBe(false);
  });

  it('expo-image availability tracks the ExpoImage native module', () => {
    mockReq.mockImplementation((name: string) => (name === 'ExpoImage' ? {} : null));
    expect(isExpoImageAvailable()).toBe(true);
  });

  it('treats a thrown availability probe as UNavailable (safe A-lite default)', () => {
    mockReq.mockImplementation(() => {
      throw new Error('native bridge not ready');
    });
    expect(isImageManipulatorAvailable()).toBe(false);
    expect(isExpoImageAvailable()).toBe(false);
  });
});
