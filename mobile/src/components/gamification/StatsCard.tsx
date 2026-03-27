import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius, Shadows } from '../../constants';

type IoniconsName = React.ComponentProps<typeof Ionicons>['name'];

interface Props {
  icon: IoniconsName;
  label: string;
  value: string | number;
  subtitle?: string;
  color?: string;
}

export function StatsCard({ icon, label, value, subtitle, color = Colors.primary }: Props) {
  return (
    <View style={styles.container}>
      <Ionicons name={icon} size={24} color={color} />
      <Text style={styles.value}>{value}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm,
    alignItems: 'center',
    width: '48%',
    ...Shadows.sm,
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
