// Step 4 of signup: add family members (kids + optional other parents).
// Submits registration, then persists each added member, then — if any are
// under-13 — runs ONE household-level COPPA consent step before routing in.

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Href } from 'expo-router';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { Button, TextInput, DateWheelPicker, PinInput } from '../../src/components/ui';
import { pendingRegistration, type PendingMember } from '../../src/services/pendingRegistration';
import { useAuthStore, useProfileStore } from '../../src/stores';
import { compliance } from '../../src/services';
import * as auth from '../../src/services/auth';
import { api } from '../../src/services/api';

const AVATAR_COLORS = [
  '#EF4444', '#F97316', '#F59E0B', '#84CC16',
  '#22C55E', '#06B6D4', '#3B82F6', '#6366F1',
  '#8B5CF6', '#EC4899', '#F43F5E', '#14B8A6',
];

function ageFrom(iso: string): number {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 99;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const mDiff = now.getMonth() - d.getMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age--;
  return age;
}

export default function AddMembers() {
  const router = useRouter();
  const [members, setMembers] = useState<PendingMember[]>([]);
  const [showDraft, setShowDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Draft for a new member
  const [name, setName] = useState('');
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [colorIdx, setColorIdx] = useState<number>(0);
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
    setColorIdx(0);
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
    const pending = pendingRegistration.get();
    if (!pending.admin || !pending.email || !pending.password || !pending.householdName || !pending.masterPin) {
      Alert.alert('Missing info', 'Please start from the beginning of signup.');
      router.replace('/(auth)/register' as Href);
      return;
    }
    setSubmitting(true);
    try {
      // 1. Create the account with the admin profile.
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

      // 2. Persist each additional member to /profiles/.
      for (const m of members) {
        await api.post('/profiles/', {
          name: m.name,
          role: m.role,
          avatar_color: m.avatarColor ?? '',
          date_of_birth: m.dateOfBirth,
          ...(m.pin ? { pin: m.pin } : {}),
        });
      }

      // 3. Refresh the profile store so it reflects everything we just saved.
      const me = await auth.me();
      useProfileStore.getState().loadFromApiUser(me);

      // 4. If any under-13 kid was added, run the household-level COPPA gate
      //    once — it authorizes all kids in the home.
      if (hasAnyUnder13) {
        // Find the first under-13 profile we just created and use it as the
        // subject for the VPC charge. The household stamp propagates.
        const under13 = useProfileStore
          .getState()
          .profiles.find(p => p.role === 'member' && ageFrom(p.dateOfBirth) < 13);
        if (under13) {
          const query = new URLSearchParams({
            profile_id: under13.id,
            name: under13.name,
            third_party: '0',
          }).toString();
          pendingRegistration.clear();
          router.replace(`/(auth)/direct-notice?${query}` as Href);
          return;
        }
      }

      pendingRegistration.clear();
      router.replace('/profile-select' as Href);
    } catch (err) {
      console.warn('signup finish failed', err);
      Alert.alert('Sign up failed', 'Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.progressSection}>
            <Text style={styles.stepText}>Step 4 of 4</Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: '100%' }]} />
            </View>
          </View>

          <Text style={styles.heading}>Add your family</Text>
          <Text style={styles.subheading}>
            Add kids and any other grown-ups. You can skip and come back to this any time.
          </Text>

          {members.length === 0 && !showDraft ? (
            <View style={styles.emptyCard}>
              <Ionicons name="people-outline" size={48} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>No family members yet</Text>
            </View>
          ) : null}

          {members.map((m, idx) => (
            <View key={idx} style={styles.memberRow}>
              <View style={[styles.avatarSmall, { backgroundColor: m.avatarColor ?? Colors.border }]}>
                <Text style={styles.avatarInitial}>{m.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.memberName}>{m.name}</Text>
                <Text style={styles.memberMeta}>
                  {m.role === 'admin' ? 'Parent' : 'Child'} · {ageFrom(m.dateOfBirth)} yrs
                  {m.role === 'member' && ageFrom(m.dateOfBirth) < 13 ? ' · needs consent' : ''}
                </Text>
              </View>
              <Pressable onPress={() => removeMember(idx)} hitSlop={8}>
                <Ionicons name="trash-outline" size={20} color={Colors.textSecondary} />
              </Pressable>
            </View>
          ))}

          {showDraft ? (
            <View style={styles.draftCard}>
              <Text style={styles.draftTitle}>New member</Text>
              <TextInput label="Name" value={name} onChangeText={setName} placeholder="e.g. Emma" />

              <View style={styles.section}>
                <Text style={styles.label}>Role</Text>
                <View style={styles.roleRow}>
                  {(['member', 'admin'] as const).map(r => (
                    <Pressable
                      key={r}
                      onPress={() => setRole(r)}
                      style={[
                        styles.roleBtn,
                        role === r ? styles.roleBtnActive : styles.roleBtnInactive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.roleText,
                          role === r ? styles.roleTextActive : styles.roleTextInactive,
                        ]}
                      >
                        {r === 'member' ? 'Child' : 'Parent'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={styles.section}>
                <Text style={styles.label}>Avatar color</Text>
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
                    />
                  ))}
                </View>
              </View>

              <View style={styles.section}>
                <DateWheelPicker
                  label="Date of birth"
                  value={dob}
                  onChange={setDob}
                  mode="date"
                />
              </View>

              {role === 'admin' ? (
                <View style={styles.section}>
                  <Text style={styles.label}>PIN (required for parents)</Text>
                  <PinInput onComplete={setPin} />
                </View>
              ) : null}

              {role === 'member' && ageFrom(dob.toISOString().slice(0, 10)) < 13 ? (
                <View style={styles.noteBox}>
                  <Ionicons name="shield-checkmark" size={16} color={Colors.primary} />
                  <Text style={styles.noteText}>
                    Under 13 — we&apos;ll ask for parental consent once after you finish signup.
                  </Text>
                </View>
              ) : null}

              <View style={styles.draftActions}>
                <Button title="Cancel" variant="secondary" onPress={resetDraft} />
                <View style={{ width: Spacing.sm }} />
                <Button
                  title="Add to family"
                  variant="primary"
                  onPress={saveDraft}
                  disabled={!name.trim() || (role === 'admin' && pin.length !== 4)}
                />
              </View>
            </View>
          ) : (
            <Pressable style={styles.addBtn} onPress={() => setShowDraft(true)}>
              <Ionicons name="add-circle" size={22} color={Colors.primary} />
              <Text style={styles.addBtnText}>Add a family member</Text>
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
              <Text style={styles.finishNote}>
                You&apos;ll be asked for parental consent next (required by COPPA).
              </Text>
            ) : null}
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
  content: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xl },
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
  emptyCard: {
    alignItems: 'center',
    padding: Spacing.lg,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: BorderRadius.md,
    gap: Spacing.xs,
  },
  emptyText: { ...Typography.body, color: Colors.textSecondary },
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
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { color: '#fff', fontSize: 18, fontWeight: '700' },
  memberName: { ...Typography.body, color: Colors.textPrimary, fontWeight: '600' },
  memberMeta: { ...Typography.caption, color: Colors.textSecondary },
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
  addBtnText: { ...Typography.body, color: Colors.primary, fontWeight: '600' },
  draftCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  draftTitle: { ...Typography.h4, color: Colors.textPrimary, marginBottom: Spacing.xs },
  section: { marginTop: Spacing.sm, gap: 6 },
  label: { ...Typography.bodySmall, color: Colors.textSecondary },
  roleRow: { flexDirection: 'row', gap: Spacing.xs },
  roleBtn: {
    flex: 1,
    paddingVertical: Spacing.xs,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
  },
  roleBtnActive: { backgroundColor: Colors.primary },
  roleBtnInactive: { backgroundColor: Colors.surfaceSecondary },
  roleText: { ...Typography.body, fontWeight: '600' },
  roleTextActive: { color: Colors.white },
  roleTextInactive: { color: Colors.textSecondary },
  swatchRow: { flexDirection: 'row', gap: Spacing.xs, flexWrap: 'wrap' },
  swatch: { width: 36, height: 36, borderRadius: 18 },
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
  noteText: { ...Typography.caption, color: Colors.textPrimary, flex: 1 },
  draftActions: {
    flexDirection: 'row',
    marginTop: Spacing.md,
    justifyContent: 'flex-end',
  },
  finishWrap: {
    marginTop: Spacing.lg,
    gap: Spacing.xs,
  },
  finishNote: {
    ...Typography.caption,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: Spacing.md,
    gap: 4,
  },
  backText: { ...Typography.bodySmall, color: Colors.textSecondary },
});

// Unused import stub — keeps the compliance module reachable elsewhere.
void compliance;
