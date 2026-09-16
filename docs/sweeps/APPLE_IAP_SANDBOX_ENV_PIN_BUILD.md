# Apple IAP — sandbox environment pin + Restore control (Build)

**Scope:** Unblock the App Review device gate. A TestFlight (Sandbox) purchase is
rejected by the signed-transaction verifier, which is pinned to `Production`, so
entitlement is never written and the app never unlocks. Plumb the household down
to the verifier so the App Review exception applies at BOTH layers, and wire the
Restore Purchases control that currently has no UI surface.

**Status:** Scope locked by Leke (Option A, allow-list **and** window). Ready to
build. **Tier 2** — payments/entitlement, server-side verification of money state.
Full security checklist + tests required. Leke device-verifies.

**Branch:** off `develop`. PR → `develop`. No migration.

All references are `file:line` in `backend/` (Django) and `mobile/` (Expo).

---

## Diagnosis (settled — this is what we are fixing)

Production, household `f2a6f171-bed4-4700-b898-6312f43a93b3`:

```
POST /api/subscriptions/apple/sync/  → 400, 65 bytes  (×4, reproduced on relaunch)
is_entitled = False   apple_entitled = False   apple_expires_at = None
AppleNotification.objects.count() = 0
```

The 400 is `AssnVerificationError` carrying **`INVALID_ENVIRONMENT`**. Established
by elimination, not assumption:

- Only 2 of the 8 `VerificationStatus` members produce a 65-byte body
  (`46 + len(STATUS)`): `INVALID_CERTIFICATE` and `INVALID_ENVIRONMENT`. A
  malformed payload would be `VERIFICATION_FAILURE` at 66 — so the client is
  sending a well-formed, Apple-signed JWS.
- `INVALID_ENVIRONMENT` is the **last** check in
  `verify_and_decode_signed_transaction`, reached only after the chain verifies
  and the bundle id matches. Prod reports `roots_healthy() = True 'ok'`,
  `_bundle_id = 'com.benmore.househeld'`, `_environment = Environment.PRODUCTION`.
- Once the chain verifies, the outcome is deterministic: TestFlight transactions
  carry `environment = "Sandbox"`, the pin is `"Production"`, and the library
  compares them directly.

**The request dies one layer above the allow-list built to solve exactly this.**
`_sandbox_entitlement_allowed` / `_sandbox_window_open` live in `apple_entitled`
(`models.py:387-390`); execution never reaches them because
`verify_signed_transaction` raises first. Both layers were designed as
independent defences and only the inner one was ever taught about App Review.

