/**
 * `period_progress` mapping and the pre-rollout payload.
 *
 * Why this exists: typing `periodProgress` as REQUIRED on Profile made
 * TypeScript pass while the profile screen crashed on real state — a profile
 * rehydrated from AsyncStorage that was persisted before the field shipped has
 * no value for it, and neither does a setup-time stub. Two unrelated screen
 * suites failed on exactly that. The field is optional, and both the mapper
 * default and the undefined case are pinned here.
 */
import { mapApiProfileToProfile, type ApiProfile } from '../../src/services/auth';

const apiProfile = (over: Partial<ApiProfile> = {}): ApiProfile =>
  ({
    id: 'p1',
    name: 'Emma',
    role: 'member',
    avatar_url: '',
    avatar_color: '#fff',
    date_of_birth: '2015-01-01',
    coppa_consent_given: true,
    total_xp: 120,
    current_level: 2,
    points_balance: 40,
    allowance_amount: 0,
    notifications_enabled: true,
    has_seen_notification_prompt: true,
    has_pin_set: false,
    is_admin: false,
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    ...over,
  }) as ApiProfile;

describe('period_progress mapping', () => {
  it('maps the server payload to camelCase', () => {
    const p = mapApiProfileToProfile(
      apiProfile({
        period_progress: { numerator: 3, denominator: 7, period_start: '2026-08-17' },
      })
    );
    expect(p.periodProgress).toEqual({
      numerator: 3,
      denominator: 7,
      periodStart: '2026-08-17',
    });
  });

  it('defaults to an empty period when the payload omits it', () => {
    // A cached pre-rollout response, or a backend that hasn't deployed yet.
    const p = mapApiProfileToProfile(apiProfile());
    expect(p.periodProgress).toEqual({ numerator: 0, denominator: 0, periodStart: '' });
  });

  it('keeps a genuine zero denominator distinct from a missing payload', () => {
    // Both look like {0, 0} numerically, but the real one carries the period
    // start — that is how the UI knows "nothing assigned" from "no data yet".
    const real = mapApiProfileToProfile(
      apiProfile({
        period_progress: { numerator: 0, denominator: 0, period_start: '2026-08-17' },
      })
    );
    expect(real.periodProgress?.periodStart).toBe('2026-08-17');
    expect(mapApiProfileToProfile(apiProfile()).periodProgress?.periodStart).toBe('');
  });

  it('does not carry an approver XP field any more', () => {
    // The flat approver bonus is retired; nothing may read it back.
    const p = mapApiProfileToProfile(apiProfile()) as unknown as Record<string, unknown>;
    expect(p.approverXpGranted).toBeUndefined();
  });
});
