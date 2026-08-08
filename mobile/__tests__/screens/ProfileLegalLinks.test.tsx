/**
 * QA-9 #19 — the account page (profile tab) exposes Privacy Policy + Terms
 * of Service links that open the shared URLs. Launch-relevant: stores expect
 * legal links reachable from an account/settings surface.
 *
 * APPLE_KIDS_1_3 §A GAP-2 retarget: both links leave the app, and this tab is
 * reachable in kid mode, so a tap no longer opens the browser directly — it
 * raises the designated parental gate first. The links must still resolve to
 * the same shared URLs once a parent passes it; that is what these assert now.
 */
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import ProfileTab from '../../app/(app)/profile/index';
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';
import * as auth from '../../src/services/auth';

jest.mock('../../src/services/auth', () => ({
  __esModule: true,
  verifyMasterPin: jest.fn(),
}));

const mockedVerifyMasterPin = auth.verifyMasterPin as jest.Mock;

const typePin = (digits: string) => {
  for (const d of digits) fireEvent.press(screen.getByText(d));
};

describe('Profile account page — legal links (#19) behind the parental gate', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as unknown as boolean);
    mockedVerifyMasterPin.mockResolvedValue({ valid: true });
  });
  afterEach(() => jest.restoreAllMocks());

  it('does NOT open Privacy Policy on tap — it raises the parental gate', () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Privacy Policy'));

    expect(Linking.openURL).not.toHaveBeenCalled();
    expect(screen.getByText('Parents only')).toBeTruthy();
    expect(
      screen.getByText(
        'This opens a web page outside the app. Enter the household master PIN to continue.'
      )
    ).toBeTruthy();
  });

  it('opens Privacy Policy once the master PIN is accepted', async () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Privacy Policy'));
    typePin('1234');

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_URL));
  });

  it('opens Terms of Service once the master PIN is accepted', async () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Terms of Service'));
    typePin('1234');

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledWith(TERMS_URL));
  });

  it('a wrong master PIN opens nothing', async () => {
    mockedVerifyMasterPin.mockResolvedValue({ valid: false });
    render(<ProfileTab />);
    // Digits chosen to be unique on this screen — the stats cards render
    // bare numbers, so a repeated digit collides with getByText.
    fireEvent.press(screen.getByLabelText('Terms of Service'));
    typePin('1234');

    await waitFor(() => expect(screen.getByText('Incorrect PIN')).toBeTruthy());
    expect(Linking.openURL).not.toHaveBeenCalled();
  });

  it('cancelling the gate opens nothing', () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Privacy Policy'));
    fireEvent.press(screen.getByText('Cancel'));

    expect(Linking.openURL).not.toHaveBeenCalled();
  });
});
