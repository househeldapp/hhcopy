/**
 * Bryson QA2 C1 #5/#6 — one shared formatter for scheduled date/time
 * displays so rewards, chores, and any other scheduled surface read the
 * same: "June 14, 2026 • 2:25 PM" (full month, bullet separator).
 *
 * Three entry points cover the shapes scheduled data arrives in:
 *   - separate YYYY-MM-DD date + HH:mm time  → formatScheduledDateTime
 *   - a full ISO timestamp                    → formatScheduledIso
 *   - a YYYY-MM-DD date only                  → formatScheduledDate
 *
 * date-fns is already a dependency (used across approvals/calendar). Each
 * helper degrades gracefully to the raw input on a parse failure rather
 * than throwing into render.
 */
import { format, parseISO } from 'date-fns';

const DATE_TIME = 'MMMM d, yyyy • h:mm a';
const DATE_ONLY = 'MMMM d, yyyy';

/**
 * Format a separate `YYYY-MM-DD` date and `HH:mm` 24-hour time into the
 * shared display string. Missing time falls back to end-of-day (23:59),
 * matching the prior approvals behaviour.
 */
export function formatScheduledDateTime(dateStr: string, timeStr?: string): string {
  try {
    return format(parseISO(`${dateStr}T${timeStr || '23:59'}:00`), DATE_TIME);
  } catch {
    return `${dateStr}${timeStr ? ` ${timeStr}` : ''}`.trim();
  }
}

/** Format a full ISO timestamp (e.g. `createdAt`) into the shared string. */
export function formatScheduledIso(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    return format(parseISO(iso), DATE_TIME);
  } catch {
    return '';
  }
}

/**
 * Format a `YYYY-MM-DD` date with no time component into the long-date
 * portion of the shared format ("June 14, 2026"). Used where the time is
 * already a presentation string the caller appends itself.
 */
export function formatScheduledDate(dateStr: string): string {
  try {
    return format(parseISO(`${dateStr}T00:00:00`), DATE_ONLY);
  } catch {
    return dateStr;
  }
}
