from __future__ import annotations

import logging
import secrets
from datetime import timedelta

import sentry_sdk
from django.conf import settings
from django.core.files.storage import default_storage
from django.core.mail import send_mail
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, Throttled, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from apps.chores.photo_storage import validate_image_signature

from .avatar_storage import build_avatar_key
from .models import PERSONAL_PIN_SAME_AS_MASTER, Household, Profile
from .permissions import IsAdminProfile, IsFreshAdminProfile, require_fresh_admin
from .serializers import (
    HouseholdSerializer,
    ProfileSerializer,
    RegisterSerializer,
    SetInitialPinSerializer,
    UserSerializer,
    VerifyMasterPinSerializer,
    VerifyProfilePinSerializer,
)

logger = logging.getLogger(__name__)


def _tokens_for(user) -> dict[str, str]:
    refresh = RefreshToken.for_user(user)
    return {"refresh": str(refresh), "access": str(refresh.access_token)}


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "auth_register"

    def post(self, request: Request) -> Response:
        from .admin_token import issue_admin_token

        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        # Bootstrap admin token for the registering session. The user just
        # set the master PIN as part of registration — we trust this single
        # moment without requiring a separate PIN-verification round-trip,
        # so the add-members flow that follows can hit POST /profiles/
        # (now IsAdminProfile-gated) without re-prompting.
        household = user.household
        admin_token, expires_at = issue_admin_token(household)
        return Response(
            {
                "user": UserSerializer(user).data,
                "tokens": _tokens_for(user),
                "admin_token": admin_token,
                "admin_token_expires_at": expires_at.isoformat(),
            },
            status=status.HTTP_201_CREATED,
        )


