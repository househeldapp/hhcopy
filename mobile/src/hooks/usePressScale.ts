/**
 * usePressScale — the press-in/press-out spring scale used by the
 * profile-select cards (Componentize PR B). Extracted from two identical
 * hand-rolled copies (ProfileCard + AddUserCard): scale to 0.95 on press-in,
 * back to 1 on press-out, spring speed 50 / bounciness 4, native driver.
 *
 * Spread the returned handlers onto a Pressable and put `scale` in the
 * Animated.View's transform:
 *
 *   const { scale, onPressIn, onPressOut } = usePressScale();
 *   <Pressable onPress={...} onPressIn={onPressIn} onPressOut={onPressOut}>
 *     <Animated.View style={{ transform: [{ scale }] }}>...
 */
import { useRef } from 'react';
import { Animated } from 'react-native';

const PRESSED_SCALE = 0.95;
const SPRING = { speed: 50, bounciness: 4, useNativeDriver: true };

export function usePressScale() {
  const scale = useRef(new Animated.Value(1)).current;

  const onPressIn = () => {
    Animated.spring(scale, { toValue: PRESSED_SCALE, ...SPRING }).start();
  };

  const onPressOut = () => {
    Animated.spring(scale, { toValue: 1, ...SPRING }).start();
  };

  return { scale, onPressIn, onPressOut };
}
