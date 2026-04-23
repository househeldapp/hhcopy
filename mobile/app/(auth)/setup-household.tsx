import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';

import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { Button, PinInput, Text, TextInput } from '../../src/components/ui';
import { pendingRegistration } from '../../src/services/pendingRegistration';

export default function SetupHousehold() {
  const router = useRouter();

  const [householdName, setHouseholdName] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [attempted, setAttempted] = useState(false);

  const nameError =
    attempted && householdName.trim().length === 0 ? 'Household name is required' : undefined;

  const pinLengthValid = pin.length === 4;
  const pinError = attempted && !pinLengthValid ? 'PIN must be 4 digits' : undefined;

  const pinMismatch = attempted && pin.length > 0 && confirmPin.length > 0 && pin !== confirmPin;

  const handleContinue = () => {
    setAttempted(true);

    const isNameValid = householdName.trim().length > 0;
    const isPinValid = pin.length === 4;
    const isPinMatch = pin === confirmPin;

    if (isNameValid && isPinValid && isPinMatch) {
      pendingRegistration.set({ householdName: householdName.trim(), masterPin: pin });
      router.push('/(auth)/you-first' as Href);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          {/* Progress indicator */}
          <View style={styles.progressSection}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.stepSpacing}>
              Step 1 of 2
            </Text>
            <View style={styles.progressBar}>
              <View style={styles.progressFill} />
            </View>
          </View>

          {/* Heading */}
          <Text variant="h2" style={styles.headingSpacing}>
            Name Your Household
          </Text>

          {/* Household name input */}
          <TextInput
            label="Household Name"
            value={householdName}
            onChangeText={setHouseholdName}
            placeholder="The Smith Family"
            error={nameError}
          />

          {/* Set Master PIN section */}
          <View style={styles.sectionGap}>
            <Text variant="h4">Set Master PIN</Text>
            <Text
              variant="bodySmall"
              color={Colors.textSecondary}
              style={styles.explanationSpacing}
            >
              This PIN protects parent-only settings
            </Text>
            <View style={styles.pinWrapper}>
              <PinInput onComplete={value => setPin(value)} error={pinError} />
            </View>
            <Text variant="caption" color={Colors.textTertiary} style={styles.centeredText}>
              PIN must be 4 digits
            </Text>
          </View>

          {/* Confirm PIN section */}
          <View style={styles.confirmSection}>
            <Text variant="h4">Confirm Master PIN</Text>
            <View style={styles.pinWrapper}>
              <PinInput onComplete={value => setConfirmPin(value)} />
            </View>
            {pinMismatch ? (
              <Text variant="bodySmall" color={Colors.error} style={styles.centeredText}>
                PINs do not match
              </Text>
            ) : null}
          </View>

          {/* Master PIN explanation */}
          <Text
            variant="bodySmall"
            color={Colors.textSecondary}
            style={styles.masterPinExplanation}
          >
            This is your household&apos;s master PIN. It protects admin settings and can unlock any
            profile. Each family member can also set their own personal PIN in their profile
            settings.
          </Text>

          {/* Continue button */}
          <View style={styles.buttonWrapper}>
            <Button title="Continue" onPress={handleContinue} variant="primary" fullWidth />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.lg,
  },
  progressSection: {
    marginBottom: Spacing.lg,
  },
  stepSpacing: {
    marginBottom: Spacing.xs,
  },
  progressBar: {
    height: 4,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.border,
  },
  progressFill: {
    width: '50%',
    height: 4,
    borderRadius: BorderRadius.sm,
    backgroundColor: Colors.primary,
  },
  headingSpacing: {
    marginBottom: Spacing.md,
  },
  sectionGap: {
    marginTop: Spacing.lg,
  },
  explanationSpacing: {
    marginTop: 4,
  },
  pinWrapper: {
    marginTop: Spacing.sm,
  },
  centeredText: {
    textAlign: 'center',
  },
  confirmSection: {
    marginTop: Spacing.md,
  },
  masterPinExplanation: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  buttonWrapper: {
    marginTop: Spacing.lg,
  },
});
