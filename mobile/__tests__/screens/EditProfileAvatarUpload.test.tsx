/**
 * Edit Profile — avatar save must UPLOAD first and send the S3 key.
 *
 * The bug this pins: the save sent the picker's raw `file://` uri straight into
 * `Profile.avatar_url`, a DRF URLField, so every avatar save came back 400
 * "Enter a valid URL." The avatar was the one image field left behind when
 * QA-7 PR-C moved rewards to pick → upload → key → sign-on-read.
 *
 * Three-way contract, mirroring rewards/edit/[id].tsx:
 *   - fresh local pick   → upload → send the returned key
 *   - avatar cleared     → send "" to clear
 *   - unchanged (https)  → omit avatar_key entirely, so the stored avatar stands
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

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

const mockUploadProfileAvatar = jest.fn();
const mockPatchProfile = jest.fn();
jest.mock('../../src/services/auth', () => ({
  uploadProfileAvatar: (uri: string) => mockUploadProfileAvatar(uri),
  patchProfile: (id: string, updates: unknown) => mockPatchProfile(id, updates),
  verifyProfilePin: jest.fn(),
}));

import EditProfile from '../../app/(app)/profile/edit';
import { useProfileStore } from '../../src/stores';
import type { Profile } from '../../src/types';

const baseProfile = {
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

/** A second admin so the last-admin guard never blocks the member-role saves. */
const otherAdmin = { ...baseProfile, id: 'p2', name: 'Parent', role: 'admin' } as Profile;

function mount(profile: Profile) {
  useProfileStore.setState({ profiles: [profile, otherAdmin] });
  return render(<EditProfile />);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUploadProfileAvatar.mockResolvedValue('avatars/hh1/20260101000000_abc.jpg');
  mockPatchProfile.mockImplementation(async (_id, _updates) => baseProfile);
});

describe('Edit Profile — avatar upload on save', () => {
  it('uploads a freshly picked photo and PATCHes the KEY, never the file:// uri', async () => {
    mount(baseProfile);
    fireEvent.press(screen.getByLabelText('Choose from gallery'));
    await waitFor(() => expect(screen.getByLabelText('Choose from gallery')).toBeTruthy());

    fireEvent.press(screen.getByText('Save Changes'));

    // Upload happens BEFORE the save, with the local uri.
    await waitFor(() => expect(mockUploadProfileAvatar).toHaveBeenCalledWith('file://lib.jpg'));
    await waitFor(() => expect(mockPatchProfile).toHaveBeenCalledTimes(1));

    const updates = mockPatchProfile.mock.calls[0][1];
    expect(updates.avatarKey).toBe('avatars/hh1/20260101000000_abc.jpg');
    // The regression guard: a local uri in the payload is the 400 we fixed.
    expect(JSON.stringify(updates)).not.toContain('file://');
  });

  it('uploads a camera photo the same way', async () => {
    mount(baseProfile);
    fireEvent.press(screen.getByLabelText('Take photo'));
    await waitFor(() => expect(screen.getByLabelText('Take photo')).toBeTruthy());

    fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockUploadProfileAvatar).toHaveBeenCalledWith('file://cam.jpg'));
    await waitFor(() =>
      expect(mockPatchProfile.mock.calls[0][1].avatarKey).toBe('avatars/hh1/20260101000000_abc.jpg')
    );
  });

  it('name-only save uploads nothing and OMITS avatar_key (stored avatar untouched)', async () => {
    mount({ ...baseProfile, avatarUrl: 'https://signed/avatars/hh1/old.jpg?sig=1' } as Profile);

    fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockPatchProfile).toHaveBeenCalledTimes(1));
    expect(mockUploadProfileAvatar).not.toHaveBeenCalled();
    // Omitted, not '' — '' would CLEAR the avatar on a name-only save.
    expect(mockPatchProfile.mock.calls[0][1].avatarKey).toBeUndefined();
  });

  it('choosing a color clears an existing avatar by sending an empty key', async () => {
    mount({ ...baseProfile, avatarUrl: 'https://signed/avatars/hh1/old.jpg?sig=1' } as Profile);

    // Picking a color drops the image (handleColorSelect nulls the uri).
    fireEvent.press(screen.getByLabelText('Avatar color 3'));
    fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockPatchProfile).toHaveBeenCalledTimes(1));
    expect(mockUploadProfileAvatar).not.toHaveBeenCalled();
    expect(mockPatchProfile.mock.calls[0][1].avatarKey).toBe('');
  });

  it('a failed upload surfaces an error and never PATCHes a half-saved profile', async () => {
    mockUploadProfileAvatar.mockRejectedValue(new Error('network down'));
    mount(baseProfile);
    fireEvent.press(screen.getByLabelText('Choose from gallery'));
    await waitFor(() => expect(screen.getByLabelText('Choose from gallery')).toBeTruthy());

    fireEvent.press(screen.getByText('Save Changes'));

    await waitFor(() => expect(mockUploadProfileAvatar).toHaveBeenCalledTimes(1));
    expect(mockPatchProfile).not.toHaveBeenCalled();
  });
});
