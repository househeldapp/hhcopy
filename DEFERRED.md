# Deferred Work

Tracks architectural debt and work items that have been intentionally deferred,
with the reasoning and resolution path for each.

## Dependabot vulnerability sweep — deferred (May 2026)

22 open Dependabot alerts, all in `mobile/package-lock.json`. Attempted via npm `overrides` block in May 2026 but the dev environment hit an unrelated `npm install` crash mid-attempt. None of the alerts represent active runtime risk to the deployed app.

Resolution path: when Expo SDK 55 lands and we do the corresponding upgrade, parent packages will pull patched transitives organically and most alerts will close without explicit action. At that point, re-evaluate any remaining alerts.

Known unresolved transitives: @xmldom/xmldom, lodash, picomatch, node-forge, yaml, brace-expansion, follow-redirects, uuid.
