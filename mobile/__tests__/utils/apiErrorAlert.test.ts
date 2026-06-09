/**
 * PR-FIX-2 (UX half) — extractApiErrorMessage must surface DRF's nested
 * ListField error shape {field: {idx: [msg]}}, not drop it to the generic
 * (network-worded) fallback. This is what made the photo re-submit 400 read as
 * "check your connection" instead of "Invalid photo reference.".
 */
import { extractApiErrorMessage } from '../../src/utils/apiErrorAlert';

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
