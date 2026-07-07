/**
 * Bryson QA2 C1 #5/#6 — shared scheduled date/time formatter.
 * Target display: "June 14, 2026 • 2:25 PM" (full month, bullet separator).
 */
import {
  formatScheduledDateTime,
  formatScheduledIso,
  formatScheduledDate,
  formatLongDateTime,
  formatLongIso,
} from '../../src/utils/formatScheduledDateTime';

describe('formatScheduledDateTime (QA2 C1 #5/#6)', () => {
  it('formats a YYYY-MM-DD date + HH:mm time into the shared format', () => {
    expect(formatScheduledDateTime('2026-06-14', '14:25')).toBe('June 14, 2026 • 2:25 PM');
  });

  it('pads the minutes and uses 12-hour AM/PM', () => {
    expect(formatScheduledDateTime('2026-01-05', '09:05')).toBe('January 5, 2026 • 9:05 AM');
    expect(formatScheduledDateTime('2026-12-31', '00:00')).toBe('December 31, 2026 • 12:00 AM');
  });

  it('falls back to end-of-day when no time is supplied', () => {
    expect(formatScheduledDateTime('2026-06-14')).toBe('June 14, 2026 • 11:59 PM');
  });

  it('returns a graceful fallback for an unparseable date', () => {
    expect(formatScheduledDateTime('not-a-date', '14:25')).toBe('not-a-date 14:25');
  });
});

describe('formatScheduledIso', () => {
  it('formats a full ISO timestamp into the shared format', () => {
    expect(formatScheduledIso('2026-06-14T14:25:00')).toBe('June 14, 2026 • 2:25 PM');
  });

  it('returns an empty string for null/undefined/empty', () => {
    expect(formatScheduledIso(null)).toBe('');
    expect(formatScheduledIso(undefined)).toBe('');
    expect(formatScheduledIso('')).toBe('');
  });
});

describe('formatLongDateTime (Bryson QA — history long dates)', () => {
  it('formats date + time with the day of week and "at" separator', () => {
    // 2026-07-04 is a Saturday — matches Bryson's example shape.
    expect(formatLongDateTime('2026-07-04', '07:00')).toBe('Sat, Jul 4, 2026 at 7:00 AM');
  });

  it('falls back to end-of-day when no time is supplied', () => {
    expect(formatLongDateTime('2026-07-04')).toBe('Sat, Jul 4, 2026 at 11:59 PM');
  });

  it('returns a graceful fallback for an unparseable date', () => {
    expect(formatLongDateTime('not-a-date', '07:00')).toBe('not-a-date 07:00');
  });
});

describe('formatLongIso', () => {
  it('formats a full ISO timestamp into the long form', () => {
    expect(formatLongIso('2026-07-04T07:00:00')).toBe('Sat, Jul 4, 2026 at 7:00 AM');
  });

  it('returns an empty string for null/undefined/empty', () => {
    expect(formatLongIso(null)).toBe('');
    expect(formatLongIso(undefined)).toBe('');
    expect(formatLongIso('')).toBe('');
  });
});

describe('formatScheduledDate', () => {
  it('formats a YYYY-MM-DD date to the long-date portion only', () => {
    expect(formatScheduledDate('2026-06-14')).toBe('June 14, 2026');
  });

  it('returns the input unchanged for an unparseable date', () => {
    expect(formatScheduledDate('nope')).toBe('nope');
  });
});
