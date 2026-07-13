import { api } from './api';

// ---------- VPC (Verifiable Parental Consent) ----------

export interface VPCInitiateResponse {
  payment_intent_id: string;
  client_secret: string;
  publishable_key: string;
  amount_cents: number;
  currency: string;
}

export async function initiateVPC(profileId: string): Promise<VPCInitiateResponse> {
  const resp = await api.post<VPCInitiateResponse>('/compliance/vpc/initiate/', {
    profile_id: profileId,
  });
  return resp.data;
}

export interface VPCCheckoutResponse {
  session_id: string;
  url: string;
  amount_cents: number;
  currency: string;
}

export async function initiateVPCCheckout(
  profileId: string,
  successUrl?: string,
  cancelUrl?: string
): Promise<VPCCheckoutResponse> {
  const resp = await api.post<VPCCheckoutResponse>('/compliance/vpc/checkout/', {
    profile_id: profileId,
    success_url: successUrl,
    cancel_url: cancelUrl,
  });
  return resp.data;
}

export interface VPCConfirmResponse {
  id: string;
  coppa_consent_given: boolean;
  coppa_consent_date: string | null;
}

export async function confirmVPC(
  profileId: string,
  paymentIntentId: string,
  consentThirdPartyDisclosure: boolean
): Promise<VPCConfirmResponse> {
  const resp = await api.post<VPCConfirmResponse>('/compliance/vpc/confirm/', {
    profile_id: profileId,
    payment_intent_id: paymentIntentId,
    consent_third_party_disclosure: consentThirdPartyDisclosure,
  });
  return resp.data;
}

// ---------- Parent data rights ----------

export interface DataExportResponse {
  id: string;
  status: string;
  payload: Record<string, unknown> | null;
  expires_at: string | null;
}

export async function exportProfileData(profileId: string): Promise<DataExportResponse> {
  const resp = await api.post<DataExportResponse>(`/compliance/profiles/${profileId}/data-export/`);
  return resp.data;
}

export interface DeletionResponse {
  id: string;
  status: string;
  subject_profile_name: string;
  deletion_log: Array<{ step: string; counts: Record<string, number> }>;
}

export async function deleteProfileData(profileId: string): Promise<DeletionResponse> {
  const resp = await api.post<DeletionResponse>(`/compliance/profiles/${profileId}/delete/`);
  return resp.data;
}

/**
 * COPPA consent withdrawal — DELETE semantics, matching the consent email
 * ("withdrawing consent removes the child's profile"). Backend writes the
 * CONSENT_WITHDRAWN audit then runs the same compliant deletion pipeline
 * as deleteProfileData (guards, S3 photo sweep, audited hard cascade).
 */
export async function withdrawConsent(profileId: string): Promise<DeletionResponse> {
  const resp = await api.post<DeletionResponse>(
    `/compliance/profiles/${profileId}/withdraw-consent/`
  );
  return resp.data;
}

/**
 * Full account/household deletion (COPPA sweep #2). Behind the master-PIN gate
 * server-side (IsAdminProfile / X-Admin-Token). Deletes the owner User and all
 * household + child data, sweeping S3 images first. After this resolves the
 * caller MUST sign out — the auth token no longer resolves to a user.
 */
export async function deleteAccount(): Promise<DeletionResponse> {
  const resp = await api.post<DeletionResponse>('/compliance/account/delete/');
  return resp.data;
}

export async function setThirdPartyDisclosureConsent(
  profileId: string,
  consent: boolean
): Promise<{ consent_third_party_disclosure: boolean }> {
  const resp = await api.post<{ consent_third_party_disclosure: boolean }>(
    `/compliance/profiles/${profileId}/third-party-disclosure/`,
    { consent }
  );
  return resp.data;
}

// ---------- Audit log ----------

export interface AuditEntry {
  id: string;
  created_at: string;
  action: string;
  subject_profile: string | null;
  subject_profile_name: string;
  actor_email: string;
  scope: Record<string, unknown>;
  privacy_policy_version: string;
}

export async function listAuditEntries(profileId?: string): Promise<AuditEntry[]> {
  const resp = await api.get<{ results: AuditEntry[] }>('/compliance/audit-log/', {
    params: profileId ? { profile: profileId } : undefined,
  });
  return resp.data.results;
}
