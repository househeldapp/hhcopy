/**
 * QA-7 PR-C hotfix (Bug 2) — the gallery path must NOT pass `allowsEditing`
 * (which forces iOS's legacy picker and fails silently). Camera keeps it.
 */
import * as ImagePicker from 'expo-image-picker';

import { pickRewardImage } from '../../src/utils/pickRewardImage';

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: jest
    .fn()
    .mockResolvedValue({ canceled: false, assets: [{ uri: 'file://cam.jpg' }] }),
  launchImageLibraryAsync: jest
    .fn()
    .mockResolvedValue({ canceled: false, assets: [{ uri: 'file://lib.jpg' }] }),
}));

jest.mock('../../src/utils/apiErrorAlert', () => ({ showAlert: jest.fn() }));

describe('pickRewardImage', () => {
  beforeEach(() => jest.clearAllMocks());

  it('library: launches WITHOUT allowsEditing (PHPicker) and returns the uri', async () => {
    const uri = await pickRewardImage('library');
    expect(uri).toBe('file://lib.jpg');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1);
    const opts = (ImagePicker.launchImageLibraryAsync as jest.Mock).mock.calls[0][0];
    expect(opts.allowsEditing).toBeUndefined();
    expect('aspect' in opts).toBe(false);
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('camera: requests permission and launches WITH allowsEditing', async () => {
    const uri = await pickRewardImage('camera');
    expect(uri).toBe('file://cam.jpg');
    expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
    const opts = (ImagePicker.launchCameraAsync as jest.Mock).mock.calls[0][0];
    expect(opts.allowsEditing).toBe(true);
  });

  it('camera: returns null when permission is denied', async () => {
    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: false,
    });
    const uri = await pickRewardImage('camera');
    expect(uri).toBeNull();
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });
});
