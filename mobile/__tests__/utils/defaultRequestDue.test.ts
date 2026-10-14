/**
 * Sweep S-36 — a request sent at 9:49 PM defaulted to "today, 5:00 PM" and
 * reached the kid already overdue.
 */
import { defaultRequestDue } from '../../src/utils/defaultRequestDue';

const at = (h: number, m = 0) => new Date(2026, 9, 13, h, m);

it('morning: today at 5 PM', () => {
  expect(defaultRequestDue(at(9, 30))).toEqual(new Date(2026, 9, 13, 17, 0));
});

it('an hour before: still today at 5 PM', () => {
  expect(defaultRequestDue(at(16, 0))).toEqual(new Date(2026, 9, 13, 17, 0));
});

it('less than an hour before: tomorrow at 5 PM', () => {
  expect(defaultRequestDue(at(16, 30))).toEqual(new Date(2026, 9, 14, 17, 0));
});

it('evening (the sweep case, 9:49 PM): tomorrow at 5 PM, never in the past', () => {
  const due = defaultRequestDue(at(21, 49));
  expect(due).toEqual(new Date(2026, 9, 14, 17, 0));
  expect(due.getTime()).toBeGreaterThan(at(21, 49).getTime());
});
