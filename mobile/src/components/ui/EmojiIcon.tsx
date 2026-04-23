import React from 'react';
import { View, Text as RNText, StyleSheet, ViewStyle } from 'react-native';
import { BorderRadius } from '../../constants';

type EmojiSize = 'sm' | 'md' | 'lg' | 'xl';

const EMOJI_FONT_SIZE: Record<EmojiSize, number> = {
  sm: 20,
  md: 24,
  lg: 32,
  xl: 40,
};

const CONTAINER_PADDING: Record<EmojiSize, number> = {
  sm: 8,
  md: 10,
  lg: 12,
  xl: 14,
};

interface EmojiIconProps {
  emoji: string;
  size?: EmojiSize;
  containerBg?: string;
  containerSize?: number;
  containerRadius?: keyof typeof BorderRadius;
}

export const EmojiIcon: React.FC<EmojiIconProps> = ({
  emoji,
  size = 'md',
  containerBg,
  containerSize,
  containerRadius = 'md',
}) => {
  const fontSize = EMOJI_FONT_SIZE[size];

  if (!containerBg) {
    return <RNText style={{ fontSize, lineHeight: fontSize * 1.2 }}>{emoji}</RNText>;
  }

  const dimension = containerSize ?? fontSize + CONTAINER_PADDING[size] * 2;
  const containerStyle: ViewStyle = {
    width: dimension,
    height: dimension,
    backgroundColor: containerBg,
    borderRadius: BorderRadius[containerRadius],
    alignItems: 'center',
    justifyContent: 'center',
  };

  return (
    <View style={containerStyle}>
      <RNText style={[styles.emoji, { fontSize, lineHeight: fontSize * 1.2 }]}>{emoji}</RNText>
    </View>
  );
};

const styles = StyleSheet.create({
  emoji: {
    textAlign: 'center',
  },
});
