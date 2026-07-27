/**
 * Avatar selection-ring clip (Edit Profile — post-#548 device confirm).
 *
 * Diagnosis: the black ring on the SELECTED color swatch (borderWidth 3 +
 * 1.1× scale) was flat-cut at the grid boundary. The swatch grid FlatList
 * is a UIScrollView (clipsToBounds on iOS) and edge cells sat flush against
 * its bounds, so the scaled swatch's ±2.6px overflow — the ring — got
 * clipped. #548's preview clip wrapper holds NO ring; the ring lives on the
 * swatch, and the clip that cut it was the FlatList itself.
 *
 * Pinned here: (1) the grid content is inset by MORE than the scale
 * overflow, so the ring can never reach the clipping bounds; (2) the
 * ring-bearing swatch has no overflow:'hidden' (project rule); (3) the
 * preview clip stays ring-free — photo crop clean, ring never under a clip.
 */
import { render, screen } from '@testing-library/react-native';
import { View, FlatList, StyleSheet } from 'react-native';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'p1' }),
  useNavigation: () => ({ addListener: jest.fn(() => jest.fn()) }),
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(() => Promise.resolve({ granted: true })),
  launchCameraAsync: jest.fn(() => Promise.resolve({ canceled: true })),
  launchImageLibraryAsync: jest.fn(() => Promise.resolve({ canceled: true })),
}));

import EditProfile from '../../app/(app)/profile/edit';
import { useProfileStore } from '../../src/stores';
import { Colors } from '../../src/constants';
import type { Profile } from '../../src/types';

// Mark — the device-confirmed case: color-initial avatar, purple from the
// 16-swatch palette (#8B5CF6), no photo.
const mark = {
  id: 'p1',
  name: 'Mark',
  role: 'member',
  avatarUrl: null,
  avatarColor: '#8B5CF6',
  dateOfBirth: '2015-01-01',
  totalXp: 0,
  currentLevel: 1,
  pointsBalance: 0,
  earnedToday: 0,
  isActive: true,
  coppaConsentGiven: true,
  notificationsEnabled: true,
  pin: null,
  hasPinSet: false,
} as Profile;

// The geometry that caused the clip: 52px cell, 1.1× selected scale.
const CELL = 52;
const SELECTED_SCALE = 1.1;
const SCALE_OVERFLOW = (CELL * SELECTED_SCALE - CELL) / 2; // 2.6px per side

const flattenAll = (style: unknown) => StyleSheet.flatten(style as never) ?? {};

// Pressable doesn't survive as a matchable type in the host tree — walk the
// rendered JSON and collect every node's flattened style instead.
type JsonNode = { props?: { style?: unknown }; children?: JsonNode[] | null } | null;
const collectStyles = (
  node: JsonNode | JsonNode[],
  acc: Record<string, unknown>[] = []
): Record<string, unknown>[] => {
  if (!node) return acc;
  if (Array.isArray(node)) {
    node.forEach(n => collectStyles(n, acc));
    return acc;
  }
  if (node.props?.style) acc.push(flattenAll(node.props.style) as Record<string, unknown>);
  if (node.children) collectStyles(node.children, acc);
  return acc;
};

beforeEach(() => {
  useProfileStore.setState({ profiles: [mark] });
});

describe('Edit Profile — avatar selection ring vs clip', () => {
  it('renders the color-initial variant for the profile under test', () => {
    render(<EditProfile />);
    expect(screen.getByText('M')).toBeTruthy();
  });

  it('insets the swatch grid beyond the selected-ring scale overflow', () => {
    render(<EditProfile />);
    const grid = screen.UNSAFE_getByType(FlatList);
    const content = flattenAll(grid.props.contentContainerStyle) as { padding?: number };
    // The FlatList clips to its bounds; the inset must exceed the scaled
    // swatch's overflow or edge cells lose the ring again.
    expect(content.padding ?? 0).toBeGreaterThan(SCALE_OVERFLOW);
  });

  it('draws the selection ring on a container with NO overflow hidden', () => {
    render(<EditProfile />);
    const swatchStyles = collectStyles(screen.toJSON() as JsonNode);
    const selected = swatchStyles.find(
      s => s.backgroundColor === mark.avatarColor && !!s.borderWidth
    );
    expect(selected).toBeTruthy();
    expect(selected?.borderColor).toBe(Colors.textPrimary);
    expect(selected?.overflow).toBeUndefined();
  });

  it('keeps the #548 preview clip ring-free (photo crop clean, no ring under a clip)', () => {
    render(<EditProfile />);
    const clipStyles = screen
      .UNSAFE_getAllByType(View)
      .map(v => flattenAll(v.props.style) as Record<string, unknown>)
      .filter(s => s.overflow === 'hidden');
    // The #548 circular crop wrapper is still in place…
    expect(clipStyles.length).toBeGreaterThan(0);
    // …and no clipping container carries a border ring.
    for (const s of clipStyles) {
      expect(s.borderWidth ?? 0).toBe(0);
    }
  });
});
