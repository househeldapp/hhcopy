// Step 3 of signup: "Who are you?"
// The parent creates their own admin profile here. Kids come after.

import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  FlatList,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { AVATAR_PALETTE } from '../../src/constants/avatarPalette';
import { Button, TextInput, PinInput, DateWheelPicker, Text } from '../../src/components/ui';
import { pendingRegistration } from '../../src/services/pendingRegistration';

const AVATAR_COLORS = AVATAR_PALETTE.slice(0, 12);

export default function YouFirst() {
  const router = useRouter();
  const [name, setName] = useState('');
  // Randomize the initial swatch so first-run admin profiles aren't all red.
  const [colorIdx, setColorIdx] = useState<number | null>(() =>
    Math.floor(Math.random() * AVATAR_COLORS.length)
  );
  const [dob, setDob] = useState<Date>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 35);
    return d;
  });
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [attempted, setAttempted] = useState(false);

  const nameError = attempted && name.trim().length === 0 ? 'Name is required' : undefined;
  const pinError =
    attempted && pin.length !== 4 ? 'Parent accounts require a 4-digit PIN' : undefined;
  const confirmError =
    attempted && pin.length === 4 && confirmPin !== pin ? 'PINs do not match' : undefined;

  const handleContinue = () => {
    setAttempted(true);
    if (name.trim().length === 0) return;
    if (pin.length !== 4 || pin !== confirmPin) return;
    pendingRegistration.set({
      admin: {
        name: name.trim(),
        avatarColor: colorIdx != null ? AVATAR_COLORS[colorIdx] : undefined,
        dateOfBirth: dob.toISOString().slice(0, 10),
        pin,
      },
    });
    router.push('/(auth)/add-members' as Href);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.progressSection}>
            <Text variant="caption" color={Colors.textSecondary} style={styles.stepSpacing}>
              Step 3 of 4
            </Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, styles.progressFill75]} />
            </View>
          </View>

          <Text variant="h2">Who are you?</Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subheadingSpacing}>
            Set up your parent profile. You&apos;ll add kids and other grown-ups next.
          </Text>

          <TextInput
            label="Your name"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Sarah"
            error={nameError}
          />

          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Pick an avatar color
            </Text>
            <FlatList
              data={AVATAR_COLORS}
              numColumns={6}
              scrollEnabled={false}
              keyExtractor={(_, i) => String(i)}
              columnWrapperStyle={styles.avatarRow}
              contentContainerStyle={styles.avatarGrid}
              renderItem={({ item, index }) => {
                const selected = index === colorIdx;
                return (
                  <Pressable
                    onPress={() => setColorIdx(index)}
                    style={[
                      styles.avatarSwatch,
                      { backgroundColor: item },
                      selected && styles.avatarSwatchSelected,
                    ]}
                    accessibilityRole="button"
                  >
                    {name.trim() ? (
                      <Text variant="h4" color={Colors.white}>
                        {name.trim().charAt(0).toUpperCase()}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>

          <View style={styles.section}>
            <DateWheelPicker label="Your date of birth" value={dob} onChange={setDob} mode="date" />
          </View>

          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Set your personal PIN
            </Text>
            <Text variant="caption" color={Colors.textTertiary}>
              Used to unlock your profile. The household master PIN also works.
            </Text>
            <PinInput onComplete={setPin} error={pinError} />
          </View>

          {pin.length === 4 ? (
            <View style={styles.section}>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                Confirm PIN
              </Text>
              <PinInput onComplete={setConfirmPin} error={confirmError} />
            </View>
          ) : null}

          <View style={styles.buttonWrap}>
            <Button title="Continue" onPress={handleContinue} variant="primary" fullWidth />
          </View>

          <Pressable
            onPress={() => router.back()}
            style={styles.backBtn}
            accessibilityRole="button"
          >
            <Ionicons name="chevron-back" size={16} color={Colors.textSecondary} />
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Back
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  flex: { flex: 1 },
  content: { padding: Spacing.md, gap: Spacing.sm },
  progressSection: { marginBottom: Spacing.md },
  stepSpacing: { marginBottom: 4 },
  progressBar: { height: 4, borderRadius: BorderRadius.sm, backgroundColor: Colors.border },
  progressFill: { height: 4, borderRadius: BorderRadius.sm, backgroundColor: Colors.primary },
  progressFill75: { width: '75%' },
  subheadingSpacing: {
    marginBottom: Spacing.md,
  },
  section: { marginTop: Spacing.md, gap: Spacing.xs },
  avatarRow: { gap: Spacing.xs },
  avatarGrid: { gap: Spacing.xs },
  avatarSwatch: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: 56,
  },
  avatarSwatchSelected: {
    borderWidth: 3,
    borderColor: Colors.primary,
  },
  buttonWrap: { marginTop: Spacing.lg },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: Spacing.md,
    gap: 4,
  },
});

// Extend pendingRegistration to hold the admin profile + member drafts.
// Note: kept as non-strict keys via `set(partial)` so we don't need to touch
// the typed getters elsewhere.
