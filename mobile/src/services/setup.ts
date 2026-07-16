/**
 * AnonymousSession + signup-and-claim API client.
 *
 * The setup-first onboarding flow (Phase 3) uses these endpoints to
 * accumulate household setup state on the backend before a User exists:
 *
 *   POST   /api/anonymous-session/        → 201 with new UUID + empty data
 *   GET    /api/anonymous-session/<uuid>/ → 200 with current data
 *   PATCH  /api/anonymous-session/<uuid>/ → 200 with shallow-merged data
 *   DELETE /api/anonymous-session/<uuid>/ → 204
 *
 *   POST   /api/auth/signup-and-claim/    → 201 with { user, tokens }
 *
 * The setupStore drives these calls + persists the UUID across app
 * launches via secure storage. Backend B1-B6 work covers the contract.
 */

import { api, setTokens } from './api';
import { setAdminToken } from './adminToken';
import type { ApiUser } from './auth';

// ---------------------------------------------------------------------------
// Setup data shape
// ---------------------------------------------------------------------------

export interface SetupMember {
  name: string;
  role: 'admin' | 'member';
  avatar_color?: string;
  date_of_birth?: string; // ISO yyyy-mm-dd
  pin?: string;
}

export interface SetupChore {
  name: string;
  icon?: string;
  description?: string;
  effort_level?: number;
  reward_points?: number;
  requires_photo?: boolean;
  requires_approval?: boolean;
  schedule_type?: 'recurring' | 'one_time' | 'on_request';
  recurrence_pattern?: 'daily' | 'weekly' | 'monthly' | 'custom' | '';
  recurrence_days?: number[];
  monthly_days?: number[];
  // QA-7: full in-app recurrence parity. monthly_rules keeps the in-app
  // stored shape verbatim ({ordinal, dayOfWeek}, camelCase — there is no
  // global snake/camel transform; see services/chores.ts) so a custom
  // chore migrated at claim renders identically in the post-signup editor.
  recurrence_interval?: number;
  start_date?: string | null;
  never_recur?: boolean;
  complete_by_time?: string;
  // On-request nudge cadence (carried from the preset; default WEEKLY at claim
  // if absent). Recurring chores ignore it.
  reminder_interval?: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'never';
  monthly_rules?: { ordinal: number; dayOfWeek: number }[];
  // Checklist steps carried into ChecklistItem rows at claim.
  checklist?: { description: string; order: number }[];
  // QA-7: assignees stored by member NAME (resolved to Profile UUID at
  // claim, mirroring SetupAllowance.per_user_amounts → onboarding
  // views._claim). rotation_order encodes the Same/Rotate intent: all 0 =
  // "Same Schedule", ascending = "Rotate".
  assignments?: { name: string; rotation_order: number }[];
  room?: string;
  category?: string;
}

export interface SetupReward {
  name: string;
  icon?: string;
  description?: string;
  // `price` is the All-Users cost. In per-user mode it stays as the
  // fallback/default while `assigned_users` + `user_pricing` (both keyed
  // by member NAME, resolved to Profile UUIDs at claim) drive pricing.
  price: number;
  requires_approval?: boolean;
  requires_scheduling?: boolean;
  limit_type?: 'per_user' | 'per_household';
  limit_period?: 'unlimited' | 'daily' | 'weekly' | 'monthly' | 'yearly';
  limit_count?: number;
  // QA-7 per-user pricing — member NAMES + name-keyed prices (resolved to
  // Profile UUIDs at claim, mirroring SetupAllowance.per_user_amounts).
  // Empty/absent ⇒ All-Users mode.
  assigned_users?: string[];
  user_pricing?: Record<string, number>;
  // QA-7 PR-C: temp S3 key from POST /anonymous-session/upload-image/
  // (setup/{session_id}/…). Migrated to a permanent rewards/{household}/…
  // key at claim. Absent ⇒ no image.
  image_key?: string;
}

export interface SetupAllowance {
  period?: 'disabled' | 'daily' | 'weekly' | 'monthly' | 'custom';
  // Required: always set by EMPTY_ALLOWANCE + every allowance write, so the
  // setup screen reads it directly as a boolean (PR-FIX-3 — no `?? true`).
  auto_payout: boolean;
  per_user_amounts?: Record<string, number>; // keyed by member NAME (resolved to Profile UUID at claim)
  day_of_week?: number;
  monthly_days?: number[];
  // QA-8: custom-period ordinal×weekday rules (e.g. "2nd Tuesday"). Stored
  // verbatim ({ordinal, dayOfWeek}) and carried to AllowanceConfig.custom_rules
  // at claim — matches the in-app shape.
  custom_rules?: { ordinal: number; dayOfWeek: number }[];
}

export interface SetupData {
  household_name?: string;
  master_pin?: string;
  members?: SetupMember[];
  chores?: SetupChore[];
  rewards?: SetupReward[];
  allowance?: SetupAllowance;
  // QA-7 (Q4-A): household-level reward reset days. These have no backend
  // persistence (in-app keeps them in rewardStore only), so they're carried
  // in the session blob and rehydrated into rewardStore client-side after
  // claim — matching in-app's ephemeral behaviour, no new backend field.
  weekly_reset_day?: number;
  monthly_reset_day?: number;
}

