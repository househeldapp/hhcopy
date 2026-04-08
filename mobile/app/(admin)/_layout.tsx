import { useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { useProfileStore } from '../../src/stores';
import { PinInput } from '../../src/components/ui';

export default function AdminLayout() {
  const router = useRouter();
  const { activeProfile, validateMasterPin, validateProfilePin } = useProfileStore();

  // Admin profiles skip the PIN gate entirely
  const isAdminProfile = activeProfile?.role === 'admin';
  const [isUnlocked, setIsUnlocked] = useState(isAdminProfile ?? false);
  const [error, setError] = useState<string | undefined>(undefined);
  const errorCounter = useRef(0);

  const handlePinComplete = (pin: string) => {
    // Accept master PIN
    if (validateMasterPin(pin)) {
      setError(undefined);
      setIsUnlocked(true);
      return;
    }
    // Accept active profile's personal PIN (if admin)
    if (activeProfile?.role === 'admin' && activeProfile.hasPinSet) {
      if (validateProfilePin(activeProfile.id, pin)) {
        setError(undefined);
        setIsUnlocked(true);
        return;
      }
    }
    errorCounter.current += 1;
    setError('Incorrect PIN');
  };

  if (!isUnlocked) {
    return (
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <View style={styles.centered}>
          <View style={styles.card}>
            <Ionicons name="lock-closed" size={48} color={Colors.primary} />
            <Text style={styles.heading}>Enter Master PIN</Text>
            <View style={styles.pinArea}>
              <PinInput key={errorCounter.current} onComplete={handlePinComplete} error={error} />
            </View>
            <Pressable
              onPress={() =>
                Alert.alert(
                  'Master PIN Recovery',
                  'An email with your master PIN will be sent to the account email. This feature will be available once connected to the server.',
                  [{ text: 'OK' }]
                )
              }
            >
              <Text style={styles.forgotText}>Forgot Master PIN?</Text>
            </Pressable>
            <Pressable onPress={() => router.back()}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="placeholder" />
      <Stack.Screen name="chores/index" />
      <Stack.Screen name="chores/create" />
      <Stack.Screen name="chores/edit/[id]" />
      <Stack.Screen name="chores/assign" />
      <Stack.Screen name="chores/detail/[id]" />
      <Stack.Screen name="profiles/index" />
      <Stack.Screen name="profiles/edit" />
      <Stack.Screen name="approvals/index" />
      <Stack.Screen name="notifications/compose" />
      <Stack.Screen name="subscription/index" />
      <Stack.Screen name="subscription/subscribe" />
      <Stack.Screen name="subscription/history" />
      <Stack.Screen name="allowance/index" />
      <Stack.Screen name="allowance/distribute" />
      <Stack.Screen name="allowance/adjust" />
      <Stack.Screen name="allowance/settings" />
      <Stack.Screen name="allowance/history/[profileId]" />
      <Stack.Screen name="rewards/index" />
      <Stack.Screen name="rewards/create" />
      <Stack.Screen name="rewards/edit/[id]" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    width: 320,
    alignItems: 'center',
  },
  heading: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
  },
  pinArea: {
    marginTop: Spacing.md,
  },
  forgotText: {
    ...Typography.body,
    color: Colors.primary,
    marginTop: Spacing.md,
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: Spacing.sm,
  },
});
