/**
 * Chore preset catalog (Bryson overhaul) — schedule-mapping verification.
 *
 * Spot-checks ~5 chores per category that the authored schedule matches
 * Bryson's "default schedule" column, under the locked JS Sun=0 weekday
 * convention (Sun=0, Mon=1 … Sat=6). This is the per-category check flagged
 * during the audit — meaningful now that the weekday convention is fixed.
 */
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';

const ALL: ChoreTemplate[] = Object.values(choreTemplates).flat();
const byName = (name: string): ChoreTemplate => {
  const t = ALL.find(c => c.name === name);
  if (!t) throw new Error(`preset not found: ${name}`);
  return t;
};

describe('catalog shape', () => {
  it('has Bryson’s 10 categories and 91 presets', () => {
    expect(Object.keys(choreTemplates)).toHaveLength(10);
    expect(ALL).toHaveLength(91);
  });

  it('every preset carries icon, effort, points, description, schedule type', () => {
    for (const t of ALL) {
      expect(t.icon).toBeTruthy();
      expect([1, 2, 3]).toContain(t.suggestedEffort);
      expect(t.suggestedPoints).toBeGreaterThanOrEqual(0);
      expect(t.description.length).toBeGreaterThan(0);
      expect(['recurring', 'on_request']).toContain(t.defaultScheduleType);
    }
  });

  // Bryson QA-C: most chores are expected and earn nothing — points only
  // on the conservative "paid chore" set (our default; Bryson refines).
  it('only the paid-chore set carries points; everything else is 0', () => {
    const PAID: Record<string, number> = {
      'Mow the Lawn': 20,
      'Wash Car': 20,
      'Rake Leaves': 20,
      'Shovel Snow': 20,
      'Clean Windows': 20,
      'Pull Weeds': 10,
    };
    const withPoints = ALL.filter(t => t.suggestedPoints > 0);
    expect(new Set(withPoints.map(t => t.name))).toEqual(new Set(Object.keys(PAID)));
    for (const t of withPoints) expect(t.suggestedPoints).toBe(PAID[t.name]);
  });

  // Bryson UR #12: exactly his named list (am/pm variants expanded) defaults
  // the assignment mode to Rotate; every other preset stays implicit 'same'.
  it('exactly the UR #12 rotate set carries defaultAssignmentMode rotate', () => {
    const ROTATE = [
      'Garbage Day (AM)',
      'Garbage Day (PM)',
      'Replace A/C Filters',
      'Feed Pet (AM)',
      'Feed Pet (PM)',
      'Refill Pet Water (AM)',
      'Refill Pet Water (PM)',
      'Walk Dog (AM)',
      'Walk Dog (PM)',
      'Clean Pet Area',
      'Scoop Litter Box',
      'Empty Litter Box',
      'Set Table',
      'Clear Table',
      'Wipe Table',
      'Wash Dishes',
      'Load Dishwasher',
      'Unload Dishwasher',
      'Clean Counters',
      'Clean Kitchen Sink',
      'Sweep Kitchen Floor',
      'Mop Kitchen Floor',
      'Organize Pantry',
      'Clean Microwave',
      'Wipe Appliances',
      'Clean Refrigerator Shelves',
      'Check Mail',
      'Clean Toilet',
      'Wipe Counters',
      'Sweep Bathroom Floor',
      'Mop Bathroom Floor',
      'Clean Mirror',
      'Clean Bathtub',
      'Organize Toiletries',
      'Empty Bathroom Trash',
      'Restock Toilet Paper',
      'Wash Towels',
      'Vacuum Living Room',
      'Dust Surfaces',
      'Tidy Couch Cushions',
      'Organize Bookshelf',
      'Vacuum Stairs',
      'Take Out Trash',
      'Take Out Recycling',
      'Water Plants',
      'Sweep Porch',
      'Rake Leaves',
      'Pick Up Yard Debris',
      'Pull Weeds',
      'Trim Plants',
      'Mow the Lawn',
      'Wash Car',
    ];
    expect(ROTATE).toHaveLength(52);
    const flagged = ALL.filter(t => t.defaultAssignmentMode === 'rotate');
    expect(new Set(flagged.map(t => t.name))).toEqual(new Set(ROTATE));
    // Nothing outside the list carries any explicit mode.
    for (const t of ALL) {
      if (!ROTATE.includes(t.name)) expect(t.defaultAssignmentMode).toBeUndefined();
    }
  });
});

