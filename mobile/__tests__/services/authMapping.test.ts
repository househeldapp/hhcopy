/**
 * Smoke #4 — Profile.earnedToday comes from the server ledger aggregate.
 *
 * mapApiProfileToProfile carries the backend's earned_today (SUM of today's
 * positive earned PointTransactions, UTC day) onto the Profile the home
 * screen reads — replacing the old client-side chore-default sum that could
 * drift from the balance. A cached pre-rollout payload without the field
 * maps to 0, not undefined.
 */
import { mapApiProfileToProfile } from '../../src/services/auth';
import type { ApiProfile } from '../../src/services/auth';

const apiProfile = (over: Partial<ApiProfile> = {}): ApiProfile =>
  ({
    id: 'kid1',
    name: 'Emma',
    role: 'member',
    avatar_url: '',
    avatar_color: '',
    date_of_birth: null,
    coppa_consent_given: false,
    coppa_consent_date: null,
    total_xp: 0,
    current_level: 1,
    points_balance: 815,
    allowance_amount: 0,
    notifications_enabled: true,
    has_seen_notification_prompt: false,
    has_pin_set: false,
    is_admin: false,
    is_active: true,
    created_at: '2026-07-06T00:00:00Z',
    ...over,
  }) as ApiProfile;

describe('mapApiProfileToProfile earnedToday', () => {
  it('maps the server earned_today onto the profile', () => {
    const profile = mapApiProfileToProfile(apiProfile({ earned_today: 10 }));
    expect(profile.earnedToday).toBe(10);
    expect(profile.pointsBalance).toBe(815);
  });

  it('defaults to 0 for a pre-rollout payload without the field', () => {
    const profile = mapApiProfileToProfile(apiProfile());
    expect(profile.earnedToday).toBe(0);
  });
});
