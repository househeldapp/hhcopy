/**
 * PR-FIX-1 — admin Create-Chore preset schedule seeding.
 *
 * The bug: picking a preset in the admin "Create Chore" flow showed WEEKLY
 * regardless of the preset's real cadence, because SuggestionPicker dropped the
 * schedule fields and the editor kept its useState('weekly') default. This is
 * the test that was missing — it asserts the seeding mapper carries each
 * pattern type through (the setup wizard already worked; this covers the admin
 * path). Pure mapper → no native-module/Reanimated concern.
 */
import { suggestionScheduleDraft } from '../../src/utils/suggestionSchedule';
import { choreTemplates, type ChoreTemplate } from '../../src/mocks/choreTemplates';

const allTemplates: ChoreTemplate[] = Object.values(choreTemplates).flat();
const byName = (name: string): ChoreTemplate => {
  const t = allTemplates.find(x => x.name === name);
  if (!t) throw new Error(`catalog template not found: ${name}`);
  return t;
};

describe('suggestionScheduleDraft — admin Create-Chore preset seeding', () => {
  it('seeds DAILY from a real daily catalog preset (Brush Teeth AM)', () => {
    const draft = suggestionScheduleDraft(byName('Brush Teeth (AM)'));
    expect(draft.scheduleType).toBe('recurring');
    expect(draft.recurrencePattern).toBe('daily');
    expect(draft.neverRecur).toBe(false);
  });

  it('seeds WEEKLY and preserves the day grid + interval', () => {
    const draft = suggestionScheduleDraft({
      defaultScheduleType: 'recurring',
      recurrencePattern: 'weekly',
      recurrenceDays: [1, 3, 5],
      recurrenceInterval: 2,
    });
    expect(draft.recurrencePattern).toBe('weekly');
    expect(draft.recurrenceDays).toEqual([1, 3, 5]);
    expect(draft.recurrenceInterval).toBe(2);
  });

  it('seeds MONTHLY and preserves days + interval', () => {
    const draft = suggestionScheduleDraft({
      defaultScheduleType: 'recurring',
      recurrencePattern: 'monthly',
      monthlyDays: [15],
      recurrenceInterval: 3,
    });
    expect(draft.recurrencePattern).toBe('monthly');
    expect(draft.monthlyDays).toEqual([15]);
    expect(draft.recurrenceInterval).toBe(3);
  });

  it('seeds CUSTOM and preserves the ordinal×weekday rules', () => {
    const rules = [{ ordinal: -1, dayOfWeek: 0 }]; // last Sunday
    const draft = suggestionScheduleDraft({
      defaultScheduleType: 'recurring',
      recurrencePattern: 'custom',
      monthlyRules: rules,
    });
    expect(draft.recurrencePattern).toBe('custom');
    expect(draft.monthlyRules).toEqual(rules);
  });

  it('seeds ON-REQUEST as on_request + neverRecur (no forced weekly coercion)', () => {
    const draft = suggestionScheduleDraft({ defaultScheduleType: 'on_request' });
    expect(draft.scheduleType).toBe('on_request');
    expect(draft.neverRecur).toBe(true);
  });

  it('defaults missing recurrence fields sensibly', () => {
    const draft = suggestionScheduleDraft({
      defaultScheduleType: 'recurring',
      recurrencePattern: 'daily',
    });
    expect(draft.recurrenceDays).toEqual([]);
    expect(draft.recurrenceInterval).toBe(1);
    expect(draft.monthlyDays).toEqual([1]); // matches create.tsx state default
    expect(draft.monthlyRules).toEqual([]);
  });
});
