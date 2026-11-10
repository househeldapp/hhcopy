import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface Props {
  icon: IoniconsName;
  label: string;
  value: string | number;
  subtitle?: string;
  color?: string;
  onPress?: () => void;
}

export function StatsCard({
  icon,
  label,
  value,
  subtitle,
  color = Colors.primary,
  onPress,
}: Props) {
  return (
    <Pressable
      style={({ pressed }) => [styles.container, onPress && pressed && styles.pressed]}
      onPress={onPress}
      disabled={!onPress}
    >
      <View style={styles.row}>
        <View style={styles.content}>
          <Ionicons name={icon} size={24} color={color} />
          <Text style={styles.value}>{value}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
          <Text style={styles.label}>{label}</Text>
        </View>
        {onPress && <Ionicons name="chevron-forward" size={14} color={Colors.textTertiary} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    // Two per row on every width: two 48% cards plus the gap overflowed a 320pt
    // window (Display Zoom) and dropped to one column. Grow to fill the row,
    // capped at half so a lone last card stays half-width.
    flexBasis: '45%',
    flexGrow: 1,
    maxWidth: '50%',
    ...Shadows.sm,
  },
  pressed: {
    opacity: 0.7,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  content: {
    flex: 1,
    alignItems: 'center',
  },
  value: {
    ...Typography.h3,
    color: Colors.textPrimary,
    marginTop: 4,
  },
  subtitle: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
  },
  label: {
    ...Typography.caption,
    color: Colors.textTertiary,
    textAlign: 'center',
  },
});
