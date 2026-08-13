/**
 * The COPPA direct notice — ONE source, rendered on two surfaces.
 *
 * §312.4(c) contemplates a direct notice that states the items of personal
 * information collected AND links to the fuller privacy policy.
 *
 * ★ THE TWO SURFACES ARE NO LONGER IDENTICAL, AND THAT IS DELIBERATE:
 *
 *   - `/(auth)/direct-notice` is the COMPLETE notice. Every section, every
 *     bullet, all seven processors, the retention line. It may never be
 *     trimmed.
 *   - `/(setup)/account` renders a SUBSET — `COPPA_SUMMARY_BULLETS` below —
 *     above the consent checkboxes, with the complete notice one tap away. It
 *     may never be trimmed below that subset either.
 *
 * Counsel approved that split, on the position that the summary is defensible
 * only because the full notice is one tap away. If App Review objects, the
 * revert is one line in `app/(setup)/account.tsx`: swap `<CoppaNoticeSummary />`
 * back to `<CoppaNoticeBody variant="compact" />`. Nothing else has to move —
 * keep it that way.
 *
 * Two surfaces carrying the same disclosure is a drift risk, and this codebase
 * has already paid for it once: "DigitalOcean on one surface, Bucketeer on
 * another", and an inline block that came to name 2 of 9 collected items and 0
 * of 7 processors while this list named all of them. Hence: both surfaces
 * render from the arrays below — the summary is a SELECTION of the same
 * strings, never a re-typing of them — and `CoppaNoticeParity.test.tsx` fails
 * if either surface drops what its own contract requires.
 *
 * ★ EVERY STRING HERE IS EXISTING APPROVED TEXT, moved verbatim out of
 * `app/(auth)/direct-notice.tsx`. Counsel's decisions are reflected in the
 * published iubenda policy and in that screen's wording. Do NOT draft new
 * disclosure prose here — restructuring approved text is fine, inventing claims
 * is not. In particular `COPPA_SUMMARY_BULLETS` is assembled by REFERENCE from
 * the arrays below; it must never contain a hand-typed string, because a
 * hand-typed "summary" of a disclosure is a new disclosure. Adding a processor
 * or a collected item is a policy change: it belongs in iubenda first.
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
 * The items of personal information collected — §312.4(c)'s core requirement,
 * and the reason the summary on `/(setup)/account` exists at all. Named as its
 * own export so the summary can include the whole enumeration BY REFERENCE
 * instead of a condensed re-typing of it.
 */
export const COPPA_COLLECTION_BULLETS: string[] = [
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
];

/** Pinned separately for the same reason as retention: the summary carries it. */
export const COPPA_NO_SALE_BULLET =
  "We never sell your child's data. We never use it for behavioral advertising.";

/**
 * §312.4(c) pairs the notice with a route to the fuller policy, so this label
 * now appears on BOTH surfaces and is shared for the same reason the bullets
 * are. Existing approved string, lifted verbatim from the standalone screen.
 */
export const COPPA_POLICY_LINK_LABEL = 'Read the full Privacy Policy →';

export const COPPA_NOTICE_SECTIONS: CoppaNoticeSection[] = [
  {
    title: 'What we collect',
    bullets: COPPA_COLLECTION_BULLETS,
  },
  {
    title: 'How we use it',
    bullets: [
      "To run the HouseHeld service and display your child's profile to the family.",
      'To track progress across chores, rewards, and allowance.',
      'To send push notifications (only if enabled).',
      COPPA_NO_SALE_BULLET,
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

/**
 * ★ The subset rendered above the consent checkboxes on `/(setup)/account`.
 *
 * Every entry is a REFERENCE to a string defined above — there is not one
 * hand-typed sentence in this array, and there must never be one. A summary of
 * a legal disclosure that is typed rather than selected is a new disclosure,
 * and nobody on this side of the repo is allowed to write one.
 *
 * What it carries and why:
 *   - the full collection enumeration, so the summary names every item of
 *     personal information collected rather than name-and-date-of-birth. That
 *     enumeration is §312.4(c)'s core requirement and is the disclosure a
 *     parent is actually ticking the box against.
 *   - the no-sale / no-behavioral-advertising line, which is the single fact a
 *     parent is most likely to be deciding on.
 *   - the retention line, for the same reason it is pinned above.
 *
 * What it deliberately omits — and where the omitted material lives:
 *   - the seven processors and the remaining use/rights bullets, which stay on
 *     `/(auth)/direct-notice`, linked from directly beneath this block.
 *
 * `CoppaNoticeParity.test.tsx` asserts BOTH directions: the summary renders
 * these, and the account surface does NOT render the omitted bullets. The
 * negative half exists so a future well-meaning "fix" back to the full inline
 * text fails loudly instead of silently undoing counsel's decision.
 */
export const COPPA_SUMMARY_BULLETS: string[] = [
  ...COPPA_COLLECTION_BULLETS,
  COPPA_NO_SALE_BULLET,
  COPPA_RETENTION_BULLET,
];

/**
 * Bullets on the full notice that the summary deliberately does not carry.
 * Derived, never hand-listed, so it cannot fall out of step with either array.
 */
export const COPPA_SUMMARY_OMITTED_BULLETS: string[] = COPPA_NOTICE_ALL_BULLETS.filter(
  bullet => !COPPA_SUMMARY_BULLETS.includes(bullet)
);
