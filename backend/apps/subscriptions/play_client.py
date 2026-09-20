"""The Google Play `externaltransactions` HTTP client.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.

This is the phase-2 implementation of the ``PlayReportingClient`` protocol
declared in ``reporting.py``. It owns exactly three things and nothing else:

  * minting and caching a service-account access token (``google-auth``),
  * one POST to `externaltransactions` with explicit timeouts,
  * the **HTTP status → retryable** mapping the outbox depends on.

★ The seam it plugs into is deliberately narrow, so the gate, the payload
builder, the outbox and all of their tests are untouched by this module. The
only wiring is ``reporting.get_play_reporting_client``.

★ Why ``google-auth`` but not ``google-api-python-client``: we need signed-JWT
→ access-token exchange (real crypto, do not hand-roll) and nothing else. The
API surface is two REST endpoints, which is not worth a client library and
three more transitive packages. ``requests`` is likewise avoided — it is an
*extra* of ``google-auth``, not a base dependency, and we already have httpx.
``_HttpxAuthTransport`` below is the ~20 lines that bridge the gap, and it buys
something the stock transport does not give us: our own explicit timeouts on
the token exchange as well as on the report.
"""

from __future__ import annotations

import json
import logging
import threading
from typing import Any

import httpx
from django.conf import settings

from .reporting import ReportResult

logger = logging.getLogger(__name__)


# The only scope the Play Developer API offers for this; there is no narrower
# read-only variant that still permits `externaltransactions.create`.
PLAY_SCOPE = "https://www.googleapis.com/auth/androidpublisher"

PLAY_API_ROOT = "https://androidpublisher.googleapis.com/androidpublisher/v3"

# ★ 403 is ambiguous on this API and the ambiguity is load-bearing. Google
# returns 403 BOTH for "this service account has no Play Console grant"
# (permanent — retrying forever accomplishes nothing and hides the real fix)
# AND for quota exhaustion, which is transient and must be retried. The two are
# distinguished only by the `reason` inside the error body, never by the status
# code. Getting this backwards in either direction is a money bug: treat quota
# as terminal and reports are dropped; treat a missing grant as retryable and
# every row grinds to the attempt ceiling with a misleading error.
RETRYABLE_403_REASONS = frozenset(
    {
        "rateLimitExceeded",
        "userRateLimitExceeded",
        "quotaExceeded",
        "dailyLimitExceeded",
        "backendError",
        "internalError",
    }
)


class _AuthResponse:
    """The shape ``google.auth`` expects back from a transport.

    Three attributes, named exactly as google-auth reads them. A plain class
    rather than the response itself because httpx spells them ``status_code``
    and ``content``, and google-auth would find neither.
    """

    def __init__(self, *, status: int, data: bytes, headers: Any) -> None:
        self.status = status
        self.data = data
        self.headers = headers


class _HttpxAuthTransport:
    """Adapts httpx to the ``google.auth.transport.Request`` interface.

    google-auth calls this to perform the JWT-bearer token exchange against
    Google's token endpoint. The contract is small and stable: be callable, and
    return an object exposing ``status``, ``data`` and ``headers``.

    ★ The ``timeout`` keyword google-auth passes is deliberately IGNORED in
    favour of our own. google-auth defaults it to 120 seconds, which is far too
    long for a scheduled job, and it is passed positionally-by-keyword from deep
    inside the library where we cannot influence it.
    """

    def __init__(self, client: httpx.Client) -> None:
        self._client = client

    def __call__(
        self,
        url: str,
        method: str = "GET",
        body: Any = None,
        headers: dict[str, str] | None = None,
        # Both of the following are required by google-auth's `Request.__call__`
        # contract and deliberately NOT forwarded: `timeout` because our own
        # bounds win (see the class docstring), `kwargs` because the contract is
        # open-ended and a narrower signature would raise TypeError the first
        # time google-auth passed something new.
        timeout: Any = None,  # noqa: ARG002 — see above
        **kwargs: Any,  # noqa: ARG002 — see above
    ) -> Any:
        response = self._client.request(method, url, content=body, headers=headers)
        return _AuthResponse(status=response.status_code, data=response.content, headers=response.headers)


