/**
 * QA-9 #20 — DOB display formatting "Month Day, Year · Age N".
 */
import { formatDobWithAge } from '../../src/utils/formatDob';

const now = new Date('2026-06-05T12:00:00');

describe('formatDobWithAge (QA-9 #20)', () => {
  it('formats as "Month Day, Year · Age N"', () => {
    expect(formatDobWithAge('2018-06-05', now)).toBe('June 5, 2018 · Age 8');
  });

  it('does not count an age until the birthday is reached', () => {
    // birthday is tomorrow relative to `now` → still 7
    expect(formatDobWithAge('2018-06-06', now)).toBe('June 6, 2018 · Age 7');
  });

  it('counts the year once the birthday has passed', () => {
    expect(formatDobWithAge('2018-01-10', now)).toBe('January 10, 2018 · Age 8');
  });

  it('returns the input unchanged for an invalid date', () => {
    expect(formatDobWithAge('not-a-date', now)).toBe('not-a-date');
  });
});
