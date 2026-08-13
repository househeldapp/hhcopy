import React from 'react';
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing } from '../../constants';
import { Text } from '../ui';

/**
 * One bullet of the COPPA disclosure.
 *
 * Extracted so the full notice (`CoppaNoticeBody`) and the consent-screen
 * summary (`CoppaNoticeSummary`) render the same item identically. They carry
 * different SETS of bullets on purpose; they must not also look different,
 * because a parent who taps through from the summary to the full notice should
 * recognise the text they just read.
 */
export function CoppaBullet({ text, compact }: { text: string; compact: boolean }) {
  return (
    <View style={styles.bulletRow}>
      {/* Decorative: the glyph carries no information a screen reader needs, and
          announcing "bullet" before each of 22 items is noise. */}
      <Text
        variant={compact ? 'caption' : 'body'}
        color={Colors.primary}
        style={styles.bulletDot}
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        •
      </Text>
      <Text
        variant={compact ? 'caption' : 'bodySmall'}
        color={compact ? Colors.textSecondary : undefined}
        style={styles.bulletText}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bulletRow: { flexDirection: 'row', marginBottom: Spacing.xxs },
  bulletDot: {
    width: Spacing.smPlus,
    textAlign: 'center',
  },
  bulletText: { flex: 1 },
});
