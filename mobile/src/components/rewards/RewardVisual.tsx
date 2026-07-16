import React from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { BorderRadius, Colors } from '../../constants';
import { CachedImage } from '../ui';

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
  // Emoji glyphs draw above the font ascent, so the line box must be taller
  // than the glyph or its top/bottom clip. The shared ui/Text always injects
  // its variant's lineHeight: 20 (which is how #6 clipped every surface), so
  // the glyph renders via raw RN Text with an explicit lineHeight >=
  // fontSize; the centered flex container owns vertical placement.
  const glyphSize = Math.round(size * 0.55);
  const glyphLineHeight = Math.round(glyphSize * 1.2);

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
        <RNText style={[styles.emoji, { fontSize: glyphSize, lineHeight: glyphLineHeight }]}>
          {icon}
        </RNText>
      ) : (
        <Ionicons name="gift" size={glyphSize} color={Colors.primary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: Colors.surfaceSecondary },
  fallback: { alignItems: 'center', justifyContent: 'center' },
  emoji: { textAlign: 'center' },
});
