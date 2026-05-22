"""Tests for the CheckoutRequestSerializer success_url / cancel_url
custom-scheme validator added in the Phase 3 custom-URL-scheme hotfix.

The Phase 3 mobile setup flow needs to send Stripe Checkout a
househeld://setup/complete deep link so iOS bounces straight back into
the installed app on payment success. DRF's stock URLField rejects any
non-http(s)/ftp(s) scheme, so we validate manually — these tests pin
the contract.

The admin re-subscribe flow continues to send https://househeld.app/...
URLs, so both must keep working.
"""

from __future__ import annotations

import pytest

from apps.subscriptions.serializers import CheckoutRequestSerializer


def _base_payload() -> dict:
    return {"stripe_price_id": "price_test_anything"}


class TestCheckoutReturnUrlAccepted:
    def test_custom_scheme_setup_complete_accepted(self):
        payload = _base_payload() | {"success_url": "househeld://setup/complete"}
        s = CheckoutRequestSerializer(data=payload)
        assert s.is_valid(), s.errors

    def test_custom_scheme_setup_payment_accepted(self):
        payload = _base_payload() | {"cancel_url": "househeld://setup/payment"}
        s = CheckoutRequestSerializer(data=payload)
        assert s.is_valid(), s.errors

    def test_https_universal_link_still_accepted(self):
        """The admin re-subscribe flow uses https://househeld.app/... URLs.
        Those must keep working after the validator change."""
        payload = _base_payload() | {
            "success_url": "https://househeld.app/(admin)/subscription?status=success",
            "cancel_url": "https://househeld.app/(admin)/subscription?status=cancel",
        }
        s = CheckoutRequestSerializer(data=payload)
        assert s.is_valid(), s.errors

    def test_plain_http_accepted(self):
        payload = _base_payload() | {"success_url": "http://localhost:8001/x"}
        s = CheckoutRequestSerializer(data=payload)
        assert s.is_valid(), s.errors


class TestCheckoutReturnUrlRejected:
    @pytest.mark.parametrize(
        "bad_url",
        [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "ftp://example.com/x",
            "ssh://example.com",
            "data:text/html,<script>",
        ],
    )
    def test_disallowed_schemes_rejected(self, bad_url):
        payload = _base_payload() | {"success_url": bad_url}
        s = CheckoutRequestSerializer(data=payload)
        assert not s.is_valid()
        assert "success_url" in s.errors

    @pytest.mark.parametrize("bad_url", ["not-a-url", "househeld://"])
    def test_malformed_url_rejected(self, bad_url):
        payload = _base_payload() | {"success_url": bad_url}
        s = CheckoutRequestSerializer(data=payload)
        assert not s.is_valid()
        assert "success_url" in s.errors

    def test_validator_applies_to_cancel_url_too(self):
        payload = _base_payload() | {"cancel_url": "file:///etc/passwd"}
        s = CheckoutRequestSerializer(data=payload)
        assert not s.is_valid()
        assert "cancel_url" in s.errors


class TestCheckoutReturnUrlOptional:
    def test_omitted_urls_still_pass(self):
        """success_url + cancel_url are optional — the view falls back to
        configured defaults when blank. Custom validator only kicks in on
        actual values."""
        s = CheckoutRequestSerializer(data=_base_payload())
        assert s.is_valid(), s.errors

    def test_blank_urls_still_pass(self):
        payload = _base_payload() | {"success_url": "", "cancel_url": ""}
        s = CheckoutRequestSerializer(data=payload)
        assert s.is_valid(), s.errors
