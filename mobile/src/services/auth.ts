import { api, setTokens, clearTokens, getAccessToken, getRefreshToken } from './api';
import { setAdminToken, clearAdminToken } from './adminToken';
import { resizeForUpload } from './photos';
import { deregisterDevicePush } from './push';
import type { Profile, Household } from '../types';
import { parsePinLockout } from '../utils/pinLockout';

// Backend user payload shape
export interface ApiHousehold {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  onboarding_completed_at: string | null;
  // UR #3 (backend #435): tz + manual pin + daily check-in hour.
  timezone: string;
  timezone_manually_set: boolean;
  daily_checkin_hour: number;
  profiles: ApiProfile[];
}

export interface ApiProfile {
  id: string;
  household: string;
  name: string;
  avatar_url: string;
  avatar_color: string;
  role: 'admin' | 'member';
  date_of_birth: string | null;
  coppa_consent_given: boolean;
  coppa_consent_date: string | null;
  coppa_verification_method?:
    | 'none'
    | 'stripe_charge'
    | 'knowledge_based'
    | 'govt_id'
    | 'signed_form';
  consent_third_party_disclosure?: boolean;
  total_xp: number;
  current_level: number;
  points_balance: number;
  // Optional: a cached pre-rollout payload won't carry it yet.
  earned_today?: number;
  // XP engine. Optional for the same reason: a payload cached before the
  // rollout has no period_progress, and the mapper defaults it.
  period_progress?: {
    numerator: number;
    denominator: number;
    period_start: string;
  };
  allowance_amount: number;
  notifications_enabled: boolean;
  has_seen_notification_prompt: boolean;
  notification_prompt_count?: number;
  notification_prompt_dismissed_at?: string | null;
  has_pin_set: boolean;
  is_admin: boolean;
  is_active: boolean;
  created_at: string;
}

export interface ApiUser {
  id: string;
  email: string;
  household: ApiHousehold;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  user: ApiUser;
}

export interface RegisterResponse {
  user: ApiUser;
  tokens: { access: string; refresh: string };
  // Bootstrap admin token issued at registration. The user just set the
  // master PIN, so we trust this single moment without a separate
  // verify-master-pin round-trip — lets the add-members flow that
  // follows post to /profiles/ (now admin-gated).
  admin_token: string;
  admin_token_expires_at: string;
}

export function mapApiProfileToProfile(p: ApiProfile): Profile {
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    avatarUrl: p.avatar_url || null,
    avatarColor: p.avatar_color || undefined,
    dateOfBirth: p.date_of_birth ?? '',
    totalXp: p.total_xp,
    currentLevel: p.current_level,
    pointsBalance: p.points_balance,
    earnedToday: p.earned_today ?? 0,
    periodProgress: {
      numerator: p.period_progress?.numerator ?? 0,
      denominator: p.period_progress?.denominator ?? 0,
      periodStart: p.period_progress?.period_start ?? '',
    },
    isActive: p.is_active,
    coppaConsentGiven: p.coppa_consent_given,
    coppaConsentDate: p.coppa_consent_date ?? null,
    coppaVerificationMethod: p.coppa_verification_method ?? 'none',
    consentThirdPartyDisclosure: p.consent_third_party_disclosure ?? false,
    notificationsEnabled: p.notifications_enabled,
    hasSeenNotificationPrompt: p.has_seen_notification_prompt,
    notificationPromptCount: p.notification_prompt_count ?? 0,
    notificationPromptDismissedAt: p.notification_prompt_dismissed_at ?? null,
    pin: null,
    hasPinSet: p.has_pin_set,
  };
}

export function mapApiHouseholdToHousehold(h: ApiHousehold): Household {
  return {
    id: h.id,
    name: h.name,
    masterPin: '',
    createdAt: h.created_at,
    onboardingCompletedAt: h.onboarding_completed_at ?? null,
    // Fallbacks mirror the backend defaults so a cached pre-#435 payload
    // can't produce undefined in the settings UI.
    timezone: h.timezone ?? 'UTC',
    timezoneManuallySet: h.timezone_manually_set ?? false,
    dailyCheckinHour: h.daily_checkin_hour ?? 8,
  };
}

/**
 * UR #3: manual household schedule settings — PATCH /household/ with either
 * or both of {timezone (IANA), daily_checkin_hour (0-23)}. Setting timezone
 * flips timezone_manually_set server-side, which stops the login
 * auto-capture (reportTimezone) from overwriting it. Returns the full
 * updated household for the store.
 */
