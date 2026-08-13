import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing } from '../../constants';
import { Button } from './Button';
import { Modal } from './Modal';
import { NumericTextInput } from './NumericTextInput';
import { Text } from './Text';

/**
 * ParentalGateChallenge — a designated parental gate for surfaces where no
 * master PIN exists yet (Apple Guideline 1.3, Kids Category).
 *
 * `MasterPinGate` is the right gate everywhere a household already has a
 * master PIN. It is unavailable during signup: the $1 consent charge happens
 * before any PIN is set, so that purchase had no gate of any kind. This is the
 * standard Apple-recognisable substitute — a two-operand arithmetic challenge
 * an adult answers instantly and a young child cannot.
 *
 * Deliberately does NOT mint a `parentalGate` session proof. That proof gates
 * the VPC PaymentSheet and means specifically "a master PIN was verified";
 * letting a math challenge mint it would weaken that guard to the strength of
 * this one.
 *
 * Pure JS — no native module, so it ships in the bundle like the rest of this
 * batch.
 */

const MIN_OPERAND = 5;
const MAX_OPERAND = 12;

function randomOperand(): number {
  return MIN_OPERAND + Math.floor(Math.random() * (MAX_OPERAND - MIN_OPERAND + 1));
}

interface ParentalGateChallengeProps {
  visible: boolean;
  onSuccess: () => void;
  onCancel: () => void;
  title?: string;
  description?: string;
}

export const ParentalGateChallenge: React.FC<ParentalGateChallengeProps> = ({
  visible,
  onSuccess,
  onCancel,
  title = 'Parents only',
  description = 'Answer this to confirm a grown-up is here.',
}) => {
  const [left, setLeft] = useState(randomOperand);
  const [right, setRight] = useState(randomOperand);
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);

  const regenerate = useCallback(() => {
    setLeft(randomOperand());
    setRight(randomOperand());
    setAnswer('');
  }, []);

  // Every presentation gets a fresh question, so a child can't learn one
  // answer by watching a parent.
  useEffect(() => {
    if (visible) {
      regenerate();
      setError(undefined);
    }
  }, [visible, regenerate]);

  const handleSubmit = useCallback(() => {
    if (answer.trim() !== '' && Number(answer.trim()) === left * right) {
      setError(undefined);
      onSuccess();
      return;
    }
    // A wrong answer re-rolls the question. Without this, repeated guessing
    // against a single fixed product is exactly how a child brute-forces it.
    regenerate();
    setError('That’s not right — here’s a new question.');
  }, [answer, left, right, onSuccess, regenerate]);

  const question = `What is ${left} × ${right}?`;

  return (
    <Modal
      visible={visible}
      onClose={onCancel}
      title={title}
      // ★ Cancel sits in the footer, outside the scrolling body. This modal
      // raises the numeric keypad, and under KeyboardAvoidingView that shrinks
      // the card — with Cancel as the last child of the scroll body, the way
      // out was reachable only by scrolling for it while the keyboard was up.
      // On a parental gate that is backwards: the person who cannot answer the
      // challenge is exactly the person who needs Cancel to be visible.
      footer={<Button title="Cancel" variant="ghost" fullWidth onPress={onCancel} />}
    >
      <View style={styles.content}>
        <Text variant="bodySmall" color={Colors.textSecondary} style={styles.centered}>
          {description}
        </Text>
        <Text variant="h2" style={styles.centered} accessibilityLabel={question}>
          {question}
        </Text>
        <NumericTextInput
          value={answer}
          onChangeText={setAnswer}
          placeholder="Answer"
          maxLength={4}
          error={error}
        />
        <Button title="Continue" fullWidth onPress={handleSubmit} disabled={answer.trim() === ''} />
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
