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
