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
