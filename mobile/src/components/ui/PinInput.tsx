import React, { useState, useRef, useEffect, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';

const PIN_LENGTH = 4;

interface PinInputProps {
  onComplete: (pin: string) => void;
  error?: string;
  // Increments every time the parent sets an error, even when the error
  // string is identical to the previous one. The useEffect below uses this
  // as a dep so repeated wrong PINs re-trigger the shake + clear; relying
  // on `error` alone bails on value-equality and leaves dots full +
  // keypresses ignored (handleKeyPress short-circuits on pin.length === 4).
  errorNonce?: number;
}

const KEY_SIZE = 64;

export const PinInput: React.FC<PinInputProps> = ({ onComplete, error, errorNonce }) => {
  const [pin, setPin] = useState('');
  const shakeAnim = useRef(new Animated.Value(0)).current;

  // Shake animation when error changes
  useEffect(() => {
    if (error) {
      Animated.sequence([
        Animated.timing(shakeAnim, {
          toValue: 10,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: -10,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 8,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: -8,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 0,
          duration: 50,
          useNativeDriver: true,
        }),
      ]).start();
      // Reset pin on error so user can re-enter
      setPin('');
    }
  }, [error, errorNonce, shakeAnim]);

  const handleKeyPress = useCallback(
    (digit: string) => {
      if (pin.length >= PIN_LENGTH) return;
      const newPin = pin + digit;
      setPin(newPin);
      if (newPin.length === PIN_LENGTH) {
        onComplete(newPin);
        // Clearing here fires same-tick with the 4th-digit fill — user
        // never sees the dot register, the PIN looks unresponsive. The
        // errorNonce-driven effect above handles reset on wrong PIN; on
        // success the modal dismisses and pin state is unmounted anyway.
      }
    },
    [pin, onComplete]
  );

  const handleBackspace = useCallback(() => {
    setPin(prev => prev.slice(0, -1));
  }, []);

  const renderDots = () => {
    const dots = [];
    for (let i = 0; i < PIN_LENGTH; i++) {
      dots.push(
        <View
          key={i}
          style={[
            styles.dot,
            i < pin.length ? styles.dotFilled : styles.dotEmpty,
            error ? styles.dotError : null,
          ]}
        />
      );
    }
    return dots;
  };

  const renderKeypadRow = (keys: (string | 'backspace' | null)[]) => (
    <View style={styles.keypadRow}>
      {keys.map((key, index) => {
        if (key === null) {
          return <View key={`empty-${index}`} style={styles.keyPlaceholder} />;
        }
        if (key === 'backspace') {
          return (
            <Pressable
              key="backspace"
              onPress={handleBackspace}
              style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
              accessibilityLabel="Backspace"
              accessibilityRole="button"
            >
              <Ionicons name="backspace-outline" size={24} color={Colors.textPrimary} />
            </Pressable>
          );
        }
        return (
          <Pressable
            key={key}
            onPress={() => handleKeyPress(key)}
            style={({ pressed }) => [styles.key, pressed && styles.keyPressed]}
            accessibilityRole="button"
          >
            <Text style={styles.keyText}>{key}</Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Dots */}
      <Animated.View style={[styles.dotsRow, { transform: [{ translateX: shakeAnim }] }]}>
        {renderDots()}
      </Animated.View>

      {/* Error text */}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      {/* Keypad */}
      <View style={styles.keypad}>
        {renderKeypadRow(['1', '2', '3'])}
        {renderKeypadRow(['4', '5', '6'])}
        {renderKeypadRow(['7', '8', '9'])}
        {renderKeypadRow([null, '0', 'backspace'])}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
  },
  dotEmpty: {
    borderColor: Colors.border,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary,
  },
  dotError: {
    // Border-only error indicator. Earlier shipped with backgroundColor:
    // Colors.error too — that painted empty dots solid red whenever the
    // error prop was truthy, making cleared dots visually identical to
    // filled dots after a wrong-PIN attempt. State was clearing correctly
    // (useEffect fires setPin('')), but the visual masked it. Filled
    // dots still render primary-blue via dotFilled; empty dots now show
    // a transparent center with red border, distinct from both states.
    borderColor: Colors.error,
  },
  errorText: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginBottom: Spacing.xs,
  },
  keypad: {
    marginTop: Spacing.md,
    gap: Spacing.sm,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  key: {
    width: KEY_SIZE,
    height: KEY_SIZE,
    borderRadius: BorderRadius.circle,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
    minHeight: 44,
  },
  keyPressed: {
    opacity: 0.6,
    backgroundColor: Colors.border,
  },
  keyPlaceholder: {
    width: KEY_SIZE,
    height: KEY_SIZE,
  },
  keyText: {
    ...Typography.bodyLarge,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