describe('schedule mapping (JS Sun=0)', () => {
  // Household Maintenance
  it('Garbage Day (AM): weekly, blank-day → Monday default [1]', () => {
    expect(byName('Garbage Day (AM)')).toMatchObject({
      defaultScheduleType: 'recurring',
      recurrencePattern: 'weekly',
      recurrenceDays: [1],
    });
  });
  it('Clean Windows: weekly Sunday, every 12 weeks', () => {
    expect(byName('Clean Windows')).toMatchObject({
      recurrencePattern: 'weekly',
      recurrenceDays: [0],
      recurrenceInterval: 12,
    });
  });
  it('Replace A/C Filters: monthly day 1, every 3 months', () => {
    expect(byName('Replace A/C Filters')).toMatchObject({
      recurrencePattern: 'monthly',
      monthlyDays: [1],
      recurrenceInterval: 3,
    });
  });
  it('Clean Door Handles: custom first Sunday', () => {
    expect(byName('Clean Door Handles').monthlyRules).toEqual([{ ordinal: 1, dayOfWeek: 0 }]);
  });

  // Personal Care
  it('Brush Teeth (AM): daily', () => {
    expect(byName('Brush Teeth (AM)')).toMatchObject({ recurrencePattern: 'daily' });
  });
  it('Do Makeup: on-request, daily reminder', () => {
    expect(byName('Do Makeup')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'daily',
    });
  });

  // Pet Care
  it('Clean Pet Area: custom first + 3rd Sunday', () => {
    expect(byName('Clean Pet Area').monthlyRules).toEqual([
      { ordinal: 1, dayOfWeek: 0 },
      { ordinal: 3, dayOfWeek: 0 },
    ]);
  });
  it('Empty Litter Box: weekly Sunday', () => {
    expect(byName('Empty Litter Box')).toMatchObject({
      recurrencePattern: 'weekly',
      recurrenceDays: [0],
    });
  });

  // School & Activities
  it('Do Homework: weekly Monday–Friday [1..5]', () => {
    expect(byName('Do Homework').recurrenceDays).toEqual([1, 2, 3, 4, 5]);
  });
  it('Pack School Bag: weekly Sunday–Thursday [0..4]', () => {
    expect(byName('Pack School Bag').recurrenceDays).toEqual([0, 1, 2, 3, 4]);
  });
  it('Clean Backpack: custom LAST Sunday (ordinal -1)', () => {
    expect(byName('Clean Backpack').monthlyRules).toEqual([{ ordinal: -1, dayOfWeek: 0 }]);
  });

  // Kitchen & Dining Room
  it('Wash Dishes: daily (per Bryson, scheduled)', () => {
    expect(byName('Wash Dishes')).toMatchObject({ recurrencePattern: 'daily' });
  });
  it('Clean Refrigerator Shelves: monthly day 1, every 1 month', () => {
    expect(byName('Clean Refrigerator Shelves')).toMatchObject({
      recurrencePattern: 'monthly',
      monthlyDays: [1],
      recurrenceInterval: 1,
    });
  });
  it('Put Away Groceries: on-request weekly reminder', () => {
    expect(byName('Put Away Groceries')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'weekly',
    });
  });

  // Bathroom
  it('Sweep Bathroom Floor: weekly Sunday, every 3 weeks', () => {
    expect(byName('Sweep Bathroom Floor')).toMatchObject({
      recurrencePattern: 'weekly',
      recurrenceDays: [0],
      recurrenceInterval: 3,
    });
  });
  it('Restock Toilet Paper: on-request, every-3-week → monthly reminder', () => {
    expect(byName('Restock Toilet Paper')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'monthly',
    });
  });

  // Bedroom & Personal Spaces
  it('Dust Bedroom Furniture: custom 3rd Sunday', () => {
    expect(byName('Dust Bedroom Furniture').monthlyRules).toEqual([{ ordinal: 3, dayOfWeek: 0 }]);
  });
  it('Tidy Up Toys: daily (per Bryson)', () => {
    expect(byName('Tidy Up Toys')).toMatchObject({ recurrencePattern: 'daily' });
  });

  // Laundry Room
  it('Fold Laundry: on-request weekly reminder', () => {
    expect(byName('Fold Laundry')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'weekly',
    });
  });
  it('Wash Towels: weekly Sunday', () => {
    expect(byName('Wash Towels')).toMatchObject({
      recurrencePattern: 'weekly',
      recurrenceDays: [0],
    });
  });

  // Living Room & Common Areas
  it('Take Out Trash: on-request daily reminder', () => {
    expect(byName('Take Out Trash')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'daily',
    });
  });
  it('Vacuum Stairs: custom first Sunday', () => {
    expect(byName('Vacuum Stairs').monthlyRules).toEqual([{ ordinal: 1, dayOfWeek: 0 }]);
  });

  // Outdoor & Yard
  it('Water Plants: weekly Monday & Thursday [1,4]', () => {
    expect(byName('Water Plants').recurrenceDays).toEqual([1, 4]);
  });
  it('Mow the Lawn: weekly Sunday, every 2 weeks', () => {
    expect(byName('Mow the Lawn')).toMatchObject({
      recurrencePattern: 'weekly',
      recurrenceDays: [0],
      recurrenceInterval: 2,
    });
  });
  it('Wash Car: on-request, every-2-week → biweekly reminder', () => {
    expect(byName('Wash Car')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'biweekly',
    });
  });
  it('Rake Leaves & Shovel Snow: plain on-request (seasonal qualifier dropped)', () => {
    expect(byName('Rake Leaves')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'weekly',
    });
    expect(byName('Shovel Snow')).toMatchObject({
      defaultScheduleType: 'on_request',
      reminderInterval: 'daily',
    });
    // No seasonal field exists on the template — nothing to carry.
    expect('season' in byName('Rake Leaves')).toBe(false);
  });
});

describe('icon reuse on overlaps with the prior catalog', () => {
  it('keeps the icons users have already seen', () => {
    expect(byName('Feed Pet (AM)').icon).toBe('🐾');
    expect(byName('Walk Dog (AM)').icon).toBe('🐕');
    expect(byName('Clean Toilet').icon).toBe('🚽');
    expect(byName('Clean Windows').icon).toBe('🪟');
    expect(byName('Mow the Lawn').icon).toBe('🌱');
    expect(byName('Wash Car').icon).toBe('🚗');
  });
});
