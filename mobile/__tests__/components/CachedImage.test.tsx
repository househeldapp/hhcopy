import { render } from '@testing-library/react-native';

import { CachedImage } from '../../src/components/ui/CachedImage';
import * as nativeImage from '../../src/utils/nativeImage';

jest.mock('../../src/utils/nativeImage', () => ({
  isExpoImageAvailable: jest.fn(),
  isImageManipulatorAvailable: jest.fn(),
}));

// Capture props passed to expo-image's <Image> without rendering native.
const mockExpoImageRender = jest.fn();
jest.mock('expo-image', () => ({
  Image: (props: Record<string, unknown>) => {
    mockExpoImageRender(props);
    return null;
  },
}));

const available = nativeImage.isExpoImageAvailable as jest.Mock;

describe('CachedImage — Lock 2 guard', () => {
  beforeEach(() => jest.clearAllMocks());

  it('1.0.4 binary (expo-image absent): renders without requiring expo-image, no crash', () => {
    available.mockReturnValue(false);
    expect(() =>
      render(<CachedImage source={{ uri: 'https://s3/photo.jpg?X-Amz-Date=1' }} testID="thumb" />)
    ).not.toThrow();
    expect(mockExpoImageRender).not.toHaveBeenCalled(); // expo-image never touched
  });

  it('1.0.5 binary (expo-image present): memory-disk cache keyed on the stable S3 path, not the signed URL', () => {
    available.mockReturnValue(true);
    render(<CachedImage source={{ uri: 'https://s3/photo.jpg?X-Amz-Date=123&sig=abc' }} />);
    expect(mockExpoImageRender).toHaveBeenCalledWith(
      expect.objectContaining({
        cachePolicy: 'memory-disk',
        source: {
          uri: 'https://s3/photo.jpg?X-Amz-Date=123&sig=abc',
          cacheKey: 'https://s3/photo.jpg',
        },
      })
    );
  });
});
