/**
 * QA-9 #5b — proof-photo viewer supports multiple submissions (prev/next).
 * (#5a — "closing the image returns to the chore detail" — is structural: the
 * viewer is an overlay rendered INSIDE the chore-popup modal, so the chore
 * detail is never closed; that path is device-verified, see the PR-3b draft.)
 */
import { render, screen, fireEvent } from '@testing-library/react-native';

import { ProofPhotoViewer } from '../../src/components/approvals/ProofPhotoViewer';

const photos = ['a.jpg', 'b.jpg', 'c.jpg'];

describe('ProofPhotoViewer (QA-9 #5b)', () => {
  it('opens at the tapped photo and navigates next/prev within bounds', () => {
    render(<ProofPhotoViewer photos={photos} initialIndex={0} onClose={jest.fn()} />);
    expect(screen.getByText('1 / 3')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Next photo'));
    expect(screen.getByText('2 / 3')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Next photo'));
    expect(screen.getByText('3 / 3')).toBeTruthy();

    // at the end, Next is disabled — stays at 3/3
    fireEvent.press(screen.getByLabelText('Next photo'));
    expect(screen.getByText('3 / 3')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Previous photo'));
    expect(screen.getByText('2 / 3')).toBeTruthy();
  });

  it('respects the initial index', () => {
    render(<ProofPhotoViewer photos={photos} initialIndex={2} onClose={jest.fn()} />);
    expect(screen.getByText('3 / 3')).toBeTruthy();
  });

  it('hides navigation for a single photo', () => {
    render(<ProofPhotoViewer photos={['only.jpg']} onClose={jest.fn()} />);
    expect(screen.queryByLabelText('Next photo')).toBeNull();
    expect(screen.queryByLabelText('Previous photo')).toBeNull();
  });

  it('calls onClose from the close button', () => {
    const onClose = jest.fn();
    render(<ProofPhotoViewer photos={photos} onClose={onClose} />);
    fireEvent.press(screen.getByLabelText('Close photo'));
    expect(onClose).toHaveBeenCalled();
  });
});
