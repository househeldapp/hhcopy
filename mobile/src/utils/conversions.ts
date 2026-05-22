/**
 * Canonical point-to-dollar conversion at the 10 pts = $1 ratio
 * (confirmed in the QA Wave 3 sprint scope).
 *
 * Returns the numeric portion as a 2-decimal string with no currency
 * symbol or wrapping parens — callers control the surrounding format
 * (e.g. `$${pointsToDollars(amt)}` or `(= $${pointsToDollars(amt)})`).
 */
export function pointsToDollars(points: number): string {
  return (points / 10).toFixed(2);
}

/**
 * Inverse of pointsToDollars — useful for "user types in dollar amount,
 * we store points internally" flows (e.g. the (setup)/allowance.tsx +
 * (admin)/allowance/settings.tsx unit toggle added in Phase 3 hotfix 7).
 * Accepts either a numeric string or a number; returns whole points
 * (rounds half-up). NaN/empty input → 0 so callers don't have to guard.
 */
export function dollarsToPoints(dollars: string | number): number {
  const n = typeof dollars === 'string' ? parseFloat(dollars) : dollars;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 10);
}
