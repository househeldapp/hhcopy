"""The Google Play `externaltransactions` HTTP client — auth, timeouts, taxonomy.

Scope: `docs/sweeps/PLAY_EXTERNALTRANSACTIONS_REPORTING_SCOPE.md`.

No network: every test drives the REAL ``httpx.Client`` through an
``httpx.MockTransport``, so the request building, the timeout object and the
response handling under test are the ones that run in production. Nothing here
mocks the client itself — a mock would agree with whatever the code did, which
is the failure mode this suite exists to avoid.

★ Three things this suite is deliberately built around:

1. **The retryable taxonomy is the money-critical surface.** The outbox retries
   `retryable` and gives up on terminal, so an inverted mapping either loses a
   report or grinds it to the attempt ceiling. Every branch is asserted
   explicitly, including the two that are counter-intuitive: 409 is SUCCESS, and
   403 splits on the error `reason` rather than the status code.
2. **"The timeout is set" is a vacuous-pass risk.** Asserting that a request
   succeeds proves nothing about timeouts. `TestTimeouts` reads the actual
   `httpx.Timeout` off the live client and asserts every phase is bounded — a
   test that fails if someone drops the argument, which "it still works" would
   not.
3. **The token cache must be provable, not assumed.** `TestTokenCache` counts
   refreshes across calls, and pairs the "refreshed once" assertion with a
   positive control that an EXPIRED credential does refresh again — otherwise
   "1 refresh" would also pass against code that never refreshes at all.
"""

from __future__ import annotations

import json

import httpx
import pytest
from django.test import override_settings

from apps.subscriptions import reporting
from apps.subscriptions.play_client import (
    PLAY_API_ROOT,
    PlayReportingHttpClient,
    build_play_reporting_client,
    classify_response,
)

PACKAGE = "com.benmore.househeld"


class FakeCredentials:
    """Stands in for ``service_account.Credentials``.

    Mirrors the three attributes the client actually uses — ``valid``,
    ``token``, ``refresh`` — and counts refreshes so the cache is observable.
    """

    def __init__(self, *, valid: bool = False, token: str = "tok-1") -> None:
        self.valid = valid
        self.token = token
        self.refresh_calls = 0

    def refresh(self, request) -> None:  # noqa: ANN001 — matches google-auth's signature
        self.refresh_calls += 1
        self.valid = True
        self.token = f"tok-{self.refresh_calls}"


def make_client(handler, *, credentials=None, connect=5.0, read=15.0) -> PlayReportingHttpClient:
    return PlayReportingHttpClient(
        credentials=credentials or FakeCredentials(),
        package_name=PACKAGE,
        connect_timeout=connect,
        read_timeout=read,
        transport=httpx.MockTransport(handler),
    )


def google_error(reason: str = "", status: str = "", message: str = "boom") -> bytes:
    """An error body shaped like Google's."""
    error: dict = {"message": message}
    if reason:
        error["errors"] = [{"reason": reason, "message": message}]
    if status:
        error["status"] = status
    return json.dumps({"error": error}).encode()


# ---------------------------------------------------------------------------
# The status → verdict taxonomy
# ---------------------------------------------------------------------------


