import { Pressable, View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, BorderRadius } from '../../constants';

interface Props {
  tierName: string;
  tierColor: string;
  isUnlocked: boolean;
  onPress: () => void;
}

export function BadgeIcon({ tierName, tierColor, isUnlocked, onPress }: Props) {
  return (
    <Pressable style={styles.container} onPress={onPress}>
      <View
        style={[
          styles.icon,
          { backgroundColor: isUnlocked ? tierColor : Colors.surfaceSecondary },
        ]}
      >
        {isUnlocked ? (
          <Ionicons name="shield-checkmark" size={20} color={Colors.white} />
        ) : (
          <Ionicons name="lock-closed" size={16} color={Colors.textTertiary} />
        )}
      </View>
      <Text style={[styles.label, !isUnlocked && styles.labelLocked]} numberOfLines={1}>
        {tierName}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    width: 44,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: BorderRadius.circle,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 2,
  },
  label: {
    ...Typography.caption,
    fontSize: 9,
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  labelLocked: {
    color: Colors.textTertiary,
  },
});
