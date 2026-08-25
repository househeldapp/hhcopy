/**
 * ProofPhotoViewer — full-screen viewer for chore-proof photos on the approvals
 * screen. QA-9 #5a/#5b.
 *
 * Rendered as an OVERLAY (absolute-fill View) INSIDE the chore-popup modal, not
 * as a separate modal. Two reasons:
 *   #5a — the chore detail is never closed, so closing the viewer returns to it
 *         (the old code closed the popup to open a root-level photo modal and
 *         never reopened it). No close→reopen flicker.
 *   nesting — avoids an iOS modal-over-modal (the QA-6 class) entirely; this is
 *         just a View layered over the popup within the same native window.
 *   #5b — prev/next across multiple submissions (ChoreInstance.photos is an
 *         array; the old modal only ever showed the one tapped uri).
 */
import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Spacing, BorderRadius } from '../../constants';
import { Text } from '../ui';

interface ProofPhotoViewerProps {
  photos: string[];
  initialIndex?: number;
  onClose: () => void;
}

export function ProofPhotoViewer({ photos, initialIndex = 0, onClose }: ProofPhotoViewerProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(photos.length - 1, 0))
  );
  const [loading, setLoading] = useState(false);
  // The overlay is an absolute fill inside PortalSafeModal's native window —
  // nothing between it and the window edge reserves the status bar, so the
  // old flat `top: Spacing.lg` (32) put the 40pt close circle at y=32..72,
  // straddling the status-bar row on every notched device. PortalSafeModal
  // mounts its own nested SafeAreaProvider inside the RNModal window (context
  // can't cross that boundary), so useSafeAreaInsets resolves correctly here.
  const insets = useSafeAreaInsets();

  if (photos.length === 0) return null;

  const uri = photos[index];
  const canPrev = index > 0;
  const canNext = index < photos.length - 1;
  const multi = photos.length > 1;

  return (
    <View style={styles.overlay}>
      {/* Tap the backdrop to dismiss. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

      <Pressable
        style={[styles.closeBtn, { top: insets.top + Spacing.sm }]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close photo"
      >
        <View style={styles.closeCircle}>
          <Ionicons name="close" size={24} color={Colors.white} />
        </View>
      </Pressable>

      <View style={styles.imageContainer} pointerEvents="box-none">
        <Image
          source={{ uri }}
          style={styles.image}
          resizeMode="contain"
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
        />
        {loading && (
          <View style={styles.loading} testID="proof-photo-loading">
            <ActivityIndicator size="large" color={Colors.white} />
          </View>
        )}
      </View>

      {multi && (
        <>
          <Pressable
            style={[styles.nav, styles.navLeft, !canPrev && styles.navDisabled]}
            onPress={() => canPrev && setIndex(i => i - 1)}
            disabled={!canPrev}
            accessibilityRole="button"
            accessibilityLabel="Previous photo"
          >
            <Ionicons name="chevron-back" size={28} color={Colors.white} />
          </Pressable>
          <Pressable
            style={[styles.nav, styles.navRight, !canNext && styles.navDisabled]}
            onPress={() => canNext && setIndex(i => i + 1)}
            disabled={!canNext}
            accessibilityRole="button"
            accessibilityLabel="Next photo"
          >
            <Ionicons name="chevron-forward" size={28} color={Colors.white} />
          </Pressable>
          <View style={styles.counter} pointerEvents="none">
            <Text variant="caption" color={Colors.white}>
              {`${index + 1} / ${photos.length}`}
            </Text>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  },
  closeBtn: {
    position: 'absolute',
    // top is applied inline from the safe-area inset — see the render.
    right: Spacing.md,
    zIndex: 2,
  },
  closeCircle: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.circle,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageContainer: {
    width: '90%',
    height: '70%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nav: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: BorderRadius.circle,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  navLeft: { left: Spacing.sm },
  navRight: { right: Spacing.sm },
  navDisabled: { opacity: 0.3 },
  counter: {
    position: 'absolute',
    bottom: Spacing.xl,
    alignSelf: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xxs,
    borderRadius: BorderRadius.sm,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
});
