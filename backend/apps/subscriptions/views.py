from __future__ import annotations

import json
import logging

import stripe
from django.conf import settings
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.users.permissions import IsAdminProfile

from .apple import AppleSubscriptionAlreadyBoundError, ensure_account_token
from .assn import AssnVerificationError, handle_signed_payload, sync_signed_transaction
from .handoff import HandoffUnavailableError, mint_handoff, redeem_handoff
from .models import (
    AndroidLinkToken,
    AppleClientError,
    HouseholdSubscription,
    SubscriptionEvent,
    SubscriptionPlan,
)
from .reporting import prune_unconsumed_tokens
from .serializers import (
    AndroidLinkTokenSerializer,
    AppleClientErrorSerializer,
    AppleSyncRequestSerializer,
    CheckoutHandoffRedeemSerializer,
    CheckoutRequestSerializer,
    HouseholdSubscriptionSerializer,
    SubscriptionEventSerializer,
    SubscriptionPlanSerializer,
    SwitchPlanRequestSerializer,
)
from .services import (
    SubscriptionError,
    cancel_at_period_end,
    cancel_scheduled_plan_change,
    create_checkout_session,
    handle_webhook_event,
    resume_subscription,
    switch_plan,
)

logger = logging.getLogger(__name__)


def _household_for(request: Request):
    household = getattr(request.user, "household", None)
    if household is None:
        raise SubscriptionError("User has no household yet.")
    return household


def _success_url_default() -> str:
    base = settings.PAYMENT_WEBSITE_URL or "http://localhost:8001"
    return f"{base}/subscription/success?session_id={{CHECKOUT_SESSION_ID}}"


def _cancel_url_default() -> str:
    base = settings.PAYMENT_WEBSITE_URL or "http://localhost:8001"
    return f"{base}/subscription/canceled"


# ---------------------------------------------------------------------------
# Plans
# ---------------------------------------------------------------------------


class PlanListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:  # noqa: ARG002
        plans = SubscriptionPlan.objects.filter(is_active=True)
        return Response(SubscriptionPlanSerializer(plans, many=True).data)


# ---------------------------------------------------------------------------
# Current subscription
# ---------------------------------------------------------------------------


class MySubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        return Response(HouseholdSubscriptionSerializer(sub).data)


# ---------------------------------------------------------------------------
# Checkout
# ---------------------------------------------------------------------------

# PAYMENTS_SWEEP #1: statuses under which a second checkout must be refused.
# Stripe stacks subscriptions per customer — a second completed checkout
# creates a second live subscription, and cancel() only reaches the one the
# local mirror points at, so the orphan keeps billing. past_due is included:
# the subscription is still live in Stripe's eyes (dunning), so a new
# checkout would stack on top of it rather than replace it.
CHECKOUT_BLOCKING_STATUSES = frozenset(
    {
        HouseholdSubscription.Status.TRIALING,
        HouseholdSubscription.Status.ACTIVE,
        HouseholdSubscription.Status.PAST_DUE,
    }
)


class CheckoutSessionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = CheckoutRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        existing = HouseholdSubscription.objects.filter(household=household).first()
        if existing is not None and existing.status in CHECKOUT_BLOCKING_STATUSES:
            return Response(
                {
                    "detail": "You already have an active subscription.",
                    "code": "subscription_exists",
                },
                status=status.HTTP_409_CONFLICT,
            )

        if data.get("plan_id"):
            plan = get_object_or_404(SubscriptionPlan, pk=data["plan_id"], is_active=True)
        else:
            plan = get_object_or_404(SubscriptionPlan, stripe_price_id=data["stripe_price_id"], is_active=True)

        success_url = data.get("success_url") or _success_url_default()
        cancel_url = data.get("cancel_url") or _cancel_url_default()

        # R1 (server-owned trial policy, folds PAYMENTS #2): the client no longer
        # chooses trial_days / with_trial_fee — they're ignored. A never-subscribed
        # household gets the mandatory $1 + 7-day trial (the consent checkout);
        # a repeat subscriber gets neither. "Never subscribed" = no prior
        # subscription start AND no prior SUBSCRIPTION_CREATED event.
        is_new = existing is None or (
            existing.started_at is None
            and not SubscriptionEvent.objects.filter(
                household=household, type=SubscriptionEvent.Type.SUBSCRIPTION_CREATED
            ).exists()
        )
        trial_days: int | None = None
        trial_fee_price_id: str | None = None
        # Promo codes are disabled on the consent checkout: a 100%-off promo would
        # zero the $1 invoice and void the monetary-transaction VPC (item 7).
        allow_promotion_codes = True
        if is_new:
            trial_days = 7
            allow_promotion_codes = False
            trial_fee_price_id = (settings.STRIPE_PRICE_ID_TRIAL_FEE or "").strip() or None
            if trial_fee_price_id is None:
                return Response(
                    {"detail": "Trial fee price is not configured on the server."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            result = create_checkout_session(
                household=household,
                plan=plan,
                success_url=success_url,
                cancel_url=cancel_url,
                trial_days=trial_days,
                trial_fee_price_id=trial_fee_price_id,
                allow_promotion_codes=allow_promotion_codes,
            )
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        # ★ Android link-out only (see CheckoutHandoff). The code is minted from
        # the URL we just received from Stripe — never from anything the client
        # sent — which is what keeps the redeem endpoint from being an open
        # redirect wearing our own domain.
        #
        # ★ The client composes the URL, not us. `WEB_APP_SUBSCRIPTION_URL` and
        # its siblings live in one mobile constant precisely so swapping the
        # scruffy Vercel host for the branded domain stays one line plus an OTA.
        # Building the URL here would drag a backend deploy into that swap.
        if data.get("with_handoff"):
            handoff = mint_handoff(
                household=household,
                checkout_url=result["url"],
                stripe_session_id=result.get("session_id", ""),
            )
            result = {**result, "handoff_code": handoff.code}

        return Response(result)


class CheckoutHandoffRedeemView(APIView):
    """Exchange a handoff code for its Stripe Checkout URL.

    ★ `AllowAny` BY DESIGN, and the design is the whole point: the caller is a
    browser Play has just opened, which carries no session, no JWT and no
    cookie. Authentication is the code itself — 80 bits, single-session,
    dead in 30 minutes. Requiring a login here would mean asking a parent to
    sign in again halfway through paying.

    The three failure modes — unknown, expired, past grace — collapse to one
    410 on purpose. They are indistinguishable to the parent and they have the
    same fix, and keeping them apart would tell a prober which codes exist.
    """

    permission_classes = [AllowAny]
    authentication_classes: list = []
    # Own scope rather than the default `anon` 100/hour. Redeem is once per
    # checkout, but mobile carriers put many parents behind one NAT address —
    # a rate tuned for credential stuffing would lock out real payers. Brute
    # force is not the threat model at 80 bits of entropy.
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "checkout_handoff"

    def post(self, request: Request) -> Response:
        serializer = CheckoutHandoffRedeemSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            url = redeem_handoff(serializer.validated_data["code"])
        except HandoffUnavailableError:
            return Response(
                {
                    "detail": "This checkout link has expired.",
                    "code": "handoff_unavailable",
                },
                status=status.HTTP_410_GONE,
            )

        return Response({"url": url})


class AppleAccountTokenView(APIView):
    """Mint (once) and return this household's StoreKit ``appAccountToken``.

    ★ This endpoint is the fix for a gap item 3 surfaced and could not close on
    its own: **a first purchase has nothing to bind to.** When the very first
    ``SUBSCRIBED`` notification arrives, ``originalTransactionId`` is unknown
    (nothing is bound yet) and a webhook has no authenticated caller — so
    ``resolve_household`` returns ``None`` and the notification lands
    ``UNMATCHED``, entitling nobody.

    The ``appAccountToken`` is the only thing that closes that loop: the client
    fetches it here, passes it to StoreKit at purchase, and Apple echoes it back
    on every notification for that subscription series.

    ★ POST, not GET, because it is a write on first call — it mints. It is
    idempotent thereafter (``ensure_account_token`` returns the stored value), so
    a client may call it before every purchase without consequence, which is
    exactly how it should be used: never cache it in client storage, just ask.

    Household-scoped server-side via ``_household_for``; the household is never
    read from the request body. Same auth discipline as every money endpoint here.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        sub, _ = HouseholdSubscription.objects.get_or_create(household=household)
        token = ensure_account_token(sub)
        return Response({"appAccountToken": str(token)})


class AppleSyncView(APIView):
    """Client-triggered verification of a StoreKit transaction.

    ★ THE RULE THIS ENDPOINT EXISTS TO ENFORCE (Gate A, rule 1): a device-local
    ``Transaction.currentEntitlements`` read may **trigger** a server check; it
    may never **assert** entitlement. So the client sends the signed transaction
    — not a boolean, not a product id, not "I am subscribed" — and the server
    verifies the JWS against Apple's roots before anything is written.

    That is the ``#672`` bleed lesson one layer down: there, a stale client flag
    was overridden by a correct server. If we accepted a client claim here, the
    server itself would be wrong and no client fix could recover it.

    Covers the two cases the webhook cannot:

    * **Restore purchases** — the customer reinstalls; Apple sends no new
      notification because nothing changed, so only the client can prompt us.
    * **The webhook lost the race** — a first purchase whose notification
      arrived before any binding existed and landed ``UNMATCHED``. The client
      re-presents the same transaction with an authenticated caller, so
      ``resolve_household``'s fallback resolves it.

    Returns the refreshed subscription so the client updates from the SERVER's
    answer, never from its own.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = AppleSyncRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            sub = sync_signed_transaction(
                signed_transaction=serializer.validated_data["signedTransaction"],
                household=household,
            )
        except AppleSubscriptionAlreadyBoundError as e:
            # Policy rule 3 — refused, recorded, alerted. 409 so the client can
            # show the account-recovery copy rather than a generic failure.
            return Response({"detail": str(e), "code": e.code}, status=status.HTTP_409_CONFLICT)
        except AssnVerificationError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(HouseholdSubscriptionSerializer(sub).data)


class AppleClientErrorView(APIView):
    """Record a client-side StoreKit failure (D17).

    ★ Why this endpoint exists at all: mobile telemetry is a NO-OP SHIM.
    ``@sentry/react-native`` was removed for the 3.1.1 / 1.3 resubmission, so
    the app's ``captureException`` writes nowhere. In rejection 7 a reviewer's
    purchase failed twice and the only evidence afterwards was two
    ``apple/account-token`` 200s and the absence of everything else. This is the
    one production diagnostic that would have named the error.

    ★ Fail-soft by design, and that is a deliberate inversion of the usual rule
    for a write endpoint. A malformed report is still evidence that something
    went wrong, so a validation error records what it can rather than 400-ing —
    the alternative is an endpoint that goes silent in exactly the situation it
    was built for. It never affects a purchase: the client fires and forgets.

    ★ Household resolved SERVER-SIDE from the authenticated caller, never read
    from the body — same discipline as every other endpoint in this module. A
    client cannot file a report against someone else's household.

    ★ Throttled. It is an authenticated write reachable on a loop from a device
    we do not control, so ``apple_client_error`` bounds it. The cap is generous
    relative to real use (a handful per failed purchase) and tight relative to
    abuse.
    """

    permission_classes = [IsAuthenticated]
    throttle_scope = "apple_client_error"

    def post(self, request: Request) -> Response:
        serializer = AppleClientErrorSerializer(data=request.data)
        # ★ Not `raise_exception=True`. See the fail-soft note above: we would
        # rather store a partial row than drop the only signal we get.
        serializer.is_valid()
        data = serializer.validated_data if serializer.validated_data else {}

        try:
            household = _household_for(request)
        except SubscriptionError:
            # A report from a user with no household is still worth keeping.
            household = None

        def _clean(key: str, limit: int) -> str:
            raw = data.get(key) or request.data.get(key) or ""
            return str(raw)[:limit] if raw else ""

        entry = AppleClientError.objects.create(
            household=household,
            stage=_clean("stage", 40) or "unknown",
            code=_clean("code", 64),
            message=_clean("message", 2000),
            sku=_clean("sku", 128),
            storefront=_clean("storefront", 16),
            device_model=_clean("deviceModel", 64),
            os_version=_clean("osVersion", 32),
            interface_idiom=_clean("interfaceIdiom", 16),
        )

        logger.warning(
            "Apple client error reported: stage=%s code=%s sku=%s storefront=%s idiom=%s",
            entry.stage,
            entry.code or "-",
            entry.sku or "-",
            entry.storefront or "-",
            entry.interface_idiom or "-",
        )
        # ★ Returns the id so a verification step can READ THE ROW BACK. A 2xx
        # from a view that silently dropped the write is the exact shape that
        # has cost rounds on this project; without an id the caller can only
        # confirm that the route answered.
        return Response({"id": str(entry.id)}, status=status.HTTP_201_CREATED)


class AndroidLinkTokenView(APIView):
    """Store the Play `externalTransactionToken` minted before an Android link-out.

    ★ Deliberately separate from `CheckoutSessionView`, not folded into it.
    There are two link-out paths and only one of them creates a Checkout
    session: `openExternalSubscriptionManagement` opens the hosted subscription
    page with no session at all, and *Switch to Annual* then charges the card
    from the browser via `/subscriptions/switch-plan/`. A token parameter on the
    checkout call would cover the subscribe path and silently miss every plan
    change — which is a reportable transaction.

    Android only, by construction: no other platform can mint a token. iOS never
    calls this.

    Same auth discipline as every other money endpoint in this module
    (authenticated account holder, household resolved server-side via
    `_household_for`). The household is never read from the request body.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        serializer = AndroidLinkTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        token = AndroidLinkToken.objects.create(
            household=household,
            token=serializer.validated_data["token"],
        )
        # Housekeeping on the hot path: one indexed DELETE. Tokens are minted
        # per link-out and most are never consumed, so pruning here keeps the
        # table bounded without a dedicated scheduled job. The drain command
        # prunes too, for households that stop linking out entirely.
        pruned = prune_unconsumed_tokens()

        return Response(
            {"id": str(token.id), "pruned": pruned},
            status=status.HTTP_201_CREATED,
        )


# ---------------------------------------------------------------------------
# Cancel / resume
# ---------------------------------------------------------------------------


class CancelSubscriptionView(APIView):
    # Parent-only billing action — was login-only (member-authz hotfix audit).
    permission_classes = [IsAuthenticated, IsAdminProfile]

    def post(self, request: Request) -> Response:
        try:
            household = _household_for(request)
            sub = cancel_at_period_end(household)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(HouseholdSubscriptionSerializer(sub).data)


class ResumeSubscriptionView(APIView):
    # Parent-only billing action — was login-only (member-authz hotfix audit).
    permission_classes = [IsAuthenticated, IsAdminProfile]

    def post(self, request: Request) -> Response:
        try:
            household = _household_for(request)
            sub = resume_subscription(household)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(HouseholdSubscriptionSerializer(sub).data)


class SwitchPlanView(APIView):
    """Plan change on the existing Stripe subscription, either direction.

    Monthly→annual applies immediately (prorated); annual→monthly is
    scheduled for period end. The view does not know or care which — it
    passes the target plan to services.switch_plan, which owns the
    direction decision server-side.

    Same auth discipline as cancel/resume (authenticated account holder,
    household-scoped via _household_for). Never creates a checkout session,
    so the PAYMENTS_SWEEP #1 no-stacking invariant holds by construction.
    """

    # Parent-only billing action — was login-only (member-authz hotfix audit).
    permission_classes = [IsAuthenticated, IsAdminProfile]

    def post(self, request: Request) -> Response:
        serializer = SwitchPlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        if data.get("plan_id"):
            plan = get_object_or_404(SubscriptionPlan, pk=data["plan_id"], is_active=True)
        else:
            plan = get_object_or_404(SubscriptionPlan, stripe_price_id=data["stripe_price_id"], is_active=True)

        try:
            sub = switch_plan(household, target_plan=plan)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(HouseholdSubscriptionSerializer(sub).data)


class CancelPlanChangeView(APIView):
    """Undo a scheduled period-end downgrade — the "Keep Annual" action.

    Releases the Stripe SubscriptionSchedule, which drops the pending phase
    and leaves the subscription exactly as it is (still annual, same renewal
    date). Same auth discipline as cancel/resume.
    """

    # Parent-only billing action — was login-only (member-authz hotfix audit).
    permission_classes = [IsAuthenticated, IsAdminProfile]

    def post(self, request: Request) -> Response:
        try:
            household = _household_for(request)
            sub = cancel_scheduled_plan_change(household)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(HouseholdSubscriptionSerializer(sub).data)


# ---------------------------------------------------------------------------
# Events / transactions
# ---------------------------------------------------------------------------


class TransactionListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        try:
            household = _household_for(request)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        events = SubscriptionEvent.objects.filter(household=household)
        return Response(SubscriptionEventSerializer(events, many=True).data)


# ---------------------------------------------------------------------------
# Webhook
# ---------------------------------------------------------------------------


@csrf_exempt
def apple_notifications_webhook(request):
    """App Store Server Notifications V2 endpoint.

    ★ Authentication is the **JWS signature**, not a shared secret. Unlike the
    Stripe webhook there is no header to compare: Apple signs the payload with a
    chain terminating at a root we pin ourselves
    (``apple_certs.PINNED_ROOTS``). So this view deliberately has no
    ``permission_classes`` and no secret — the cryptography is the authentication,
    and an unsigned or wrongly-signed body cannot get past
    ``assn.verify_notification``.

    ★ The status codes are load-bearing and are chosen in ``assn`` rather than
    here, because they encode *whose fault it is*:

      * **500** — our trust roots are unusable. Apple retries while we fix it.
        The alternative, a silent 200, would discard every notification during
        the outage; on a money path that is the worst available outcome.
      * **400** — the payload itself does not verify. Retrying cannot help.
      * **200** — accepted, deduped, or not ours (wrong environment). Stops the
        retry cycle.

    The body is never logged or stored: it is a signed JWS carrying customer
    transaction data, and we persist only the decoded summary we act on.
    """
    if request.method != "POST":
        return HttpResponse(status=405)

    try:
        body = json.loads(request.body.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return HttpResponse(status=400)

    signed_payload = body.get("signedPayload")
    if not signed_payload or not isinstance(signed_payload, str):
        return HttpResponse(status=400)

    try:
        outcome = handle_signed_payload(signed_payload)
    except Exception:
        # Never let an unexpected error return 200 — that would tell Apple the
        # notification was handled and stop the retries that could still save it.
        logger.exception("Unhandled error in App Store notification handler")
        return HttpResponse(status=500)

    return HttpResponse(status=outcome.http_status)


@csrf_exempt
def stripe_webhook(request):
    """Process Stripe subscription/invoice/charge events.

    Signature verification uses STRIPE_WEBHOOK_SECRET. Unset → reject.
    """
    if request.method != "POST":
        return HttpResponse(status=405)

    webhook_secret = settings.STRIPE_WEBHOOK_SECRET
    if not webhook_secret or webhook_secret in {"whsec_local", ""}:
        logger.warning("STRIPE_WEBHOOK_SECRET not configured; rejecting webhook.")
        return HttpResponse(status=400)

    sig_header = request.META.get("HTTP_STRIPE_SIGNATURE", "")
    payload = request.body
    try:
        event = stripe.Webhook.construct_event(payload, sig_header, webhook_secret)
    except ValueError:
        return HttpResponse(status=400)
    except stripe.SignatureVerificationError:
        return HttpResponse(status=400)

    try:
        handle_webhook_event(event)
    except Exception:
        logger.exception("Subscription webhook handler failed for event %s", event.get("id"))
        return HttpResponse(status=500)
    return HttpResponse(status=200)
