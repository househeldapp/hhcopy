// Post-onboarding "Add a profile" screen. Reachable from
// profile-select's Add User card and admin Manage Profiles' Add Profile
// button. Mirrors the draft-card layout from add-members.tsx but submits
// directly to /profiles/ instead of accumulating into the registration
// pendingRegistration buffer (the household already exists by this point).

import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { AVATAR_PALETTE } from '../../src/constants/avatarPalette';
import { Button, TextInput, DateWheelPicker, PinInput, Text } from '../../src/components/ui';
import { useProfileStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { apiErrorAlert, showAlert } from '../../src/utils/apiErrorAlert';

const AVATAR_COLORS = AVATAR_PALETTE.slice(0, 12);

function pickRandomColorIdx(usedColors: ReadonlySet<string>): number {
  const available = AVATAR_COLORS.filter(c => !usedColors.has(c));
  const pool = available.length > 0 ? available : AVATAR_COLORS;
  const color = pool[Math.floor(Math.random() * pool.length)];
  return AVATAR_COLORS.indexOf(color);
}

export default function CreateProfile() {
  const router = useRouter();
  const profiles = useProfileStore(s => s.profiles);
  const addProfile = useProfileStore(s => s.addProfile);

  const [name, setName] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [colorIdx, setColorIdx] = useState<number>(() => {
    const used = new Set<string>();
    profiles.forEach(p => {
      if (p.avatarColor) used.add(p.avatarColor);
    });
    return pickRandomColorIdx(used);
  });
  const [dob, setDob] = useState<Date>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 9);
    return d;
  });
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const goBack = () => router.back();

  const submit = async () => {
    if (!name.trim()) {
      showAlert('Name required', 'Please enter a name for the new profile.');
      return;
    }
    // DOB cannot be in the future. (Past bound intentionally omitted —
    // a 99+ year old profile is silly but not a bug.)
    if (dob.getTime() > Date.now()) {
      showAlert('Invalid date of birth', 'Birthday cannot be in the future.');
      return;
    }
    if (role === 'admin' && pin.length !== 4) {
      showAlert('PIN required', 'Parent profiles need a 4-digit PIN.');
      return;
    }
    // Kid PIN is optional, but a partially-typed PIN was previously
    // silently dropped on submit (only length===4 was kept). Surface it.
    if (role === 'member' && pin.length > 0 && pin.length !== 4) {
      showAlert('PIN incomplete', 'PIN must be 4 digits, or leave it empty.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await auth.createProfile({
        name: name.trim(),
        role,
        avatarColor: AVATAR_COLORS[colorIdx],
        dateOfBirth: dob.toISOString().slice(0, 10),
        pin: pin.length === 4 ? pin : undefined,
      });
      addProfile(created);
      goBack();
    } catch (err) {
      apiErrorAlert(err, 'Could not create profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable
          onPress={goBack}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="h4" style={styles.headerTitle}>
          Add Profile
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text variant="body" color={Colors.textSecondary} style={styles.subheading}>
            Add a new family member to your household.
          </Text>

          <TextInput label="Name" value={name} onChangeText={setName} placeholder="e.g. Emma" />

          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Role
            </Text>
            <View style={styles.roleRow}>
              {(['member', 'admin'] as const).map(r => (
                <Pressable
                  key={r}
                  onPress={() => setRole(r)}
                  style={[
                    styles.roleBtn,
                    role === r ? styles.roleBtnActive : styles.roleBtnInactive,
                  ]}
                  accessibilityRole="button"
                >
                  <Text
                    variant="body"
                    weight="semiBold"
                    color={role === r ? Colors.white : Colors.textSecondary}
                  >
                    {r === 'member' ? 'Child' : 'Parent'}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              Avatar color
            </Text>
            <View style={styles.swatchRow}>
              {AVATAR_COLORS.slice(0, 8).map((c, i) => (
                <Pressable
                  key={i}
                  onPress={() => setColorIdx(i)}
                  style={[
                    styles.swatch,
                    { backgroundColor: c },
                    i === colorIdx && styles.swatchSelected,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Avatar color ${i + 1}`}
                />
              ))}
            </View>
          </View>

          <View style={styles.section}>
            <DateWheelPicker label="Date of birth" value={dob} onChange={setDob} mode="date" />
          </View>

          {role === 'admin' && (
            <View style={styles.section}>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                PIN (required for parents)
              </Text>
              <PinInput onComplete={setPin} />
            </View>
          )}

          <View style={styles.submitWrap}>
            <Button
              title={submitting ? 'Adding…' : 'Add Profile'}
              onPress={submit}
              variant="primary"
              fullWidth
              disabled={submitting || !name.trim() || (role === 'admin' && pin.length !== 4)}
            />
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
  },
  headerSpacer: {
    width: 44,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.sm,
  },
  subheading: {
    marginBottom: Spacing.xs,
  },
  section: {
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  roleRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  roleBtn: {
    flex: 1,
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  roleBtnActive: {
    backgroundColor: Colors.primary,
  },
  roleBtnInactive: {
    backgroundColor: Colors.surfaceSecondary,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.circle,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchSelected: {
    borderColor: Colors.primary,
  },
  submitWrap: {
    marginTop: Spacing.md,
  },
});
