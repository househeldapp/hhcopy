import * as ImageManipulator from 'expo-image-manipulator';
import { uploadPhoto } from '../../src/services/photos';
import { api } from '../../src/services/api';

jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(() => Promise.resolve({ uri: 'file:///resized.jpg' })),
  SaveFormat: { JPEG: 'jpeg' },
}));

jest.mock('../../src/services/api', () => ({
  api: {
    post: jest.fn(() =>
      Promise.resolve({ data: { key: 'chores/h1/20260101_abc.jpg', url: 'https://signed/x' } })
    ),
  },
}));

describe('uploadPhoto', () => {
  beforeEach(() => jest.clearAllMocks());

  it('resizes to 1080px / 80% JPEG and returns the S3 key', async () => {
    const key = await uploadPhoto('file:///original.jpg');
    expect(key).toBe('chores/h1/20260101_abc.jpg');
    expect(ImageManipulator.manipulateAsync).toHaveBeenCalledWith(
      'file:///original.jpg',
      [{ resize: { width: 1080 } }],
      expect.objectContaining({ compress: 0.8, format: 'jpeg' })
    );
  });

  it('POSTs the resized image as multipart to the upload endpoint', async () => {
    await uploadPhoto('file:///original.jpg');
    expect(api.post).toHaveBeenCalledWith(
      '/chores/upload-photo/',
      expect.any(FormData),
      expect.objectContaining({ headers: { 'Content-Type': 'multipart/form-data' } })
    );
  });
});