export interface AnonymousSessionResponse {
  id: string;
  data: SetupData;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

export async function createSession(): Promise<AnonymousSessionResponse> {
  const resp = await api.post<AnonymousSessionResponse>('/anonymous-session/', {});
  return resp.data;
}

/**
 * QA-7 PR-C: upload a locally-picked reward image during setup. Anonymous —
 * authorised by the session UUID. Stores under setup/{session_id}/… and
 * returns the temp KEY (+ a signed URL for preview). The key rides the
 * reward draft (SetupReward.image_key) and is migrated to a permanent
 * rewards/{household}/… key at claim. A-lite (picker quality only) → OTA-safe.
 */
export async function uploadSetupRewardImage(
  localUri: string,
  sessionId: string
): Promise<{ key: string; url: string }> {
  const form = new FormData();
  form.append('image', {
    uri: localUri,
    name: 'reward-image.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);
  form.append('anonymous_session_id', sessionId);
  const resp = await api.post<{ key: string; url: string }>(
    '/anonymous-session/upload-image/',
    form,
    { headers: { 'Content-Type': 'multipart/form-data' } }
  );
  return resp.data;
}

export async function getSession(uuid: string): Promise<AnonymousSessionResponse> {
  const resp = await api.get<AnonymousSessionResponse>(`/anonymous-session/${uuid}/`);
  return resp.data;
}

export async function updateSession(
  uuid: string,
  data: SetupData
): Promise<AnonymousSessionResponse> {
  const resp = await api.patch<AnonymousSessionResponse>(`/anonymous-session/${uuid}/`, { data });
  return resp.data;
}

export async function deleteSession(uuid: string): Promise<void> {
  await api.delete(`/anonymous-session/${uuid}/`);
}

// ---------------------------------------------------------------------------
// Signup + claim
// ---------------------------------------------------------------------------

export interface SignupAndClaimPayload {
  email: string;
  password: string;
  anonymous_session_id: string;
  coppa_consent: boolean;
  parental_disclosure_consent: boolean;
}

export interface SignupAndClaimResponse {
  user: ApiUser;
  tokens: {
    access: string;
    refresh: string;
  };
}

/**
 * Bridge between anonymous setup and authenticated household.
 * Atomically creates User + Household + Profiles + Chores + Rewards +
 * AllowanceConfig from the session.data, marks the session claimed,
 * and stashes the returned JWT pair in secure storage so subsequent
 * authenticated requests work out of the box.
 *
 * Does NOT create a HouseholdSubscription — the Stripe webhook handles
 * that after the $1 trial payment clears. Between this call and the
 * webhook, IsHouseholdEntitled will 402 on admin endpoints; the
 * payment screen handles that handoff by opening Stripe Checkout next.
 */
export async function signupAndClaim(
  payload: SignupAndClaimPayload
): Promise<SignupAndClaimResponse> {
  const resp = await api.post<SignupAndClaimResponse>('/auth/signup-and-claim/', payload);
  await setTokens(resp.data.tokens.access, resp.data.tokens.refresh);
  return resp.data;
}

// ---------------------------------------------------------------------------
// R2 — signup-lite + commit-setup (the new client-buffered flow)
// ---------------------------------------------------------------------------

export interface SignupLitePayload {
  email: string;
  password: string;
  household_name: string;
  master_pin: string;
  coppa_consent: boolean;
  parental_disclosure_consent: boolean;
}

/**
 * R2: create the User + Household ONLY (no child data, no consent stamp). The
 * dual-consent checkboxes are the parent's attestation (audited server-side);
 * the verification is the $1 charge stamped by the webhook. Returns + stores
 * the JWT pair so the subsequent $1 checkout + commit-setup are authenticated.
 */
export async function signupLite(payload: SignupLitePayload): Promise<SignupAndClaimResponse> {
  const resp = await api.post<SignupAndClaimResponse>('/auth/signup-lite/', payload);
  await setTokens(resp.data.tokens.access, resp.data.tokens.refresh);
  return resp.data;
}

export interface CommitSetupPayload {
  members: SetupMember[];
  chores: SetupChore[];
  rewards: SetupReward[];
  allowance: SetupAllowance;
}

/**
 * R2: commit the buffered setup payload after the $1 confirms. Consent-gated
 * server-side — three outcomes the caller treats distinctly:
 *   - 'committed'         — 201, profiles created.
 *   - 'consent_pending'   — 409, the webhook hasn't stamped consent yet; the
 *                           caller should keep polling (NOT an error).
 *   - 'already_committed' — 409, a prior commit succeeded (crash-recovery
 *                           replay); the caller treats it as success.
 * Any other error rejects.
 */
export type CommitSetupOutcome = 'committed' | 'consent_pending' | 'already_committed';

interface CommitSetupResponseBody {
  code?: string;
  admin_token?: string;
  admin_token_expires_at?: string;
}

// Forced-PIN fix Part 1: commit-setup now mints the admin context token (the
// signup re-arch had dropped RegisterView's mint, leaving fresh accounts
// unable to complete mandatory personal-PIN creation — the profile PATCH is
// IsAdminProfile-gated). Stash it exactly like the register/verify-pin paths.
// Tolerant of an older backend that doesn't send one.
async function stashAdminTokenIfPresent(body: CommitSetupResponseBody | undefined): Promise<void> {
  if (body?.admin_token && body.admin_token_expires_at) {
    await setAdminToken(body.admin_token, body.admin_token_expires_at);
  }
}

export async function commitSetup(payload: CommitSetupPayload): Promise<CommitSetupOutcome> {
  try {
    const resp = await api.post<CommitSetupResponseBody>('/onboarding/commit-setup/', payload);
    await stashAdminTokenIfPresent(resp.data);
    return 'committed';
  } catch (err) {
    const resp = (err as { response?: { status?: number; data?: CommitSetupResponseBody } })
      .response;
    if (resp?.status === 409 && resp.data?.code === 'consent_pending') return 'consent_pending';
    if (resp?.status === 409 && resp.data?.code === 'already_committed') {
      // Crash-recovery replay is a success path — it re-mints the token so a
      // crash between commit and storage can't recreate the dead-end.
      await stashAdminTokenIfPresent(resp.data);
      return 'already_committed';
    }
    throw err;
  }
}
