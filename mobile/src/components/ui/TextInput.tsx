import React, { useId, useState } from 'react';
import {
  View,
  TextInput as RNTextInput,
  Text,
  Pressable,
  Platform,
  StyleSheet,
  KeyboardTypeOptions,
  ReturnKeyTypeOptions,
  StyleProp,
  TextStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Typography, Spacing, BorderRadius } from '../../constants';
import { KeyboardDoneAccessory } from './KeyboardDoneAccessory';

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
  // iOS-only — pairs the input with a caller-rendered <KeyboardDoneAccessory>
  // of the same nativeID. When omitted, the wrapper mints its own per-instance
  // accessory (the app-wide default — see KEYBOARD_DONE_APPWIDE_RECON).
  inputAccessoryViewID?: string;
  // Defaults to the platform return key. Single-line fields deliberately do
  // NOT default to 'done' — the Done affordance is the attached accessory
  // bar, not the return key (Leke 2026-07-10, #470 revert).
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  // Bare mode: render ONLY the RNTextInput + its Done accessory, no
  // label/container/error chrome — for call sites with bespoke visual
  // treatment (search rows, form textareas). Keeps every text input behind
  // this one component so the keyboard-Done wall holds (recon §5).
  bare?: boolean;
  style?: StyleProp<TextStyle>;
  autoFocus?: boolean;
  editable?: boolean;
  numberOfLines?: number;
  autoCorrect?: boolean;
  textAlignVertical?: 'auto' | 'top' | 'bottom' | 'center';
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
  bare = false,
  style,
  autoFocus,
  editable,
  numberOfLines,
  autoCorrect,
  textAlignVertical,
}) => {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const togglePasswordVisibility = () => {
    setIsPasswordVisible(prev => !prev);
  };

  // EVERY input carries an iOS Done bar attached to the keyboard, one
  // accessory per instance via useId() — never shared, so the RN ≥0.76
  // shared-ID focus-move regression (facebook/react-native#47865) cannot
  // apply, and focus-moves always swap accessory→accessory, closing the
  // #23305 lingering-accessory window that stacked double bars (recon §2).
  // Callers that supply their own inputAccessoryViewID render their own.
  const ownAccessoryId = useId();
  const mintsAccessory = !inputAccessoryViewID;
  const accessoryId = inputAccessoryViewID ?? ownAccessoryId;

  // ANDROID SECURE-FIELD FONT: RN on Android renders NOTHING in a
  // secureTextEntry input that carries a custom fontFamily — not the text, not
  // even the masking dots. styles.input spreads Typography.body, which carries
  // 'Nunito_400Regular', so every password field was blank on Android
  // (ANDROID_DEVICE_GATE #3). Dropping the face restores rendering.
  //
  // Keyed off the secureTextEntry PROP, not the computed masked state on the
  // RNTextInput below: that value flips when the eye toggle reveals the
  // password, and keying off it would swap the type face mid-interaction.
  // The prop is fixed for the field's lifetime, so the face never changes
  // while the user is in the field. Only fontFamily is overridden — fontSize
  // and lineHeight stay as Typography.body, so the row's height is set by the
  // fixed lineHeight (container minHeight 48) and nothing reflows on the swap.
  //
  // Applied LAST so it cannot be re-broken by a caller-supplied fontFamily.
  // On iOS this branch is never taken and `inputStyle` is passed through by
  // identity — the style value is exactly what it was before this change.
  const inputStyle = bare ? style : [styles.input, multiline && styles.multilineInput, style];
  const resolvedInputStyle =
    Platform.OS === 'android' && secureTextEntry
      ? [inputStyle, styles.androidSecureFont]
      : inputStyle;

  const input = (
    <RNTextInput
      style={resolvedInputStyle}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={Colors.textTertiary}
      secureTextEntry={secureTextEntry && !isPasswordVisible}
      keyboardType={keyboardType}
      // Bare call sites keep the RN platform default ('sentences') unless
      // they pass a value — matching their pre-conversion raw inputs.
      autoCapitalize={autoCapitalize ?? (bare ? undefined : 'none')}
      maxLength={maxLength}
      multiline={multiline}
      numberOfLines={numberOfLines ?? (multiline ? 3 : 1)}
      textAlignVertical={textAlignVertical ?? (multiline ? 'top' : 'center')}
      inputAccessoryViewID={accessoryId}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
      onFocus={onFocus}
      onBlur={onBlur}
      autoFocus={autoFocus}
      editable={editable}
      autoCorrect={autoCorrect}
    />
  );

  const accessory = mintsAccessory ? <KeyboardDoneAccessory nativeID={ownAccessoryId} /> : null;

  if (bare) {
    return (
      <>
        {input}
        {accessory}
      </>
    );
  }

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
        {input}
        {secureTextEntry ? (
          <Pressable
            onPress={togglePasswordVisibility}
            style={styles.eyeButton}
            hitSlop={8}
            // Sweep S-02: was unlabelled — read out as the eye glyph.
            accessibilityRole="button"
            accessibilityLabel={isPasswordVisible ? 'Hide' : 'Show'}
          >
            <Ionicons
              name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={Colors.textSecondary}
              accessibilityElementsHidden
              importantForAccessibility="no"
            />
          </Pressable>
        ) : null}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {accessory}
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
    // minHeight, not height: at large Text Sizes the field grows with its text
    // instead of clipping the value/placeholder.
    minHeight: 48,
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
    alignSelf: 'stretch',
    ...Typography.body,
    color: Colors.textPrimary,
    paddingVertical: Spacing.xs,
  },
  // Android-only: clear the custom face so a secure field renders at all.
  // `undefined` (not a hardcoded 'Roboto') hands the choice back to the
  // platform, which matters on OEM skins that ship their own system face.
  androidSecureFont: {
    fontFamily: undefined,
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
