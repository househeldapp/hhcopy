import React from 'react';
import { View, StyleSheet } from 'react-native';

import { Spacing } from '../../constants';
import { COPPA_NOTICE_SECTIONS } from '../../constants/coppaNotice';
import { Text } from '../ui';
import { CoppaBullet } from './CoppaBullet';

/**
 * Renders the COMPLETE COPPA direct notice from the single shared source.
 *
 * ★ This is the complete surface. `/(auth)/direct-notice` renders it and may
 * never be trimmed — every section, every bullet, all seven processors, the
 * retention line. The consent screen at `/(setup)/account` renders
 * `CoppaNoticeSummary` instead, a deliberate subset with this notice one tap
 * away. See `src/constants/coppaNotice.ts` for the rule and the revert path.
 *
 * Neither surface owns any notice text of its own, which is what makes drift
 * structurally impossible rather than merely discouraged.
 *
 * The `compact` variant is retained deliberately: it is what
 * `/(setup)/account` rendered before the summary, and keeping it is what makes
 * the revert a one-line swap if App Review objects to the summary. Do not
 * delete it as dead code.
 *
 *   - `full`    — the standalone screen (h4 section titles, bodySmall bullets).
 *   - `compact` — caption scale, for rendering inline inside the signup form.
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
              <CoppaBullet key={text} text={text} compact={compact} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: Spacing.md },
  sectionCompact: { marginBottom: Spacing.sm },
  sectionTitleSpacing: {
    marginBottom: Spacing.xs,
  },
});