class TestClassifyResponse:
    @pytest.mark.parametrize("status", [200, 201, 204])
    def test_2xx_is_success(self, status):
        result = classify_response(status, b"{}")
        assert result.ok is True
        assert result.retryable is False

    def test_409_already_exists_is_treated_as_reported(self):
        """★ The counter-intuitive one, and the reason it matters.

        Our ids are uuid4, so a 409 on an id we generated can only mean an
        earlier attempt of ours reached Google and we never saw the response.
        Classifying it as a failure would leave a DELIVERED report retrying to
        the ceiling and then sitting in `failed` — indistinguishable in alerting
        from a report that was genuinely dropped.
        """
        result = classify_response(409, google_error(status="ALREADY_EXISTS"))
        assert result.ok is True
        assert result.retryable is False

    @pytest.mark.parametrize(
        "reason",
        ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded", "backendError"],
    )
    def test_403_quota_reasons_are_retryable(self, reason):
        result = classify_response(403, google_error(reason=reason))
        assert result.ok is False
        assert result.retryable is True, f"403/{reason} is quota exhaustion and must be retried"

    def test_403_permission_denied_is_terminal_and_names_the_fix(self):
        result = classify_response(403, google_error(reason="forbidden", status="PERMISSION_DENIED"))
        assert result.ok is False
        assert result.retryable is False
        assert "Play Console" in result.detail

    def test_403_with_an_unreadable_body_is_terminal(self):
        """Defaulting an unclassifiable 403 to terminal is the safe direction:
        it surfaces for a human instead of hammering Google forever."""
        result = classify_response(403, b"<html>nope</html>")
        assert result.retryable is False

    def test_401_is_retryable(self):
        result = classify_response(401, google_error(status="UNAUTHENTICATED"))
        assert result.ok is False
        assert result.retryable is True

    def test_400_invalid_argument_is_terminal(self):
        """The same bytes will be just as wrong in an hour."""
        result = classify_response(400, google_error(status="INVALID_ARGUMENT"))
        assert result.ok is False
        assert result.retryable is False

    def test_429_is_retryable(self):
        assert classify_response(429, google_error(reason="rateLimitExceeded")).retryable is True

    @pytest.mark.parametrize("status", [500, 502, 503, 504])
    def test_5xx_is_retryable(self, status):
        result = classify_response(status, google_error())
        assert result.ok is False
        assert result.retryable is True

    def test_unknown_4xx_is_terminal(self):
        assert classify_response(418, b"{}").retryable is False

    def test_unknown_non_4xx_is_retryable(self):
        """Discarding a money report on a status nobody anticipated is the worse
        of the two errors, so the unknown tail defaults to retryable."""
        assert classify_response(302, b"{}").retryable is True

    @pytest.mark.parametrize("body", [b"", b"not json", b"[]", b"null", b'{"error": "a string"}', b"{}"])
    def test_unreadable_bodies_never_raise(self, body):
        """Classification must be total. An exception here would escape into the
        drain loop and abandon the rest of the batch."""
        result = classify_response(500, body)
        assert result.retryable is True


# ---------------------------------------------------------------------------
# Timeouts
# ---------------------------------------------------------------------------


class TestTimeouts:
    def test_every_phase_of_the_socket_is_bounded(self):
        """★ Asserted on the live client's own Timeout object, not on a
        successful request. A request that returns proves nothing about what
        would happen if the peer went silent — which is the actual failure mode
        (`PushClient()` with no timeout, already hit once in this project) and
        is unbounded by default in several clients.
        """
        client = make_client(lambda request: httpx.Response(200, json={}), connect=3.0, read=11.0)
        timeout = client._client.timeout  # noqa: SLF001 — asserting configuration is the point

        assert timeout.connect == 3.0
        assert timeout.read == 11.0
        assert timeout.write is not None, "an unbounded write can wedge a scheduled drain just as hard as a read"
        assert timeout.pool is not None, "an unbounded pool wait can wedge a scheduled drain"

    def test_a_read_timeout_is_retryable_and_not_raised(self):
        def handler(request):
            raise httpx.ReadTimeout("timed out", request=request)

        result = make_client(handler).create_transaction(external_transaction_id="abc", payload={})

        assert result.ok is False
        assert result.retryable is True
        assert "timeout" in result.detail.lower()

    def test_a_connect_error_is_retryable_and_not_raised(self):
        def handler(request):
            raise httpx.ConnectError("no route", request=request)

        result = make_client(handler).create_transaction(external_transaction_id="abc", payload={})

        assert result.ok is False
        assert result.retryable is True


# ---------------------------------------------------------------------------
# Token minting and caching
# ---------------------------------------------------------------------------


