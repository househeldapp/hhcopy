import { addDays } from 'date-fns';

/** The default due time of a parent's chore request: 5:00 PM. */
export const REQUEST_DUE_HOUR = 17;
/** Less notice than this and the default moves to tomorrow. */
export const MIN_REQUEST_NOTICE_HOURS = 1;

/**
 * Default due moment for a new chore request (sweep S-36).
 *
 * It was always "today, 5:00 PM" — so a request sent at 9:49 PM reached the
 * kid already "Overdue — complete this chore ASAP". Today at 5 PM while that
 * still leaves at least an hour; otherwise tomorrow at 5 PM. The parent can
 * still pick anything.
 */
export function defaultRequestDue(now: Date = new Date()): Date {
  const due = new Date(now);
  due.setHours(REQUEST_DUE_HOUR, 0, 0, 0);
  const noticeMs = due.getTime() - now.getTime();
  return noticeMs >= MIN_REQUEST_NOTICE_HOURS * 60 * 60 * 1000 ? due : addDays(due, 1);
}