export async function updateHouseholdSettings(payload: {
  name?: string;
  timezone?: string;
  daily_checkin_hour?: number;
}): Promise<Household> {
  const resp = await api.patch<ApiHousehold>('/household/', payload);
  return mapApiHouseholdToHousehold(resp.data);
}

export async function completeOnboarding(): Promise<Household> {
  const resp = await api.post<ApiHousehold>('/household/complete-onboarding/');
  return mapApiHouseholdToHousehold(resp.data);
}

export async function login(email: string, password: string): Promise<LoginResponse> {
  const resp = await api.post<LoginResponse>('/auth/login/', { email, password });
  await setTokens(resp.data.access, resp.data.refresh);
  return resp.data;
}

export async function checkEmailAvailability(email: string): Promise<void> {
  // Pre-flight email-uniqueness check used by the register form so the
  // user gets the conflict before walking through onboarding. Throws
  // axios error on 409; resolves on 200.
  await api.post('/auth/check-email/', { email });
}

export async function register(payload: {
  email: string;
  password: string;
  householdName: string;
  masterPin: string;
  adminProfileName: string;
  adminDateOfBirth?: string;
  adminAvatarColor?: string;
  adminPin?: string;
}): Promise<RegisterResponse> {
  const resp = await api.post<RegisterResponse>('/auth/register/', {
    email: payload.email,
    password: payload.password,
    household_name: payload.householdName,
    master_pin: payload.masterPin,
    admin_profile_name: payload.adminProfileName,
    admin_date_of_birth: payload.adminDateOfBirth,
    admin_avatar_color: payload.adminAvatarColor,
    admin_pin: payload.adminPin,
  });
  await setTokens(resp.data.tokens.access, resp.data.tokens.refresh);
  if (resp.data.admin_token) {
    await setAdminToken(resp.data.admin_token, resp.data.admin_token_expires_at);
  }
  return resp.data;
}

// Short leash for the fire-and-forget logout network calls below. The api
// instance default (60s, Heroku cold-start headroom) is wrong here: nobody
// is waiting on these, and a hung socket shouldn't hold resources long.
const LOGOUT_NETWORK_TIMEOUT_MS = 5_000;

export async function logout(): Promise<void> {
  // Local-first sign-out: resolve as soon as local credentials are cleared so
  // callers can navigate immediately — the old sequential awaits (push dereg,
  // then server logout, 60s timeout each) froze the sign-out UI for up to two
  // minutes on a bad connection.
  //
  // Ordering is security-sensitive. The two retirement calls need the JWT
  // that clearTokens() is about to wipe (the api client reads SecureStore per
  // request), so: capture the token pair FIRST, then clear local state, then
  // fire the calls un-awaited with the captured values attached explicitly.
  // The request interceptor won't overwrite the explicit Authorization header
  // because the stored access token is already gone.
  const [access, refresh] = await Promise.all([getAccessToken(), getRefreshToken()]);

  await clearTokens();
  // Clear admin context too — logging out should invalidate the local
  // admin token even if its server-side TTL hasn't expired yet.
  await clearAdminToken();

  // Retire this device's push token so a later account on this device doesn't
  // keep receiving this household's pushes (SECURITY_SWEEP #1), and blacklist
  // the refresh token server-side. Both best-effort under the captured JWT;
  // allSettled swallows rejections — logout already succeeded locally.
  void Promise.allSettled([
    deregisterDevicePush({ accessToken: access, timeoutMs: LOGOUT_NETWORK_TIMEOUT_MS }),
    refresh
      ? api.post(
          '/auth/logout/',
          { refresh },
          {
            headers: access ? { Authorization: `Bearer ${access}` } : undefined,
            timeout: LOGOUT_NETWORK_TIMEOUT_MS,
          }
        )
      : Promise.resolve(),
  ]);
}

// Session hydration is on the cold-start critical path: `/` shows a loading
// screen for exactly as long as this call takes. The api default (60s, sized
// for slow photo uploads) let a weak connection park a launching user on the
// logo screen for a full minute; 15s is well past the p99 for a JSON GET
// against a non-sleeping dyno, and failing sooner surfaces a real error
// instead of an endless spinner. Deliberately NOT a global change — uploads
// still need the long leash.
const AUTH_ME_TIMEOUT_MS = 15_000;

export async function me(): Promise<ApiUser> {
  const resp = await api.get<ApiUser>('/auth/me/', { timeout: AUTH_ME_TIMEOUT_MS });
  return resp.data;
}

