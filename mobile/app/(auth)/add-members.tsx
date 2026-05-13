// Step 4 of signup: add family members (kids + optional other parents).
// Submits registration, then persists each added member, then — if any are
// under-13 — runs ONE household-level COPPA consent step before routing in.

import React, { useMemo, useState } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import * as Sentry from '@sentry/react-native';
import { Colors, Spacing, BorderRadius } from '../../src/constants';
import { AVATAR_PALETTE } from '../../src/constants/avatarPalette';
import {
  Button,
  TextInput,
  DateWheelPicker,
  PinInput,
  SegmentedToggle,
  Text,
} from '../../src/components/ui';
import { pendingRegistration, type PendingMember } from '../../src/services/pendingRegistration';
import { useAuthStore, useProfileStore } from '../../src/stores';
import { compliance } from '../../src/services';
import * as auth from '../../src/services/auth';
import { api } from '../../src/services/api';
import { ageFrom } from '../../src/utils/age';
import { apiErrorAlert, showAlert } from '../../src/utils/apiErrorAlert';
import { nextRouteAfterAuth } from '../../src/utils/onboardingGate';

const AVATAR_COLORS = AVATAR_PALETTE.slice(0, 12);

// Pick a random swatch index, preferring colors not already taken by the admin
// profile or other already-added members. Falls back to the full palette if
// every color is in use.
function pickRandomColorIdx(usedColors: ReadonlySet<string>): number {
  const available = AVATAR_COLORS.filter(c => !usedColors.has(c));
  const pool = available.length > 0 ? available : AVATAR_COLORS;
  const color = pool[Math.floor(Math.random() * pool.length)];
  return AVATAR_COLORS.indexOf(color);
}

