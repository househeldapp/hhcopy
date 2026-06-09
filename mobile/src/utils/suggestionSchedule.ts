import type { MonthlyRule, RecurrencePattern, ScheduleType } from '../types';

/**
 * Schedule fields a chore preset carries into the admin Create-Chore editor.
 * A structural subset of ChoreTemplate (everything optional except the type),
 * so a full ChoreTemplate is assignable here.
 */
export interface SuggestionScheduleInput {
  defaultScheduleType?: ScheduleType;
  recurrencePattern?: RecurrencePattern;
  recurrenceDays?: number[];
  recurrenceInterval?: number;
  monthlyDays?: number[];
  monthlyRules?: MonthlyRule[];
}

export interface SuggestionScheduleDraft {
  scheduleType: ScheduleType;
  recurrencePattern: RecurrencePattern;
  recurrenceDays: number[];
  recurrenceInterval: number;
  monthlyDays: number[];
  monthlyRules: MonthlyRule[];
  neverRecur: boolean;
}

/**
 * Map a picked preset's schedule into the Create-Chore editor's state shape.
 *
 * Mirrors the setup wizard's `templateToDraft` so the admin path seeds the
 * preset's real cadence instead of falling back to the editor's WEEKLY default.
 * Seeds every field (not just on-request) so each pick is deterministic
 * regardless of a prior pick. Defaults match create.tsx's initial state
 * (`monthlyDays: [1]`, `recurrenceInterval: 1`).
 *
 * Note: `reminderInterval` is intentionally NOT handled — the admin form has no
 * per-chore reminder control (hotfix-6 Item 4; reminder cadence is a global
 * household setting). It's forwarded through SuggestionPicker for contract
 * parity only.
 */
export function suggestionScheduleDraft(input: SuggestionScheduleInput): SuggestionScheduleDraft {
  const isOnRequest = input.defaultScheduleType === 'on_request';
  return {
    scheduleType: isOnRequest ? 'on_request' : 'recurring',
    neverRecur: isOnRequest,
    recurrencePattern: input.recurrencePattern ?? 'weekly',
    recurrenceDays: input.recurrenceDays ?? [],
    recurrenceInterval: input.recurrenceInterval ?? 1,
    monthlyDays: input.monthlyDays ?? [1],
    monthlyRules: input.monthlyRules ?? [],
  };
}