class CheckEmailView(APIView):
    """Pre-flight: is this email available before we walk the user through
    the rest of signup? RegisterSerializer.validate_email is the source of
    truth — this endpoint just lets the register form catch the conflict
    early. Returns 409 if taken, 200 if free.
    """

    permission_classes = [AllowAny]
    throttle_scope = "auth_check_email"

    def post(self, request: Request) -> Response:
        from django.contrib.auth import get_user_model

        User = get_user_model()
        email = (request.data.get("email") or "").strip().lower()
        if not email:
            return Response(
                {"email": ["Email is required."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if User.objects.filter(email__iexact=email).exists():
            return Response(
                {"email": ["An account with this email already exists."]},
                status=status.HTTP_409_CONFLICT,
            )
        return Response({"available": True}, status=status.HTTP_200_OK)


class LoginView(TokenObtainPairView):
    """Email+password login. Returns access + refresh + user payload."""

    permission_classes = [AllowAny]
    throttle_scope = "auth_login"

    def post(self, request: Request, *args, **kwargs) -> Response:
        """SimpleJWT's own ``post`` plus the ``user`` payload.

        This deliberately does NOT re-query by email after calling ``super()``,
        which is what it used to do. That second lookup could disagree with the
        one authentication actually made — it missed entirely on padded input
        (200 with no ``user`` key, so the client ran
        ``loadFromApiUser(undefined)``), and given two rows differing only by
        case it could return the OTHER account's profile alongside this
        account's tokens. ``serializer.user`` is by construction the user the
        credentials resolved to, so the two can no longer drift.
        """
        serializer = self.get_serializer(data=request.data)
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError as e:
            raise InvalidToken(e.args[0]) from e

        data = dict(serializer.validated_data)
        user = getattr(serializer, "user", None)
        if user is not None:
            data["user"] = UserSerializer(user).data
        return Response(data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        refresh_token = request.data.get("refresh")
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except Exception:
                pass
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        return Response(UserSerializer(request.user).data)


def _validate_iana_timezone(tz: str) -> None:
    """Reject anything that isn't a real IANA zone — it's stored verbatim and
    fed straight to ZoneInfo in the cron jobs. Shared by the manual PATCH
    path and the device auto-capture (UR #3)."""
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    if not tz:
        raise ValidationError({"timezone": "This field is required."})
    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise ValidationError({"timezone": f"Unknown timezone '{tz}'."}) from exc


class HouseholdView(APIView):
    """Read the current user's household (includes all profiles)."""

    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Every household edit is a parent action (rename, time zone, check-in
        # hour, master PIN). Before this, PATCH needed only the shared login —
        # anything holding it could set a new master PIN without knowing the
        # old one, and got a freshly minted admin token back.
        if self.request.method == "PATCH":
            return [permission() for permission in (IsAuthenticated, IsAdminProfile)]
        return super().get_permissions()

    def get(self, request: Request) -> Response:
        household = get_object_or_404(Household, owner=request.user)
        return Response(HouseholdSerializer(household).data)

    def patch(self, request: Request) -> Response:
        from django.db.models import F

        from .admin_token import issue_admin_token

        household = get_object_or_404(Household, owner=request.user)
        name = request.data.get("name")
        master_pin = request.data.get("master_pin")
        if master_pin is not None:
            # Setting the master PIN is a step-up action: a parent just proved
            # a PIN (Change Master PIN verifies the current one first; recovery
            # mints a fresh token from its emailed code).
            require_fresh_admin(request)
        pin_changed = False
        if name is not None:
            household.name = name
        # UR #3: manual timezone + daily check-in hour. Setting the timezone
        # here flips timezone_manually_set so the login auto-capture
        # (ReportTimezoneView) stops overwriting it.
        tz = request.data.get("timezone")
        if tz is not None:
            tz = str(tz).strip()
            _validate_iana_timezone(tz)
            household.timezone = tz
            household.timezone_manually_set = True
        checkin_hour = request.data.get("daily_checkin_hour")
        if checkin_hour is not None:
            if not isinstance(checkin_hour, int) or isinstance(checkin_hour, bool) or not 0 <= checkin_hour <= 23:
                return Response({"daily_checkin_hour": ["Must be an integer hour from 0 to 23."]}, status=400)
            household.daily_checkin_hour = checkin_hour
        if master_pin is not None:
            try:
                household.set_master_pin(master_pin)
            except ValueError as exc:
                return Response({"master_pin": [str(exc)]}, status=400)
            # Bump version atomically so admin tokens on other devices
            # are invalidated. F() composes correctly under concurrent
            # changes; refresh_from_db reads the bumped value before we
            # encode it into the freshly-issued token below.
            household.admin_token_version = F("admin_token_version") + 1
            pin_changed = True
        household.save()
        if pin_changed:
            household.refresh_from_db()
            admin_token, expires_at = issue_admin_token(household)
            payload = HouseholdSerializer(household).data
            payload["admin_token"] = admin_token
            payload["admin_token_expires_at"] = expires_at.isoformat()
            return Response(payload)
        return Response(HouseholdSerializer(household).data)


class CompleteOnboardingView(APIView):
    """Stamp the requesting user's household as having completed the
    post-signup onboarding flow. Idempotent — repeated calls don't update
    the timestamp once it's set."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        from django.utils import timezone

        household = get_object_or_404(Household, owner=request.user)
        if household.onboarding_completed_at is None:
            household.onboarding_completed_at = timezone.now()
            household.save(update_fields=["onboarding_completed_at"])
        return Response(HouseholdSerializer(household).data)


class ReportTimezoneView(APIView):
    """Stamp the household's IANA timezone from the client device.

    Phase-2 time-based notifications (Daily Check-In / Overdue / Reward Due)
    compute local-today / local-now / the morning send-hour against
    ``Household.timezone``. The client POSTs its device tz on launch/login;
    household-level, last-write-wins UNLESS the parent has pinned the tz
    manually via PATCH /household/ (``timezone_manually_set`` — UR #3), in
    which case this endpoint no-ops. Idempotent and cheap — safe to call
    every launch.

    Any authenticated member may stamp THEIR OWN household's tz (it's already
    hard-scoped to ``owner=request.user`` — no IDOR). Intentionally NOT
    admin-gated: this feature exists to keep notification timing correct, and
    admin-gating would leave a web-mostly parent's (or kid-opens-first)
    household on UTC until a parent next opens mobile (SECURITY_SWEEP #9 was a
    self-healing note, not a vulnerability).
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        tz = (request.data.get("timezone") or "").strip()
        _validate_iana_timezone(tz)
        household = get_object_or_404(Household, owner=request.user)
        # UR #3: a manually-pinned timezone (PATCH /household/) wins over the
        # device auto-report — server-enforced so the next login can't
        # clobber the parent's explicit choice.
        if household.timezone_manually_set:
            return Response({"timezone": household.timezone, "timezone_manually_set": True})
        if household.timezone != tz:
            household.timezone = tz
            household.save(update_fields=["timezone"])
        return Response({"timezone": household.timezone, "timezone_manually_set": False})


def _enforce_pin_lockout(household: Household) -> None:
    """Reject PIN verification while the household is in failure backoff.

    Raises 429 (Throttled) with a Retry-After hint. Shared by the master-PIN
    and profile-PIN verify endpoints (S1b #3/#4) — the control is keyed on
    failed attempts per household, so correct verifies are never throttled.
    """
    remaining = household.pin_lock_remaining()
    if remaining > 0:
        raise Throttled(wait=remaining, detail="Too many failed PIN attempts. Try again shortly.")


class VerifyMasterPinView(APIView):
    """Verify the master PIN and issue an admin context token.

    Response shape:
        200 { valid: true, admin_token, admin_token_expires_at }
        200 { valid: false }
        429 when the household is in failure-backoff (too many wrong PINs)
    """

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        from .admin_token import issue_admin_token

        serializer = VerifyMasterPinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        household = get_object_or_404(Household, owner=request.user)
        _enforce_pin_lockout(household)
        valid = household.check_master_pin(serializer.validated_data["master_pin"])
        if not valid:
            household.register_pin_failure()
            return Response({"valid": False})
        household.register_pin_success()
        admin_token, expires_at = issue_admin_token(household)
        return Response(
            {
                "valid": True,
                "admin_token": admin_token,
                "admin_token_expires_at": expires_at.isoformat(),
            }
        )


RECOVERY_EMAIL_NOT_SENT = "We couldn't send your code. Please try again in a minute."


class RecoverMasterPinView(APIView):
    """Unauthed. Emails a 6-digit reset token to the household owner."""

    permission_classes = [AllowAny]
    throttle_scope = "master_pin_recovery"

    def post(self, request: Request) -> Response:
        email = (request.data.get("email") or "").strip().lower()
        if not email:
            raise ValidationError({"email": "required"})
        # Always return 200 regardless of match — don't leak which emails exist.
        household = Household.objects.filter(owner__email__iexact=email).first()
        if household is not None:
            token = f"{secrets.randbelow(1_000_000):06d}"
            household.pin_reset_token = token
            household.pin_reset_expires_at = timezone.now() + timedelta(minutes=15)
            household.pin_reset_attempts = 0  # fresh code, fresh budget
            household.save(update_fields=["pin_reset_token", "pin_reset_expires_at", "pin_reset_attempts"])
            # A failed send used to be swallowed (fail_silently=True): the
            # parent waited for a code that never came and nothing recorded
            # it. Now it's reported and the parent is told to try again.
            try:
                sent = send_mail(
                    subject="HouseHeld master PIN reset",
                    message=(
                        f"Your HouseHeld master PIN reset code is: {token}\n\n"
                        "This code expires in 15 minutes. If you didn't request this, ignore this email."
                    ),
                    from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "no-reply@househeld.app"),
                    recipient_list=[household.owner.email],
                )
                if sent != 1:
                    raise RuntimeError(f"master PIN recovery email not sent (sent={sent})")
            except Exception as exc:
                # WARNING, not ERROR: Sentry's logging integration makes an
                # event of every ERROR record, so logger.exception here plus
                # capture_exception reported each failure twice.
                logger.warning(
                    "Master PIN recovery email failed for household %s: %s", household.id, type(exc).__name__
                )
                sentry_sdk.capture_exception(exc)
                # No code reached the parent, so none should stay redeemable.
                household.pin_reset_token = ""
                household.pin_reset_expires_at = None
                household.save(update_fields=["pin_reset_token", "pin_reset_expires_at"])
                # Only an existing account reaches this branch, so a failed
                # send says the email has an account. That's accepted: it needs
                # our mail provider to be failing, and the parent needs to know
                # no code is coming.
                return Response(
                    {"detail": RECOVERY_EMAIL_NOT_SENT},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )
        return Response({"ok": True})


# Max wrong-code attempts before the token is burned. Combined with the 15-min
# expiry and per-IP throttle, makes the 6-digit code non-brute-forceable.
MAX_PIN_RESET_ATTEMPTS = 5


class ConfirmMasterPinRecoveryView(APIView):
    """Unauthed. Consumes reset token + new PIN. On success bumps
    `admin_token_version` so any admin token attackers may have obtained
    against the OLD PIN is invalidated, then issues a fresh admin token
    for the recovering session.

    Recovery does NOT replace authentication — the user must still be
    logged in (have a valid access JWT) for the returned admin token to
    be useful. See PR α-1 design doc.
    """

    permission_classes = [AllowAny]
    throttle_scope = "master_pin_confirm"

    def post(self, request: Request) -> Response:
        import hmac

        from django.db.models import F

        from .admin_token import issue_admin_token  # local import to avoid cycle

        email = (request.data.get("email") or "").strip().lower()
        token = (request.data.get("token") or "").strip()
        new_pin = (request.data.get("new_pin") or "").strip()
        if not email or not token or not new_pin:
            raise ValidationError("email, token and new_pin are required")
        household = Household.objects.filter(owner__email__iexact=email).first()
        if household is None or not household.pin_reset_token:
            raise ValidationError("Invalid reset request")
        # Burn the token after MAX_PIN_RESET_ATTEMPTS wrong codes.
        if household.pin_reset_attempts >= MAX_PIN_RESET_ATTEMPTS:
            household.pin_reset_token = ""
            household.pin_reset_expires_at = None
            household.save(update_fields=["pin_reset_token", "pin_reset_expires_at"])
            raise ValidationError("Reset code expired")
        # Constant-time compare (SECURITY_SWEEP #10) — avoid the byte-by-byte
        # short-circuit of `!=` that leaks the matching prefix length via timing.
        if not hmac.compare_digest(household.pin_reset_token, token):
            household.pin_reset_attempts = F("pin_reset_attempts") + 1
            household.save(update_fields=["pin_reset_attempts"])
            raise ValidationError("Invalid reset code")
        if household.pin_reset_expires_at is None or household.pin_reset_expires_at < timezone.now():
            raise ValidationError("Reset code expired")
        try:
            household.set_master_pin(new_pin)
        except ValueError as exc:
            raise ValidationError({"new_pin": str(exc)}) from exc
        household.pin_reset_token = ""
        household.pin_reset_expires_at = None
        household.pin_reset_attempts = 0
        # Invalidate any admin tokens issued under the old PIN. F() so
        # concurrent recovery attempts compose; refresh_from_db so we
        # encode the bumped version into the returned admin token.
        household.admin_token_version = F("admin_token_version") + 1
        household.save()
        household.refresh_from_db()
        admin_token, expires_at = issue_admin_token(household)
        return Response(
            {
                "ok": True,
                "admin_token": admin_token,
                "admin_token_expires_at": expires_at.isoformat(),
            }
        )


class ProfileAvatarUploadView(APIView):
    """Server-mediated profile-avatar upload.

    Mirrors rewards.RewardImageUploadView (itself a mirror of
    chores.UploadPhotoView): POST multipart `image` → stores under a private
    per-household S3 key `avatars/{household_id}/...`, returns {key, url}. The
    mobile editor persists the KEY in Profile.avatar_url; ProfileSerializer
    signs it on read. Replaces the flow that sent a local file:// URI straight
    into the URLField (400 "Enter a valid URL." — the avatar was the one image
    field left behind when QA-7 PR-C fixed rewards).

    Auth: the SAME gate as editing a profile (IsAuthenticated + IsAdminProfile
    — see ProfileViewSet._ADMIN_ACTIONS). Deliberately NOT IsHouseholdEntitled:
    profile PATCH doesn't require entitlement today, and adding it here would
    silently take avatar editing away from un-entitled households.

    These are photographs of minors: the bucket stays private (signed reads),
    and both compliance deletion sweeps purge the `avatars/` prefix.
    Reuses the chore-photo size/type caps and the magic-byte sniff.
    """

    permission_classes = [IsAuthenticated, IsAdminProfile]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request) -> Response:
        upload = request.FILES.get("image")
        if upload is None:
            raise ValidationError({"image": "No image file provided."})
        content_type = (getattr(upload, "content_type", "") or "").lower()
        if content_type not in settings.CHORE_PHOTO_ALLOWED_TYPES:
            raise ValidationError({"image": f"Unsupported file type '{content_type}'. Allowed: images only."})
        if upload.size > settings.CHORE_PHOTO_MAX_BYTES:
            max_mb = settings.CHORE_PHOTO_MAX_BYTES // (1024 * 1024)
            raise ValidationError({"image": f"File too large (max {max_mb} MB)."})
        # Vuln #3 parity: don't trust the client Content-Type — sniff the bytes.
        validate_image_signature(upload, field="image")

        household = Household.objects.filter(owner=request.user).first()
        if household is None:
            raise ValidationError("User has no household.")

        key = build_avatar_key(household.id)
        saved_key = default_storage.save(key, upload)
        return Response(
            {"key": saved_key, "url": default_storage.url(saved_key)},
            status=status.HTTP_201_CREATED,
        )


class ProfileViewSet(viewsets.ModelViewSet):
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]

    # Admin-only: creating, editing, or deleting profiles (esp. changing
    # role) is privilege-elevation territory. Reads stay open so anyone
    # signed in can see household profiles for profile-select.
    _ADMIN_ACTIONS = {"create", "update", "partial_update", "destroy"}

    def get_permissions(self):
        # Deleting a profile needs a FRESH parent proof (sweep S-10: a kid
        # deleted itself under a parent's cached 24 h token).
        if self.action == "destroy":
            return [permission() for permission in (IsAuthenticated, IsFreshAdminProfile)]
        if self.action in self._ADMIN_ACTIONS:
            return [permission() for permission in (IsAuthenticated, IsAdminProfile)]
        return super().get_permissions()

    def perform_update(self, serializer):
        # Sweep S-06: changing ANY profile's role needs a fresh parent proof.
        # The edit screen re-sends the current role on every save, so only an
        # actual change triggers the step-up.
        new_role = serializer.validated_data.get("role")
        if new_role is not None and new_role != serializer.instance.role:
            require_fresh_admin(self.request)
        serializer.save()

    def get_serializer_context(self):
        # Scope avatar_key writes to the caller's household —
        # ProfileSerializer.validate_avatar_key rejects any key outside
        # avatars/{household}/ and fails CLOSED when this is absent.
        context = super().get_serializer_context()
        if self.request.user.is_authenticated:
            household = Household.objects.filter(owner=self.request.user).first()
            if household is not None:
                context["household_id"] = household.id
        return context

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return Profile.objects.none()
        return Profile.objects.filter(household__owner=user)

    def perform_create(self, serializer):
        household = get_object_or_404(Household, owner=self.request.user)
        # Creating a PARENT profile is a role grant — same step-up as S-06.
        if serializer.validated_data.get("role") == Profile.Role.ADMIN:
            require_fresh_admin(self.request)
        profile = serializer.save(household=household)
        # If the household already completed VPC, new under-13 profiles inherit
        # consent automatically — one verifying action authorizes all children
        # added to the same household.
        if (
            household.coppa_consent_at
            and profile.role == Profile.Role.MEMBER
            and not profile.coppa_consent_given
            and profile.is_under_13
        ):
            from django.utils import timezone as djtz

            profile.coppa_consent_given = True
            profile.coppa_consent_date = djtz.now()
            profile.coppa_verification_method = Profile.VerificationMethod.STRIPE_CHARGE
            profile.coppa_verification_ref = "household_inherited"
            profile.save(
                update_fields=[
                    "coppa_consent_given",
                    "coppa_consent_date",
                    "coppa_verification_method",
                    "coppa_verification_ref",
                ]
            )

    def perform_destroy(self, instance):
        # Route the plain REST DELETE through the compliance pipeline so it
        # can no longer bypass erasure (S1 audit #2): this guarantees an
        # immutable audit + DataDeletionRequest record AND removes the
        # child's photos from S3, identical to the dedicated deletion
        # endpoint. The last-admin / ownership guards live in the service.
        from apps.compliance.services import VPCError, delete_profile_data
        from apps.compliance.views import _ip, _ua

        try:
            delete_profile_data(
                actor=self.request.user,
                subject_profile=instance,
                ip=_ip(self.request),
                user_agent=_ua(self.request),
            )
        except VPCError as exc:
            # Preserve the 403 the viewset previously returned (e.g. last admin).
            raise PermissionDenied(str(exc)) from exc

    @action(detail=True, methods=["post"], permission_classes=[permissions.IsAuthenticated])
    def verify_pin(self, request: Request, pk=None) -> Response:
        from .admin_token import issue_admin_token

        profile = self.get_object()
        household = profile.household
        _enforce_pin_lockout(household)
        serializer = VerifyProfilePinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pin = serializer.validated_data["pin"]
        # Master PIN is a universal override per product spec — accept it
        # anywhere a profile PIN is requested. Because of that override, a
        # failed profile-verify counts toward the SAME household lockout as
        # the master-PIN endpoint (S1b) — otherwise this is a brute-force
        # bypass of the master-PIN lock.
        #
        # check_pin() returns True for a PINLESS profile (no gate to pass),
        # so `valid` must distinguish the three ways it can be true:
        # a real personal-PIN match, the pinless pass-through, or the
        # master override. Only the first and last are *proven credentials*.
        personal_ok = profile.has_pin_set and profile.check_pin(pin)
        master_ok = False if personal_ok else household.check_master_pin(pin)
        valid = personal_ok or (not profile.has_pin_set) or master_ok
        if not valid:
            household.register_pin_failure()
            return Response({"valid": False})
        household.register_pin_success()
        payload: dict[str, object] = {"valid": True}
        # Bryson #7 — a proven ADMIN credential at a profile gate also mints
        # the admin context token, reusing VerifyMasterPinView's discipline:
        # _enforce_pin_lockout ran first, the shared S1b household counter
        # was fed above, and issue_admin_token binds the token to owner_id +
        # the current admin_token_version (so a master-PIN change/recovery
        # atv bump still revokes it). Every condition is server-derived:
        #   * admin-in-own-household: get_object() -> get_queryset() scopes
        #     to household__owner=request.user, and the role comes from the
        #     profile ROW — the client's activeProfile is never consulted;
        #   * proven credential only: the pinless pass-through (valid but
        #     nothing proven) must NEVER mint, or any JWT holder could
        #     elevate by posting garbage at a pinless admin profile.
        # A member/child profile never mints, whichever PIN matched.
        if profile.is_admin and (personal_ok or master_ok):
            admin_token, expires_at = issue_admin_token(household)
            payload["admin_token"] = admin_token
            payload["admin_token_expires_at"] = expires_at.isoformat()
        return Response(payload)

    @action(
        detail=True,
        methods=["post"],
        url_path="set-initial-pin",
        permission_classes=[permissions.IsAuthenticated],
    )
    def set_initial_pin(self, request: Request, pk=None) -> Response:
        """First-set PIN exemption (forced-PIN token gap, FORCED_PIN_TOKEN_GAP_RECON).

        The owner's JWT alone may set a PIN on an ADMIN profile IN THEIR OWN
        HOUSEHOLD whose PIN is CURRENTLY EMPTY — the empty→set transition
        only, `pin` field only. Without this, the mandatory personal-PIN
        creation (#490) dead-ends whenever no admin token exists (pre-#500
        accounts, sign-out wipe, 24h expiry, new device): the gate fires
        before any mint opportunity and the admin-gated PATCH 403s forever.

        Security argument for the exemption: a pinless admin profile is
        ALREADY fully enterable by anyone holding the device (profile tap
        enters with no challenge), so first-setting a PIN strictly INCREASES
        protection — nothing guarded by the admin token becomes newly
        reachable. Every condition is server-derived:
          * own household: get_object() -> get_queryset() scopes to
            household__owner=request.user (cross-household/non-owner = 404);
          * admin profile only: role comes from the profile ROW;
          * first-set only: the conditional UPDATE below writes iff the
            stored pin is still empty — an existing PIN is never touched, so
            OVERWRITING stays admin-token-gated via PATCH (unchanged), and a
            concurrent set can't be clobbered (atomic, no TOCTOU window).
        No token is minted here — setting a PIN is not proving one; the
        client mints legitimately via verify_pin afterwards (#490 discipline
        untouched).
        """
        from django.contrib.auth.hashers import make_password

        profile = self.get_object()
        if not profile.is_admin:
            raise PermissionDenied("Initial PIN set applies to admin profiles only.")
        serializer = SetInitialPinSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw_pin = serializer.validated_data["pin"]
        # D-4: this path hashes directly (conditional UPDATE), so it doesn't go
        # through Profile.set_pin — check the master PIN here too.
        if profile.household.check_master_pin(raw_pin):
            raise ValidationError({"pin": [PERSONAL_PIN_SAME_AS_MASTER]})
        updated = Profile.objects.filter(pk=profile.pk, pin="").update(pin=make_password(raw_pin))
        if not updated:
            raise PermissionDenied("This profile already has a PIN; changing it requires admin verification.")
        profile.refresh_from_db(fields=["pin"])
        return Response(ProfileSerializer(profile).data)


class ResetDemoView(APIView):
    """Wipe and re-seed the demo household.

    Gated by THREE layers of defense (PR α-1 Area 3 lockdown):
    1. `DEMO_RESET_ALLOWED` setting must be True. prod.py hard-overrides
       this to False so a misconfigured `DEMO_RESET_ALLOWED=true` env var
       on production cannot reach this view.
    2. `DEMO_RESET_SECRET` setting must be non-empty AND match the
       `X-Demo-Reset-Token` header.
    3. Per-IP throttle at 1/hour (`demo_reset` scope).

    Trusting `DEBUG` alone is unsafe — any environment where DEBUG is
    accidentally True (typo, restored config, forgotten dev branch) would
    have exposed "wipe demo household" to anyone on the internet.
    """

    permission_classes = [AllowAny]
    throttle_scope = "demo_reset"

    def post(self, request: Request) -> Response:
        from django.conf import settings
        from django.core.management import call_command

        if not getattr(settings, "DEMO_RESET_ALLOWED", False):
            raise PermissionDenied("Demo reset is disabled.")
        expected = getattr(settings, "DEMO_RESET_SECRET", "") or ""
        provided = request.headers.get("X-Demo-Reset-Token", "")
        if not expected or provided != expected:
            raise PermissionDenied("Demo reset is disabled.")
        try:
            call_command("seed_demo", "--reset")
        except Exception as exc:
            return Response(
                {"detail": f"Reset failed: {exc}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return Response({"reset": True})


class SafeTokenRefreshView(TokenRefreshView):
    """TokenRefreshView that returns 401 (not 500) when the token's user is gone.

    This happens after `seed_demo --reset` deletes the demo user — any stored
    refresh token points to a non-existent user, which upstream raises
    `User.DoesNotExist`. Treat it as expired and let the client re-login.
    """

    def post(self, request, *args, **kwargs):
        try:
            return super().post(request, *args, **kwargs)
        except (InvalidToken, TokenError):
            raise
        except Exception:
            from rest_framework.exceptions import AuthenticationFailed

            raise AuthenticationFailed("Token is no longer valid.")
