import React from 'react';
import { View, StyleSheet } from 'react-native';

import { Spacing } from '../../constants';
import { COPPA_NOTICE_INTRO, COPPA_SUMMARY_BULLETS } from '../../constants/coppaNotice';
import { CoppaBullet } from './CoppaBullet';
import { Text } from '../ui';

/**
 * The COPPA disclosure SUBSET rendered above the consent checkboxes on
 * `/(setup)/account`.
 *
 * ★ Counsel approved a summary here, paired with a one-tap route to the
 * complete notice, on the explicit position that the summary is defensible
 * ONLY because the full notice is one tap away. That makes the two links
 * beneath this block load-bearing, not decorative — see `account.tsx`.
 *
 * ★ Every string rendered here comes from `src/constants/coppaNotice.ts` by
 * reference. This component contains no disclosure prose of its own and must
 * never acquire any: a summary of a legal notice that is typed rather than
 * selected is a new legal notice.
 *
 * It carries the full enumeration of what is collected — §312.4(c)'s core
 * requirement, and the thing the parent is ticking the box against — plus the
 * no-sale and retention lines. The seven processors and the remaining use and
 * rights bullets live on `/(auth)/direct-notice`.
 *
 * ★ REVERT PATH: if App Review objects to the summary, swap this component for
 * `<CoppaNoticeBody variant="compact" />` in `app/(setup)/account.tsx`. That
 * is the whole revert — the compact variant is still there, and the surrounding
 * card, links and consent wiring do not move. Keep it that cheap.
 */
export function CoppaNoticeSummary() {
  return (
    <View>
      <Text variant="caption" style={styles.lede}>
        {COPPA_NOTICE_INTRO}
      </Text>
      <View>
        {COPPA_SUMMARY_BULLETS.map(text => (
          <CoppaBullet key={text} text={text} compact />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  lede: { marginBottom: Spacing.xs },
});
