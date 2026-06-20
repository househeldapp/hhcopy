/**
 * R2 — onboarding routing gate. The new resume branch: a household with ZERO
 * profiles is mid-onboarding (signup-lite ran, commit-setup hasn't) → route to
 * /(setup)/payment, which self-corrects to commit if already entitled. Legacy +
 * fully-onboarded households always have >= 1 profile → profile-select.
 */
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';
import type { Household, Profile } from '../../src/types';

const household = (over: Partial<Household> = {}): Household =>
  ({ id: 'h1', name: 'Fam', onboardingCompletedAt: '2026-06-01T00:00:00Z', ...over }) as Household;

const member = (): Profile => ({ id: 'p1', role: 'member' }) as Profile;
const admin = (): Profile => ({ id: 'a1', role: 'admin' }) as Profile;

describe('nextRouteAfterAuth', () => {
  it('routes to profile-select when there is no household', () => {
    expect(nextRouteAfterAuth(null, []).href).toBe('/profile-select');
  });

  it('routes a zero-profile (mid-onboarding) household to payment', () => {
    const gate = nextRouteAfterAuth(household({ onboardingCompletedAt: null }), []);
    expect(gate.href).toBe('/(setup)/payment');
    expect(gate.shouldStampCompletion).toBe(false);
  });

  it('routes a zero-profile household to payment even if stamped (resume)', () => {
    expect(nextRouteAfterAuth(household(), []).href).toBe('/(setup)/payment');
  });

  it('routes a household WITH profiles to profile-select', () => {
    expect(nextRouteAfterAuth(household(), [admin(), member()]).href).toBe('/profile-select');
  });

  it('stamps + routes a profiled household missing the completion stamp', () => {
    const gate = nextRouteAfterAuth(household({ onboardingCompletedAt: null }), [admin()]);
    expect(gate.href).toBe('/profile-select');
    expect(gate.shouldStampCompletion).toBe(true);
  });
});
