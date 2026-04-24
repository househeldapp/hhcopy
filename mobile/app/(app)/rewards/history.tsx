import { StyleSheet, ScrollView, StatusBar } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { RedemptionCard } from '../../../src/components/rewards/RedemptionCard';
import { EmptyState, ScreenHero } from '../../../src/components/ui';

export default function RedemptionHistory() {
  const router = useRouter();
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getRedemptionsForProfile } = useRewardStore();

  const redemptions = getRedemptionsForProfile(activeProfile?.id ?? '');

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero
        title="Redemption History"
        onBack={() => router.navigate('/(app)/rewards' as Href)}
      />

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
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
