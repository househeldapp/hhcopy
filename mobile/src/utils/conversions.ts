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
