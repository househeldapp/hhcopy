import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing } from '../../src/constants';
import { Button, TextInput, PinInput } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';

export default function SetupHousehold() {
  const router = useRouter();
  const setHousehold = useProfileStore(s => s.setHousehold);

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
      setHousehold({
        id: 'hh-new',
        name: householdName.trim(),
        masterPin: pin,
        createdAt: new Date().toISOString(),
      });
      router.push('/(auth)/create-profile' as Href);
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
            <Text style={styles.stepText}>Step 1 of 2</Text>
            <View style={styles.progressBar}>
              <View style={styles.progressFill} />
            </View>
          </View>

          {/* Heading */}
          <Text style={styles.heading}>Name Your Household</Text>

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
            <Text style={styles.subheading}>Set Master PIN</Text>
            <Text style={styles.explanation}>This PIN protects parent-only settings</Text>
            <View style={styles.pinWrapper}>
              <PinInput onComplete={value => setPin(value)} error={pinError} />
            </View>
            <Text style={styles.pinHint}>PIN must be 4 digits</Text>
          </View>

          {/* Confirm PIN section */}
          <View style={styles.confirmSection}>
            <Text style={styles.subheading}>Confirm Master PIN</Text>
            <View style={styles.pinWrapper}>
              <PinInput onComplete={value => setConfirmPin(value)} />
            </View>
            {pinMismatch ? <Text style={styles.mismatchError}>PINs do not match</Text> : null}
          </View>

          {/* Master PIN explanation */}
          <Text style={styles.masterPinExplanation}>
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
  stepText: {
    ...Typography.caption,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  progressBar: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },
  progressFill: {
    width: '50%',
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.primary,
  },
  heading: {
    ...Typography.h2,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  sectionGap: {
    marginTop: Spacing.lg,
  },
  subheading: {
    ...Typography.h4,
    color: Colors.textPrimary,
  },
  explanation: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  pinWrapper: {
    marginTop: Spacing.sm,
  },
  pinHint: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
  },
  confirmSection: {
    marginTop: Spacing.md,
  },
  mismatchError: {
    ...Typography.bodySmall,
    color: Colors.error,
    textAlign: 'center',
  },
  masterPinExplanation: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  buttonWrapper: {
    marginTop: Spacing.lg,
  },
});