Verified working and NOT the cause (so we don't re-litigate): window open
(`True`), allow-list hit (`True`), negative control (`False`).

---

## ★ §1 — The trap: plumbing the household ALONE opens the hole

This is the finding that changes the build, and it is not visible from the
endpoint. **`to_verified_transaction` does not read the transaction's
environment — it stamps the deployment's expected one:**

```python
# assn.py:274-282
return VerifiedAppleTransaction(
    ...
    environment=_expected_environment(),   # ← NOT txn_info.environment
    ...
)
```

That value is what gets persisted:

```python
# apple.py:289
sub.apple_environment = txn.environment
```

**Today this is a harmless tautology.** The verifier refuses any mismatch, so if
verification succeeded the payload's environment *necessarily* equalled
`_expected_environment()`. Stamping the expectation is correct by construction.

**Option A breaks the tautology.** Pin the verifier to `SANDBOX` for an
allow-listed household and verification now succeeds on a Sandbox transaction —
whereupon `to_verified_transaction` stamps `environment = "Production"`, because
`APPLE_IAP_ENVIRONMENT` is still `Production` on prod. Then in `apple_entitled`:

```python
# models.py:387 — first branch
environment_ok = self.apple_environment == _expected_apple_environment()
#                     "Production"      ==      "Production"      → True
```

The allow-list and window on line 389 are **never consulted**. The second layer
is silently destroyed — it believes it is looking at a production purchase.

Worse, it is not self-healing. Once the window closes and the allow-list is
cleared, the stored row still reads `"Production"` and stays entitled **forever**:
a permanent free subscription, and the direct loss of the property
`settings/base.py` promises — *"setting this to a past instant un-entitles every
non-allow-listed sandbox household on the very next request."*

★ **Therefore the environment stamp is a mandatory companion change, not an
optional tidy-up.** Option A is unsafe without it. Any build that plumbs the
household without fixing `to_verified_transaction` ships the free-subscription
hole the environment check exists to close.

With the stamp corrected, both layers agree and the design intent is restored:

```python
environment_ok = "Sandbox" == "Production"                      # False
    or ("Sandbox" == "Sandbox" and (allowed or window_open))    # True — and re-checked every request
```

Closing the window still revokes on the next request, with no deploy and no
migration.

---

## §2 — Backend changes

### 2.1 `assn.py` — select the pin from the same inputs the model uses

New helper (reads at call time, like everything else here):

```python
from .models import _sandbox_entitlement_allowed, _sandbox_window_open   # already imports .models — no new cycle

def _use_sandbox_pin(household_id: object | None) -> bool:
    """Should the verifier accept a Sandbox transaction for THIS caller?

    ★ Mirrors `apple_entitled`'s exception exactly, so the two layers cannot
    disagree. Fails closed on `None`: the notification path has no authenticated
    caller and must keep the Production pin.
    """
    if _expected_environment() == "Sandbox":
        return True                       # staging/dev opt-in — unchanged
    if household_id is None:
        return False                      # webhook — unchanged, fails closed
    return _sandbox_entitlement_allowed(household_id) or _sandbox_window_open()
```

`build_verifier()` (`assn.py:176-204`) takes a keyword-only
`sandbox_for_household=None` and selects `Environment.SANDBOX` when
`_use_sandbox_pin(...)` is true. **Default preserves today's behaviour exactly**,
so `verify_notification` is untouched.

`verify_signed_transaction` (`assn.py:380`) takes keyword-only `household` and
passes `household.id` through.

`sync_signed_transaction` (`assn.py:425`) — the household is already in scope and
already a parameter; one line:

```python
txn = verify_signed_transaction(signed_transaction, household=household)
```

`views.py` unchanged — `AppleSyncView` already resolves the household at line 251
and passes it at 258.

### 2.2 `assn.py` — ★ read the real environment (the §1 fix)

`to_verified_transaction` must read the decoded payload:

```python
environment=_environment_str(getattr(txn_info, "environment", None)),
```

with a small mapper returning `Environment.value` (`"Sandbox"` / `"Production"`)
and **`"UNKNOWN"` on anything absent or unrecognised** — which `apple_entitled`
already refuses for everyone, allow-listed or not, window open or not
(`models.py:364-365`). Fail closed.

### 2.3 Audit-row stamp — same defect, lower severity

`assn.py:334` stamps `environment=_expected_environment()` onto the
`AppleNotification` row. Same tautology, but it is triage metadata on the webhook
path and does not gate entitlement. Correct it for consistency **only if** it
falls out cleanly; otherwise leave it and file it with the webhook work (§5). Do
not expand scope for it.

---

## §3 — The window note (Leke's item 2)

Append to the `APPLE_IAP_SANDBOX_UNTIL` block in
`backend/config/settings/base.py` (after the "Exposure while open" paragraph at
:358-360). Exact text:

```
# ★ This exposure was INERT until the verifier was fixed. Before the sandbox
# environment pin (docs/sweeps/APPLE_IAP_SANDBOX_ENV_PIN_BUILD.md), a Sandbox
# transaction was refused at the verifier regardless of this window, so setting
# it did nothing on the client-sync path. It is live now. Closing it after
# approval is load-bearing, not tidiness.
```

This is the only place the window carries prose; `models.py:63` and `:380` are
cross-references and need no change.

---

## §4 — Restore Purchases control

### 4.1 Placement — correctness, not preference

`restore()` (`iap.ts:268`) has **zero importers**. The only IAP importers are
`_layout.tsx` (init/drain/teardown), `payment.tsx` (purchase),
`subscribe.tsx` (purchase), `subscription/index.tsx` (manage). No user-facing
"Restore" copy exists anywhere in `app/`.

It goes on **`app/(admin)/subscription/subscribe.tsx`**, not the admin
subscription screen. A customer who reinstalls is lapsed and **locked out — they
cannot reach the admin screen at all.** Putting the recovery control there would
make it unreachable by everyone who needs it. The paywall is also where reviewers
look.

- Secondary/text button below the existing `'Subscribe on the web'` control
  (`subscribe.tsx:314`).
- Gate on `isIapSupported()`, matching the `applePathShown` pattern at
  `subscribe.tsx:155`, so Android never renders it.
- Label: **"Restore Purchases"** — Apple's conventional wording.
- Mirroring onto `(admin)/subscription/index.tsx` is optional polish, not
  required for the gate.

### 4.2 States

| Outcome | Behaviour |
|---|---|
| In progress | Button disabled + spinner (StoreKit + network round trip) |
| Restored (`count > 0`) | Toast *"Subscription restored."* — entitlement already applied via `applyServerSubscription`; unlock and route as after purchase |
| Nothing to restore | *"No previous purchases found."* — must NOT read as an error; this is the normal path for someone who never subscribed |
| Failed | A real error message. **Never** the nothing-to-restore copy |

### 4.3 ★ The swallowed exception (Leke's item 4)

`restore()` returns `0` both when there was nothing to restore and when the drain
failed (`iap.ts:273-275`, `:186-188`, `:195-197` all swallow). A customer hitting
today's 400 would be told *"No previous purchases found"* while the server was
actively rejecting a valid purchase.

★ This is the same silent-failure class that cost us this gate — and it would
have masked the bug we just spent a day finding. Fix in the same change:

- `syncPendingPurchases(): Promise<{ delivered: number; failed: number }>`
- `restore(): Promise<RestoreOutcome>` — a discriminated union of
  `restored` / `nothing-to-restore` / `failed`
- Sole existing caller `_layout.tsx:113` voids the result — no call-site change,
  but re-verify.

Keep `captureException` on the failure paths; the change is what the **user** is
told, not what Sentry gets.

---

## §5 — Explicitly out of scope

- **The webhook / ASSN path.** Household is genuinely unknown pre-verification
  there, so it needs a different approach (verify-both-and-reconcile), and it is
  not blocking: sync alone grants entitlement for a review trial.
  ★ **But note it:** zero `AppleNotification` rows have ever been written in
  production, so **renewals, refunds and revocations have never been exercised.**
  Most likely benign — TestFlight purchases notify the *Sandbox* ASSN URL, and
  the Production App Store Server API does not serve an unreleased app — but it
  is unverified, not proven-good. Needs its own doc.
- **ASC Sandbox Server URL.** Browser step, Leke only. App Information → App
  Store Server Notifications → Sandbox Server URL. ★ Setting it will NOT make
  notifications work on its own: that path runs through the same
  `build_verifier()` and hits the identical Production pin.
- Mirroring Restore onto the admin subscription screen.
- The `_expected_environment()` / `_expected_apple_environment()` duplication
  across `assn.py:172` and `models.py:23`.

---

## §6 — Tests (required; tier 2)

★ Per the standing rule — **a guard never failed on purpose is not known to
work.** Every positive assertion below is paired with a negative control.

**Pin selection** (`_use_sandbox_pin`):

| Case | Expected |
|---|---|
| Allow-listed household | `SANDBOX` |
| Window open, NOT allow-listed | `SANDBOX` |
| ★ Neither, window closed | `PRODUCTION` — the negative control |
| ★ `household_id=None` (webhook) | `PRODUCTION` — proves the webhook is untouched |
| `APPLE_IAP_ENVIRONMENT="Sandbox"` | `SANDBOX` regardless — staging unchanged |
| Malformed / past `APPLE_IAP_SANDBOX_UNTIL` | `PRODUCTION` — fails closed |

**The §1 regression guard** (this is the test that matters most):

- A Sandbox transaction synced by an **allow-listed** household persists
  `apple_environment == "Sandbox"` — **not** `"Production"`. Asserts the stamp
  reads the payload, not the config.
- That same row: `is_entitled` is `True` while allow-listed; then clear the
  allow-list and close the window and assert `is_entitled` flips to `False` **on
  the next read, with no data change.** This is the property §1 would have
  destroyed and the one `settings/base.py` promises.
- An unrecognised/absent environment persists `"UNKNOWN"` and never entitles.

**End-to-end:** a Sandbox transaction from a household that is neither
allow-listed nor in the window still 400s — the hole stays closed.

**Frontend:** `subscribe.tsx` renders Restore on iOS and not on Android; the
three outcome states render distinct copy; ★ an explicit test that a **failed**
restore does not render the nothing-to-restore copy.

---

## §7 — Self-audit / release

- `tsc` 0 · lint clean · `ruff format` before push · **pytest** (check+ruff miss
  runtime errors) · no new suppressions.
- No new dependency. `subscribe.tsx` and `iap.ts` are JS-only → **OTA-eligible**.
- Public contracts unchanged: no route, serializer, or Zustand signature changes.
  `build_verifier`'s new argument is keyword-only with a behaviour-preserving
  default.
- Security: no client value trusted for authz — the household is still resolved
  server-side from the authenticated caller and never read from the body. The
  signed transaction is still verified against Apple's roots before any write.
  No PII or tokens logged.
- a11y: Restore button labelled; spinner state announced.

**Release order — ★ deploy backend BEFORE the OTA.** A Restore button shipped
against a still-broken backend shows a failure to every tester. Backend to
`househeld-prod-api` first, confirm, then `eas update` (channel `production`,
`--environment production`), gating on HEAD == release SHA.

**Device gate (Leke — cannot be reported as done by CC):**
1. Force-quit and relaunch as `review@demo.household` → `/apple/sync/` returns
   200, banner clears, adding a chore succeeds.
2. Tap Restore Purchases on the paywall → *"Subscription restored."*
3. A fresh account with no purchase → *"No previous purchases found."*, not an
   error.
4. ★ After approval: close the window (`heroku config:set
   APPLE_IAP_SANDBOX_UNTIL=<past>`) and confirm the demo household loses access
   on the next request — proving the revocation lever still works post-fix.
