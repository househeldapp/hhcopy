import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Typography } from '../../constants';

interface ProgressRingProps {
  progress: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  trackColor?: string;
  centerColor?: string;
  numerator?: number;
  denominator?: number;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  progress,
  size = 64,
  strokeWidth = 6,
  color = Colors.primary,
  trackColor = Colors.border,
  centerColor,
  numerator,
  denominator,
}) => {
  const clamped = Math.min(1, Math.max(0, progress));
  const radius = size / 2;
  const innerSize = size - strokeWidth * 2;
  const degrees = clamped * 360;

  const displayText =
    numerator !== undefined && denominator !== undefined
      ? `${numerator}/${denominator}`
      : `${Math.round(clamped * 100)}%`;

  // Determine center background: if on a colored card, pass centerColor
  // Default to transparent so it inherits the parent background
  const resolvedCenterColor = centerColor ?? 'transparent';

  return (
    <View style={{ width: size, height: size }}>
      {/* Track circle */}
      <View
        style={[
          styles.absolute,
          {
            width: size,
            height: size,
            borderRadius: radius,
            borderWidth: strokeWidth,
            borderColor: trackColor,
          },
        ]}
      />

      {/* Progress arcs */}
      {clamped > 0 && (
        <>
          {/* Right half: covers 0-180 degrees */}
          <View
            style={[
              styles.absolute,
              {
                width: radius,
                height: size,
                left: radius,
                overflow: 'hidden',
              },
            ]}
          >
            <View
              style={{
                width: radius,
                height: size,
                borderTopRightRadius: radius,
                borderBottomRightRadius: radius,
                borderWidth: strokeWidth,
                borderLeftWidth: 0,
                borderColor: color,
                transformOrigin: 'left center',
                transform: [{ rotate: `${Math.min(degrees, 180)}deg` }],
              }}
            />
          </View>

          {/* Left half: covers 180-360 degrees */}
          {degrees > 180 && (
            <View
              style={[
                styles.absolute,
                {
                  width: radius,
                  height: size,
                  left: 0,
                  overflow: 'hidden',
                },
              ]}
            >
              <View
                style={{
                  width: radius,
                  height: size,
                  borderTopLeftRadius: radius,
                  borderBottomLeftRadius: radius,
                  borderWidth: strokeWidth,
                  borderRightWidth: 0,
                  borderColor: color,
                  transformOrigin: 'right center',
                  transform: [{ rotate: `${degrees - 180}deg` }],
                }}
              />
            </View>
          )}
        </>
      )}

      {/* Center text */}
      <View
        style={[
          styles.absolute,
          styles.center,
          {
            top: strokeWidth,
            left: strokeWidth,
            width: innerSize,
            height: innerSize,
            borderRadius: innerSize / 2,
            backgroundColor: resolvedCenterColor,
          },
        ]}
      >
        <Text
          style={[
            styles.text,
            {
              fontSize: size < 48 ? 10 : size < 72 ? 13 : 15,
              color: resolvedCenterColor === 'transparent' ? color : Colors.textPrimary,
            },
          ]}
          numberOfLines={1}
        >
          {displayText}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  absolute: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontFamily: Typography.fontFamily.semiBold,
  },
});
