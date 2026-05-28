import { useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';

// This test exercises the exact loading-state pattern used by the Approvals
// screen (mobile/app/(admin)/approvals/index.tsx) for chore-proof photos:
//   - per-URL boolean Record<string, boolean>
//   - onLoadStart → set true   → spinner shows
//   - onLoadEnd   → set false  → spinner hides
//
// We use a minimal harness mirroring that pattern rather than importing
// ApprovalsScreen (which pulls expo-router, zustand stores, network calls,
// and PortalSafeModal — too heavy for a unit test of the spinner behavior).

function PhotoThumbHarness({ uri }: { uri: string }) {
  const [imageLoading, setImageLoading] = useState<Record<string, boolean>>({});
  return (
    <View>
      <Image
        testID="thumb"
        source={{ uri }}
        style={styles.thumb}
        onLoadStart={() => setImageLoading(prev => ({ ...prev, [uri]: true }))}
        onLoadEnd={() => setImageLoading(prev => ({ ...prev, [uri]: false }))}
      />
      {imageLoading[uri] && (
        <View testID="loading-overlay" style={styles.overlay}>
          <ActivityIndicator testID="spinner" size="small" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: { width: 56, height: 56 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
});

describe('Approvals photo loading state', () => {
  it('shows no spinner before the image starts loading', () => {
    render(<PhotoThumbHarness uri="https://s3/x.jpg" />);
    expect(screen.queryByTestId('loading-overlay')).toBeNull();
    expect(screen.queryByTestId('spinner')).toBeNull();
  });

  it('shows the spinner when the image fires onLoadStart', () => {
    render(<PhotoThumbHarness uri="https://s3/x.jpg" />);
    act(() => {
      screen.getByTestId('thumb').props.onLoadStart();
    });
    expect(screen.getByTestId('loading-overlay')).toBeTruthy();
    expect(screen.getByTestId('spinner')).toBeTruthy();
  });

  it('hides the spinner when the image fires onLoadEnd', () => {
    render(<PhotoThumbHarness uri="https://s3/x.jpg" />);
    act(() => {
      screen.getByTestId('thumb').props.onLoadStart();
    });
    expect(screen.getByTestId('loading-overlay')).toBeTruthy();
    act(() => {
      screen.getByTestId('thumb').props.onLoadEnd();
    });
    expect(screen.queryByTestId('loading-overlay')).toBeNull();
    expect(screen.queryByTestId('spinner')).toBeNull();
  });

  it('tracks per-URL loading independently (does not collide on one global flag)', () => {
    function MultiHarness() {
      const [imageLoading, setImageLoading] = useState<Record<string, boolean>>({});
      const uris = ['https://s3/a.jpg', 'https://s3/b.jpg'];
      return (
        <View>
          {uris.map((u, i) => (
            <View key={u}>
              <Image
                testID={`thumb-${i}`}
                source={{ uri: u }}
                onLoadStart={() => setImageLoading(p => ({ ...p, [u]: true }))}
                onLoadEnd={() => setImageLoading(p => ({ ...p, [u]: false }))}
              />
              {imageLoading[u] && <View testID={`overlay-${i}`} />}
            </View>
          ))}
        </View>
      );
    }
    render(<MultiHarness />);
    act(() => {
      screen.getByTestId('thumb-0').props.onLoadStart();
    });
    expect(screen.getByTestId('overlay-0')).toBeTruthy();
    expect(screen.queryByTestId('overlay-1')).toBeNull();
    act(() => {
      screen.getByTestId('thumb-0').props.onLoadEnd();
    });
    expect(screen.queryByTestId('overlay-0')).toBeNull();
  });
});
