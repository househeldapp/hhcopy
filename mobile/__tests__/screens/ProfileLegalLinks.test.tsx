/**
 * QA-9 #19 — the account page (profile tab) exposes Privacy Policy + Terms
 * of Service links that open the shared URLs. Launch-relevant: stores expect
 * legal links reachable from an account/settings surface.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';

import ProfileTab from '../../app/(app)/profile/index';
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';

describe('Profile account page — legal links (#19)', () => {
  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as unknown as boolean);
  });
  afterEach(() => jest.restoreAllMocks());

  it('opens Privacy Policy from the account menu', () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Privacy Policy'));
    expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_URL);
  });

  it('opens Terms of Service from the account menu', () => {
    render(<ProfileTab />);
    fireEvent.press(screen.getByLabelText('Terms of Service'));
    expect(Linking.openURL).toHaveBeenCalledWith(TERMS_URL);
  });
});
