/**
 * ScreenFooter — the single owner of a bottom CTA's safe-area inset
 * (#463 pattern landed once, KEYBOARD_DONE_APPWIDE_RECON §3-B).
 *
 * Keyboard up → drop the home-indicator inset so the CTA sits snug above
 * the keyboard (no ~34pt dead band). Keyboard down → own insets.bottom.
 */
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { ScreenFooter } from '../../src/components/ui/ScreenFooter';
import { Spacing } from '../../src/constants';
import { useKeyboardVisible } from '../../src/hooks/useKeyboardVisible';

jest.mock('../../src/hooks/useKeyboardVisible');
const mockKeyboardVisible = useKeyboardVisible as jest.MockedFunction<typeof useKeyboardVisible>;

const INSETS = { top: 59, bottom: 34, left: 0, right: 0 };

// The global jest.setup mock returns zero insets (jsdom can't measure);
// give this suite a notched-device bottom inset so the conditional is real.
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

function renderFooter() {
  render(
    <ScreenFooter testID="footer" style={{ paddingHorizontal: Spacing.md }}>
      <Text>Continue</Text>
    </ScreenFooter>
  );
  return screen.getByTestId('footer');
}

const flatPadding = (node: ReturnType<typeof renderFooter>) => {
  const style = Array.isArray(node.props.style)
    ? Object.assign({}, ...node.props.style.flat())
    : node.props.style;
  return style.paddingBottom;
};

describe('ScreenFooter — keyboard-aware bottom inset', () => {
  it('owns insets.bottom while the keyboard is down', () => {
    mockKeyboardVisible.mockReturnValue(false);
    expect(flatPadding(renderFooter())).toBe(INSETS.bottom + Spacing.xs);
  });

  it('drops the inset while the keyboard is up (no dead band above the keyboard)', () => {
    mockKeyboardVisible.mockReturnValue(true);
    expect(flatPadding(renderFooter())).toBe(Spacing.xs);
  });
});
