"""Tests for scheduled-job observability helpers (DevOps sweep #4).

Guards the fail-safe contract of ``apps.scheduling.observability``:
  * ``scheduled_job`` re-raises after capturing — a failing scheduled command
    must exit non-zero AND report to Sentry, never silently swallow.
  * ``sentry_sdk.capture_exception`` is a safe no-op when Sentry is
    unconfigured. These tests run under ``config.settings.test``, which never
    calls ``sentry_sdk.init()``, so this is the real unconfigured scenario.
  * the heartbeat is inert when its env var is unset (the feature ships
    dormant), is pinged only on success, and a ping failure never breaks the
    job.

Pure-logic tests — no DB, no network (httpx is monkeypatched).
"""

from __future__ import annotations

import io

import httpx
import pytest
import sentry_sdk
from django.core.management.base import BaseCommand

from apps.scheduling import observability
from apps.scheduling.observability import ping_heartbeat, scheduled_job


def _command() -> tuple[BaseCommand, io.StringIO]:
    """A BaseCommand whose stderr writes to a StringIO we can read back."""
    buf = io.StringIO()
    return BaseCommand(stderr=buf), buf


class TestScheduledJob:
    def test_success_pings_heartbeat(self, monkeypatch):
        pinged: list[str] = []
        monkeypatch.setattr(observability, "ping_heartbeat", pinged.append)
        cmd, _ = _command()
        with scheduled_job(cmd, heartbeat_env="HEALTHCHECK_URL_TEST"):
            pass
        assert pinged == ["HEALTHCHECK_URL_TEST"]

    def test_exception_reraises_captures_and_skips_heartbeat(self, monkeypatch):
        pinged: list[str] = []
        captured: list[BaseException] = []
        monkeypatch.setattr(observability, "ping_heartbeat", pinged.append)
        monkeypatch.setattr(sentry_sdk, "capture_exception", captured.append)
        cmd, buf = _command()
        boom = RuntimeError("scheduler boom")
        with (
            pytest.raises(RuntimeError, match="scheduler boom"),
            scheduled_job(cmd, heartbeat_env="HEALTHCHECK_URL_TEST"),
        ):
            raise boom
        assert captured == [boom]  # reported to Sentry
        assert pinged == []  # success heartbeat must NOT fire on failure
        # Vuln PR-1 #6: stderr logs the exception CLASS, not its message — an
        # exception message can carry a model value (e.g. a child's name). Full
        # detail still reaches Sentry via capture_exception above.
        assert "RuntimeError" in buf.getvalue()
        assert "boom" not in buf.getvalue()

    def test_capture_exception_is_noop_when_sentry_unconfigured(self):
        # No monkeypatch of capture_exception — the REAL sentry_sdk runs. Under
        # test settings sentry_sdk.init() is never called, so capture_exception
        # must be a harmless no-op: only the original exception propagates.
        cmd, buf = _command()
        with pytest.raises(ValueError, match="real error"), scheduled_job(cmd, heartbeat_env="UNSET_HEARTBEAT_ENV_VAR"):
            raise ValueError("real error")
        # PII-safe stderr (Vuln PR-1 #6): exception class only, not the message.
        assert "ValueError" in buf.getvalue()
        assert "real error" not in buf.getvalue()


class TestPingHeartbeat:
    def test_inert_when_env_unset(self, monkeypatch):
        called: list[object] = []
        monkeypatch.setattr(httpx, "get", lambda *a, **k: called.append(1))
        monkeypatch.delenv("UNSET_HEARTBEAT_ENV_VAR", raising=False)
        ping_heartbeat("UNSET_HEARTBEAT_ENV_VAR")
        assert called == []  # no HTTP call when the URL isn't configured

    def test_pings_when_env_set(self, monkeypatch):
        calls: list[str] = []
        monkeypatch.setattr(httpx, "get", lambda url, **k: calls.append(url))
        monkeypatch.setenv("HEALTHCHECK_URL_TEST", "https://hc.example/abc")
        ping_heartbeat("HEALTHCHECK_URL_TEST")
        assert calls == ["https://hc.example/abc"]

    def test_swallows_ping_failure(self, monkeypatch):
        def boom(*a, **k):
            raise RuntimeError("network down")

        monkeypatch.setattr(httpx, "get", boom)
        monkeypatch.setenv("HEALTHCHECK_URL_TEST", "https://hc.example/abc")
        # Must NOT raise — a monitoring-ping failure can't be allowed to fail
        # the job it is monitoring.
        ping_heartbeat("HEALTHCHECK_URL_TEST")
