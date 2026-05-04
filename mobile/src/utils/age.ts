// Compute current age in whole years from an ISO-formatted date string
// (yyyy-MM-dd or full ISO datetime). Returns 99 for malformed/missing dates
// so the consuming code treats unknowns as "definitely an adult" rather
// than triggering child-specific flows by accident.
export function ageFrom(iso: string): number {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 99;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const mDiff = now.getMonth() - d.getMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age--;
  return age;
}
