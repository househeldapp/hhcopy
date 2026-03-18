import { View, Text, StyleSheet, ScrollView, StatusBar, Pressable } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Typography, Spacing } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { RedemptionCard } from '../../../src/components/rewards/RedemptionCard';
import { EmptyState } from '../../../src/components/ui';

export default function RedemptionHistory() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getRedemptionsForProfile } = useRewardStore();

  const redemptions = getRedemptionsForProfile(activeProfile?.id ?? '');

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.navigate('/(app)/rewards' as Href)}
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.headerTitle}>Redemption History</Text>
        <View style={{ width: 44 }} />
      </View>

      {redemptions.length === 0 ? (
        <EmptyState
          icon="receipt-outline"
          title="No redemptions yet"
          message="Browse the Reward Shop to get started!"
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {redemptions.map(r => (
            <RedemptionCard key={r.id} redemption={r} />
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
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
    ...Typography.h4,
    color: Colors.textPrimary,
    flex: 1,
    textAlign: 'center',
  },
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
