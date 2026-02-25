import { useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, SafeAreaView } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../src/constants';
import { useProfileStore } from '../../src/stores';
import { PinInput } from '../../src/components/ui';
import type { Href } from 'expo-router';

export default function AdminLayout() {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [error, setError] = useState('');
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const router = useRouter();
  const { household } = useProfileStore();

  const handlePinComplete = (pin: string) => {
    const masterPin = household?.masterPin ?? '1234';
    if (pin === masterPin) {
      setError('');
      setIsUnlocked(true);
    } else {
      setError('Incorrect PIN. Try again.');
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
          toValue: 5,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: -5,
          duration: 50,
          useNativeDriver: true,
        }),
        Animated.timing(shakeAnim, {
          toValue: 0,
          duration: 50,
          useNativeDriver: true,
        }),
      ]).start();
    }
  };

  if (!isUnlocked) {
    return (
      <SafeAreaView style={styles.overlay}>
        <View style={styles.centered}>
          <View style={styles.card}>
            <Ionicons name="lock-closed" size={48} color={Colors.primary} />
            <Text style={styles.heading}>Enter Master PIN</Text>
            <Animated.View
              style={[
                styles.pinArea,
                { transform: [{ translateX: shakeAnim }] },
              ]}
            >
              <PinInput length={4} onComplete={handlePinComplete} error={error} />
            </Animated.View>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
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
  errorText: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginTop: Spacing.xs,
  },
  cancelText: {
    ...Typography.body,
    color: Colors.textSecondary,
    marginTop: Spacing.md,
  },
});