export default function AddMembers() {
  const router = useRouter();
  const [members, setMembers] = useState<PendingMember[]>([]);
  const [showDraft, setShowDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [colorIdx, setColorIdx] = useState<number>(() => {
    const used = new Set<string>();
    const adminColor = pendingRegistration.get().admin?.avatarColor;
    if (adminColor) used.add(adminColor);
    return pickRandomColorIdx(used);
  });
  const [dob, setDob] = useState<Date>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 9);
    return d;
  });
  const [pin, setPin] = useState('');

  const hasAnyUnder13 = useMemo(
    () => members.some(m => m.role === 'member' && ageFrom(m.dateOfBirth) < 13),
    [members]
  );

  const resetDraft = () => {
    setName('');
    setRole('member');
    const used = new Set<string>();
    const adminColor = pendingRegistration.get().admin?.avatarColor;
    if (adminColor) used.add(adminColor);
    members.forEach(m => {
      if (m.avatarColor) used.add(m.avatarColor);
    });
    setColorIdx(pickRandomColorIdx(used));
    setDob(() => {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 9);
      return d;
    });
    setPin('');
    setShowDraft(false);
  };

  const saveDraft = () => {
    if (!name.trim()) return;
    setMembers(prev => [
      ...prev,
      {
        name: name.trim(),
        role,
        avatarColor: AVATAR_COLORS[colorIdx],
        dateOfBirth: dob.toISOString().slice(0, 10),
        pin: pin.length === 4 ? pin : undefined,
      },
    ]);
    resetDraft();
  };

  const removeMember = (idx: number) => {
    setMembers(prev => prev.filter((_, i) => i !== idx));
  };

  const finish = async () => {
    // If the draft form is open and partially filled, the user almost
    // certainly meant to add this member but forgot to tap "Add to family".
    // Refuse to continue rather than silently dropping their input — the
    // adult-only navigation path otherwise leaves the user wondering where
    // their kid went.
    if (showDraft && (name.trim() || pin)) {
      showAlert(
        'Unsaved member',
        'You started adding a family member but haven\'t tapped "Add to family". Add them or clear the form before continuing.'
      );
      return;
    }
    const pending = pendingRegistration.get();
    if (
      !pending.admin ||
      !pending.email ||
      !pending.password ||
      !pending.householdName ||
      !pending.masterPin
    ) {
      showAlert('Missing info', 'Please start from the beginning of signup.');
      router.replace('/(auth)/register' as Href);
      return;
    }
    setSubmitting(true);
    try {
      await useAuthStore.getState().register({
        email: pending.email,
        password: pending.password,
        householdName: pending.householdName,
        masterPin: pending.masterPin,
        adminProfileName: pending.admin.name,
        adminDateOfBirth: pending.admin.dateOfBirth,
        adminAvatarColor: pending.admin.avatarColor,
        adminPin: pending.admin.pin,
      });

      for (const m of members) {
        await api.post('/profiles/', {
          name: m.name,
          role: m.role,
          avatar_color: m.avatarColor ?? '',
          date_of_birth: m.dateOfBirth,
          ...(m.pin ? { pin: m.pin } : {}),
        });
      }

      const me = await auth.me();
      useProfileStore.getState().loadFromApiUser(me);

      if (hasAnyUnder13) {
        const under13 = useProfileStore
          .getState()
          .profiles.filter(p => p.role === 'member' && ageFrom(p.dateOfBirth) < 13);
        if (under13.length > 0) {
          const query = new URLSearchParams({
            child_ids: under13.map(p => p.id).join(','),
            child_names: under13.map(p => p.name).join(','),
          }).toString();
          pendingRegistration.clear();
          router.replace(`/(auth)/direct-notice?${query}` as Href);
          return;
        }
      }

      pendingRegistration.clear();
      // Onboarding gate. For households with no under-13 kids we may still
      // have kids 13–17 who need the onboarding setup flow; the gate decides.
      // Adult-only households get silently stamped as completed so we don't
      // re-prompt them on every login.
      const { household, profiles } = useProfileStore.getState();
      const gate = nextRouteAfterAuth(household, profiles);
      if (gate.shouldStampCompletion) {
        try {
          await auth.completeOnboarding();
        } catch (err) {
          // Stamp failure shouldn't block — adult-only users will just be
          // re-routed correctly anyway because the gate would still send
          // them to /profile-select on next login. Capture as warning so
          // we still see the failure rate without surfacing to the user.
          Sentry.captureException(err, {
            level: 'warning',
            tags: { area: 'background-sync', surface: 'completeOnboarding' },
          });
        }
      }
      router.replace(gate.href);
    } catch (err) {
      console.warn('signup finish failed', err);
      apiErrorAlert(err, 'Sign up failed');
    } finally {
      setSubmitting(false);
    }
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
              Step 4 of 4
            </Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, styles.progressFill100]} />
            </View>
          </View>

          <Text variant="h2">Add your family</Text>
          <Text variant="body" color={Colors.textSecondary} style={styles.subheadingSpacing}>
            Add kids and any other grown-ups. You can skip and come back to this any time.
          </Text>

          {members.length === 0 && !showDraft ? (
            <View style={styles.emptyCard}>
              <Ionicons name="people-outline" size={48} color={Colors.textTertiary} />
              <Text variant="body" color={Colors.textSecondary}>
                No family members yet
              </Text>
            </View>
          ) : null}

          {members.map((m, idx) => (
            <View key={idx} style={styles.memberRow}>
              <View
                style={[styles.avatarSmall, { backgroundColor: m.avatarColor ?? Colors.border }]}
              >
                <Text
                  variant="body"
                  weight="bold"
                  color={Colors.white}
                  style={styles.avatarInitial}
                >
                  {m.name.charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={styles.memberText}>
                <Text variant="body" weight="semiBold">
                  {m.name}
                </Text>
                <Text variant="caption" color={Colors.textSecondary}>
                  {m.role === 'admin' ? 'Parent' : 'Child'} · {ageFrom(m.dateOfBirth)} yrs
                  {m.role === 'member' && ageFrom(m.dateOfBirth) < 13 ? ' · needs consent' : ''}
                </Text>
              </View>
              <Pressable
                onPress={() => removeMember(idx)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Remove member"
              >
                <Ionicons name="trash-outline" size={20} color={Colors.textSecondary} />
              </Pressable>
            </View>
          ))}

          {showDraft ? (
            <View style={styles.draftCard}>
              <Text variant="h4" style={styles.draftTitleSpacing}>
                New member
              </Text>
              <TextInput label="Name" value={name} onChangeText={setName} placeholder="e.g. Emma" />

              <View style={styles.section}>
                <Text variant="bodySmall" color={Colors.textSecondary}>
                  Role
                </Text>
                <SegmentedToggle
                  options={[
                    { value: 'member', label: 'Child' },
                    { value: 'admin', label: 'Parent' },
                  ]}
                  value={role}
                  onChange={setRole}
                />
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
                    />
                  ))}
                </View>
              </View>

              <View style={styles.section}>
                <DateWheelPicker label="Date of birth" value={dob} onChange={setDob} mode="date" />
              </View>

              {role === 'admin' ? (
                <View style={styles.section}>
                  <Text variant="bodySmall" color={Colors.textSecondary}>
                    PIN (required for parents)
                  </Text>
                  <PinInput onComplete={setPin} />
                </View>
              ) : null}

              {role === 'member' && ageFrom(dob.toISOString().slice(0, 10)) < 13 ? (
                <View style={styles.noteBox}>
                  <Ionicons name="shield-checkmark" size={16} color={Colors.primary} />
                  <Text variant="caption" style={styles.noteText}>
                    Under 13 — we&apos;ll ask for parental consent once after you finish signup.
                  </Text>
                </View>
              ) : null}

              <View style={styles.draftActions}>
                <View style={styles.draftActionButton}>
                  <Button title="Cancel" variant="secondary" fullWidth onPress={resetDraft} />
                </View>
                <View style={styles.draftActionButton}>
                  <Button
                    title="Add to family"
                    variant="primary"
                    fullWidth
                    onPress={saveDraft}
                    disabled={!name.trim() || (role === 'admin' && pin.length !== 4)}
                  />
                </View>
              </View>
            </View>
          ) : (
            <Pressable
              style={styles.addBtn}
              onPress={() => setShowDraft(true)}
              accessibilityRole="button"
            >
              <Ionicons name="add-circle" size={22} color={Colors.primary} />
              <Text variant="body" weight="semiBold" color={Colors.primary}>
                Add a family member
              </Text>
            </Pressable>
          )}

          <View style={styles.finishWrap}>
            <Button
              title={submitting ? 'Setting up…' : 'Finish setup'}
              onPress={finish}
              variant="primary"
              fullWidth
              disabled={submitting}
            />
            {hasAnyUnder13 ? (
              <Text variant="caption" color={Colors.textSecondary} style={styles.finishNote}>
                You&apos;ll be asked for parental consent next (required by COPPA).
              </Text>
            ) : null}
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
  content: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xl },
  progressSection: { marginBottom: Spacing.md },
  stepSpacing: { marginBottom: 4 },
  progressBar: { height: 4, borderRadius: BorderRadius.sm, backgroundColor: Colors.border },
  progressFill: { height: 4, borderRadius: BorderRadius.sm, backgroundColor: Colors.primary },
  progressFill100: { width: '100%' },
  subheadingSpacing: {
    marginBottom: Spacing.md,
  },
  emptyCard: {
    alignItems: 'center',
    padding: Spacing.lg,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    gap: Spacing.xs,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
  },
  avatarSmall: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.circle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 18,
  },
  memberText: { flex: 1 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    marginTop: Spacing.sm,
  },
  draftCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  draftTitleSpacing: {
    marginBottom: Spacing.xs,
  },
  section: { marginTop: Spacing.sm, gap: 6 },
  swatchRow: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap' },
  swatch: { width: 36, height: 36, borderRadius: BorderRadius.circle },
  swatchSelected: { borderWidth: 3, borderColor: Colors.primary },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    backgroundColor: `${Colors.primary}10`,
    borderRadius: BorderRadius.sm,
    padding: Spacing.sm,
    marginTop: Spacing.sm,
  },
  noteText: { flex: 1 },
  draftActions: {
    flexDirection: 'row',
    marginTop: Spacing.md,
    gap: Spacing.sm,
  },
  draftActionButton: {
    flex: 1,
  },
  finishWrap: {
    marginTop: Spacing.lg,
    gap: Spacing.xs,
  },
  finishNote: {
    textAlign: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: Spacing.md,
    gap: 4,
  },
});

// Unused import stub — keeps the compliance module reachable elsewhere.
void compliance;
