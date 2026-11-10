import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { Colors, Layout, Spacing } from '../../constants';
import { goBackOrFallback, APP_HOME } from '../../utils/backNav';
import { IconButton } from './IconButton';
import { Text } from './Text';

interface ScreenHeroProps {
  title: string;
  subtitle?: string;
  // Back affordance (the recurrence wall from BACK_NAV_HOLISTIC_RECON):
  // omit it and the hero pops real navigation history, landing on
  // `backFallback` only when there is none (deep link / cold start) — a
  // new screen gets correct back behavior by default. Pass a function
  // only for special semantics; pass null to render no back button at
  // all (tab roots).
  onBack?: (() => void) | null;
  // Where the default back lands when there is no history to pop.
  backFallback?: Href;
  // Right-aligned action slot. Per PR α-2 convention, admin screens
  // pass <AdminLockButton /> here to surface the Lock Now affordance
  // explicitly per-screen (no default-magic — easier to grep where
  // the lock button appears). Other screens use it for surface-
  // specific actions (e.g. notifications/compose uses it for Send).
  trailing?: React.ReactNode;
}

export const ScreenHero: React.FC<ScreenHeroProps> = ({
  title,
  subtitle,
  onBack,
  backFallback,
  trailing,
}) => {
  const router = useRouter();
  const handleBack =
    onBack === null ? null : (onBack ?? (() => goBackOrFallback(router, backFallback ?? APP_HOME)));
  return (
    <View style={styles.row}>
      {handleBack ? (
        <IconButton
          icon="chevron-back"
          size={40}
          color={Colors.textPrimary}
          onPress={handleBack}
          accessibilityLabel="Back"
        />
      ) : null}
      <View style={styles.titleBlock}>
        <Text variant="h2" maxFontSizeMultiplier={Layout.headerTitleMaxFontScale}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="bodySmall" color={Colors.textSecondary}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  titleBlock: {
    flex: 1,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
