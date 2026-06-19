"""PR-SEC-2 — Sentry scrub must redact child PII (name, date_of_birth).

The scrub list covered credentials/tokens but not the two child-PII fields
profile payloads carry; an exception surfacing request.data from a profile
create/update would have shipped a child's name and DOB to Sentry.
"""

from __future__ import annotations

from typing import Any

from config.sentry_scrub import FILTERED, scrub_event


def test_child_name_and_dob_scrubbed_from_request_data():
    event: Any = {
        "request": {
            "data": {
                "name": "Timmy",
                "date_of_birth": "2018-04-02",
                "role": "child",
            }
        }
    }
    scrub_event(event, {})  # mutates in place
    assert event["request"]["data"]["name"] == FILTERED
    assert event["request"]["data"]["date_of_birth"] == FILTERED
    assert event["request"]["data"]["role"] == "child"


def test_child_pii_scrubbed_from_nested_extra():
    event: Any = {"extra": {"profile": {"name": "Timmy", "date_of_birth": "2018-04-02"}}}
    scrub_event(event, {})
    assert event["extra"]["profile"]["name"] == FILTERED
    assert event["extra"]["profile"]["date_of_birth"] == FILTERED


def test_existing_credential_fields_still_scrubbed():
    event: Any = {
        "request": {
            "data": {"password": "hunter2", "pin": "1234"},
            "headers": {"Authorization": "Bearer x"},
        }
    }
    scrub_event(event, {})
    assert event["request"]["data"]["password"] == FILTERED
    assert event["request"]["data"]["pin"] == FILTERED
    assert event["request"]["headers"]["Authorization"] == FILTERED


# Vuln PR-1 #6: the scrub previously only walked request/extra/contexts, leaving
# log records and exception payloads (incl. stack-frame locals) uncovered.


def test_logentry_params_scrubbed():
    # logging.* records promoted to Sentry events carry structured params; a
    # %-mapping or extra= dict can hold a sensitive field by name.
    event: Any = {"logentry": {"message": "profile failed", "params": {"name": "Timmy", "pin": "1234"}}}
    scrub_event(event, {})
    assert event["logentry"]["params"]["name"] == FILTERED
    assert event["logentry"]["params"]["pin"] == FILTERED


def test_exception_frame_locals_scrubbed():
    # Stack-frame local variables are the richest uncovered PII vector — a local
    # named pin/password/name would otherwise ship its value to Sentry.
    event: Any = {
        "exception": {
            "values": [
                {
                    "type": "ValueError",
                    "value": "boom",
                    "stacktrace": {"frames": [{"vars": {"pin": "1234", "password": "hunter2", "safe": "ok"}}]},
                }
            ]
        }
    }
    scrub_event(event, {})
    frame_vars = event["exception"]["values"][0]["stacktrace"]["frames"][0]["vars"]
    assert frame_vars["pin"] == FILTERED
    assert frame_vars["password"] == FILTERED
    assert frame_vars["safe"] == "ok"  # non-sensitive locals preserved
    # The free-text exception message can't be field-matched — callsites are
    # responsible for not putting PII there (see observability/scheduled_job).
    assert event["exception"]["values"][0]["value"] == "boom"