class TestTokenCache:
    def test_one_refresh_serves_many_reports(self):
        credentials = FakeCredentials(valid=False)
        client = make_client(lambda request: httpx.Response(200, json={}), credentials=credentials)

        for _ in range(3):
            client.create_transaction(external_transaction_id="abc", payload={})

        assert credentials.refresh_calls == 1, "the credential should be refreshed once, not per report"

    def test_an_invalid_credential_does_refresh_again(self):
        """★ The positive control for the test above. "refresh_calls == 1" would
        also hold for code that refreshed once and then served a STALE token
        forever, which is a production outage at the one-hour mark. Forcing the
        credential invalid between calls must produce a second refresh.
        """
        credentials = FakeCredentials(valid=False)
        client = make_client(lambda request: httpx.Response(200, json={}), credentials=credentials)

        client.create_transaction(external_transaction_id="abc", payload={})
        credentials.valid = False
        client.create_transaction(external_transaction_id="def", payload={})

        assert credentials.refresh_calls == 2

    def test_the_bearer_token_is_the_refreshed_one(self):
        seen: list[str] = []

        def handler(request):
            seen.append(request.headers.get("authorization", ""))
            return httpx.Response(200, json={})

        client = make_client(handler, credentials=FakeCredentials(valid=False))
        client.create_transaction(external_transaction_id="abc", payload={})

        assert seen == ["Bearer tok-1"]


# ---------------------------------------------------------------------------
# Request shape
# ---------------------------------------------------------------------------


class TestRequestShape:
    def test_external_transaction_id_is_a_query_param_and_not_in_the_body(self):
        """★ It is a REQUIRED query parameter; the same-named body field is
        output-only and silently ignored. Sending it only in the body would be
        rejected for a missing id, with a body that looks correct."""
        captured: dict = {}

        def handler(request):
            captured["url"] = str(request.url)
            captured["body"] = json.loads(request.content)
            return httpx.Response(200, json={})

        make_client(handler).create_transaction(
            external_transaction_id="abc-123_XYZ",
            payload={"userTaxAddress": {"regionCode": "US"}},
        )

        assert "externalTransactionId=abc-123_XYZ" in captured["url"]
        assert "externalTransactionId" not in captured["body"]

    def test_posts_to_the_documented_endpoint_for_our_package(self):
        captured: dict = {}

        def handler(request):
            captured["url"] = str(request.url)
            captured["method"] = request.method
            return httpx.Response(200, json={})

        make_client(handler).create_transaction(external_transaction_id="abc", payload={})

        assert captured["method"] == "POST"
        assert captured["url"].startswith(f"{PLAY_API_ROOT}/applications/{PACKAGE}/externalTransactions?")

    def test_get_transaction_targets_the_resource_path_and_returns_the_status(self):
        def handler(request):
            assert request.method == "GET"
            assert str(request.url) == f"{PLAY_API_ROOT}/applications/{PACKAGE}/externalTransactions/probe-id"
            return httpx.Response(404, text="not found")

        status, body = make_client(handler).get_transaction("probe-id")

        assert status == 404
        assert body == "not found"


# ---------------------------------------------------------------------------
# Construction from settings, and the seam
# ---------------------------------------------------------------------------


def service_account_json() -> str:
    """A syntactically real service-account key, with a real generated RSA key.

    Generated rather than mocked so that `from_service_account_info` does its
    actual parsing and key loading — the step most likely to reject a
    real-world credential for a reason a mock would never show.
    """
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode()

    return json.dumps(
        {
            "type": "service_account",
            "project_id": "househeld-test",
            "private_key_id": "kid-1",
            "private_key": pem,
            "client_email": "household-play-reporting@househeld-test.iam.gserviceaccount.com",
            "client_id": "1234567890",
            "token_uri": "https://oauth2.googleapis.com/token",
        }
    )


class TestBuildFromSettings:
    @override_settings(PLAY_REPORTING_SERVICE_ACCOUNT_JSON="")
    def test_no_credential_returns_none(self):
        assert build_play_reporting_client() is None

    @override_settings(PLAY_REPORTING_SERVICE_ACCOUNT_JSON="{not json")
    def test_a_malformed_credential_raises_rather_than_degrading_silently(self):
        """★ Deliberately NOT swallowed. A present-but-broken credential is a
        deployment error; treating it as "unconfigured" would silently turn
        production into an environment that reports nothing, which is the exact
        failure this module exists to prevent."""
        with pytest.raises(ValueError):
            build_play_reporting_client()

    def test_a_valid_credential_builds_a_configured_client(self):
        with override_settings(
            PLAY_REPORTING_SERVICE_ACCOUNT_JSON=service_account_json(),
            PLAY_PACKAGE_NAME=PACKAGE,
            PLAY_REPORTING_CONNECT_TIMEOUT=4.0,
            PLAY_REPORTING_READ_TIMEOUT=9.0,
        ):
            client = build_play_reporting_client()

        assert client is not None
        assert client.is_configured() is True
        assert client._package_name == PACKAGE  # noqa: SLF001
        assert client._client.timeout.connect == 4.0  # noqa: SLF001
        assert client._client.timeout.read == 9.0  # noqa: SLF001


