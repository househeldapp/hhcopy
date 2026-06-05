/**
 * QA-9 #19 — the COPPA direct-notice screen links out to BOTH the Privacy
 * Policy and the Terms of Service, using the shared URL constants.
 */
import { render, screen, fireEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';

import DirectNotice from '../../app/(auth)/direct-notice';
import { PRIVACY_URL, TERMS_URL } from '../../src/constants';

describe('DirectNotice — legal links (#19)', () => {
  beforeEach(() => {
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true as unknown as boolean);
  });
  afterEach(() => jest.restoreAllMocks());

  it('opens the Privacy Policy URL', () => {
    render(<DirectNotice />);
    fireEvent.press(screen.getByText('Read the full Privacy Policy →'));
    expect(Linking.openURL).toHaveBeenCalledWith(PRIVACY_URL);
  });

  it('opens the Terms of Service URL', () => {
    render(<DirectNotice />);
    fireEvent.press(screen.getByText('Read the full Terms of Service →'));
    expect(Linking.openURL).toHaveBeenCalledWith(TERMS_URL);
  });
});
