import React from 'react';
import { View, StyleSheet } from 'react-native';

import { Colors, Spacing } from '../../constants';
import { COPPA_NOTICE_SECTIONS } from '../../constants/coppaNotice';
import { Text } from '../ui';

/**
 * Renders the COPPA direct notice from the single shared source.
 *
 * Used by BOTH disclosure surfaces — the inline block above the consent
 * checkboxes on `/(setup)/account` and the standalone screen at
 * `/(auth)/direct-notice`. Neither owns any notice text of its own, which is
 * what makes drift structurally impossible rather than merely discouraged.
 *
 * Only the type scale differs between them:
 *   - `full`    — the standalone screen (h4 section titles, bodySmall bullets).
 *   - `compact` — the inline block inside the signup form, which sits at caption
 *                 scale so the notice does not visually swallow the form.
 *
 * Content is identical in both, and `CoppaNoticeParity.test.tsx` asserts that.
 */
export type CoppaNoticeVariant = 'full' | 'compact';

interface Props {
  variant?: CoppaNoticeVariant;
}

export function CoppaNoticeBody({ variant = 'full' }: Props) {
  const compact = variant === 'compact';

  return (
    <View>
      {COPPA_NOTICE_SECTIONS.map(section => (
        <View key={section.title} style={compact ? styles.sectionCompact : styles.section}>
          <Text
            variant={compact ? 'bodySmall' : 'h4'}
            weight={compact ? 'semiBold' : undefined}
            style={styles.sectionTitleSpacing}
          >
            {section.title}
          </Text>
          <View>
            {section.bullets.map(text => (
              <Bullet key={text} text={text} compact={compact} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

function Bullet({ text, compact }: { text: string; compact: boolean }) {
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
  section: { marginBottom: Spacing.md },
  sectionCompact: { marginBottom: Spacing.sm },
  sectionTitleSpacing: {
    marginBottom: Spacing.xs,
  },
  bulletRow: { flexDirection: 'row', marginBottom: 4 },
  bulletDot: {
    width: 16,
    textAlign: 'center',
  },
  bulletText: { flex: 1 },
});
