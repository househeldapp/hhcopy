import { Image } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PhotoCapture } from '../../src/components/chores/PhotoCapture';
import { uploadPhoto } from '../../src/services/photos';

// PhotoCapture transitively imports the api/axios module (via the ui barrel
// → stores → authStore → auth). Axios's fetch adapter crashes at import in
// the jest env, so stub the api module to break that chain.
jest.mock('../../src/services/api', () => ({
  api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  launchCameraAsync: jest.fn(() =>
    Promise.resolve({ canceled: false, assets: [{ uri: 'file:///local.jpg' }] })
  ),
  launchImageLibraryAsync: jest.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

jest.mock('../../src/services/photos', () => ({ uploadPhoto: jest.fn() }));

const mockUpload = uploadPhoto as jest.Mock;

describe('PhotoCapture upload flow', () => {
  beforeEach(() => jest.clearAllMocks());

  it('uploads the picked photo and returns the S3 key via onAddPhoto', async () => {
    mockUpload.mockResolvedValue('chores/h1/x.jpg');
    const onAddPhoto = jest.fn();
    render(<PhotoCapture photos={[]} onAddPhoto={onAddPhoto} onRemovePhoto={jest.fn()} required />);
    fireEvent.press(screen.getByText('Take Photo'));
    await waitFor(() => expect(onAddPhoto).toHaveBeenCalledWith('chores/h1/x.jpg'));
  });

  it('surfaces an inline error + Retry on upload failure (not a generic toast)', async () => {
    mockUpload.mockRejectedValue(new Error('network down'));
    const onAddPhoto = jest.fn();
    render(<PhotoCapture photos={[]} onAddPhoto={onAddPhoto} onRemovePhoto={jest.fn()} required />);
    fireEvent.press(screen.getByText('Take Photo'));
    expect(await screen.findByText('Photo upload failed. Tap retry.')).toBeTruthy();
    expect(screen.getByText('Retry')).toBeTruthy();
    expect(onAddPhoto).not.toHaveBeenCalled();
  });

  it('renders a loaded signed-URL photo directly as a thumbnail', () => {
    // Values that are already https URLs (loaded instance) display as-is.
    render(
      <PhotoCapture
        photos={['https://signed/photo.jpg']}
        onAddPhoto={jest.fn()}
        onRemovePhoto={jest.fn()}
      />
    );
    expect(screen.getByLabelText('Remove photo')).toBeTruthy();
  });
});

// Sweep S-38: the chore screen shows the proof photo in two PhotoCaptures —
// on the page and in the "Complete:" sheet. The sheet's instance never saw
// the upload, so it rendered a grey placeholder for the photo just taken.
describe('PhotoCapture — a photo taken in one place shows everywhere', () => {
  it("the sheet's instance shows the page instance's fresh photo", async () => {
    mockUpload.mockResolvedValue('chores/h1/shared.jpg');
    const page = render(
      <PhotoCapture photos={[]} onAddPhoto={jest.fn()} onRemovePhoto={jest.fn()} required />
    );
    fireEvent.press(page.getByText('Take Photo'));
    await waitFor(() => expect(mockUpload).toHaveBeenCalled());
    page.unmount();

    const sheet = render(
      <PhotoCapture
        photos={['chores/h1/shared.jpg']}
        onAddPhoto={jest.fn()}
        onRemovePhoto={jest.fn()}
      />
    );
    const images = sheet.UNSAFE_getAllByType(Image);
    expect(images.map(i => (i.props.source as { uri?: string }).uri)).toContain(
      'file:///local.jpg'
    );
  });
});
