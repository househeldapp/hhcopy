// Step 3 of signup: "Who are you?"
// The parent creates their own admin profile here. Kids come after.

import React, { useState } from 'react';
import {
  View,
  Text,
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
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Button, TextInput, PinInput, DateWheelPicker } from '../../src/components/ui';
import { pendingRegistration } from '../../src/services/pendingRegistration';

const AVATAR_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#84CC16',
  '#22C55E', '#06B6D4', '#3B82F6', '#6366F1',
  '#8B5CF6', '#EC4899', '#F43F5E', '#14B8A6',
];

export default function YouFirst() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [colorIdx, setColorIdx] = useState<number | null>(0);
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
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.progressSection}>
            <Text style={styles.stepText}>Step 3 of 4</Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: '75%' }]} />
            </View>
          </View>

          <Text style={styles.heading}>Who are you?</Text>
          <Text style={styles.subheading}>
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
            <Text style={styles.label}>Pick an avatar color</Text>
            <FlatList
              data={AVATAR_COLORS}
              numColumns={6}
              scrollEnabled={false}
              keyExtractor={(_, i) => String(i)}
              columnWrapperStyle={styles.avatarRow}
              contentContainerStyle={{ gap: Spacing.xs }}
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
                  >
                    {name.trim() ? (
                      <Text style={styles.avatarInitial}>
                        {name.trim().charAt(0).toUpperCase()}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              }}
            />
          </View>

          <View style={styles.section}>
            <DateWheelPicker
              label="Your date of birth"
              value={dob}
              onChange={setDob}
              mode="date"
            />
          </View>

          <View style={styles.section}>
            <Text style={styles.label}>Set your personal PIN</Text>
            <Text style={styles.helperText}>
              Used to unlock your profile. The household master PIN also works.
            </Text>
            <PinInput onComplete={setPin} error={pinError} />
          </View>

          {pin.length === 4 ? (
            <View style={styles.section}>
              <Text style={styles.label}>Confirm PIN</Text>
              <PinInput onComplete={setConfirmPin} error={confirmError} />
            </View>
          ) : null}

          <View style={styles.buttonWrap}>
            <Button title="Continue" onPress={handleContinue} variant="primary" fullWidth />
          </View>

          <Pressable onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="chevron-back" size={16} color={Colors.textSecondary} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, gap: Spacing.sm },
  progressSection: { marginBottom: Spacing.md },
  stepText: { ...Typography.caption, color: Colors.textSecondary, marginBottom: 4 },
  progressBar: { height: 4, borderRadius: 2, backgroundColor: Colors.border },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: Colors.primary },
  heading: { ...Typography.h2, color: Colors.textPrimary },
  subheading: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
  },
  section: { marginTop: Spacing.md, gap: Spacing.xs },
  label: { ...Typography.bodySmall, color: Colors.textSecondary },
  helperText: { ...Typography.caption, color: Colors.textTertiary },
  avatarRow: { gap: Spacing.xs },
  avatarSwatch: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: 56,
  },
  avatarSwatchSelected: {
    borderWidth: 3,
    borderColor: Colors.primary,
  },
  avatarInitial: { color: '#fff', ...Typography.h4 },
  buttonWrap: { marginTop: Spacing.lg },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: Spacing.md,
    gap: 4,
  },
  backText: { ...Typography.bodySmall, color: Colors.textSecondary },
});

// Extend pendingRegistration to hold the admin profile + member drafts.
// Note: kept as non-strict keys via `set(partial)` so we don't need to touch
// the typed getters elsewhere.
