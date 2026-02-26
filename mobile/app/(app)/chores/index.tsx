import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing } from '../../../src/constants';

export default function ChoresPlaceholder() {
  return (
    <View style={styles.container}>
      <Ionicons name="checkmark-done-outline" size={64} color={Colors.textTertiary} />
      <Text style={styles.title}>My Chores</Text>
      <Text style={styles.subtitle}>Coming in Sprint M2</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: Spacing.sm,
  },
  title: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: Spacing.sm,
  },
  subtitle: {
    ...Typography.body,
    color: Colors.textSecondary,
  },
});
