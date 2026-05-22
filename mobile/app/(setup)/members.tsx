/**
 * /(setup)/members — household name + master PIN + family roster.
 *
 * Backend requires `household_name`, `master_pin`, and at least one
 * `members` entry with role=admin before signup-and-claim succeeds —
 * the Continue button enforces all three before navigating.
 *
 * The MemberPicker owns the add/edit UX; this screen just wires it to
 * setupStore and adds the household-level inputs above. State is
 * shadow-stored locally for snappy input + flushed through patch() so
 * a 1-second debounce coalesces typing into one backend PATCH.
 */

import { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Href, useRouter } from 'expo-router';

import { Colors, Spacing } from '../../src/constants';
import { Button, KeyboardDoneAccessory, Text, TextInput } from '../../src/components/ui';

const PIN_ACCESSORY_ID = 'setup-members-pin-done';
import { MemberPicker } from '../../src/components/setup/MemberPicker';
import { useSetupStore } from '../../src/stores';

export default function SetupMembers() {
  const router = useRouter();
  const householdName = useSetupStore(s => s.householdName);
  const masterPin = useSetupStore(s => s.masterPin);
  const members = useSetupStore(s => s.members);
  const patch = useSetupStore(s => s.patch);

  const hasAdmin = members.some(m => m.role === 'admin');
  const canContinue = householdName.trim().length > 0 && masterPin.length >= 4 && hasAdmin;

  const handleContinue = useCallback(() => {
    if (!canContinue) return;
    router.push('/(setup)/chores' as Href);
  }, [canContinue, router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text variant="caption" color={Colors.textSecondary}>
          Step 1 of 5
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="h2">Your household</Text>
        <Text variant="body" color={Colors.textSecondary}>
          Name your family, set the parent PIN for admin actions, and add everyone.
        </Text>

        <View style={styles.fieldGroup}>
          <Text variant="caption" color={Colors.textSecondary}>
            Household name
          </Text>
          <TextInput
            value={householdName}
            onChangeText={value => patch({ householdName: value })}
            placeholder="e.g. The Johnson Family"
            autoCapitalize="words"
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text variant="caption" color={Colors.textSecondary}>
            Master PIN (4–6 digits)
          </Text>
          <TextInput
            value={masterPin}
            onChangeText={value => patch({ masterPin: value.replace(/\D/g, '').slice(0, 6) })}
            placeholder="••••"
            keyboardType="numeric"
            secureTextEntry
            maxLength={6}
            inputAccessoryViewID={PIN_ACCESSORY_ID}
          />
          <Text variant="caption" color={Colors.textTertiary}>
            Parents enter this to approve chores, redeem rewards, and edit household settings.
          </Text>
        </View>

        <View style={styles.fieldGroup}>
          <Text variant="caption" color={Colors.textSecondary}>
            Family
          </Text>
          <MemberPicker members={members} onChange={value => patch({ members: value })} />
          {!hasAdmin ? (
            <Text variant="caption" color={Colors.error}>
              At least one parent (admin) is required.
            </Text>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.cta}>
        <Button title="Continue" fullWidth disabled={!canContinue} onPress={handleContinue} />
      </View>
      <KeyboardDoneAccessory nativeID={PIN_ACCESSORY_ID} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  header: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  fieldGroup: {
    gap: Spacing.xs,
  },
  cta: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
});
