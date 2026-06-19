"""Observability helpers for scheduled (Heroku Scheduler) management commands.

Heroku Scheduler is best-effort and has no built-in alerting, so a job that
errors — or a tick that never fires — is otherwise invisible (DevOps sweep #4).
Two fail-safe primitives close that gap:

  * ``scheduled_job`` — wrap a command's ``handle()`` body so any unhandled
    exception is written to stderr AND reported to Sentry, then re-raised so the
    run exits non-zero. The capture is the whole point: a silent failure is the
    risk we're removing.

  * ``ping_heartbeat`` — on SUCCESSFUL completion, ping a per-command
    dead-man's-switch URL (Healthchecks.io-style) named by an env var. This is
    the only way to detect a tick that didn't run at all (no exception to
    catch). Inert when the env var is unset, so the feature ships dormant until
    the URLs are wired up in Heroku config.

Both are fail-safe by design: ``capture_exception`` is a documented no-op when
Sentry is unconfigured, and a heartbeat ping must never break the job, so all
ping failures are swallowed.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager

import httpx
import sentry_sdk
from django.core.management.base import BaseCommand

# A heartbeat is best-effort telemetry — keep the timeout short so a slow or
# unreachable monitor never stalls the scheduled run.
HEARTBEAT_TIMEOUT_SECONDS = 5.0


def ping_heartbeat(env_var: str) -> None:
    """Ping the heartbeat URL named by ``env_var`` if it's set; never raises.

    Inert (returns immediately) when the env var is unset or empty — this is how
    the feature stays dormant until the monitoring URLs are configured in
    Heroku. Any ping failure (timeout, DNS, non-2xx, malformed URL) is swallowed
    because monitoring must not be able to fail the job it's monitoring.
    """
    url = os.environ.get(env_var)
    if not url:
        return
    try:
        httpx.get(url, timeout=HEARTBEAT_TIMEOUT_SECONDS)
    except Exception:
        # Best-effort telemetry — a failed ping must never break the job.
        return


@contextmanager
def scheduled_job(command: BaseCommand, *, heartbeat_env: str) -> Iterator[None]:
    """Run a scheduled command's body with Sentry capture + a success heartbeat.

    On exception: write the error to the command's stderr, report it to Sentry
    (a no-op when Sentry is unconfigured), then re-raise so the scheduler run
    exits non-zero. On success: ping the heartbeat URL named by ``heartbeat_env``
    (see :func:`ping_heartbeat`).
    """
    try:
        yield
    except Exception as exc:
        # stderr goes to Heroku logs. Write only the exception CLASS, not its
        # repr/message — an IntegrityError/ValidationError message can embed a
        # model value (e.g. a child's name), which we must not log. The full
        # exception still reaches Sentry via capture_exception below, where the
        # scrub layer applies.
        command.stderr.write(command.style.ERROR(f"{type(command).__module__} failed: {type(exc).__name__}"))
        sentry_sdk.capture_exception(exc)
        raise
    ping_heartbeat(heartbeat_env)
