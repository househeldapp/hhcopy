import type { ChoreInstance } from '../../src/types';

// request.tsx pulls expo-router + zustand stores + axios at module load.
// Stub the heaviest transitives so the import succeeds in jest. (The
// store hooks aren't invoked because we only exercise the pure helper.)
//
// axios needs to be mocked directly — its fetch adapter crashes on jest's
// expo-streams polyfill ("Cannot cancel a stream that already has a
// reader") even when api.ts is also mocked, because request.tsx imports
// axios DIRECTLY (top-level `import axios from 'axios'`).
jest.mock('axios', () => ({
  __esModule: true,
  default: { create: () => ({}), isAxiosError: () => false },
  isAxiosError: () => false,
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
jest.mock('../../src/services/api', () => ({
  api: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

import { ctaStateFor } from '../../app/(app)/chores/request';

// Tiny builder — only the fields ctaStateFor inspects matter. Cast keeps
// the test free of every required ChoreInstance field while preserving
// the helper's signature in the type system.
const instance = (status: ChoreInstance['status']): ChoreInstance =>
  ({ id: 'i', choreId: 'c', assignedTo: 'p', status }) as ChoreInstance;

describe('Request screen — CTA state derivation (QA-2 #11+14)', () => {
  it('returns "request" when the user has no active instance', () => {
    expect(ctaStateFor(undefined)).toBe('request');
  });

  it('returns "cancel" for a pending_request instance (self-cancelable)', () => {
    expect(ctaStateFor(instance('pending_request'))).toBe('cancel');
  });

  it('returns "due_now" for an incomplete instance (admin-assigned, NOT cancelable)', () => {
    // This is the exact scenario Bryson hit: "wash the car" was already
    // assigned to Jack via an active instance, so the prior render showed
    // Cancel → backend rejected with 400 → confused user.
    expect(ctaStateFor(instance('incomplete'))).toBe('due_now');
  });

  it('returns "due_now" for an upcoming instance', () => {
    expect(ctaStateFor(instance('upcoming'))).toBe('due_now');
  });

  it('returns "due_now" for an awaiting_approval instance', () => {
    expect(ctaStateFor(instance('awaiting_approval'))).toBe('due_now');
  });
});