class PlayReportingHttpClient:
    """Reports one transaction to Play. Implements ``PlayReportingClient``.

    Thread-safe: gunicorn runs threaded workers and the drain command may share
    a process with request traffic, so the credential refresh is serialised.
    """

    def __init__(
        self,
        *,
        credentials: Any,
        package_name: str,
        connect_timeout: float,
        read_timeout: float,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._credentials = credentials
        self._package_name = package_name
        # ★ Every phase of the socket lifecycle is bounded, not just the read.
        # A connect that hangs is just as fatal to a scheduled drain as a read
        # that hangs, and `pool` bounds the wait for a free connection.
        self._timeout = httpx.Timeout(
            connect=connect_timeout,
            read=read_timeout,
            write=read_timeout,
            pool=connect_timeout,
        )
        # ``transport`` is httpx's own injection point, taken here so tests can
        # drive the REAL client — same timeout object, same request building,
        # same response handling — instead of a mock that would agree with
        # whatever the code did.
        self._client = httpx.Client(timeout=self._timeout, transport=transport)
        self._auth_transport = _HttpxAuthTransport(self._client)
        self._lock = threading.Lock()

    def is_configured(self) -> bool:
        return True

    # -- auth ---------------------------------------------------------------

    def _access_token(self) -> str:
        """A valid access token, refreshed only when actually needed.

        ★ This IS the token cache. ``google.oauth2.service_account.Credentials``
        holds the token and its expiry and exposes ``valid`` (non-expired and
        present), so caching is "keep one Credentials object and ask it" rather
        than a dict and a clock of our own. Minting a fresh token per report
        would add a round trip and a signing operation to every row in the
        drain batch, and Google rate-limits the token endpoint separately.
        """
        with self._lock:
            if not self._credentials.valid:
                self._credentials.refresh(self._auth_transport)
            token = self._credentials.token
        return str(token)

    # -- requests -----------------------------------------------------------

    def create_transaction(self, *, external_transaction_id: str, payload: dict[str, Any]) -> ReportResult:
        """POST one transaction. Returns a verdict; raises only on programmer error."""
        url = f"{PLAY_API_ROOT}/applications/{self._package_name}/externalTransactions"
        try:
            token = self._access_token()
            response = self._client.post(
                url,
                params={"externalTransactionId": external_transaction_id},
                json=payload,
                headers={"Authorization": f"Bearer {token}"},
            )
        except httpx.TimeoutException as exc:
            # A timeout is the one case where the report may ALREADY have landed
            # at Google. Retrying is still correct: the retry carries the same
            # externalTransactionId, so a duplicate comes back 409 and
            # `classify_response` reads that as success.
            return ReportResult(ok=False, retryable=True, detail=f"timeout: {type(exc).__name__}")
        except httpx.HTTPError as exc:
            return ReportResult(ok=False, retryable=True, detail=f"transport: {type(exc).__name__}: {exc}")

        result = classify_response(response.status_code, response.content)
        logger.info(
            "Play reporting: %s -> HTTP %s (ok=%s retryable=%s)",
            external_transaction_id,
            response.status_code,
            result.ok,
            result.retryable,
        )
        return result

    def get_transaction(self, external_transaction_id: str) -> tuple[int, str]:
        """GET one transaction. Returns ``(status_code, body)`` for diagnostics.

        ★ Not part of the reporting path — this exists for the credential probe
        (`probe_play_reporting`), which reads a deliberately non-existent id to
        tell "the credential works" (404) apart from "the Play Console grant is
        missing" (403), without creating anything.
        """
        url = f"{PLAY_API_ROOT}/applications/{self._package_name}/externalTransactions/{external_transaction_id}"
        token = self._access_token()
        response = self._client.get(url, headers={"Authorization": f"Bearer {token}"})
        return response.status_code, response.text


def _error_reason(body: bytes) -> str:
    """The `reason` of the first error detail, or "" when unreadable.

    Deliberately total: a body that is not JSON, or is JSON of an unexpected
    shape, yields "" rather than raising. Classification must never fail on a
    surprising error body — that would turn a reportable failure into a crash
    inside the drain loop.
    """
    try:
        parsed = json.loads(body)
        error = parsed.get("error", {})
        for item in error.get("errors", []) or []:
            reason = item.get("reason")
            if reason:
                return str(reason)
        status = error.get("status")
        return str(status) if status else ""
    except (ValueError, AttributeError, TypeError):
        return ""


def classify_response(status_code: int, body: bytes) -> ReportResult:
    """Map an HTTP response onto the outbox's ok / retryable / terminal verdict.

    ★ The three decisions worth stating outright, because each is a money bug
    if inverted:

    * **409 ALREADY_EXISTS is SUCCESS, not a failure.** `externalTransactionId`
      is unique per transaction and ours are uuid4 — so a 409 on an id we
      generated can only mean an earlier attempt of OURS reached Google and we
      did not see the response (the classic timeout-then-retry). Treating it as
      an error would leave a delivered report retrying to the attempt ceiling
      and then sitting in `failed` forever, which reads in alerting as a
      dropped report when the money was in fact reported correctly.
    * **403 splits on `reason`** — see RETRYABLE_403_REASONS.
    * **Unknown 4xx is TERMINAL.** A 4xx says the request is wrong; the same
      bytes will be just as wrong in an hour. Retrying buys nothing and delays
      the human who needs to look at it. Unknown non-4xx is retryable, because
      the alternative is discarding a report on a status nobody anticipated.
    """
    if 200 <= status_code < 300:
        return ReportResult(ok=True, retryable=False, detail=f"HTTP {status_code}")

    reason = _error_reason(body)

    if status_code == 409:
        return ReportResult(ok=True, retryable=False, detail="HTTP 409 already exists (treated as reported)")

    if status_code == 401:
        # Expired or clock-skewed token. A refresh on the next attempt may fix
        # it; a genuinely bad credential keeps failing and the outbox's
        # max-attempts ceiling surfaces it rather than looping forever.
        return ReportResult(ok=False, retryable=True, detail=f"HTTP 401 unauthenticated ({reason})")

    if status_code == 403:
        if reason in RETRYABLE_403_REASONS:
            return ReportResult(ok=False, retryable=True, detail=f"HTTP 403 quota ({reason})")
        return ReportResult(
            ok=False,
            retryable=False,
            detail=f"HTTP 403 permission denied ({reason or 'no reason given'}) — check the Play Console grant",
        )

    if status_code == 429:
        return ReportResult(ok=False, retryable=True, detail=f"HTTP 429 rate limited ({reason})")

    if status_code >= 500:
        return ReportResult(ok=False, retryable=True, detail=f"HTTP {status_code} server error ({reason})")

    if 400 <= status_code < 500:
        return ReportResult(ok=False, retryable=False, detail=f"HTTP {status_code} rejected ({reason})")

    return ReportResult(ok=False, retryable=True, detail=f"HTTP {status_code} unexpected ({reason})")


def build_play_reporting_client(*, transport: httpx.BaseTransport | None = None) -> Any:
    """Construct the real client, or ``None`` when no credential is configured.

    ★ Returns None rather than raising on a missing credential: "not configured"
    is the normal state in dev and CI, and the caller
    (``reporting.get_play_reporting_client``) turns it into the unconfigured
    stub that leaves rows pending without burning attempts.

    ★ A credential that is PRESENT but MALFORMED does raise. That is a
    deployment error, not a state, and swallowing it would silently degrade
    production to "reports nothing" — the single failure mode this whole module
    exists to prevent.
    """
    raw = settings.PLAY_REPORTING_SERVICE_ACCOUNT_JSON
    if not raw:
        return None

    # Imported lazily so that environments with no credential never pay the
    # import cost, and so a packaging problem surfaces where it is actionable.
    from google.oauth2 import service_account

    info = json.loads(raw)
    credentials = service_account.Credentials.from_service_account_info(info, scopes=[PLAY_SCOPE])

    return PlayReportingHttpClient(
        credentials=credentials,
        package_name=settings.PLAY_PACKAGE_NAME,
        connect_timeout=settings.PLAY_REPORTING_CONNECT_TIMEOUT,
        read_timeout=settings.PLAY_REPORTING_READ_TIMEOUT,
        transport=transport,
    )
