from __future__ import annotations

import logging

import stripe
from django.conf import settings
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import HouseholdSubscription, SubscriptionEvent, SubscriptionPlan
from .serializers import (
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
        return Response(result)


# ---------------------------------------------------------------------------
# Cancel / resume
# ---------------------------------------------------------------------------


class CancelSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        try:
            household = _household_for(request)
            sub = cancel_at_period_end(household)
        except SubscriptionError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(HouseholdSubscriptionSerializer(sub).data)


class ResumeSubscriptionView(APIView):
    permission_classes = [IsAuthenticated]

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

    permission_classes = [IsAuthenticated]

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

    permission_classes = [IsAuthenticated]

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
