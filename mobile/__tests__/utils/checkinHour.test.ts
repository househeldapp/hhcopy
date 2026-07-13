/**
 * Bryson #5 — 12h↔24h integer mapping for daily_checkin_hour.
 *
 * Replaces the old hourToDate/getHours symmetry test (the Date bridge is
 * gone). LANDMINE: the mapping must be pure integer arithmetic — this file
 * pins the full 0-23 bijection and the four corner cases that break naive
 * implementations (12 AM→0, 12 PM→12, 11 PM→23, 1 AM→1). No Date, no
 * getHours, no timezone anywhere in the mapping (criterion 3).
 */
import { to12h, from12h, formatHour12, HOUR_LABELS } from '../../src/utils/checkinHour';

describe('checkinHour — 12h↔24h integer mapping (Bryson #5)', () => {
  it('criterion 2: the four corners map exactly', () => {
    expect(formatHour12(0)).toBe('12 AM');
    expect(formatHour12(1)).toBe('1 AM');
    expect(formatHour12(12)).toBe('12 PM');
    expect(formatHour12(23)).toBe('11 PM');
    expect(from12h(12, 'AM')).toBe(0);
    expect(from12h(1, 'AM')).toBe(1);
    expect(from12h(12, 'PM')).toBe(12);
    expect(from12h(11, 'PM')).toBe(23);
  });

  it('criterion 2/3: full 0-23 round-trip is a bijection (integer-only)', () => {
    const seen = new Set<string>();
    for (let hour = 0; hour < 24; hour++) {
      const { h12, period } = to12h(hour);
      expect(h12).toBeGreaterThanOrEqual(1);
      expect(h12).toBeLessThanOrEqual(12);
      expect(from12h(h12, period)).toBe(hour); // round-trip
      seen.add(`${h12} ${period}`);
    }
    expect(seen.size).toBe(24); // 24 distinct labels — bijective
  });

  it('HOUR_LABELS is indexed by stored hour: 24 entries, "12 AM" … "11 PM"', () => {
    expect(HOUR_LABELS).toHaveLength(24);
    expect(HOUR_LABELS[0]).toBe('12 AM');
    expect(HOUR_LABELS[8]).toBe('8 AM');
    expect(HOUR_LABELS[12]).toBe('12 PM');
    expect(HOUR_LABELS[15]).toBe('3 PM');
    expect(HOUR_LABELS[23]).toBe('11 PM');
    HOUR_LABELS.forEach((label, h) => expect(label).toBe(formatHour12(h)));
  });

  it('no minute concept exists in any label (criterion 1)', () => {
    for (const label of HOUR_LABELS) {
      expect(label).not.toMatch(/:/);
      expect(label).toMatch(/^([1-9]|1[0-2]) (AM|PM)$/);
    }
  });
});
