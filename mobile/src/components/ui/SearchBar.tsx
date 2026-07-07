/**
 * SearchBar — shared search-input row: leading search icon, the raw RN
 * TextInput (wired to the global KeyboardDoneBar via
 * useKeyboardDoneBarHandlers, exactly as the three previous hand-rolled
 * copies were), and a clear (×) button that appears once there's a query
 * (Componentize PR B).
 *
 * The three original copies — (admin)/chores/index, (admin)/rewards/index,
 * (admin)/approvals/index — shared this structure and behavior verbatim but
 * had drifted into three distinct VISUAL treatments (bordered rectangle vs
 * surfaceSecondary pill vs flat row, plus differing input typography). This
 * component deliberately owns only the structure/behavior; each call site
 * passes its existing container/input styles unchanged, so rendering is
 * identical to before the extraction. Unifying the three looks is a design
 * decision for a later pass, not a side effect of this one.
 */
import React from 'react';
import {
  TextInput as RNTextInput,
  Pressable,
  StyleProp,
  StyleSheet,
  TextStyle,
  View,
  ViewStyle,
  ReturnKeyTypeOptions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Colors } from '../../constants';
import { useKeyboardDoneBarHandlers } from '../../stores/keyboardBarStore';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  // Per-site visual treatment (see header comment) — passed through
  // unchanged from each screen's existing StyleSheet.
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  clearButtonStyle?: StyleProp<ViewStyle>;
  // Behavior pass-throughs preserving each site's pre-extraction props.
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  autoCorrect?: boolean;
  returnKeyType?: ReturnKeyTypeOptions;
  // Leading-icon treatment — defaults reproduce the pre-extraction admin
  // rendering exactly; only sites whose hand-rolled copy diverged (rewards:
  // search-outline/20/textSecondary) pass these.
  iconName?: React.ComponentProps<typeof Ionicons>['name'];
  iconSize?: number;
  iconColor?: string;
}

export function SearchBar({
  value,
  onChangeText,
  placeholder,
  containerStyle,
  inputStyle,
  clearButtonStyle,
  autoCapitalize,
  autoCorrect,
  returnKeyType,
  iconName = 'search',
  iconSize = 18,
  iconColor = Colors.textTertiary,
}: SearchBarProps) {
  const barHandlers = useKeyboardDoneBarHandlers();
  return (
    <View style={containerStyle}>
      <Ionicons name={iconName} size={iconSize} color={iconColor} />
      <RNTextInput
        style={inputStyle}
        placeholder={placeholder}
        placeholderTextColor={Colors.textTertiary}
        value={value}
        onChangeText={onChangeText}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        returnKeyType={returnKeyType}
        onFocus={barHandlers.onFocus}
        onBlur={barHandlers.onBlur}
      />
      {value.length > 0 && (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={8}
          style={clearButtonStyle ?? styles.clearFallback}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
        >
          <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // No layout by default — sites without an explicit clear-button style
  // (rewards/approvals) previously rendered a bare Pressable.
  clearFallback: {},
});
