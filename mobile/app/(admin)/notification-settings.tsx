import React, { useState } from 'react';
import { View, ScrollView, StyleSheet, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import {
  Colors,
  Spacing,
  BorderRadius,
  Shadows,
  TIMEZONE_OPTIONS,
  timezoneLabel,
} from '../../src/constants';
import {
  Avatar,
  DateWheelPicker,
  Modal,
  ScreenHero,
  Text,
  ToggleSwitch,
} from '../../src/components/ui';
import { useProfileStore, useToastStore } from '../../src/stores';
import * as auth from '../../src/services/auth';
import { sortProfilesParentsFirst } from '../../src/utils/sortProfiles';
import { apiErrorAlert } from '../../src/utils/apiErrorAlert';

/** Hour (0-23) -> a Date the time wheel can display (date part is inert). */
function hourToDate(hour: number): Date {
  return new Date(2000, 0, 1, hour, 0, 0, 0);
}

export default function NotificationSettings() {
  const router = useRouter();
  const rawProfiles = useProfileStore(s => s.profiles);
  const profiles = sortProfilesParentsFirst(rawProfiles);
  const setNotificationsEnabled = useProfileStore(s => s.setNotificationsEnabled);
  const household = useProfileStore(s => s.household);
  const setHousehold = useProfileStore(s => s.setHousehold);

  const [tzModalVisible, setTzModalVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleToggle = async (profileId: string, next: boolean) => {
    try {
      await setNotificationsEnabled(profileId, next);
    } catch (err) {
      apiErrorAlert(err, 'Could not save');
    }
  };

  // UR #3: PATCH /household/ and reflect the server's full response into the
  // store — the server owns the timezone_manually_set flip.
  const saveHouseholdSettings = async (payload: {
    timezone?: string;
    daily_checkin_hour?: number;
  }) => {
    setSaving(true);
    try {
      const updated = await auth.updateHouseholdSettings(payload);
      setHousehold(updated);
      useToastStore.getState().show('Saved', 'success');
    } catch (err) {
      apiErrorAlert(err, 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckinTimeChange = (date: Date) => {
    // Hour-only by design: the backend job ticks hourly, so minutes are
    // floored — picking 8:30 means 8:00 and the wheel snaps back to :00.
    const hour = date.getHours();
    if (hour === household?.dailyCheckinHour) return;
    void saveHouseholdSettings({ daily_checkin_hour: hour });
  };

  const handleSelectTimezone = (tz: string) => {
    setTzModalVisible(false);
    if (tz === household?.timezone) return;
    void saveHouseholdSettings({ timezone: tz });
  };

  // Surface the device-detected zone (the auto-capture value) and the
  // household's current zone even when they're not in the curated list.
  const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tzOptions = [...TIMEZONE_OPTIONS];
  for (const extra of [household?.timezone, deviceTz]) {
    if (extra && !tzOptions.some(o => o.value === extra)) {
      tzOptions.unshift({ label: extra, value: extra });
    }
  }

  const currentHour = household?.dailyCheckinHour ?? 8;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHero
        title="Notification Settings"
        subtitle="Enable or disable notifications per user"
        onBack={() => router.back()}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {profiles.map(profile => (
          <View key={profile.id} style={styles.row}>
            <Avatar
              name={profile.name}
              imageUrl={profile.avatarUrl}
              size="sm"
              backgroundColor={profile.avatarColor ?? undefined}
            />
            <View style={styles.middle}>
              <Text variant="body" weight="semiBold">
                {profile.name}
              </Text>
              <Text variant="bodySmall" color={Colors.textSecondary}>
                {profile.role === 'admin' ? 'Parent' : 'Child'}
              </Text>
            </View>
            <ToggleSwitch
              value={profile.notificationsEnabled}
              onValueChange={next => handleToggle(profile.id, next)}
              accessibilityLabel={`Notifications for ${profile.name}`}
            />
          </View>
        ))}

        <Text variant="caption" color={Colors.textTertiary} style={styles.helper}>
          Disabled profiles will not receive any notifications. Existing notifications stay in their
          history.
        </Text>

        {/* UR #3: household schedule — timezone + daily check-in time. */}
        <Text variant="caption" color={Colors.textSecondary} style={styles.sectionLabel}>
          Household schedule
        </Text>

        <Pressable
          style={styles.row}
          onPress={() => setTzModalVisible(true)}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Time zone"
        >
          <View style={styles.middle}>
            <Text variant="body" weight="semiBold">
              Time zone
            </Text>
            <Text variant="bodySmall" color={Colors.textSecondary}>
              {household ? timezoneLabel(household.timezone) : '—'}
              {household
                ? household.timezoneManuallySet
                  ? ' · Set manually'
                  : ' · Auto-detected from device'
                : ''}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
        </Pressable>

        <View style={styles.pickerRow}>
          <DateWheelPicker
            value={hourToDate(currentHour)}
            onChange={handleCheckinTimeChange}
            mode="time"
            label="Daily check-in time"
          />
          <Text variant="caption" color={Colors.textTertiary}>
            The Daily Check-In arrives on the hour, household-local. Minutes are ignored — 8:30
            means 8:00.
          </Text>
        </View>
      </ScrollView>

      {/* Timezone picker modal */}
      <Modal visible={tzModalVisible} onClose={() => setTzModalVisible(false)} title="Time zone">
        <ScrollView style={styles.tzList} showsVerticalScrollIndicator={false}>
          {tzOptions.map(option => {
            const selected = option.value === household?.timezone;
            return (
              <Pressable
                key={option.value}
                style={styles.tzOption}
                onPress={() => handleSelectTimezone(option.value)}
                accessibilityRole="button"
                accessibilityLabel={`Time zone ${option.label}`}
                accessibilityState={{ selected }}
              >
                <View style={styles.middle}>
                  <Text variant="body" weight={selected ? 'semiBold' : 'regular'}>
                    {option.label}
                  </Text>
                  {option.label !== option.value ? (
                    <Text variant="caption" color={Colors.textTertiary}>
                      {option.value}
                    </Text>
                  ) : null}
                </View>
                {selected ? <Ionicons name="checkmark" size={20} color={Colors.primary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.lg,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    minHeight: 64,
    ...Shadows.sm,
  },
  middle: {
    flex: 1,
    minWidth: 0,
  },
  helper: {
    textAlign: 'center',
    paddingTop: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    paddingTop: Spacing.md,
  },
  pickerRow: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    gap: Spacing.xs,
    ...Shadows.sm,
  },
  tzList: {
    maxHeight: 420,
  },
  tzOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
});
