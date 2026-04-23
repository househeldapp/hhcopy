import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Colors, Spacing } from '../../../src/constants';
import { ChoreChart } from '../../../src/components/calendar';
import { Chip, ScreenHero } from '../../../src/components/ui';
import { useCalendarStore, useChoreStore, useProfileStore } from '../../../src/stores';

type GroupBy = 'child' | 'chore';

const GROUP_OPTIONS: { key: GroupBy; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'child', label: 'By User', icon: 'people-outline' },
  { key: 'chore', label: 'By chore', icon: 'list-outline' },
];

export default function ChartScreen() {
  const router = useRouter();
  const groupBy = useCalendarStore(s => s.groupBy);
  const setGroupBy = useCalendarStore(s => s.setGroupBy);
  const loadChores = useChoreStore(s => s.load);
  const choreInstances = useChoreStore(s => s.choreInstances);
  const loadProfiles = useProfileStore(s => s.load);
  const profiles = useProfileStore(s => s.profiles);

  useEffect(() => {
    if (choreInstances.length === 0) loadChores();
    if (profiles.length === 0) loadProfiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeGroup: GroupBy = groupBy === 'chore' ? 'chore' : 'child';

  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <ScreenHero
        title="Chore Chart"
        onBack={() => router.navigate('/(app)/calendar' as Href)}
      />

      {/* Group toggle chips */}
      <View style={styles.chipRow}>
        {GROUP_OPTIONS.map(opt => (
          <Chip
            key={opt.key}
            label={opt.label}
            size="sm"
            variant={activeGroup === opt.key ? 'primary' : 'subtle'}
            leading={
              <Ionicons
                name={opt.icon}
                size={14}
                color={activeGroup === opt.key ? Colors.white : Colors.textSecondary}
              />
            }
            onPress={() => setGroupBy(opt.key)}
          />
        ))}
      </View>

      <View style={styles.chartContainer}>
        <ChoreChart />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  chipRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
  },
  chartContainer: {
    flex: 1,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
    paddingTop: Spacing.xs,
  },
});
