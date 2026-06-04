import { resizeForUpload } from '../../src/services/photos';
import * as nativeImage from '../../src/utils/nativeImage';

jest.mock('../../src/utils/nativeImage', () => ({
  isImageManipulatorAvailable: jest.fn(),
  isExpoImageAvailable: jest.fn(),
}));

// The resize path lazy-requires expo-image-manipulator; mock it so we can
// assert whether the native API is invoked. (Name must be `mock`-prefixed to
// be referenced inside the hoisted jest.mock factory.)
const mockManipulateAsync = jest.fn((..._args: unknown[]) =>
  Promise.resolve({ uri: 'file:///resized.jpg', width: 1080, height: 1440 })
);
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: (...args: unknown[]) => mockManipulateAsync(...args),
  SaveFormat: { JPEG: 'jpeg' },
}));

const available = nativeImage.isImageManipulatorAvailable as jest.Mock;

describe('resizeForUpload — Lock 2 guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('1.0.4 binary (manipulator ABSENT): returns the original uri and NEVER calls native', async () => {
    available.mockReturnValue(false);
    const out = await resizeForUpload('file:///original.jpg');
    expect(out).toBe('file:///original.jpg'); // A-lite passthrough
    expect(mockManipulateAsync).not.toHaveBeenCalled(); // native never touched → no crash
  });

  it('1.0.5 binary (manipulator PRESENT): downscales to 1080px @ 0.8 and returns the new uri', async () => {
    available.mockReturnValue(true);
    const out = await resizeForUpload('file:///original.jpg');
    expect(out).toBe('file:///resized.jpg');
    expect(mockManipulateAsync).toHaveBeenCalledWith(
      'file:///original.jpg',
      [{ resize: { width: 1080 } }],
      { compress: 0.8, format: 'jpeg' }
    );
  });

  it('manipulator present but the native call THROWS: falls back to the original uri (no crash)', async () => {
    available.mockReturnValue(true);
    mockManipulateAsync.mockImplementationOnce(() => Promise.reject(new Error('decode failed')));
    const out = await resizeForUpload('file:///original.jpg');
    expect(out).toBe('file:///original.jpg');
  });
});
