import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors } from '../../constants';
import { CachedImage, Text } from '../ui';

/**
 * QA-7 PR-C hotfix (Bug 1): a reward's visual — the custom uploaded image
 * (signed URL) when present, otherwise the emoji icon, otherwise a gift
 * fallback. Reward lists/detail/redemption previously rendered only the
 * emoji, so uploaded images never showed outside the edit view.
 */
interface RewardVisualProps {
  imageUrl?: string | null; // signed URL from the serializer
  icon?: string | null; // emoji
  size: number; // square px
  borderRadius?: number;
  containerBg?: string;
}

export function RewardVisual({
  imageUrl,
  icon,
  size,
  borderRadius = BorderRadius.md,
  containerBg = Colors.surfaceSecondary,
}: RewardVisualProps) {
  const box = { width: size, height: size, borderRadius };

  if (imageUrl) {
    return (
      <CachedImage
        testID="reward-visual-image"
        source={{ uri: imageUrl }}
        style={[box, styles.image]}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
      />
    );
  }

  return (
    <View style={[box, styles.fallback, { backgroundColor: containerBg }]}>
      {icon ? (
        // Bryson QA #6: no explicit lineHeight — emoji glyphs draw above the
        // font ascent, so a tight lineHeight clips their tops; the natural
        // line box centered by the container keeps the glyph whole.
        <Text style={[styles.emoji, { fontSize: Math.round(size * 0.55) }]}>{icon}</Text>
      ) : (
        <Ionicons name="gift" size={Math.round(size * 0.55)} color={Colors.primary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: Colors.surfaceSecondary },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  emoji: { textAlign: 'center' },
});
