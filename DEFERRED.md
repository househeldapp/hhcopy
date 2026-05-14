# Deferred Work

Tracks architectural debt and work items that have been intentionally deferred,
with the reasoning and resolution path for each.

## Dependabot vulnerability sweep — deferred (May 2026)

22 open Dependabot alerts, all in `mobile/package-lock.json`. Attempted via npm `overrides` block in May 2026 but the dev environment hit an unrelated `npm install` crash mid-attempt. None of the alerts represent active runtime risk to the deployed app.

Resolution path: when Expo SDK 55 lands and we do the corresponding upgrade, parent packages will pull patched transitives organically and most alerts will close without explicit action. At that point, re-evaluate any remaining alerts.

Known unresolved transitives: @xmldom/xmldom, lodash, picomatch, node-forge, yaml, brace-expansion, follow-redirects, uuid.

## kid_request profile context (PR α-1 A4 NOTE)

- Code: backend/apps/chores/views.py:200-204
- Current state: stopgap rejects admin-role spoofing; kid↔kid spoofing still possible
- Proper fix: per-profile PIN-context tokens (new /auth/verify-profile-pin/ endpoint,
  IsActiveKidProfile permission, separate frontend token storage)
- Risk if not fixed: low — chore requests pending parent approval before any state change

## QA_WEBHOOK_TOKEN configuration on Benmore Heroku deploy

- Status: Not configured on new app
- Impact: Feedback button silently rejects submissions (matches current prod behavior on Richard's app)
- Resolution: Retrieve from Benmore client portal admin (client.benmore.tech) when Leke has access, or ask Richard for the value from his Heroku config. Then run:
    `heroku config:set QA_WEBHOOK_TOKEN="..." --app <new-app>`
- Risk: Low — feedback button is a Benmore-internal QA tool, not a user-facing feature. Disabled state is acceptable for production.

## Audit gaps surfaced by Bryson's QA list (May 2026)

The audit-driven sweep (α/β/γ) didn't catch these three patterns. They are not bugs
in the strict sense — the code works as written — but they surface UX or
architectural issues the next-pass audit should enforce.

### 1. notify_admins() coverage on PENDING-status creation

- Surfaced by: Bryson #17 (reward redemption with requires_approval creates a
  PENDING redemption but never notifies any parent)
- Code: backend/apps/rewards/views.py:78-119 (RedemptionViewSet.create)
- Pattern violation: every backend mutation that creates a row in a PENDING /
  awaiting-approval state on a parent's behalf should call notify_admins().
  Compare to backend/apps/chores/views.py:381 which does this correctly for
  CHORE_PENDING.
- Audit checklist addition: when reviewing a new endpoint that introduces a
  PENDING-state row, verify a corresponding notify_admins() call exists in
  the same atomic block.
- Fix tracked in: PR δ-2 (Bryson cluster — notification + nav)

### 2. Tab-stack back-navigation semantics

- Surfaced by: Bryson #22 (chore detail back-nav always lands on home,
  regardless of which screen the user came from)
- Root cause: expo-router tab navigation — a route reached from a different
  tab's stack pops to the destination tab's stack root, not the source tab's
  stack. router.back() honours its own tab's history; cross-tab navigation
  doesn't survive.
- Pattern: any screen reachable from multiple entry points needs an explicit
  `?from=<path>` query param plus an onBack handler that prefers
  router.replace(from) over router.back() when from is set.
- Audit checklist addition: when a screen is referenced from two or more
  router.push call sites in different tab stacks, treat the back-nav as
  ambiguous and require explicit from-param handling.
- Fix tracked in: PR δ-2 (Bryson cluster — notification + nav)

### 3. Recurrence pattern model is over-specified

- Surfaced by: Bryson #10 (bi_weekly is redundant — Weekly + recurrence_interval=2
  expresses the same schedule)
- Code: backend/apps/chores/models.py Chore.RecurrencePattern enum +
  recurrence_interval field
- Architectural redundancy: bi_weekly carries no information that
  (weekly, interval=2) doesn't, but every instance generator, UI picker,
  and serialization step has to handle both. Daily / Weekly / Monthly /
  Custom + interval is the orthogonal axis Bryson proposed.
- Migration cost: collapsing bi_weekly into weekly + interval=2 is a
  data-only migration (no schema change beyond enum truncation). Touches
  the instance generator and frontend RecurrenceConfig component.
- Audit checklist addition: when reviewing enum-valued fields with a numeric
  interval companion, check whether any enum value duplicates
  (other_value, interval=N) semantics.
- Fix tracked in: PR δ-3 (Bryson cluster — scheduling overhaul)
