import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';

interface ProgressRingProps {
  /** Progress value from 0 to 1 */
  progress: number;
  /** Diameter of the ring in pixels */
  size?: number;
  /** Width of the ring stroke */
  strokeWidth?: number;
  /** Color of the progress arc */
  color?: string;
  /** Color of the background track */
  trackColor?: string;
  /** Numerator for fractional display (e.g., 2 in "2/4") */
  numerator?: number;
  /** Denominator for fractional display (e.g., 4 in "2/4") */
  denominator?: number;
}

export const ProgressRing: React.FC<ProgressRingProps> = ({
  progress,
  size = 64,
  strokeWidth = 6,
  color = Colors.primary,
  trackColor = Colors.border,
  numerator,
  denominator,
}) => {
  const clampedProgress = Math.min(1, Math.max(0, progress));
  const innerSize = size - strokeWidth * 2;
  const halfSize = size / 2;

  // Determine display text
  const displayText =
    numerator !== undefined && denominator !== undefined
      ? `${numerator}/${denominator}`
      : `${Math.round(clampedProgress * 100)}%`;

  // Calculate rotation for the progress indicator
  // We use two half-circles (left and right) that rotate to reveal the progress arc.
  const degrees = clampedProgress * 360;

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: BorderRadius.circle,
          borderWidth: strokeWidth,
          borderColor: trackColor,
        },
      ]}
    >
      {/* Progress overlay using two rotating half-circles */}
      {clampedProgress > 0 && (
        <>
          {/* Right half (0-180 degrees) */}
          <View
            style={[
              styles.halfClip,
              {
                width: halfSize,
                height: size,
                left: halfSize,
                overflow: 'hidden',
              },
            ]}
          >
            <View
              style={{
                width: halfSize,
                height: size,
                borderTopRightRadius: halfSize,
                borderBottomRightRadius: halfSize,
                borderWidth: strokeWidth,
                borderLeftWidth: 0,
                borderColor: color,
                position: 'absolute',
                left: 0,
                top: -strokeWidth,
                transform: [
                  { translateX: -halfSize / 2 },
                  { rotate: `${Math.min(degrees, 180)}deg` },
                  { translateX: halfSize / 2 },
                ],
              }}
            />
          </View>

          {/* Left half (180-360 degrees) */}
          {degrees > 180 && (
            <View
              style={[
                styles.halfClip,
                {
                  width: halfSize,
                  height: size,
                  left: 0,
                  overflow: 'hidden',
                },
              ]}
            >
              <View
                style={{
                  width: halfSize,
                  height: size,
                  borderTopLeftRadius: halfSize,
                  borderBottomLeftRadius: halfSize,
                  borderWidth: strokeWidth,
                  borderRightWidth: 0,
                  borderColor: color,
                  position: 'absolute',
                  right: 0,
                  top: -strokeWidth,
                  transform: [
                    { translateX: halfSize / 2 },
                    { rotate: `${degrees - 180}deg` },
                    { translateX: -halfSize / 2 },
                  ],
                }}
              />
            </View>
          )}
        </>
      )}

      {/* Center circle with text */}
      <View
        style={[
          styles.center,
          {
            width: innerSize,
            height: innerSize,
            borderRadius: BorderRadius.circle,
          },
        ]}
      >
        <Text
          style={[
            styles.text,
            {
              fontSize: size < 48 ? 10 : size < 72 ? 12 : 14,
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
  container: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  halfClip: {
    position: 'absolute',
    top: -6, // offset for border width
  },
  center: {
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    ...Typography.caption,
    color: Colors.textPrimary,
    fontFamily: Typography.fontFamily.semiBold,
  },
});
