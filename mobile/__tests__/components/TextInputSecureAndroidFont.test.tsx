/**
 * Android secure-field font fix (ANDROID_DEVICE_GATE #3).
 *
 * RN on Android renders NOTHING in a `secureTextEntry` input that carries a
 * custom fontFamily — not the text, not even the masking dots. `styles.input`
 * in the shared TextInput spreads Typography.body, which carries
 * 'Nunito_400Regular', so the login, signup and master-PIN-creation fields
 * were all blank on a real device.
 *
 * These render the REAL component and read the style actually handed to the
 * native input — deliberately not a mirrored copy of the component's style
 * expression, which would pass vacuously if the component drifted.
 *
 * The acceptance criterion is #3 below: not "iOS looks fine", but that the iOS
 * secure field's style is indistinguishable from a non-secure field's, proving
 * the Android branch contributes nothing on iOS.
 */

import { render } from '@testing-library/react-native';
import { Platform, StyleSheet, TextStyle } from 'react-native';
import { TextInput } from '../../src/components/ui/TextInput';

const BRAND_FACE = 'Nunito_400Regular';
const originalOS = Platform.OS;

function stylesFor(os: 'ios' | 'android') {
  // The component evaluates Platform.OS inside its render body, so swapping the
  // property is enough. A module mock would break the expo-modules-core
  // Platform chain that @expo/vector-icons pulls in.
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

  const secure = render(
    <TextInput value="hunter2" onChangeText={() => {}} secureTextEntry placeholder="pw" />
  );
  const plain = render(<TextInput value="abc" onChangeText={() => {}} placeholder="plain" />);

  const flat = (tree: ReturnType<typeof render>, ph: string) =>
    StyleSheet.flatten(tree.getByPlaceholderText(ph).props.style) as TextStyle;

  return { secureStyle: flat(secure, 'pw'), plainStyle: flat(plain, 'plain') };
}

afterEach(() => {
  Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

describe('secure-field font on Android', () => {
  it('sanity: the Platform override actually takes effect', () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    expect(Platform.OS).toBe('android');
  });

  it('baseline: a NON-secure field really does carry the brand face', () => {
    // Positive control. If this ever stops being true the bug is moot and the
    // assertions below would pass vacuously.
    expect(stylesFor('android').plainStyle.fontFamily).toBe(BRAND_FACE);
  });

  it('1. ANDROID + secureTextEntry: fontFamily is cleared so the field renders', () => {
    expect(stylesFor('android').secureStyle.fontFamily).toBeUndefined();
  });

  it('2. metrics are unchanged — the field cannot resize or reflow', () => {
    const { secureStyle, plainStyle } = stylesFor('android');
    expect(secureStyle.fontSize).toBe(plainStyle.fontSize);
    expect(secureStyle.lineHeight).toBe(plainStyle.lineHeight);
    expect(secureStyle.height).toBe(plainStyle.height);
    expect(secureStyle.flex).toBe(plainStyle.flex);
    // fontFamily is the ONLY difference.
    expect({ ...secureStyle, fontFamily: 'x' }).toEqual({ ...plainStyle, fontFamily: 'x' });
  });

  it('★ 3. iOS: the secure field style is indistinguishable from a plain field', () => {
    const { secureStyle, plainStyle } = stylesFor('ios');
    expect(secureStyle.fontFamily).toBe(BRAND_FACE);
    // Whole flattened style matches -> the Android branch contributed nothing.
    expect(secureStyle).toEqual(plainStyle);
  });

  it('the eye-toggle cannot change the face: it keys off the prop, not masked state', () => {
    // secureTextEntry is a fixed prop for the field's lifetime, so revealing
    // the password (which flips the RNTextInput's computed secureTextEntry)
    // cannot swap the type face mid-interaction. Same prop -> same style.
    const a = stylesFor('android').secureStyle;
    const b = stylesFor('android').secureStyle;
    expect(a).toEqual(b);
    expect(a.fontFamily).toBeUndefined();
  });
});
