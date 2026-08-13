import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing } from '../../constants';
import { Button } from './Button';
import { Modal } from './Modal';
import { NumericTextInput } from './NumericTextInput';
import { Text } from './Text';

/**
 * BirthYearGate — the designated parental gate (Apple Guideline 1.3, Kids
 * Category). Replaces `ParentalGateChallenge` at every call site.
 *
 * ★ `ParentalGateChallenge` (the two-operand math challenge) is RETAINED and
 * still exported, unused, as the revert path. It shipped in the 1.0.8 binary
 * currently under review, so if App Review objects to a birth-year gate the
 * revert is a one-line swap back at the call site. Do not delete it as dead
 * code — that turns a one-line revert into a rewrite.
 *
 * ★ KNOWN WEAKNESS, recorded deliberately. This gate is easier for a child to
 * defeat than the math challenge it replaces: a child who knows a parent's
 * birth year passes, and so does anyone who types any year more than 18 back.
 * A multiplication challenge has no such shortcut. Birth-year entry is the
 * long-standing Apple-recognisable pattern and the mechanism was chosen
 * deliberately, but nothing here should be described as brute-force resistant,
 * and it must never be promoted into an authorization check.
 *
 * ★ Deliberately does NOT mint a `parentalGate` session proof — same posture
 * as the math challenge, and for a stronger reason. That proof means "a master
 * PIN was verified"; minting it from a birth-year entry would weaken the guard
 * to the weakest gate in the app.
 *
 * ★ The entered year is NEVER persisted, transmitted, or logged. It lives in
 * component state for the lifetime of the modal and dies with it. The helper
 * copy makes that promise to the user, so it is a structural requirement, not
 * a nicety: no store write, no SecureStore/AsyncStorage, no analytics, no
 * Sentry breadcrumb. `BirthYearGateMechanism.test.tsx` pins it.
 *
 * Pure JS — no native module, so it ships in the bundle and can OTA.
 */

/** Minimum age this gate treats as an adult. */
const MIN_ADULT_AGE = 18;
/** Upper bound on plausible human age — rejects typos like 1080. */
const MAX_PLAUSIBLE_AGE = 120;

const BIRTH_YEAR_DIGITS = 4;

/**
 * ★ FOUR APPROVED UI STRINGS, tracked as a set so they are reviewed together
 * rather than discovered one at a time in the diff. `title` and the
 * per-call-site `description` are EXISTING approved copy and are not part of
 * this set.
 *
 * The set is four, not three, because the error was deliberately SPLIT (see
 * `BirthYearVerdict` below). Growing this array is a copy review, not a
 * refactor.
 */
export const BIRTH_YEAR_GATE_PROMPT = 'Enter the year you were born.';
export const BIRTH_YEAR_GATE_HELPER = "We don't save your answer.";

/** Input that cannot be a birth year at all — a future year, or >120 years back. */
export const BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE = 'That doesn’t look right — try again.';

/**
 * ★ Input that parses fine and indicates someone under 18.
 *
 * MUST NOT hint at the threshold. No "enter an older year", no number, no
 * mention of a year at all — it states WHO may proceed and stops. The previous
 * single message failed exactly here: "that doesn't look right" reads as
 * malformed input, which invites a child to retry with a different number until
 * one lands. This one gives a child nothing to iterate against.
 *
 * If you are editing this string, that constraint is the whole point of it.
 */
export const BIRTH_YEAR_GATE_ERROR_UNDER_AGE = 'Only a parent or guardian can continue.';

/** Exported so a test can assert the set is reviewed as a set. */
export const BIRTH_YEAR_GATE_NEW_STRINGS = [
  BIRTH_YEAR_GATE_PROMPT,
  BIRTH_YEAR_GATE_HELPER,
  BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE,
  BIRTH_YEAR_GATE_ERROR_UNDER_AGE,
] as const;

/**
 * ★ Three outcomes, not two, and the distinction is the point rather than an
 * implementation detail: an under-18 answer and an unparseable one must not
 * produce the same feedback. Collapsing these back into a boolean is what would
 * silently re-merge the two messages.
 */
export type BirthYearVerdict = 'adult' | 'under-age' | 'implausible';

export function classifyBirthYear(value: string, now: Date = new Date()): BirthYearVerdict {
  const trimmed = value.trim();
  if (!/^\d{4}$/.test(trimmed)) return 'implausible';

  const age = now.getFullYear() - Number(trimmed);
  // A future year is not a young person — it is a typo, and telling someone
  // "only a parent can continue" for `2099` would be nonsense.
  if (age < 0 || age > MAX_PLAUSIBLE_AGE) return 'implausible';
  if (age < MIN_ADULT_AGE) return 'under-age';
  return 'adult';
}

export function isAdultBirthYear(value: string, now: Date = new Date()): boolean {
  return classifyBirthYear(value, now) === 'adult';
}

interface BirthYearGateProps {
  visible: boolean;
  onSuccess: () => void;
  onCancel: () => void;
  title?: string;
  description?: string;
}

export const BirthYearGate: React.FC<BirthYearGateProps> = ({
  visible,
  onSuccess,
  onCancel,
  title = 'Parents only',
  description,
}) => {
  const [year, setYear] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);

  // Every presentation starts clean — a year left in the field from a previous
  // open would let the next tap through without any entry at all.
  useEffect(() => {
    if (visible) {
      setYear('');
      setError(undefined);
    }
  }, [visible]);

  const handleSubmit = useCallback(() => {
    const verdict = classifyBirthYear(year);
    if (verdict === 'adult') {
      setError(undefined);
      // Cleared BEFORE handing off: the value must not still be in state
      // behind whatever the success handler presents.
      setYear('');
      onSuccess();
      return;
    }
    // Cleared on both failure paths, so a rejected year cannot be re-submitted
    // by hammering Continue.
    setYear('');
    setError(
      verdict === 'under-age' ? BIRTH_YEAR_GATE_ERROR_UNDER_AGE : BIRTH_YEAR_GATE_ERROR_IMPLAUSIBLE
    );
  }, [year, onSuccess]);

  return (
    <Modal
      visible={visible}
      onClose={onCancel}
      title={title}
      // Cancel outside the scrolling body — this modal raises the numeric
      // keypad, and the person who cannot satisfy the gate is exactly the
      // person who needs the way out to be visible.
      footer={<Button title="Cancel" variant="ghost" fullWidth onPress={onCancel} />}
    >
      <View style={styles.content}>
        {description ? (
          <Text variant="bodySmall" color={Colors.textSecondary} style={styles.centered}>
            {description}
          </Text>
        ) : null}
        <Text variant="h2" style={styles.centered}>
          {BIRTH_YEAR_GATE_PROMPT}
        </Text>
        <NumericTextInput
          value={year}
          onChangeText={setYear}
          placeholder="YYYY"
          maxLength={BIRTH_YEAR_DIGITS}
          error={error}
        />
        <Text variant="caption" color={Colors.textSecondary} style={styles.centered}>
          {BIRTH_YEAR_GATE_HELPER}
        </Text>
        <Button
          title="Continue"
          fullWidth
          onPress={handleSubmit}
          disabled={year.trim().length !== BIRTH_YEAR_DIGITS}
        />
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  content: {
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  centered: {
    textAlign: 'center',
  },
});
