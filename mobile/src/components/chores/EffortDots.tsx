import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors } from '../../constants';

interface EffortDotsProps {
  level: 1 | 2 | 3;
  size?: number;
}

const MAX_DOTS = 3;

const LEVEL_COLORS: Record<1 | 2 | 3, string> = {
  1: Colors.success,
  2: Colors.warning,
  3: Colors.error,
};

export const EffortDots: React.FC<EffortDotsProps> = ({ level, size = 8 }) => {
  const filledColor = LEVEL_COLORS[level];

  return (
    <View style={styles.container}>
      {Array.from({ length: MAX_DOTS }).map((_, i) => (
        <View
          key={i}
          style={[
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: i < level ? filledColor : Colors.border,
            },
          ]}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
