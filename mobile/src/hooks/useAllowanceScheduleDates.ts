import { parseISO } from 'date-fns';
import { useAllowanceStore } from '../stores';

export interface AllowanceScheduleDates {
  lastPayment: Date | null;
  lastPaymentEarly: boolean;
  nextPayment: Date | null;
}

/**
 * The last and next allowance payout dates, one derivation for every screen
 * (sweep S-19: Points & Allowance said "Next: Sat, Oct 24" while Allowance
 * Settings said "Next payment: Tuesday, October 20" and "Last payment: None
 * yet" against a real Sep 15 payout).
 *
 *  - Last: the newest PAID entry in paymentHistory — refreshed locally on
 *    every pay, unlike config.lastPaymentDate, which only moves on a reload.
 *  - Next: the server's next_payment_date, computed from the real cadence
 *    (Python Mon=0 day_of_week, monthly days, custom rules, skip-next) —
 *    never a naive "last + one period".
 */
export function useAllowanceScheduleDates(): AllowanceScheduleDates {
  const paymentHistory = useAllowanceStore(s => s.paymentHistory);
  const nextPaymentDate = useAllowanceStore(s => s.config.nextPaymentDate);
  const latestPaid = paymentHistory.find(p => p.status === 'paid');
  return {
    lastPayment: latestPaid?.createdAt ? parseISO(latestPaid.createdAt) : null,
    lastPaymentEarly: latestPaid?.isEarly ?? false,
    nextPayment: nextPaymentDate ? parseISO(nextPaymentDate) : null,
  };
}
