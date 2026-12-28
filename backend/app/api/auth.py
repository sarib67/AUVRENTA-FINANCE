from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    create_token,
    decode_token,
    hash_password,
    hash_refresh_token,
    verify_password,
    verify_refresh_token,
)
from app.db.session import get_db
from app.models.user import AuthSession, User, Workspace
from app.services.email_service import OtpPurpose, email_service
from app.services.redis_otp import (
    RedisUnavailableError,
    generate_otp_code,
    mask_email_address,
    normalize_email,
    redis_otp_service,
)

router = APIRouter(prefix="/auth", tags=["Authentication"])
bearer_scheme = HTTPBearer(auto_error=False)


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str | None = None
    full_name: str = Field(min_length=2, max_length=100)
    workspace_name: str | None = Field(default=None, min_length=2, max_length=120)
    company_name: str | None = Field(default=None, min_length=2, max_length=120)
    remember_me: bool = False

    @field_validator("password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        if not any(ch.isalpha() for ch in v) or not any(ch.isdigit() for ch in v):
            raise ValueError("Password must include both letters and numbers.")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class VerifyOtpRequest(BaseModel):
    challenge_token: str | None = Field(default=None, min_length=8)
    challenge_id: str | None = Field(default=None, min_length=8)
    otp: str = Field(pattern=r"^\d{6}$")
    purpose: OtpPurpose | None = None
    email: EmailStr | None = None
    remember_me: bool | None = None


class ResendOtpRequest(BaseModel):
    challenge_token: str | None = Field(default=None, min_length=8)
    challenge_id: str | None = Field(default=None, min_length=8)
    email: str | None = None
    recipient: str | None = None
    to: str | None = None
    target_email: str | None = None
    purpose: str | None = None


class ChangeRegistrationEmailRequest(BaseModel):
    challenge_token: str | None = Field(default=None, min_length=8)
    challenge_id: str | None = Field(default=None, min_length=8)
    new_email: EmailStr | None = None
    email: EmailStr | None = None


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()[:64]
    return request.client.host[:64] if request.client else "unknown"


def _slugify_workspace(name: str) -> str:
    cleaned = "".join(ch.lower() if ch.isalnum() else "-" for ch in name.strip())
    while "--" in cleaned:
        cleaned = cleaned.replace("--", "-")
    return cleaned.strip("-")[:80] or "auvrenta-workspace"


def _set_refresh_cookie(request: Request, response: Response, cookie_val: str, remember_me: bool) -> None:
    settings = get_settings()
    is_https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    max_age = settings.REMEMBER_ME_REFRESH_DAYS * 86400 if remember_me else None
    response.set_cookie(
        key="aurelis_refresh",
        value=cookie_val,
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
        path="/api",
        max_age=max_age,
    )


def _clear_refresh_cookie(request: Request, response: Response) -> None:
    is_https = request.url.scheme == "https" or request.headers.get("x-forwarded-proto") == "https"
    response.delete_cookie(
        key="aurelis_refresh",
        path="/api",
        httponly=True,
        secure=is_https,
        samesite="none" if is_https else "lax",
    )


def _issue_session(
    *,
    db: Session,
    request: Request,
    response: Response,
    user: User,
    remember_me: bool,
) -> dict[str, object]:
    settings = get_settings()
    session_id = f"ses_{secrets.token_urlsafe(16)}"
    raw_secret = secrets.token_urlsafe(32)
    ttl_days = settings.REMEMBER_ME_REFRESH_DAYS if remember_me else 1
    expires_at = datetime.now(timezone.utc) + timedelta(days=ttl_days)

    db_session = AuthSession(
        session_id=session_id,
        user_id=user.id,
        refresh_token_hash=hash_refresh_token(raw_secret),
        remember_me=remember_me,
        user_agent=request.headers.get("user-agent", "Web Browser")[:180],
        ip_address=_client_ip(request),
        expires_at=expires_at,
    )
    db.add(db_session)
    db.commit()

    cookie_val = f"{session_id}.{raw_secret}"
    _set_refresh_cookie(request, response, cookie_val, remember_me)

    access_token = create_token(
        subject=str(user.id),
        token_type="access",
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    workspace = db.scalar(
        select(Workspace).where(Workspace.user_id == user.id).order_by(Workspace.is_current.desc(), Workspace.id.asc())
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "remember_me": remember_me,
        "session_id": session_id,
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "company_name": user.company_name,
            "role": user.role,
            "avatar_initials": user.avatar_initials,
            "email_verified": user.email_verified,
            "theme_preference": user.theme_preference,
        },
        "workspace": (
            {
                "id": workspace.id,
                "user_id": workspace.user_id,
                "name": workspace.name,
                "slug": workspace.slug,
                "role_label": workspace.role_label,
                "is_current": 1 if workspace.is_current else 0,
            }
            if workspace
            else None
        ),
    }


def _challenge_response(
    *,
    challenge_id: str,
    purpose: OtpPurpose,
    email: str,
    resend_count: int = 0,
) -> dict[str, object]:
    settings = get_settings()
    masked = mask_email_address(email)
    return {
        "success": True,
        "otp_required": True,
        "purpose": purpose,
        "challenge_id": challenge_id,
        "challenge_token": challenge_id,
        "email_masked": masked,
        "masked_email": masked,
        "expires_in": settings.OTP_EXPIRY_SECONDS,
        "expires_in_seconds": settings.OTP_EXPIRY_SECONDS,
        "resend_available_in": settings.OTP_RESEND_COOLDOWN_SECONDS,
        "resend_cooldown_seconds": settings.OTP_RESEND_COOLDOWN_SECONDS,
        "max_attempts": settings.OTP_MAX_ATTEMPTS,
        "resends_remaining": max(0, settings.OTP_MAX_RESENDS - resend_count),
        "message": "Verification code sent to your email address.",
    }


async def _issue_bound_otp(
    *,
    purpose: OtpPurpose,
    email: str,
    subject_ref: str,
    user_id: int | None,
    payload: dict[str, object],
    ip_address: str,
    resend_count: int = 0,
) -> dict[str, object]:
    settings = get_settings()
    challenge_id = secrets.token_urlsafe(24)
    otp_code = generate_otp_code(6)

    try:
        await redis_otp_service.save_challenge(
            challenge_id=challenge_id,
            purpose=purpose,
            email=email,
            subject_ref=subject_ref,
            user_id=user_id,
            otp_code=otp_code,
            payload=payload,
            ip_address=ip_address,
            resend_count=resend_count,
        )
    except RedisUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email verification is temporarily unavailable.",
        ) from exc

    delivery = await email_service.send_otp_email(
        recipient_email=email,
        otp_code=otp_code,
        purpose=purpose,
        expiry_seconds=settings.OTP_EXPIRY_SECONDS,
    )
    if not delivery.ok:
        try:
            await redis_otp_service.invalidate_challenge(challenge_id)
        except RedisUnavailableError:
            pass
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="We couldn't send your verification code. Please try again.",
        )

    return _challenge_response(
        challenge_id=challenge_id,
        purpose=purpose,
        email=email,
        resend_count=resend_count,
    )


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="Missing or invalid authorization token.")
    payload = decode_token(credentials.credentials)
    if not payload or payload.get("type") != "access":
        raise HTTPException(status_code=401, detail="Session expired or invalid token.")
    try:
        user_id = int(payload["sub"])
    except (KeyError, ValueError, TypeError) as exc:
        raise HTTPException(status_code=401, detail="Invalid token subject.") from exc
    user = db.get(User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User account unavailable.")
    return user


@router.post("/register")
async def register(body: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    if body.confirm_password is not None and body.confirm_password != body.password:
        raise HTTPException(status_code=422, detail="Passwords do not match.")

    email = normalize_email(body.email)
    existing = db.scalar(select(User.id).where(User.email == email))
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please sign in instead.")

    workspace_name = (body.workspace_name or body.company_name or "Auvrenta Workspace").strip()
    return await _issue_bound_otp(
        purpose="register_workspace",
        email=email,
        subject_ref=f"reg:{email}",
        user_id=None,
        payload={
            "full_name": body.full_name.strip(),
            "company_name": workspace_name,
            "password_hash": hash_password(body.password),
            "remember_me": body.remember_me,
        },
        ip_address=_client_ip(request),
    )


@router.post("/login")
async def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    submitted_email = normalize_email(body.email)
    user = db.scalar(select(User).where(User.email == submitted_email))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is deactivated.")

    authoritative_email = normalize_email(user.email)
    if authoritative_email != submitted_email:
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    return await _issue_bound_otp(
        purpose="login",
        email=authoritative_email,
        subject_ref=f"user:{user.id}",
        user_id=user.id,
        payload={"remember_me": body.remember_me},
        ip_address=_client_ip(request),
    )


@router.post("/verify-otp")
async def verify_otp(body: VerifyOtpRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    challenge_id = (body.challenge_token or body.challenge_id or "").strip()
    if not challenge_id:
        raise HTTPException(status_code=422, detail="Verification challenge token is required.")

    try:
        current = await redis_otp_service.get_challenge(challenge_id)
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    if not current:
        raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")

    expected_subject_ref = str(current.get("subject_ref", ""))
    user_id = current.get("user_id")
    if user_id is not None:
        user_row = db.get(User, int(user_id))
        if not user_row or not user_row.is_active or normalize_email(user_row.email) != normalize_email(str(current["email"])):
            raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")
        expected_subject_ref = f"user:{user_row.id}"

    try:
        outcome = await redis_otp_service.verify_atomic(
            challenge_id=challenge_id,
            otp_code=body.otp,
            expected_purpose=body.purpose,
            expected_email=str(body.email) if body.email else None,
            expected_subject_ref=expected_subject_ref,
        )
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    if not outcome.ok or not outcome.challenge:
        if outcome.code == "expired":
            raise HTTPException(status_code=400, detail="This code has expired. Request a new one.")
        if outcome.code == "locked":
            raise HTTPException(status_code=429, detail="Too many incorrect attempts. Request a new code.")
        if outcome.code == "invalid_code":
            raise HTTPException(
                status_code=400,
                detail="Incorrect verification code. Please try again.",
            )
        raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")

    challenge = outcome.challenge
    payload = challenge.get("payload") or {}
    remember_me = body.remember_me if body.remember_me is not None else bool(payload.get("remember_me"))
    purpose = challenge.get("purpose")
    email = normalize_email(str(challenge["email"]))

    if purpose == "register_workspace":
        if db.scalar(select(User.id).where(User.email == email)):
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

        full_name = str(payload.get("full_name") or "Auvrenta Member").strip()
        company_name = str(payload.get("company_name") or "Auvrenta Workspace").strip()
        password_hash = str(payload.get("password_hash") or "")
        initials = "".join(part[0].upper() for part in full_name.split()[:2] if part) or "AF"

        try:
            new_user = User(
                email=email,
                full_name=full_name,
                company_name=company_name,
                role="Managing Director",
                avatar_initials=initials,
                password_hash=password_hash,
                email_verified=True,
                is_active=True,
            )
            db.add(new_user)
            db.flush()
            workspace = Workspace(
                user_id=new_user.id,
                name=company_name,
                slug=_slugify_workspace(company_name),
                role_label="Managing Director",
                is_current=True,
            )
            db.add(workspace)
            db.commit()
            db.refresh(new_user)
        except SQLAlchemyError as exc:
            db.rollback()
            # OTP remains consumed to prevent replay
            raise HTTPException(
                status_code=503,
                detail="Unable to complete workspace creation right now. Please request a fresh verification code.",
            ) from exc

        session_payload = _issue_session(
            db=db,
            request=request,
            response=response,
            user=new_user,
            remember_me=remember_me,
        )
        return {"authenticated": True, "purpose": "register_workspace", **session_payload}

    if purpose == "login":
        user_row = db.get(User, int(challenge["user_id"]))
        if not user_row or not user_row.is_active:
            raise HTTPException(status_code=401, detail="Associated user account is unavailable.")
        try:
            if not user_row.email_verified:
                user_row.email_verified = True
                db.commit()
        except SQLAlchemyError as exc:
            db.rollback()
            raise HTTPException(
                status_code=503,
                detail="Unable to complete sign-in right now. Please request a fresh verification code.",
            ) from exc

        session_payload = _issue_session(
            db=db,
            request=request,
            response=response,
            user=user_row,
            remember_me=remember_me,
        )
        return {"authenticated": True, "purpose": "login", **session_payload}

    raise HTTPException(status_code=400, detail="Unsupported verification purpose.")


@router.post("/resend-otp")
async def resend_otp(body: ResendOtpRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    challenge_id = (body.challenge_token or body.challenge_id or "").strip()
    if not challenge_id:
        raise HTTPException(status_code=422, detail="Verification challenge token is required.")

    try:
        current = await redis_otp_service.get_challenge(challenge_id)
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    if not current:
        raise HTTPException(status_code=404, detail="This verification session is no longer valid. Restart the process.")

    attempted_override = next(
        (v for v in (body.email, body.recipient, body.to, body.target_email) if isinstance(v, str) and v.strip()),
        None,
    )
    if attempted_override and normalize_email(attempted_override) != normalize_email(str(current["email"])):
        raise HTTPException(
            status_code=403,
            detail="Email recipient cannot be changed for an existing verification challenge.",
        )
    if body.purpose and body.purpose.strip() != current.get("purpose"):
        raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")

    authoritative_email = normalize_email(str(current["email"]))
    subject_ref = str(current.get("subject_ref", ""))
    user_id = current.get("user_id")
    if user_id is not None:
        user_row = db.get(User, int(user_id))
        if not user_row or not user_row.is_active:
            raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")
        db_email = normalize_email(user_row.email)
        if db_email != authoritative_email:
            raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")
        authoritative_email = db_email
        subject_ref = f"user:{user_row.id}"

    try:
        prep = await redis_otp_service.prepare_resend_atomic(challenge_id)
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    if not prep.ok or not prep.challenge:
        if prep.code == "cooldown":
            response.headers["Retry-After"] = str(prep.retry_after_seconds)
            raise HTTPException(status_code=429, detail="Please wait before requesting another code.")
        if prep.code == "max_resends":
            raise HTTPException(status_code=429, detail="Maximum verification code resend limit reached.")
        if prep.code == "expired":
            raise HTTPException(status_code=400, detail="This code has expired. Request a new one.")
        raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")

    return await _issue_bound_otp(
        purpose=prep.challenge["purpose"],
        email=authoritative_email,
        subject_ref=subject_ref,
        user_id=user_id,
        payload=prep.challenge.get("payload") or {},
        ip_address=_client_ip(request),
        resend_count=prep.next_resend_count,
    )


@router.post("/change-registration-email")
async def change_registration_email(
    body: ChangeRegistrationEmailRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    challenge_id = (body.challenge_token or body.challenge_id or "").strip()
    raw_new_email = body.new_email or body.email
    if not challenge_id or not raw_new_email:
        raise HTTPException(status_code=422, detail="Verification challenge token and new email address are required.")

    new_email = normalize_email(str(raw_new_email))
    try:
        current = await redis_otp_service.get_challenge(challenge_id)
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    if not current or current.get("purpose") != "register_workspace" or current.get("status") != "active":
        raise HTTPException(status_code=400, detail="This verification session is no longer valid. Restart the process.")

    if db.scalar(select(User.id).where(User.email == new_email)):
        raise HTTPException(status_code=409, detail="An account with this email already exists. Please sign in instead.")

    try:
        await redis_otp_service.invalidate_challenge(challenge_id)
    except RedisUnavailableError as exc:
        raise HTTPException(status_code=503, detail="Email verification is temporarily unavailable.") from exc

    return await _issue_bound_otp(
        purpose="register_workspace",
        email=new_email,
        subject_ref=f"reg:{new_email}",
        user_id=None,
        payload=current.get("payload") or {},
        ip_address=_client_ip(request),
        resend_count=0,
    )


@router.post("/refresh")
def refresh_session(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_cookie = request.cookies.get("aurelis_refresh", "")
    if "." not in raw_cookie:
        return {"authenticated": False, "access_token": None, "user": None}
    session_id, raw_secret = raw_cookie.split(".", 1)
    row = db.scalar(select(AuthSession).where(AuthSession.session_id == session_id))
    now = datetime.now(timezone.utc)
    expires_at = row.expires_at if row else None
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if not row or row.revoked_at is not None or (expires_at and expires_at <= now):
        _clear_refresh_cookie(request, response)
        raise HTTPException(status_code=401, detail="Session expired or revoked. Please sign in again.")

    if not verify_refresh_token(raw_secret, row.refresh_token_hash):
        row.revoked_at = now
        db.commit()
        _clear_refresh_cookie(request, response)
        raise HTTPException(status_code=401, detail="Session invalidated.")

    user = db.get(User, row.user_id)
    if not user or not user.is_active:
        _clear_refresh_cookie(request, response)
        raise HTTPException(status_code=401, detail="User account unavailable.")

    next_secret = secrets.token_urlsafe(32)
    row.refresh_token_hash = hash_refresh_token(next_secret)
    db.commit()

    cookie_val = f"{row.session_id}.{next_secret}"
    _set_refresh_cookie(request, response, cookie_val, row.remember_me)
    settings = get_settings()
    access_token = create_token(
        subject=str(user.id),
        token_type="access",
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
    )
    workspace = db.scalar(
        select(Workspace).where(Workspace.user_id == user.id).order_by(Workspace.is_current.desc(), Workspace.id.asc())
    )
    return {
        "authenticated": True,
        "access_token": access_token,
        "token_type": "bearer",
        "remember_me": row.remember_me,
        "session_id": row.session_id,
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "company_name": user.company_name,
            "role": user.role,
            "avatar_initials": user.avatar_initials,
            "email_verified": user.email_verified,
            "theme_preference": user.theme_preference,
        },
        "workspace": (
            {
                "id": workspace.id,
                "user_id": workspace.user_id,
                "name": workspace.name,
                "slug": workspace.slug,
                "role_label": workspace.role_label,
                "is_current": 1 if workspace.is_current else 0,
            }
            if workspace
            else None
        ),
    }


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw_cookie = request.cookies.get("aurelis_refresh", "")
    if "." in raw_cookie:
        session_id = raw_cookie.split(".", 1)[0]
        db.execute(
            update(AuthSession)
            .where(AuthSession.session_id == session_id, AuthSession.revoked_at.is_(None))
            .values(revoked_at=datetime.now(timezone.utc))
        )
        db.commit()
    _clear_refresh_cookie(request, response)
    return {"status": "logged_out"}


@router.get("/session")
def get_session(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    workspace = db.scalar(
        select(Workspace).where(Workspace.user_id == user.id).order_by(Workspace.is_current.desc(), Workspace.id.asc())
    )
    return {
        "authenticated": True,
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "company_name": user.company_name,
            "role": user.role,
            "avatar_initials": user.avatar_initials,
            "email_verified": user.email_verified,
            "theme_preference": user.theme_preference,
        },
        "workspace": (
            {
                "id": workspace.id,
                "user_id": workspace.user_id,
                "name": workspace.name,
                "slug": workspace.slug,
                "role_label": workspace.role_label,
                "is_current": 1 if workspace.is_current else 0,
            }
            if workspace
            else None
        ),
    }