/**
 * Best-effort: stamp the household's IANA timezone from this device so the
 * backend's time-based notifications (Daily Check-In / Overdue / Reward Due)
 * fire in local time rather than UTC. Household-level, last-write-wins.
 *
 * JS-only — no native dependency. Our Expo SDK 54 Hermes build ships the
 * ICU/Intl variant (the app already relies on `toLocaleDateString` with named
 * months), so `Intl.DateTimeFormat().resolvedOptions().timeZone` resolves the
 * real device zone. Failures are swallowed: the backend defaults to "UTC" and
 * validates the value, so a missing/garbage tz is harmless.
 */
export async function reportTimezone(): Promise<void> {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      await api.post('/household/timezone/', { timezone: tz });
    }
  } catch {
    // Non-fatal — never block auth on tz reporting.
  }
}

export interface VerifyMasterPinResult {
  valid: boolean;
  // Present only when valid === true. Caller should pass these to
  // setAdminToken() so subsequent admin requests authenticate.
  admin_token?: string;
  admin_token_expires_at?: string;
}

export async function verifyMasterPin(masterPin: string): Promise<VerifyMasterPinResult> {
  let resp;
  try {
    resp = await api.post<VerifyMasterPinResult>('/household/verify-master-pin/', {
      master_pin: masterPin,
    });
  } catch (error) {
    // Backend failure-lockout (S1b): surface as a typed error so the PIN
    // screen shows "try again in {X}" rather than a generic failure.
    const lockout = parsePinLockout(error);
    if (lockout) throw lockout;
    throw error;
  }
  if (resp.data.valid && resp.data.admin_token && resp.data.admin_token_expires_at) {
    await setAdminToken(resp.data.admin_token, resp.data.admin_token_expires_at);
  }
  return resp.data;
}

export async function changeMasterPin(newPin: string): Promise<void> {
  // Backend returns a fresh admin token (with bumped atv) in the response
  // since the PIN change invalidates any tokens on other devices. Swap
  // the local copy so the changing session doesn't get kicked out.
  const resp = await api.patch<{
    admin_token?: string;
    admin_token_expires_at?: string;
  }>('/household/', { master_pin: newPin });
  if (resp.data.admin_token && resp.data.admin_token_expires_at) {
    await setAdminToken(resp.data.admin_token, resp.data.admin_token_expires_at);
  }
}

export async function setProfileNotificationsEnabled(
  profileId: string,
  enabled: boolean
): Promise<Profile> {
  const resp = await api.patch<ApiProfile>(`/profiles/${profileId}/`, {
    notifications_enabled: enabled,
  });
  return mapApiProfileToProfile(resp.data);
}

/**
 * Upload a locally-picked avatar to the backend, which stores it in the
 * PRIVATE Bucketeer S3 bucket under `avatars/{household_id}/…` and returns an
 * opaque KEY. Mirrors uploadRewardImage (services/rewards.ts) and
 * uploadPhoto (services/photos.ts).
 *
 * Callers persist the KEY via `patchProfile({ avatarKey })`; the backend signs
 * it on read. Sending the raw picker `file://` URI to the profile save is what
 * returned 400 "Enter a valid URL." — Profile.avatar_url was a DRF URLField.
 *
 * Resize is GUARDED via resizeForUpload: native downscale on the 1.0.5+
 * binary, original passed through on 1.0.4 (OTA-safe).
 */
