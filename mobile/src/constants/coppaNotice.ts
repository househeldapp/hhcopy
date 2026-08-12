/**
 * The COPPA direct notice — ONE source, rendered on two surfaces.
 *
 * §312.4(c) contemplates a direct notice that states the items of personal
 * information collected AND links to the fuller privacy policy. So the
 * specifics belong IN the notice, with the policy a link away — which means the
 * notice has to be physically present above the consent checkbox on
 * `/(setup)/account`, not one tap away behind it.
 *
 * That leaves two surfaces carrying the same disclosure: the inline block on
 * `/(setup)/account` and the standalone read-only screen at
 * `/(auth)/direct-notice`. Two hand-maintained copies is exactly how
 * "DigitalOcean on one surface, Bucketeer on another" happened, and how the
 * inline block came to name 2 of 9 collected items and 0 of 7 processors while
 * this list named all of them. Hence: both render from the arrays below, and
 * `CoppaNoticeParity.test.tsx` fails if either surface drops an item.
 *
 * ★ EVERY STRING HERE IS EXISTING APPROVED TEXT, moved verbatim out of
 * `app/(auth)/direct-notice.tsx`. Counsel's decisions are reflected in the
 * published iubenda policy and in that screen's wording. Do NOT draft new
 * disclosure prose here — restructuring approved text is fine, inventing claims
 * is not. Adding a processor or a collected item is a policy change: it belongs
 * in iubenda first, and the parity test will force it onto both surfaces.
 *
 * ★ The retention line is asserted byte-for-byte by
 * `DirectNoticeDisclosure.test.tsx`. It is accurate — `purge_old_data` runs
 * daily at 00:00 UTC on the Heroku Scheduler — and must not be softened by
 * anyone acting on a stale sweep doc.
 */

export interface CoppaNoticeSection {
  title: string;
  bullets: string[];
}

/** Heading and lede of the standalone notice screen. */
export const COPPA_NOTICE_TITLE = 'Parent Notice Required';

export const COPPA_NOTICE_INTRO =
  'Federal law (COPPA) requires us to tell you what data we collect about children under 13 before you consent.';

/**
 * The seven processors named in the published iubenda privacy policy. Kept as a
 * separate export so tests can assert the set without parsing prose; the
 * rendered bullets live in `COPPA_NOTICE_SECTIONS` below.
 */
export const COPPA_PROCESSOR_NAMES = [
  'Heroku (Salesforce)',
  'Bucketeer (AWS S3)',
  'Vercel',
  'Expo Push',
  'Resend',
  'Sentry',
  'Stripe',
] as const;

/** Pinned separately because a stale sweep doc must never soften it. */
export const COPPA_RETENTION_BULLET =
  'Data is retained only as long as needed, then automatically purged.';

/**
 * §312.4(c) pairs the notice with a route to the fuller policy, so this label
 * now appears on BOTH surfaces and is shared for the same reason the bullets
 * are. Existing approved string, lifted verbatim from the standalone screen.
 */
export const COPPA_POLICY_LINK_LABEL = 'Read the full Privacy Policy →';

export const COPPA_NOTICE_SECTIONS: CoppaNoticeSection[] = [
  {
    title: 'What we collect',
    bullets: [
      "Your child's name, avatar, and date of birth.",
      'Chores assigned and completed, with optional photo proof.',
      'XP, level, badges, streaks, and points balance.',
      'Allowance amount, if you set one for them.',
      'A profile PIN, if you set one — stored hashed, never in readable form.',
      'Push notification token (if enabled on this device).',
      // Folded rather than enumerated: has_seen_notification_prompt,
      // notification_prompt_count and notification_prompt_dismissed_at are all
      // the same kind of fact, and listing each one buries the items a parent
      // actually cares about.
      'Basic app-usage settings, such as whether notification prompts have been shown.',
    ],
  },
  {
    title: 'How we use it',
    bullets: [
      "To run the HouseHeld service and display your child's profile to the family.",
      'To track progress across chores, rewards, and allowance.',
      'To send push notifications (only if enabled).',
      "We never sell your child's data. We never use it for behavioral advertising.",
    ],
  },
  {
    title: 'Third parties that process this data',
    // All seven match the published iubenda privacy policy. Production storage
    // is Bucketeer (AWS S3) — backend config/settings/prod.py uses
    // S3Boto3Storage with BUCKETEER_AWS_* credentials.
    bullets: [
      'Heroku (Salesforce) — hosts the HouseHeld backend and database (integral to the service).',
      'Bucketeer (AWS S3) — stores chore proof photos (integral to the service).',
      'Vercel — hosts the payment return pages used during signup (integral to the service).',
      'Expo Push — delivers notifications (integral if notifications enabled).',
      'Resend — sends transactional email to the parent, such as password resets (operational).',
      'Sentry — server-side error tracking (operational).',
      "Stripe — parental identity verification and (if you subscribe) billing. Stripe never receives your child's data.",
    ],
  },
  {
    title: 'Your rights as parent',
    bullets: [
      'Review or download everything we have about your child at any time.',
      "Delete your child's profile and all associated data.",
      'Withdraw consent; we will stop collecting new data immediately.',
      COPPA_RETENTION_BULLET,
    ],
  },
];

/** Flat list of every bullet on the notice — used by the parity test. */
export const COPPA_NOTICE_ALL_BULLETS: string[] = COPPA_NOTICE_SECTIONS.flatMap(s => s.bullets);
