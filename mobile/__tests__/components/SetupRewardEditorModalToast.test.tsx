/**
 * SetupRewardEditor — image errors must be VISIBLE from inside the modal
 * (docs/sweeps/FINAL_POLISH_RECON.md §2, Group B criterion 6).
 *
 * The picker/upload failures fired showAlert → the root-mounted
 * GlobalToast, which renders BEHIND the iOS modal window (the inverse of
 * the stuck-toast bug: feedback fired but invisible). The fix mirrors
 * SetupChoreEditor's pattern — a local Toast rendered INSIDE the
 * PortalSafeModal tree, above the modal content.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../../src/utils/pickRewardImage', () => ({
  __esModule: true,
  pickRewardImage: jest.fn(),
}));

import { SetupRewardEditor } from '../../src/components/setup/SetupRewardEditor';
import { pickRewardImage } from '../../src/utils/pickRewardImage';
import { useToastStore } from '../../src/stores/toastStore';
import type { SetupReward } from '../../src/services/setup';

const base: SetupReward = { name: 'Movie night', price: 50 };
const PICKER_MSG = 'Could not open the image picker. Please try again.';
const UPLOAD_MSG = 'Could not upload the image. Please try again.';

// The image section renders only when an upload handler is wired.
function renderEditor(onUploadImage: jest.Mock = jest.fn()) {
  render(
    <SetupRewardEditor
      visible
      initial={base}
      canDelete
      onUploadImage={onUploadImage}
      onSave={jest.fn()}
      onDelete={jest.fn()}
      onClose={jest.fn()}
    />
  );
}

describe('criterion 6 — modal-fired image errors render inside the modal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useToastStore.setState({ visible: false, message: '', type: 'info' });
  });

  it('a picker failure shows an in-modal toast, not the occluded GlobalToast', async () => {
    (pickRewardImage as jest.Mock).mockRejectedValue(new Error('picker broke'));
    renderEditor();

    fireEvent.press(screen.getByLabelText('Choose from gallery'));

    // Visible INSIDE the editor's own tree (renders above the modal)…
    await screen.findByText(PICKER_MSG);
    // …and NOT via the root GlobalToast (which iOS draws behind the modal).
    expect(useToastStore.getState().visible).toBe(false);
  });

  it('an upload failure also surfaces inside the modal', async () => {
    (pickRewardImage as jest.Mock).mockResolvedValue('file:///tmp/pic.jpg');
    renderEditor(jest.fn().mockRejectedValue(new Error('upload broke')));

    fireEvent.press(screen.getByLabelText('Choose from gallery'));

    await screen.findByText(UPLOAD_MSG);
    expect(useToastStore.getState().visible).toBe(false);
  });

  it('a successful pick shows no error toast', async () => {
    (pickRewardImage as jest.Mock).mockResolvedValue(null); // user cancelled
    renderEditor();

    fireEvent.press(screen.getByLabelText('Choose from gallery'));

    await waitFor(() => expect(pickRewardImage).toHaveBeenCalled());
    expect(screen.queryByText(PICKER_MSG)).toBeNull();
  });
});