export async function uploadProfileAvatar(localUri: string): Promise<string> {
  const uploadUri = await resizeForUpload(localUri);
  const form = new FormData();
  form.append('image', {
    uri: uploadUri,
    name: 'profile-avatar.jpg',
    type: 'image/jpeg',
  } as unknown as Blob);
  const resp = await api.post<{ key: string; url: string }>('/profiles/avatar-upload/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return resp.data.key;
}

export interface PatchProfilePayload {
  name?: string;
  role?: 'admin' | 'member';
  // The uploaded S3 key from uploadProfileAvatar — NOT a URL and NOT the
  // picker's local uri. Only include it when the avatar actually changed
  // ('' clears it); omitting it leaves the stored avatar untouched.
  avatarKey?: string;
  avatarColor?: string;
  dateOfBirth?: string;
  notificationsEnabled?: boolean;
  hasSeenNotificationPrompt?: boolean;
  notificationPromptCount?: number;
  notificationPromptDismissedAt?: string | null;
  pin?: string | null;
}

// Per-request behavior opts. silentOnAdminRequired opts the request out of
// the interactive admin-PIN re-prompt on 403 admin_token_required — required
// for flows running INSIDE a native modal (forced personal-PIN creation),
// where the root-mounted prompt cannot present on iOS and awaiting it hangs
// the request forever. Silent callers get a rejected promise instead.
export interface ProfileRequestOpts {
  silentOnAdminRequired?: boolean;
}

export async function patchProfile(
  profileId: string,
  updates: PatchProfilePayload,
  opts?: ProfileRequestOpts
): Promise<Profile> {
  const body: Record<string, unknown> = {};
  if (updates.name !== undefined) body.name = updates.name;
  if (updates.role !== undefined) body.role = updates.role;
  if (updates.avatarKey !== undefined) body.avatar_key = updates.avatarKey;
  if (updates.avatarColor !== undefined) body.avatar_color = updates.avatarColor;
  if (updates.dateOfBirth !== undefined) body.date_of_birth = updates.dateOfBirth || null;
  if (updates.notificationsEnabled !== undefined) {
    body.notifications_enabled = updates.notificationsEnabled;
  }
  if (updates.hasSeenNotificationPrompt !== undefined) {
    body.has_seen_notification_prompt = updates.hasSeenNotificationPrompt;
  }
  if (updates.notificationPromptCount !== undefined) {
    body.notification_prompt_count = updates.notificationPromptCount;
  }
  if (updates.notificationPromptDismissedAt !== undefined) {
    body.notification_prompt_dismissed_at = updates.notificationPromptDismissedAt;
  }
  if (updates.pin !== undefined) body.pin = updates.pin ?? '';
  const resp = await api.patch<ApiProfile>(
    `/profiles/${profileId}/`,
    body,
    opts?.silentOnAdminRequired ? { silentOnAdminRequired: true } : undefined
  );
  return mapApiProfileToProfile(resp.data);
}

// First-set exemption (FORCED_PIN_TOKEN_GAP_RECON): a pinless ADMIN
// profile's first PIN saves via the dedicated set-initial-pin action, which
// the owner's JWT alone authorizes server-side (empty→set transition only,
// pin field only). No X-Admin-Token involved — the trap was that none can
// exist at the forced-create gate (pre-#500 accounts, sign-out wipe, 24h
// expiry, new device). Overwriting an existing PIN still goes through the
// admin-gated PATCH above.
export async function setInitialProfilePin(profileId: string, pin: string): Promise<Profile> {
  const resp = await api.post<ApiProfile>(`/profiles/${profileId}/set-initial-pin/`, { pin });
  return mapApiProfileToProfile(resp.data);
}

export interface CreateProfilePayload {
  name: string;
  role: 'admin' | 'member';
  avatarColor?: string;
  dateOfBirth?: string;
  pin?: string;
}

export async function createProfile(payload: CreateProfilePayload): Promise<Profile> {
  const body: Record<string, unknown> = {
    name: payload.name,
    role: payload.role,
    avatar_color: payload.avatarColor ?? '',
  };
  if (payload.dateOfBirth) body.date_of_birth = payload.dateOfBirth;
  if (payload.pin) body.pin = payload.pin;
  const resp = await api.post<ApiProfile>('/profiles/', body);
  return mapApiProfileToProfile(resp.data);
}

export async function requestMasterPinRecovery(email: string): Promise<void> {
  await api.post('/household/recover-master-pin/', { email });
}

export async function confirmMasterPinRecovery(
  email: string,
  token: string,
  newPin: string
): Promise<void> {
  // Backend returns a fresh admin token after recovery (atv bumped to
  // invalidate any tokens an attacker may have under the OLD PIN).
  const resp = await api.post<{
    admin_token?: string;
    admin_token_expires_at?: string;
  }>('/household/confirm-master-pin-recovery/', {
    email,
    token,
    new_pin: newPin,
  });
  if (resp.data.admin_token && resp.data.admin_token_expires_at) {
    await setAdminToken(resp.data.admin_token, resp.data.admin_token_expires_at);
  }
}

export async function verifyProfilePin(profileId: string, pin: string): Promise<boolean> {
  try {
    const resp = await api.post<{
      valid: boolean;
      // Bryson #7: the backend mints an admin context token when the verified
      // PIN is a proven ADMIN credential (the profile row is admin in the
      // requester's household and the PIN actually matched — server-decided,
      // never keyed on the client's activeProfile).
      admin_token?: string;
      admin_token_expires_at?: string;
    }>(`/profiles/${profileId}/verify_pin/`, { pin });
    // Store it exactly like verifyMasterPin does, so a personal-PIN admin
    // unlock authenticates subsequent admin mutations instead of leaving
    // the UI unlocked while every admin API call 403s.
    if (resp.data.valid && resp.data.admin_token && resp.data.admin_token_expires_at) {
      await setAdminToken(resp.data.admin_token, resp.data.admin_token_expires_at);
    }
    return resp.data.valid;
  } catch (error) {
    const lockout = parsePinLockout(error);
    if (lockout) throw lockout;
    throw error;
  }
}