class TestAuthTransportContract:
    """★ The adapter between httpx and google-auth, exercised against the REAL
    google-auth code path.

    This is the riskiest integration in the module and the one least visible in
    production: google-auth reads ``.status``, ``.data`` and ``.headers`` off
    whatever a transport returns, while httpx spells two of those differently.
    Get it wrong and nothing fails until the first token mint on production,
    where the symptom is a generic refresh error. Asserting the attribute names
    by hand would just restate the implementation, so this drives an ACTUAL
    ``Credentials.refresh()`` and checks the token comes out the other side.
    """

    def test_a_real_credential_refresh_succeeds_through_our_transport(self):
        from google.oauth2 import service_account

        from apps.subscriptions.play_client import PLAY_SCOPE, _HttpxAuthTransport

        seen: dict = {}

        def handler(request):
            seen["url"] = str(request.url)
            seen["method"] = request.method
            return httpx.Response(
                200,
                json={"access_token": "ya29.minted", "expires_in": 3600, "token_type": "Bearer"},
            )

        credentials = service_account.Credentials.from_service_account_info(
            json.loads(service_account_json()), scopes=[PLAY_SCOPE]
        )
        assert credentials.valid is False, "precondition: a fresh credential holds no token"

        transport = _HttpxAuthTransport(httpx.Client(transport=httpx.MockTransport(handler)))
        credentials.refresh(transport)

        assert credentials.token == "ya29.minted"
        assert credentials.valid is True
        assert seen["method"] == "POST"
        assert seen["url"] == "https://oauth2.googleapis.com/token"

    def test_the_transport_surfaces_a_token_endpoint_failure(self):
        """The negative control: a 400 from the token endpoint must reach
        google-auth as a 400 and raise, not be silently read as success."""
        from google.auth.exceptions import RefreshError
        from google.oauth2 import service_account

        from apps.subscriptions.play_client import PLAY_SCOPE, _HttpxAuthTransport

        def handler(request):
            return httpx.Response(400, json={"error": "invalid_grant"})

        credentials = service_account.Credentials.from_service_account_info(
            json.loads(service_account_json()), scopes=[PLAY_SCOPE]
        )
        transport = _HttpxAuthTransport(httpx.Client(transport=httpx.MockTransport(handler)))

        with pytest.raises(RefreshError):
            credentials.refresh(transport)


class TestSeamWiring:
    @override_settings(PLAY_REPORTING_SERVICE_ACCOUNT_JSON="")
    def test_unconfigured_env_yields_the_stub_that_does_not_burn_attempts(self):
        client = reporting.get_play_reporting_client()

        assert isinstance(client, reporting.UnconfiguredPlayReportingClient)
        assert client.is_configured() is False

    def test_configured_env_yields_the_real_client(self):
        """The positive control for the test above: without this, "returns the
        stub" would keep passing if the real client could never be built."""
        with override_settings(PLAY_REPORTING_SERVICE_ACCOUNT_JSON=service_account_json()):
            client = reporting.get_play_reporting_client()

        assert isinstance(client, PlayReportingHttpClient)
        assert client.is_configured() is True

    def test_seam_still_has_exactly_one_binding(self):
        """★ Guards the #706 lesson against the wiring added here. `play_client`
        must not export or re-bind `get_play_reporting_client`; a second binding
        is unreachable by `patch.object(reporting, ...)` and made five command
        tests pass vacuously under xdist last time.
        """
        from apps.subscriptions import play_client

        rebound = hasattr(play_client, "get_play_reporting_client")
        assert not rebound, "get_play_reporting_client must be bound only in reporting.py"
