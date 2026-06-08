import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors, Typography, BorderRadius } from '../../constants';
import { CachedImage } from './CachedImage';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface AvatarProps {
  name: string;
  imageUrl?: string | null;
  size?: AvatarSize;
  backgroundColor?: string;
}

const AVATAR_SIZES: Record<AvatarSize, number> = {
  xs: 26,
  sm: 40,
  md: 56,
  lg: 80,
  xl: 96,
};

const FONT_SIZES: Record<AvatarSize, number> = {
  xs: 11,
  sm: 16,
  md: 22,
  lg: 32,
  xl: 40,
};

/**
 * Generate a deterministic color from a name string.
 * Produces a vibrant, pleasant hue using a simple hash.
 */
function getColorFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 55%, 50%)`;
}

export const Avatar: React.FC<AvatarProps> = ({ name, imageUrl, size = 'md', backgroundColor }) => {
  const dimension = AVATAR_SIZES[size];
  const fontSize = FONT_SIZES[size];
  const bgColor = backgroundColor ?? getColorFromName(name);
  const initials = name.charAt(0).toUpperCase();

  if (imageUrl) {
    return (
      <CachedImage
        source={{ uri: imageUrl }}
        style={[
          styles.base,
          {
            width: dimension,
            height: dimension,
            borderRadius: BorderRadius.circle,
          },
        ]}
        accessibilityLabel={`${name} avatar`}
      />
    );
  }

  return (
    <View
      style={[
        styles.base,
        {
          width: dimension,
          height: dimension,
          borderRadius: BorderRadius.circle,
          backgroundColor: bgColor,
        },
      ]}
      accessibilityLabel={`${name} avatar`}
    >
      <Text
        style={[
          styles.initials,
          {
            fontSize,
            lineHeight: fontSize * 1.2,
          },
        ]}
      >
        {initials}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  initials: {
    color: Colors.white,
    fontFamily: Typography.fontFamily.bold,
  },
});
