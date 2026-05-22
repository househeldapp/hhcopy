/**
 * KeyboardDoneAccessory — iOS numeric-keyboard Done button.
 *
 * iOS doesn't render a Done/Enter affordance on numeric keypads, so
 * users can't easily dismiss the keyboard from numeric TextInputs.
 * This component renders an InputAccessoryView with a single Done
 * button that calls Keyboard.dismiss().
 *
 * Usage:
 *
 *   const accessoryId = 'pin-done';
 *   ...
 *   <TextInput
 *     inputAccessoryViewID={accessoryId}
 *     keyboardType="numeric"
 *     ...
 *   />
 *   <KeyboardDoneAccessory nativeID={accessoryId} />
 *
 * Android already shows a Done/Enter button on numeric keyboards, so
 * the component renders nothing on Android. Pass a unique nativeID per
 * screen — two TextInputs on the same screen can share one accessory.
 */

import { InputAccessoryView, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Colors, Spacing } from '../../constants';
import { Text } from './Text';

interface KeyboardDoneAccessoryProps {
  nativeID: string;
}

export function KeyboardDoneAccessory({ nativeID }: KeyboardDoneAccessoryProps) {
  if (Platform.OS !== 'ios') return null;
  return (
    <InputAccessoryView nativeID={nativeID}>
      <View style={styles.bar}>
        <Pressable
          onPress={() => Keyboard.dismiss()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Dismiss keyboard"
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          <Text variant="button" color={Colors.primary}>
            Done
          </Text>
        </Pressable>
      </View>
    </InputAccessoryView>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  button: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xxs,
  },
  buttonPressed: {
    opacity: 0.6,
  },
});
