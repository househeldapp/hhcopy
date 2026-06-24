/**
 * Admin Delivery History — Reward Delivery re-arch (decision 4).
 *
 * Every delivered reward, uniformly: parent-delivered (approved → fulfilled)
 * and auto-fulfilled (no-approval purchases) both land here as FULFILLED with
 * a `deliveredAt`. Mirrors the kid `(app)/rewards/history.tsx` + RedemptionCard
 * and reuses the household redemptions the store already loaded from
 * `GET /api/rewards/redemptions/`; filtered to `fulfilled` and optionally by
 * kid (the `?profile=` equivalent), client-side.
 *
 * Linked from /approvals (primary) and admin Settings (secondary).
 */
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, ScrollView, Pressable, StatusBar } from 'react-native';
import { useRouter, Href } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, Spacing, BorderRadius } from '../../../src/constants';
import { useProfileStore, useRewardStore } from '../../../src/stores';
import { RedemptionCard } from '../../../src/components/rewards/RedemptionCard';
import { EmptyState, ScreenHero, Text } from '../../../src/components/ui';

export default function DeliveryHistory() {
  const router = useRouter();
  const redemptions = useRewardStore(s => s.redemptions);
  const loadFromApi = useRewardStore(s => s.loadFromApi);
  const profiles = useProfileStore(s => s.profiles);
  const [profileFilter, setProfileFilter] = useState<string | null>(null);

  useEffect(() => {
    // Refresh so a just-delivered reward shows without a cold reload.
    loadFromApi();
  }, [loadFromApi]);

  const delivered = useMemo(
    () =>
      redemptions
        .filter(r => r.status === 'fulfilled')
        // Most-recently delivered first; fall back to purchase time.
        .sort((a, b) => (b.deliveredAt ?? b.createdAt).localeCompare(a.deliveredAt ?? a.createdAt)),
    [redemptions]
  );

  // Kid chips: only profiles that actually have deliveries, plus "All".
  const deliveredProfileIds = useMemo(
    () => Array.from(new Set(delivered.map(r => r.profileId))),
    [delivered]
  );
  const filterProfiles = profiles.filter(p => deliveredProfileIds.includes(p.id));
  const nameFor = (profileId: string) => profiles.find(p => p.id === profileId)?.name ?? 'Unknown';

  const visible = profileFilter ? delivered.filter(r => r.profileId === profileFilter) : delivered;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <StatusBar barStyle="dark-content" />
      <ScreenHero
        title="Delivery History"
        // Pop the stack so back is context-relative: returns to Approvals or
        // admin Settings depending on the entry point. Fall back to Approvals
        // only when there is nothing to pop (deep-link / cold open).
        onBack={() =>
          router.canGoBack() ? router.back() : router.navigate('/(admin)/approvals' as Href)
        }
      />

      {delivered.length === 0 ? (
        <EmptyState
          icon="cube-outline"
          title="No deliveries yet"
          message="Delivered rewards will appear here."
        />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {filterProfiles.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}
            >
              <Pressable
                onPress={() => setProfileFilter(null)}
                style={[styles.chip, profileFilter === null && styles.chipActive]}
                accessibilityRole="button"
              >
                <Text
                  variant="bodySmall"
                  weight="semiBold"
                  color={profileFilter === null ? Colors.white : Colors.textSecondary}
                >
                  All
                </Text>
              </Pressable>
              {filterProfiles.map(p => {
                const active = profileFilter === p.id;
                return (
                  <Pressable
                    key={p.id}
                    onPress={() => setProfileFilter(p.id)}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="button"
                  >
                    <Text
                      variant="bodySmall"
                      weight="semiBold"
                      color={active ? Colors.white : Colors.textSecondary}
                    >
                      {p.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {visible.map(r => (
            <RedemptionCard key={r.id} redemption={r} profileName={nameFor(r.profileId)} />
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
  chipRow: {
    gap: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  chip: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
});
