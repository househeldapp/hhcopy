from __future__ import annotations

from urllib.parse import urlsplit

from rest_framework import serializers

from .models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan

# Stripe Checkout success_url / cancel_url accept any string Stripe can
# redirect to; the mobile app uses the househeld:// custom URL scheme so
# iOS bounces straight back into the installed app instead of opening a
# browser. DRF's stock URLField only allows http/https/ftp/ftps, so we
# validate the scheme + minimal structure ourselves. The admin
# re-subscribe flow keeps using https URLs, so both schemes coexist here.
ALLOWED_CHECKOUT_RETURN_URL_SCHEMES = frozenset({"http", "https", "househeld"})


def _validate_checkout_return_url(value: str) -> None:
    try:
        parsed = urlsplit(value)
    except ValueError as exc:
        raise serializers.ValidationError("Enter a valid URL.") from exc
    if parsed.scheme not in ALLOWED_CHECKOUT_RETURN_URL_SCHEMES:
        raise serializers.ValidationError(
            f"URL scheme must be one of: {', '.join(sorted(ALLOWED_CHECKOUT_RETURN_URL_SCHEMES))}."
        )
    if not parsed.netloc and not parsed.path:
        raise serializers.ValidationError("Enter a valid URL.")


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionPlan
        fields = [
            "id",
            "stripe_price_id",
            "name",
            "description",
            "amount_cents",
            "currency",
            "interval",
            "features",
            "is_recommended",
            "is_active",
        ]


class HouseholdSubscriptionSerializer(serializers.ModelSerializer):
    plan = SubscriptionPlanSerializer(read_only=True)
    is_entitled = serializers.BooleanField(read_only=True)
    # Deliberately shadows the raw column with the resolved value (Stripe
    # price mirror → plan FK → ""). Clients must never re-derive the interval
    # from `plan.interval`: a live row can have a NULL plan FK, which used to
    # read as monthly and showed annual households the wrong switch
    # affordance (ANNUAL_DOWNGRADE_RECON §3).
    billing_interval = serializers.CharField(source="resolved_billing_interval", read_only=True)
    # ★ Same shadowing discipline as `billing_interval` above, and for the same
    # reason one provider down: the Stripe period columns are never written for
    # an Apple row, so serialising them raw sent `null` and blanked every date
    # on the subscription screen. These source from the model properties so
    # there is ONE definition of "when does access end" per provider, shared
    # with the entitlement decision rather than re-derived per reader.
    current_period_end = serializers.DateTimeField(source="resolved_period_end", read_only=True)
    cancel_at_period_end = serializers.BooleanField(source="resolved_cancel_at_period_end", read_only=True)
    # Scheduled-but-not-yet-effective plan change (period-end downgrade).
    pending_plan = SubscriptionPlanSerializer(read_only=True)
    # ★ Whether a real Stripe subscription backs this row. False for the
    # seeded demo household, whose billing actions can only fail. Clients
    # gate on this to render text instead of an actionable control — see the
    # property's docstring on the model.
    is_billing_managed = serializers.BooleanField(read_only=True)
    # ★ "Has this household completed the $1 parental-consent charge?"
    #
    # Exists for the (setup)/payment `consented` state: the $1 succeeded but no
    # subscription was started yet (the parent abandoned between the two steps,
    # or cancelled Apple's sheet). That screen must read SERVER state, never
    # local — otherwise an abandoned signup returning on a fresh launch would be
    # re-charged for consent it has already given.
    #
    # ★ Deliberately a BOOLEAN, not `coppa_consent_at`. The client only needs to
    # know whether consent exists; the timestamp is COPPA audit data with no
    # client use, and shipping it would widen the payload for nothing. Same
    # minimal-disclosure reasoning as `is_billing_managed` exposing a flag
    # rather than the Stripe ids.
    # ★ Which billing provider backs this row. Clients branch on it because an
    # Apple-billed subscription cannot be cancelled or changed through our
    # endpoints at all — those call `stripe.Subscription.modify` and raise.
    # Same "render text, not a control that can only error" precedent as
    # `is_billing_managed`.
    provider = serializers.CharField(read_only=True)
    consent_recorded = serializers.SerializerMethodField()

    def get_consent_recorded(self, obj) -> bool:
        return obj.household.coppa_consent_at is not None

    class Meta:
        model = HouseholdSubscription
        fields = [
            "id",
            "plan",
            "billing_interval",
            "status",
            "is_entitled",
            "started_at",
            "trial_ends_at",
            "current_period_start",
            "current_period_end",
            "cancel_at_period_end",
            "canceled_at",
            "pending_plan",
            "pending_plan_effective_at",
            "is_billing_managed",
            "provider",
            "consent_recorded",
        ]


class SubscriptionEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionEvent
        fields = [
            "id",
            "type",
            "status",
            "description",
            "amount_cents",
            "currency",
            "occurred_at",
        ]


