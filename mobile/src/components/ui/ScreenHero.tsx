import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors, Spacing } from '../../constants';
import { IconButton } from './IconButton';
import { Text } from './Text';

interface ScreenHeroProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  // Right-aligned action slot. Per PR α-2 convention, admin screens
  // pass <AdminLockButton /> here to surface the Lock Now affordance
  // explicitly per-screen (no default-magic — easier to grep where
  // the lock button appears). Other screens use it for surface-
  // specific actions (e.g. notifications/compose uses it for Send).
  trailing?: React.ReactNode;
}

export const ScreenHero: React.FC<ScreenHeroProps> = ({ title, subtitle, onBack, trailing }) => {
  return (
    <View style={styles.row}>
      {onBack ? (
        <IconButton icon="chevron-back" size={40} color={Colors.textPrimary} onPress={onBack} />
      ) : null}
      <View style={styles.titleBlock}>
        <Text variant="h2">{title}</Text>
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
