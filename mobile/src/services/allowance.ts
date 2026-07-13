import { api } from './api';
import type { MonthlyRule } from '../types';

interface ApiConfig {
  id: string;
  household: string;
  period: 'disabled' | 'daily' | 'weekly' | 'monthly' | 'custom';
  day_of_week: number;
  day_of_month: number;
  monthly_days: number[];
  custom_rules: MonthlyRule[];
  auto_payout: boolean;
  per_user_amounts: Record<string, number>;
  last_payment_date: string | null;
  next_payment_date: string | null;
}

interface ApiPayment {
  id: string;
  profile: string;
  profile_name: string;
  amount: number;
  status: 'pending' | 'paid' | 'declined';
  period_label: string;
  processed_by: string | null;
  created_at: string;
  processed_at: string | null;
  is_early: boolean;
}

interface ApiAdjustment {
  id: string;
  profile: string;
  profile_name: string;
  amount: number;
  reason: string;
  created_by: string | null;
  created_at: string;
}

interface ApiTransaction {
  id: string;
  profile: string;
  type:
    | 'allowance_paid'
    | 'allowance_declined'
    | 'reward_redeemed'
    | 'reward_refunded'
    | 'manual_adjustment'
    | 'chore_reward';
  description: string;
  amount: number;
  reference_id: string | null;
  created_at: string;
}

export interface AllowanceConfig {
  period: ApiConfig['period'];
  dayOfWeek: number;
  dayOfMonth: number;
  monthlyDays: number[];
  customRules: MonthlyRule[];
  autoPayout: boolean;
  perUserAmounts: Record<string, number>;
  lastPaymentDate: string | null;
  // Computed server-side from the cadence (read-only; never sent on writes).
  nextPaymentDate?: string | null;
}

export interface AllowancePayment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number;
  status: ApiPayment['status'];
  periodLabel: string;
  createdAt: string;
  processedAt: string | null;
  isEarly: boolean;
}

export interface PointAdjustment {
  id: string;
  profileId: string;
  profileName: string;
  amount: number;
  reason: string;
  createdAt: string;
}

export interface PointTransaction {
  id: string;
  profileId: string;
  type: ApiTransaction['type'];
  description: string;
  amount: number;
  createdAt: string;
}

interface Paginated<T> {
  results: T[];
}

async function getAll<T>(path: string, params?: Record<string, string>): Promise<T[]> {
  const resp = await api.get<Paginated<T>>(path, { params });
  return resp.data.results;
}

function mapApiConfig(c: ApiConfig): AllowanceConfig {
  return {
    period: c.period,
    dayOfWeek: c.day_of_week,
    dayOfMonth: c.day_of_month,
    monthlyDays: c.monthly_days ?? [],
    customRules: c.custom_rules ?? [],
    autoPayout: c.auto_payout,
    perUserAmounts: c.per_user_amounts,
    lastPaymentDate: c.last_payment_date,
    nextPaymentDate: c.next_payment_date ?? null,
  };
}

function mapApiPayment(p: ApiPayment): AllowancePayment {
  return {
    id: p.id,
    profileId: p.profile,
    profileName: p.profile_name,
    amount: p.amount,
    status: p.status,
    periodLabel: p.period_label,
    createdAt: p.created_at,
    processedAt: p.processed_at,
    isEarly: p.is_early ?? false,
  };
}

export async function getConfig(): Promise<AllowanceConfig> {
  const resp = await api.get<ApiConfig>('/allowance/config/');
  return mapApiConfig(resp.data);
}

export async function updateConfig(config: Partial<AllowanceConfig>): Promise<AllowanceConfig> {
  const payload = {
    period: config.period,
    day_of_week: config.dayOfWeek,
    day_of_month: config.dayOfMonth,
    monthly_days: config.monthlyDays,
    custom_rules: config.customRules,
    auto_payout: config.autoPayout,
    per_user_amounts: config.perUserAmounts,
  };
  const resp = await api.patch<ApiConfig>('/allowance/config/', payload);
  return mapApiConfig(resp.data);
}

export async function listPayments(
  status?: 'pending' | 'paid' | 'declined'
): Promise<AllowancePayment[]> {
  const data = await getAll<ApiPayment>('/allowance/payments/', status ? { status } : undefined);
  return data.map(mapApiPayment);
}

export async function payPayment(
  id: string,
  processorProfileId?: string,
  idempotencyKey?: string
): Promise<AllowancePayment> {
  const resp = await api.post<ApiPayment>(`/allowance/payments/${id}/pay/`, {
    processor_profile_id: processorProfileId,
    idempotency_key: idempotencyKey,
  });
  return mapApiPayment(resp.data);
}

export async function declinePayment(id: string): Promise<AllowancePayment> {
  const resp = await api.post<ApiPayment>(`/allowance/payments/${id}/decline/`);
  return mapApiPayment(resp.data);
}

/**
 * Ad-hoc early payout to several members at once (Bryson #3). `batchId` is one
 * id per submission — the backend derives a per-user idempotency key from it, so
 * a double-tap of the same submission credits once; a fresh submission (new
 * batchId) is a new payout.
 *
 * Bryson #7: `skipNext` = pay-early-AND-skip — the server also skips the
 * upcoming scheduled payment (advances next_payment_date past the current
 * period) so the early amounts don't double up. Rejected server-side for
 * CUSTOM periods; the screen hides the option there.
 */
export async function payNow(
  batchId: string,
  payments: { profileId: string; amount: number }[],
  processorProfileId?: string,
  skipNext?: boolean
): Promise<AllowancePayment[]> {
  const resp = await api.post<ApiPayment[]>('/allowance/payments/pay-now/', {
    batch_id: batchId,
    processor_profile_id: processorProfileId,
    payments: payments.map(p => ({ profile_id: p.profileId, amount: p.amount })),
    skip_next: skipNext ?? false,
  });
  return resp.data.map(mapApiPayment);
}

export async function listAdjustments(profileId?: string): Promise<PointAdjustment[]> {
  const data = await getAll<ApiAdjustment>(
    '/allowance/adjustments/',
    profileId ? { profile: profileId } : undefined
  );
  return data.map(a => ({
    id: a.id,
    profileId: a.profile,
    profileName: a.profile_name,
    amount: a.amount,
    reason: a.reason,
    createdAt: a.created_at,
  }));
}

export async function createAdjustment(
  profileId: string,
  amount: number,
  reason: string,
  createdByProfileId?: string,
  idempotencyKey?: string
): Promise<PointAdjustment> {
  const resp = await api.post<ApiAdjustment>('/allowance/adjustments/', {
    profile: profileId,
    amount,
    reason,
    created_by: createdByProfileId,
    idempotency_key: idempotencyKey,
  });
  return {
    id: resp.data.id,
    profileId: resp.data.profile,
    profileName: resp.data.profile_name,
    amount: resp.data.amount,
    reason: resp.data.reason,
    createdAt: resp.data.created_at,
  };
}

export async function listTransactions(profileId?: string): Promise<PointTransaction[]> {
  const data = await getAll<ApiTransaction>(
    '/allowance/transactions/',
    profileId ? { profile: profileId } : undefined
  );
  return data.map(t => ({
    id: t.id,
    profileId: t.profile,
    type: t.type,
    description: t.description,
    amount: t.amount,
    createdAt: t.created_at,
  }));
}
