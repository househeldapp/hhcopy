/**
 * QA-9 #20 — format a YYYY-MM-DD date of birth as "Month Day, Year · Age N"
 * for the members display (e.g. "June 5, 2018 · Age 8").
 *
 * Parses the date string directly (no Date round-trip → no timezone shift) and
 * uses explicit month names (no ICU dependency). `now` is injectable for
 * deterministic tests; the age calc matches the COPPA gate in (auth)/login.tsx.
 */
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatDobWithAge(dob: string, now: Date = new Date()): string {
  const parts = dob.split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return dob;
  const [year, month, day] = parts;
  if (month < 1 || month > 12) return dob;

  const formatted = `${MONTHS[month - 1]} ${day}, ${year}`;

  let age = now.getFullYear() - year;
  const monthDelta = now.getMonth() + 1 - month;
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < day)) age--;

  return `${formatted} · Age ${age}`;
}
