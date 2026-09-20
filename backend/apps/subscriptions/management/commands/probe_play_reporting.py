"""Probe the Play Developer API credential WITHOUT reporting anything.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md` §9.

★ Why this exists. No real transaction can be reported until the external
content links programme is approved and a device mints a real
`externalTransactionToken`. But the two things most likely to be wrong — the
credential and the Play Console grant — are testable today, and they are
testable WITHOUT creating anything, because `externaltransactions.get` on an id
that does not exist still has to authenticate and authorise first.

The whole diagnostic is the status code:

  * **404** — the credential works AND the Play Console grant is in place.
    Google looked for the transaction and did not find it. This is the PASS.
  * **403** — authenticated, but not authorised for this listing. Near-always
    the missing Play Console → Users and permissions grant for the service
    account, NOT an IAM/GCP problem. Two grant systems must both be satisfied
    and only this one is easy to forget.
  * **401** — the credential itself is bad: wrong key, revoked key, or a clock
    far enough out to invalidate the signed JWT.
  * **400** — reached the API and it disliked the request; the probe id is
    deliberately format-legal so this should not happen, and if it does it is
    worth reading rather than dismissing.

★ Read-only by construction. This command calls only `get`, never `create`, so
there is no way for it to file a financial report by accident.
"""

from __future__ import annotations

from django.core.management.base import BaseCommand

from apps.subscriptions.play_client import build_play_reporting_client

# Format-legal (1-63 chars of [a-zA-Z0-9_-]) so that a 400 means something real
# rather than "you sent a malformed id". Self-describing so that anyone who
# finds it in a Google-side log knows what it was.
PROBE_TRANSACTION_ID = "househeld-credential-probe-does-not-exist"


class Command(BaseCommand):
    help = "Check the Play reporting credential and Console grant (read-only; reports nothing)."

    def handle(self, *args, **options) -> None:
        client = build_play_reporting_client()
        if client is None:
            self.stdout.write(
                self.style.WARNING(
                    "PLAY_REPORTING_SERVICE_ACCOUNT_JSON is not set — nothing to probe. "
                    "This is the expected state in dev and CI."
                )
            )
            return

        self.stdout.write(f"package: {client._package_name}")  # noqa: SLF001 — diagnostic output
        self.stdout.write(f"probing GET externalTransactions/{PROBE_TRANSACTION_ID} ...")

        status, body = client.get_transaction(PROBE_TRANSACTION_ID)

        # Trimmed: Google's error bodies are verbose and the useful part is at
        # the front. Nothing secret is in them, but there is no reason to page
        # a full HTML error through a scheduler log either.
        self.stdout.write(f"HTTP {status}")
        self.stdout.write(body[:600])

        if status == 404:
            self.stdout.write(
                self.style.SUCCESS(
                    "PASS — 404 means the credential authenticated AND the Play Console grant is in place. "
                    "Google looked for this transaction and did not find it, which is correct."
                )
            )
        elif status == 403:
            self.stdout.write(
                self.style.ERROR(
                    "FAIL — 403. Authenticated, but not authorised for this listing. Check Play Console → "
                    "Users and permissions: the service account needs a grant there, separately from GCP IAM."
                )
            )
        elif status == 401:
            self.stdout.write(
                self.style.ERROR(
                    "FAIL — 401. The credential itself was rejected: wrong or revoked key, or significant "
                    "clock skew on this dyno."
                )
            )
        else:
            self.stdout.write(
                self.style.WARNING(
                    f"INCONCLUSIVE — HTTP {status} is not one of the three expected outcomes; read the body above."
                )
            )
