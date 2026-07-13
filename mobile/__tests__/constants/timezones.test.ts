/**
 * Bryson batch-2 #6 — UTC leads the curated timezone list, relabeled
 * "UTC (Auto-Detect)". The list stays the Hermes-safe curated set (UR #3);
 * device/household zone injection happens in notification-settings and
 * unshifts ABOVE this list, so UTC-first must not break it.
 */
import { TIMEZONE_OPTIONS, timezoneLabel } from '../../src/constants/timezones';

describe('TIMEZONE_OPTIONS (Bryson batch-2 #6)', () => {
  it('criterion 3: UTC is the FIRST entry, labeled "UTC (Auto-Detect)"', () => {
    expect(TIMEZONE_OPTIONS[0]).toEqual({ label: 'UTC (Auto-Detect)', value: 'UTC' });
  });

  it('UTC appears exactly once (moved, not duplicated)', () => {
    expect(TIMEZONE_OPTIONS.filter(o => o.value === 'UTC')).toHaveLength(1);
  });

  it('the curated zones are otherwise intact (spot-check US + intl)', () => {
    const values = TIMEZONE_OPTIONS.map(o => o.value);
    for (const tz of [
      'America/New_York',
      'America/Chicago',
      'America/Los_Angeles',
      'Europe/London',
      'Asia/Tokyo',
      'Australia/Sydney',
    ]) {
      expect(values).toContain(tz);
    }
  });

  it('timezoneLabel resolves the new UTC label and still falls back to raw zones', () => {
    expect(timezoneLabel('UTC')).toBe('UTC (Auto-Detect)');
    expect(timezoneLabel('America/New_York')).toBe('Eastern (US)');
    expect(timezoneLabel('Antarctica/Troll')).toBe('Antarctica/Troll');
  });
});
