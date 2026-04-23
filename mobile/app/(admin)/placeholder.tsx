import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../src/constants';
import { Button, Text } from '../../src/components/ui';

export default function AdminPlaceholder() {
  const router = useRouter();
  const { title, sprint } = useLocalSearchParams<{ title: string; sprint: string }>();

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.content}>
        <Ionicons name="construct-outline" size={64} color={Colors.textTertiary} />
        <Text variant="h3" style={styles.titleSpacing}>
          {title ?? 'Coming Soon'}
        </Text>
        <Text variant="body" color={Colors.textSecondary} style={styles.subtitleSpacing}>
          Coming in Sprint {sprint ?? '??'}
        </Text>
        <View style={styles.buttonWrapper}>
          <Button title="Go Back" variant="secondary" onPress={() => router.back()} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
  },
  titleSpacing: {
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  subtitleSpacing: {
    marginTop: Spacing.xs,
  },
  buttonWrapper: {
    marginTop: Spacing.lg,
  },
});
