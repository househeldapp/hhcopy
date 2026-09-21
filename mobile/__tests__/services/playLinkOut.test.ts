/**
 * Android link-out under Play's external content links programme.
 *
 * ★ The whole suite exists to pin ONE property: the backend holds a reporting
 * token before the parent can reach a payment form, and if it does not, we do
 * not link out. Everything else is detail.
 *
 * The failure direction matters more than the success path. A blocked purchase
 * is visible and recoverable; an unreported transaction is silent and
 * permanent, because Play's token cannot be minted after the fact and our
 * reporting gate keys on its existence. So every negative test below asserts
 * `launchExternalLinkAndroid` was NOT called — and each is paired with the
 * positive control that it IS called on the happy path, so "never launched"
 * cannot pass against a module that never launches at all.
 */
import { Platform } from 'react-native';

jest.mock('expo-iap', () => ({
  initConnection: jest.fn().mockResolvedValue(undefined),
  isBillingProgramAvailableAndroid: jest.fn(),
  createBillingProgramReportingDetailsAndroid: jest.fn(),
  launchExternalLinkAndroid: jest.fn().mockResolvedValue(true),
}));
jest.mock('../../src/services/api', () => ({ api: { post: jest.fn() } }));
jest.mock('../../src/services/telemetry', () => ({
  captureException: jest.fn(),
  addBreadcrumb: jest.fn(),
}));

import * as IAP from 'expo-iap';
import { api } from '../../src/services/api';
import {
  isPlayLinkOutSupported,
  launchPlayLinkOut,
  resetPlayLinkOutConnection,
} from '../../src/services/playLinkOut';

const URI = 'https://househeld-web.vercel.app/(admin)/subscription';

const mockIap = IAP as jest.Mocked<typeof IAP>;
const mockPost = api.post as jest.Mock;

function available(isAvailable: boolean) {
  (mockIap.isBillingProgramAvailableAndroid as jest.Mock).mockResolvedValue({
    billingProgram: 'external-content-link',
    isAvailable,
  });
}

function mints(token: string | null) {
  (mockIap.createBillingProgramReportingDetailsAndroid as jest.Mock).mockResolvedValue({
    billingProgram: 'external-content-link',
    externalTransactionToken: token,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  resetPlayLinkOutConnection();
  Platform.OS = 'android';
  (mockIap.initConnection as jest.Mock).mockResolvedValue(undefined);
  (mockIap.launchExternalLinkAndroid as jest.Mock).mockResolvedValue(true);
  mockPost.mockResolvedValue({ data: {} });
});

describe('platform gate', () => {
  it('is android-only and is not the apple gate', () => {
    Platform.OS = 'android';
    expect(isPlayLinkOutSupported()).toBe(true);
    Platform.OS = 'ios';
    expect(isPlayLinkOutSupported()).toBe(false);
  });
});

describe('the happy path', () => {
  it('checks availability, stores the token, then launches', async () => {
    available(true);
    mints('ett_abc');

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: true });
    expect(mockPost).toHaveBeenCalledWith('/subscriptions/android-link-token/', {
      token: 'ett_abc',
    });
    expect(mockIap.launchExternalLinkAndroid).toHaveBeenCalledTimes(1);
  });

  it('★ stores the token BEFORE launching, not concurrently', async () => {
    available(true);
    mints('ett_abc');
    const order: string[] = [];
    mockPost.mockImplementation(async () => {
      order.push('post');
      return { data: {} };
    });
    (mockIap.launchExternalLinkAndroid as jest.Mock).mockImplementation(async () => {
      order.push('launch');
      return true;
    });

    await launchPlayLinkOut(URI);

    expect(order).toEqual(['post', 'launch']);
  });

  it('launches with the programme, digital-content-offer, and the external-browser mode', async () => {
    available(true);
    mints('ett_abc');

    await launchPlayLinkOut(URI);

    const params = (mockIap.launchExternalLinkAndroid as jest.Mock).mock.calls[0][0];
    expect(params.billingProgram).toBe('external-content-link');
    expect(params.linkType).toBe('link-to-digital-content-offer');
    // Play renders its own Family Link screen on this mode, and we are
    // child-directed. `caller-will-launch-link` would bypass it.
    expect(params.launchMode).toBe('launch-in-external-browser-or-app');
    expect(params.linkUri).toBe(URI);
  });

  it('omits externalTransactionToken — that parameter is Billing Choice only', () => {
    // Asserted as a separate expectation rather than folded above, because a
    // stray token here would be silently accepted by the native layer.
    return (async () => {
      available(true);
      mints('ett_abc');
      await launchPlayLinkOut(URI);
      const params = (mockIap.launchExternalLinkAndroid as jest.Mock).mock.calls[0][0];
      expect(params.externalTransactionToken).toBeUndefined();
    })();
  });

  it('configures the billing programme on the connection', async () => {
    available(true);
    mints('ett_abc');

    await launchPlayLinkOut(URI);

    expect(mockIap.initConnection).toHaveBeenCalledWith({
      enableBillingProgramAndroid: 'external-content-link',
    });
  });
});

describe('fails closed — never links out without a stored token', () => {
  it('does not launch when the programme is unavailable', async () => {
    available(false);

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: false, reason: 'unavailable' });
    expect(mockIap.launchExternalLinkAndroid).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('does not launch when the availability check throws', async () => {
    (mockIap.isBillingProgramAvailableAndroid as jest.Mock).mockRejectedValue(
      new Error('no service')
    );

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: false, reason: 'unavailable' });
    expect(mockIap.launchExternalLinkAndroid).not.toHaveBeenCalled();
  });

  it('does not launch when the mint returns no token', async () => {
    available(true);
    mints(null);

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: false, reason: 'mint-failed' });
    expect(mockIap.launchExternalLinkAndroid).not.toHaveBeenCalled();
  });

  it('★ does not launch when the backend POST fails', async () => {
    // The most dangerous case: the token exists on the device but our gate will
    // never see it, so any resulting purchase is permanently unattributable.
    available(true);
    mints('ett_abc');
    mockPost.mockRejectedValue(new Error('500'));

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: false, reason: 'token-not-stored' });
    expect(mockIap.launchExternalLinkAndroid).not.toHaveBeenCalled();
  });

  it('retries the token step once before giving up', async () => {
    available(true);
    mints('ett_abc');
    mockPost.mockRejectedValueOnce(new Error('flaky')).mockResolvedValue({ data: {} });

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: true });
    expect(mockPost).toHaveBeenCalledTimes(2);
    expect(mockIap.launchExternalLinkAndroid).toHaveBeenCalledTimes(1);
  });

  it('reports a launch failure without throwing', async () => {
    available(true);
    mints('ett_abc');
    (mockIap.launchExternalLinkAndroid as jest.Mock).mockRejectedValue(new Error('no activity'));

    const result = await launchPlayLinkOut(URI);

    expect(result).toEqual({ ok: false, reason: 'launch-failed' });
  });

  it('never throws, whatever fails', async () => {
    available(true);
    (mockIap.createBillingProgramReportingDetailsAndroid as jest.Mock).mockRejectedValue(
      new Error('boom')
    );

    await expect(launchPlayLinkOut(URI)).resolves.toEqual({
      ok: false,
      reason: 'token-not-stored',
    });
  });
});
