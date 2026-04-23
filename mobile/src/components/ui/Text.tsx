import React from 'react';
import { Text as RNText, TextProps as RNTextProps, TextStyle } from 'react-native';
import { Colors, Typography } from '../../constants';

type Variant =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'bodyLarge'
  | 'body'
  | 'bodySmall'
  | 'caption'
  | 'button'
  | 'buttonSmall';

type Weight = 'regular' | 'medium' | 'semiBold' | 'bold';

interface TextProps extends RNTextProps {
  variant?: Variant;
  color?: string;
  weight?: Weight;
}

export const Text: React.FC<TextProps> = ({ variant = 'body', color, weight, style, ...rest }) => {
  const variantStyle = Typography[variant];
  const composed: TextStyle = {
    ...variantStyle,
    color: color ?? Colors.textPrimary,
    ...(weight ? { fontFamily: Typography.fontFamily[weight] } : {}),
  };
  return <RNText style={[composed, style]} {...rest} />;
};
