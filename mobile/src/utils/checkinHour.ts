/**
 * 12h ↔ 24h mapping for the daily check-in hour (Bryson #5,
 * CHECKIN_HOUR_DIAL_RECON §2).
 *
 * LANDMINE: `daily_checkin_hour` is a UTC-clean wall-clock int 0-23. The
 * display mapping MUST stay pure integer arithmetic — no Date construction,
 * no getHours(), no locale/Intl formatting, no timezone anywhere. These
 * helpers replace the old hourToDate/getHours Date bridge; the round-trip
 * test pins the full 0-23 bijection.
 */

export type Meridiem = 'AM' | 'PM';

/** 24h stored hour (0-23) → 12h display parts. 0→12 AM, 12→12 PM, 23→11 PM. */
export function to12h(hour: number): { h12: number; period: Meridiem } {
  const period: Meridiem = hour < 12 ? 'AM' : 'PM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return { h12, period };
}

/** 12h display parts → 24h stored hour. 12 AM→0, 12 PM→12, 11 PM→23. */
export function from12h(h12: number, period: Meridiem): number {
  return period === 'AM' ? (h12 === 12 ? 0 : h12) : h12 === 12 ? 12 : h12 + 12;
}

/** "12 AM" … "11 PM" — the wheel entry label for a stored hour. */
export function formatHour12(hour: number): string {
  const { h12, period } = to12h(hour);
  return `${h12} ${period}`;
}

/** All 24 wheel entries in stored-hour order (index === stored hour). */
export const HOUR_LABELS: readonly string[] = Array.from({ length: 24 }, (_, h) => formatHour12(h));
