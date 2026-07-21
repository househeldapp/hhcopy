import { useEffect } from 'react';
import { StyleSheet, ScrollView, StatusBar, View, ActivityIndicator } from 'react-native';
import { Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { RedemptionCard } from '../../../src/components/rewards/RedemptionCard';
import { EmptyState, ScreenHero } from '../../../src/components/ui';

export default function RedemptionHistory() {
  const activeProfile = useProfileStore(s => s.activeProfile);
  const { getRedemptionsForProfile, load, loading, loaded, error } = useRewardStore();

  // This screen historically relied on the Reward Shop having loaded the
  // store first — navigating here directly showed "No redemptions yet"
  // against a never-fetched store (D3, recon Class 4). Kick off a load if
  // none has completed; `load()` no-ops when unauthenticated.
  useEffect(() => {
    if (!loaded && !loading) {
      load();
    }
  }, [loaded, loading, load]);

  const redemptions = getRedemptionsForProfile(activeProfile?.id ?? '');

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero title="Redemption History" backFallback={'/(app)/rewards' as Href} />

      {error && redemptions.length === 0 ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Something went wrong"
          message={error}
          actionLabel="Try Again"
          onAction={load}
        />
      ) : (loading || !loaded) && redemptions.length === 0 ? (
        <View style={styles.loadingPlaceholder}>
          <ActivityIndicator size="large" color={Colors.primary} />
        </View>
      ) : redemptions.length === 0 ? (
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
  loadingPlaceholder: {
    paddingVertical: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xl,
  },
});
