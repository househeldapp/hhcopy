/**
 * PR-FIX-2 (UX half) — extractApiErrorMessage must surface DRF's nested
 * ListField error shape {field: {idx: [msg]}}, not drop it to the generic
 * (network-worded) fallback. This is what made the photo re-submit 400 read as
 * "check your connection" instead of "Invalid photo reference.".
 */
import { apiErrorAlert, extractApiErrorMessage } from '../../src/utils/apiErrorAlert';
import { markAdminPinCancelled } from '../../src/utils/adminPinCancelled';
import { useToastStore } from '../../src/stores/toastStore';
import { captureException } from '../../src/services/telemetry';

jest.mock('../../src/services/telemetry', () => ({
  captureException: jest.fn(),
  addBreadcrumb: jest.fn(),
}));

describe('extractApiErrorMessage', () => {
  it('extracts DRF nested ListField errors {field:{idx:[msg]}}', () => {
    const err = {
      response: { status: 400, data: { photos: { '0': ['Invalid photo reference.'] } } },
    };
    expect(extractApiErrorMessage(err, 'fallback')).toBe('Invalid photo reference.');
  });

  it('still extracts flat field errors {field:[msg]}', () => {
    const err = { response: { status: 400, data: { email: ['Enter a valid email.'] } } };
    expect(extractApiErrorMessage(err, 'fallback')).toBe('Enter a valid email.');
  });

  it('prefers detail when present', () => {
    const err = { response: { status: 403, data: { detail: 'Not allowed.' } } };
    expect(extractApiErrorMessage(err, 'fallback')).toBe('Not allowed.');
  });

  it('status-annotates the fallback for an opaque object body', () => {
    const err = { response: { status: 500, data: {} } };
    expect(extractApiErrorMessage(err, 'Generic error')).toBe('Generic error (HTTP 500)');
  });
});

/**
 * ERROR_MESSAGE_SWEEP #1 — the single choke point.
 *
 * Cancelling the admin-PIN modal used to surface "Could not unmark: Admin
 * token required." (and ~29 sibling toasts) because the interceptor re-throws
 * the original 403 into a generic `catch`. These pin the suppression HERE, in
 * the one function all of those call sites share, rather than at each site.
 */
describe('apiErrorAlert — cancelled admin-PIN prompt is not an error', () => {
  const showSpy = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    useToastStore.setState({ show: showSpy });
  });

  it('shows no toast and reports nothing to Sentry when the user cancelled', () => {
    const err = {
      isAxiosError: true,
      response: {
        status: 403,
        data: { code: 'admin_token_required', detail: 'Admin token required.' },
      },
    };
    markAdminPinCancelled(err);

    apiErrorAlert(err, 'Could not unmark');

    expect(showSpy).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('still surfaces an untagged failure — suppression is opt-in, not blanket', () => {
    const err = {
      isAxiosError: true,
      response: { status: 403, data: { detail: 'Admin verification required.' } },
    };

    apiErrorAlert(err, 'Could not unmark');

    expect(showSpy).toHaveBeenCalledWith(
      'Could not unmark: Admin verification required.',
      'error',
      undefined
    );
    expect(captureException).toHaveBeenCalled();
  });
});