class CheckoutRequestSerializer(serializers.Serializer):
    plan_id = serializers.UUIDField(required=False)
    stripe_price_id = serializers.CharField(required=False)
    # CharField + custom validator (not URLField) so the mobile setup flow
    # can pass househeld://... deep links — see
    # ALLOWED_CHECKOUT_RETURN_URL_SCHEMES above for the allowlist.
    success_url = serializers.CharField(required=False, allow_blank=True, validators=[_validate_checkout_return_url])
    cancel_url = serializers.CharField(required=False, allow_blank=True, validators=[_validate_checkout_return_url])
    trial_days = serializers.IntegerField(required=False, min_value=0, max_value=90)
    # QA Wave 3 Phase 3 B6: when True, the view adds the one-time $1
    # trial-fee line item (from settings.STRIPE_PRICE_ID_TRIAL_FEE) so
    # the Checkout session bills $1 upfront alongside the recurring
    # price with a 7-day trial. Default False preserves the legacy
    # single-line-item checkout for any existing callers (re-subscribe
    # flow, etc.).
    with_trial_fee = serializers.BooleanField(required=False, default=False)
    # ★ Android only. When True the response carries a `handoff_code` standing
    # in for the Stripe URL, so Play's user-choice screen can display OUR host
    # instead of `checkout.stripe.com/c/pay/cs_live_…`. Default False leaves
    # iOS and web on the raw Stripe URL, which is what Apple 3.1.1 wants and
    # what every existing caller already gets.
    with_handoff = serializers.BooleanField(required=False, default=False)

    def validate(self, attrs):
        if not attrs.get("plan_id") and not attrs.get("stripe_price_id"):
            raise serializers.ValidationError("Provide either plan_id or stripe_price_id.")
        return attrs


class CheckoutHandoffRedeemSerializer(serializers.Serializer):
    """Redeem a checkout handoff code for its Stripe URL.

    ★ The code travels in the BODY, not the path. An unauthenticated GET with
    the code in the URL would write a live bearer capability into every access
    log, proxy log and Sentry breadcrumb between the parent's browser and us.
    """

    code = serializers.CharField(max_length=32, trim_whitespace=True)


class AndroidLinkTokenSerializer(serializers.Serializer):
    """A Play `externalTransactionToken` minted on-device before a link-out.

    Opaque and Google-issued, so there is nothing to validate semantically —
    only a length bound, so a malformed client cannot write an unbounded string
    into the column. The household is taken from the authenticated request and
    is never accepted from the client.
    """

    token = serializers.CharField(max_length=1024, allow_blank=False, trim_whitespace=True)


class SwitchPlanRequestSerializer(serializers.Serializer):
    """Target plan for a plan change (monthly→annual or annual→monthly).

    Only the target is accepted. Direction, interval, eligibility and which
    Stripe mechanism applies (immediate modify vs period-end
    SubscriptionSchedule) are all decided server-side in
    ``services.switch_plan`` — the client's choice is never trusted for the
    money decision.
    """

    plan_id = serializers.UUIDField(required=False)
    stripe_price_id = serializers.CharField(required=False)

    def validate(self, attrs):
        if not attrs.get("plan_id") and not attrs.get("stripe_price_id"):
            raise serializers.ValidationError("Provide either plan_id or stripe_price_id.")
        return attrs


class AppleSyncRequestSerializer(serializers.Serializer):
    """A client-presented StoreKit ``JWSTransaction``.

    ★ One field, and that is the design. The client may hand us a SIGNED
    TRANSACTION and nothing else — no product id, no boolean, no "I am
    entitled". Everything the server acts on is read out of the verified JWS, so
    a compromised or buggy client cannot assert state it has not paid for.
    """

    signedTransaction = serializers.CharField(max_length=20000)  # noqa: N815 — Apple's field name


class AppleClientErrorSerializer(serializers.Serializer):
    """A client-reported StoreKit failure (D17).

    ★ Every field is length-capped and every field but ``stage`` is optional.
    This is untrusted client text landing in our database, so the caps are the
    security control, not cosmetics: ``message`` in particular is free-form and
    comes straight from a native error. Truncation happens here rather than at
    the model so an over-long field is accepted-and-trimmed instead of 400'd —
    a diagnostic endpoint that rejects the very report it exists to collect
    would be worse than useless on the one day it matters.

    ★ `allow_blank` throughout, deliberately. "The client asked and could not
    answer" is a real, informative state (an unreadable storefront is itself a
    symptom) and must be recordable. A required field would force the client to
    invent a value.
    """

    stage = serializers.CharField(max_length=40)
    code = serializers.CharField(max_length=64, required=False, allow_blank=True, allow_null=True)
    message = serializers.CharField(max_length=2000, required=False, allow_blank=True, allow_null=True)
    sku = serializers.CharField(max_length=128, required=False, allow_blank=True, allow_null=True)
    storefront = serializers.CharField(max_length=16, required=False, allow_blank=True, allow_null=True)
    deviceModel = serializers.CharField(  # noqa: N815 — client camelCase
        max_length=64, required=False, allow_blank=True, allow_null=True
    )
    osVersion = serializers.CharField(  # noqa: N815 — client camelCase
        max_length=32, required=False, allow_blank=True, allow_null=True
    )
    interfaceIdiom = serializers.CharField(  # noqa: N815 — client camelCase
        max_length=16, required=False, allow_blank=True, allow_null=True
    )
