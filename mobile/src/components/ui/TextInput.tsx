import React, { useState } from 'react';
import {
  View,
  TextInput as RNTextInput,
  Text,
  Pressable,
  StyleSheet,
  KeyboardTypeOptions,
  ReturnKeyTypeOptions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { useKeyboardDoneBarHandlers } from '../../stores/keyboardBarStore';

// Numeric keypads have no Return "Done" and keep their own native accessory
// (PointStepper etc.), so text fields drive the shared <KeyboardDoneBar> and
// numeric ones opt out — the two never coexist.
const NUMERIC_KEYBOARDS = ['numeric', 'number-pad', 'decimal-pad', 'phone-pad'];

interface TextInputProps {
  label?: string;
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  error?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  multiline?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  maxLength?: number;
  // iOS-only — pairs the input with a sibling <KeyboardDoneAccessory>
  // sharing the same nativeID so numeric keyboards get a Done button.
  inputAccessoryViewID?: string;
  // QA-1 item 9: default single-line inputs to a "Done" return key so the
  // keyboard dismisses cleanly on submit. Multiline inputs keep the
  // platform default newline behavior so users can format descriptions.
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
  // Passthrough so callers can drive a focus-scoped <KeyboardDoneBar> for
  // multiline inputs (which have no iOS Return "Done" key).
  onFocus?: () => void;
  onBlur?: () => void;
}

export const TextInput: React.FC<TextInputProps> = ({
  label,
  value,
  onChangeText,
  placeholder,
  error,
  secureTextEntry = false,
  keyboardType,
  multiline = false,
  autoCapitalize,
  maxLength,
  inputAccessoryViewID,
  returnKeyType,
  onSubmitEditing,
  onFocus,
  onBlur,
}) => {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const togglePasswordVisibility = () => {
    setIsPasswordVisible(prev => !prev);
  };

  // Text inputs drive the shared <KeyboardDoneBar>; numeric ones (and inputs
  // that already supply their own native accessory) opt out. Composed with
  // any caller-supplied onFocus/onBlur below.
  const drivesBar = !inputAccessoryViewID && !NUMERIC_KEYBOARDS.includes(keyboardType ?? 'default');
  const barHandlers = useKeyboardDoneBarHandlers(drivesBar);
  const handleFocus = () => {
    barHandlers.onFocus();
    onFocus?.();
  };
  const handleBlur = () => {
    barHandlers.onBlur();
    onBlur?.();
  };

  return (
    <View style={styles.container}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.inputContainer,
          multiline && styles.multilineContainer,
          error ? styles.inputError : null,
        ]}
      >
        <RNTextInput
          style={[styles.input, multiline && styles.multilineInput]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.textTertiary}
          secureTextEntry={secureTextEntry && !isPasswordVisible}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize ?? 'none'}
          maxLength={maxLength}
          multiline={multiline}
          numberOfLines={multiline ? 3 : 1}
          textAlignVertical={multiline ? 'top' : 'center'}
          inputAccessoryViewID={inputAccessoryViewID}
          returnKeyType={returnKeyType ?? (multiline ? 'default' : 'done')}
          onSubmitEditing={onSubmitEditing}
          onFocus={handleFocus}
          onBlur={handleBlur}
        />
        {secureTextEntry ? (
          <Pressable onPress={togglePasswordVisibility} style={styles.eyeButton} hitSlop={8}>
            <Ionicons
              name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={Colors.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  label: {
    ...Typography.bodySmall,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: BorderRadius.sm,
    paddingHorizontal: Spacing.sm,
  },
  inputError: {
    borderColor: Colors.error,
  },
  input: {
    flex: 1,
    height: '100%',
    ...Typography.body,
    color: Colors.textPrimary,
    paddingVertical: Spacing.xs,
  },
  eyeButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  multilineContainer: {
    height: 96,
    alignItems: 'flex-start',
  },
  multilineInput: {
    height: 80,
    paddingTop: 8,
  },
  errorText: {
    ...Typography.bodySmall,
    color: Colors.error,
    marginTop: 4,
  },
});
