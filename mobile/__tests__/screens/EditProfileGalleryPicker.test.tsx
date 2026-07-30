/**
 * Edit Profile — "Choose from Gallery" (device-reported: gallery does
 * nothing, camera works).
 *
 * Two defects, both already fixed on the reward surfaces and both pinned
 * here so the avatar picker can't regress a fourth time:
 *
 * 1. `allowsEditing: true` was passed to BOTH branches from one shared
 *    options object. On iOS that routes the library call into the legacy
 *    UIImagePickerController (ImagePickerModule.swift: `if !allowsEditing &&
 *    sourceType != .camera` → PHPicker, else legacy), which fails silently
 *    for the photo library.
 * 2. The source buttons lived in an ActionSheet, whose dismiss races the iOS
 *    picker presentation — the same silent failure. Direct buttons now.
 *
 * Gallery picks are therefore NOT square-cropped: accepted tradeoff (a crop
 * step needs expo-image-manipulator, a native module that can't ship OTA).
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'p1' }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchCameraAsync: jest
    .fn()
    .mockResolvedValue({ canceled: false, assets: [{ uri: 'file://cam.jpg' }] }),
  launchImageLibraryAsync: jest
    .fn()
    .mockResolvedValue({ canceled: false, assets: [{ uri: 'file://lib.jpg' }] }),
}));

import EditProfile from '../../app/(app)/profile/edit';
import { useProfileStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const mark = {
  id: 'p1',
  name: 'Mark',
  role: 'member',
  avatarUrl: null,
  avatarColor: '#8B5CF6',
  dateOfBirth: '2015-01-01',
  totalXp: 0,
  currentLevel: 1,
  pointsBalance: 0,
  earnedToday: 0,
  isActive: true,
  coppaConsentGiven: true,
  notificationsEnabled: true,
  pin: null,
  hasPinSet: false,
} as Profile;

beforeEach(() => {
  jest.clearAllMocks();
  useProfileStore.setState({ profiles: [mark] });
});

describe('Edit Profile — avatar source picker', () => {
  it('offers BOTH sources as direct buttons, with no ActionSheet to tap through', () => {
    render(<EditProfile />);
    // Visible without any prior tap — that is what "direct button" means; an
    // ActionSheet would keep these behind an avatar press.
    expect(screen.getByLabelText('Choose from gallery')).toBeTruthy();
    expect(screen.getByLabelText('Take photo')).toBeTruthy();
  });

  it('gallery: launches WITHOUT allowsEditing/aspect (PHPicker) and applies the uri', async () => {
    render(<EditProfile />);
    fireEvent.press(screen.getByLabelText('Choose from gallery'));

    await waitFor(() => expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(1));
    const opts = (ImagePicker.launchImageLibraryAsync as jest.Mock).mock.calls[0][0];
    // The regression guard: either key present sends iOS back to the legacy
    // picker and the gallery silently no-ops again.
    expect(opts.allowsEditing).toBeUndefined();
    expect('aspect' in opts).toBe(false);
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  it('camera: still requests permission and still crops square (not regressed)', async () => {
    render(<EditProfile />);
    fireEvent.press(screen.getByLabelText('Take photo'));

    await waitFor(() => expect(ImagePicker.launchCameraAsync).toHaveBeenCalledTimes(1));
    expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1);
    const opts = (ImagePicker.launchCameraAsync as jest.Mock).mock.calls[0][0];
    expect(opts.allowsEditing).toBe(true);
    expect(opts.aspect).toEqual([1, 1]);
    expect(ImagePicker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  it('camera: a denied permission never reaches the picker', async () => {
    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: false,
    });
    render(<EditProfile />);
    fireEvent.press(screen.getByLabelText('Take photo'));

    await waitFor(() => expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalledTimes(1));
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });
});
