from __future__ import annotations

import hmac
import hashlib
import json
import secrets
import time
from dataclasses import dataclass
from typing import Any, Literal

from redis import asyncio as aioredis
from redis.exceptions import RedisError

from app.core.config import get_settings

OtpPurpose = Literal["register_workspace", "login", "forgot_password"]

KEY_PREFIX = "aurelis:otp"


class RedisUnavailableError(RuntimeError):
    pass


def normalize_email(raw: str) -> str:
    return raw.strip().lower()


def mask_email_address(raw: str) -> str:
    email = normalize_email(raw)
    if "@" not in email:
        return email
    local, domain = email.split("@", 1)
    if len(local) <= 1:
        return email
    prefix = local[: min(2, len(local))]
    stars = "*" * max(3, min(5, len(local) - 1))
    return f"{prefix}{stars}@{domain}"


def generate_otp_code(digits: int = 6) -> str:
    bound = 10**digits
    return f"{secrets.randbelow(bound):0{digits}d}"


def build_otp_verifier(
    *,
    hmac_secret: str,
    challenge_id: str,
    purpose: str,
    subject_ref: str,
    email: str,
    otp_code: str,
) -> str:
    msg = (
        f"{challenge_id.strip()}:{purpose.strip()}:{subject_ref.strip()}:"
        f"{normalize_email(email)}:{otp_code.strip()}"
    ).encode("utf-8")
    return hmac.new(hmac_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def challenge_key(challenge_id: str) -> str:
    return f"{KEY_PREFIX}:challenge:{challenge_id}"


def attempts_key(challenge_id: str) -> str:
    return f"{KEY_PREFIX}:attempts:{challenge_id}"


def resend_key(challenge_id: str) -> str:
    return f"{KEY_PREFIX}:resend:{challenge_id}"


def active_pointer_key(email: str, purpose: str) -> str:
    return f"{KEY_PREFIX}:active:{purpose}:{normalize_email(email)}"


VERIFY_OTP_LUA = """
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {'NOT_FOUND'}
end

local data = cjson.decode(raw)
local nowMs = tonumber(ARGV[1])

if data.status == 'consumed' then
  return {'ALREADY_USED'}
elseif data.status == 'locked' then
  return {'LOCKED', 0}
elseif data.status == 'superseded' then
  return {'INVALIDATED'}
end

if nowMs >= tonumber(data.expires_at_ms) then
  redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
  return {'EXPIRED'}
end

if ARGV[2] ~= '' and data.purpose ~= ARGV[2] then
  return {'CONTEXT_MISMATCH'}
end
if ARGV[3] ~= '' and data.email ~= ARGV[3] then
  return {'CONTEXT_MISMATCH'}
end
if ARGV[4] ~= '' and data.subject_ref ~= ARGV[4] then
  return {'CONTEXT_MISMATCH'}
end

local attempts = tonumber(redis.call('GET', KEYS[2]) or '0')
local maxAttempts = tonumber(data.max_attempts or 5)
if attempts >= maxAttempts then
  data.status = 'locked'
  redis.call('SET', KEYS[1], cjson.encode(data), 'KEEPTTL')
  return {'LOCKED', 0}
end

if data.otp_verifier ~= ARGV[5] then
  attempts = redis.call('INCR', KEYS[2])
  local ttl = redis.call('TTL', KEYS[1])
  if ttl > 0 then
    redis.call('EXPIRE', KEYS[2], ttl)
  end
  local remaining = math.max(0, maxAttempts - attempts)
  if attempts >= maxAttempts then
    data.status = 'locked'
    redis.call('SET', KEYS[1], cjson.encode(data), 'KEEPTTL')
    return {'LOCKED', 0}
  end
  return {'INVALID_CODE', remaining}
end

local snapshot = raw
data.status = 'consumed'
data.otp_verifier = ''
data.payload = cjson.empty_array
redis.call('SET', KEYS[1], cjson.encode(data), 'EX', 120)
redis.call('DEL', KEYS[2], KEYS[3])
return {'OK', snapshot}
"""

ROTATE_RESEND_LUA = """
local raw = redis.call('GET', KEYS[1])
if not raw then
  return {'NOT_FOUND'}
end

local data = cjson.decode(raw)
local nowMs = tonumber(ARGV[1])

if data.status == 'consumed' then
  return {'ALREADY_USED'}
elseif data.status == 'superseded' then
  return {'INVALIDATED'}
end

if nowMs >= tonumber(data.expires_at_ms) then
  redis.call('DEL', KEYS[1], KEYS[2], KEYS[3])
  return {'EXPIRED'}
end

local cdTtl = redis.call('TTL', KEYS[3])
if cdTtl and cdTtl > 0 then
  return {'COOLDOWN', cdTtl}
end

local resendCount = tonumber(data.resend_count or 0)
local maxResends = tonumber(data.max_resends or 5)
if resendCount >= maxResends then
  return {'MAX_RESENDS', 0}
end

local snapshot = raw
data.status = 'superseded'
data.otp_verifier = ''
redis.call('SET', KEYS[1], cjson.encode(data), 'EX', 120)
redis.call('DEL', KEYS[2], KEYS[3])
return {'OK', snapshot, resendCount + 1}
"""


@dataclass
class VerifyOtpOutcome:
    ok: bool
    code: str
    challenge: dict[str, Any] | None = None
    attempts_remaining: int | None = None


@dataclass
class ResendPrepOutcome:
    ok: bool
    code: str
    challenge: dict[str, Any] | None = None
    next_resend_count: int = 0
    retry_after_seconds: int = 0


class RedisOtpService:
    def __init__(self) -> None:
        self._pool: aioredis.ConnectionPool | None = None
        self._client: aioredis.Redis | None = None

    async def get_client(self) -> aioredis.Redis:
        settings = get_settings()
        if not settings.REDIS_URL:
            raise RedisUnavailableError("REDIS_URL is not configured.")
        if self._client is None:
            self._pool = aioredis.ConnectionPool.from_url(
                settings.REDIS_URL,
                decode_responses=True,
                max_connections=32,
                socket_connect_timeout=2.0,
                socket_timeout=2.0,
            )
            self._client = aioredis.Redis(connection_pool=self._pool)
        try:
            await self._client.ping()
            return self._client
        except RedisError as exc:
            raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None
        if self._pool is not None:
            await self._pool.disconnect()
            self._pool = None

    async def save_challenge(
        self,
        *,
        challenge_id: str,
        purpose: OtpPurpose,
        email: str,
        subject_ref: str,
        user_id: int | None,
        otp_code: str,
        payload: dict[str, Any],
        ip_address: str,
        resend_count: int = 0,
    ) -> dict[str, Any]:
        settings = get_settings()
        client = await self.get_client()
        normalized_email = normalize_email(email)
        now_ms = int(time.time() * 1000)
        expires_at_ms = now_ms + settings.OTP_EXPIRY_SECONDS * 1000
        verifier = build_otp_verifier(
            hmac_secret=settings.OTP_HMAC_SECRET,
            challenge_id=challenge_id,
            purpose=purpose,
            subject_ref=subject_ref,
            email=normalized_email,
            otp_code=otp_code,
        )

        record: dict[str, Any] = {
            "challenge_id": challenge_id,
            "purpose": purpose,
            "email": normalized_email,
            "subject_ref": subject_ref,
            "user_id": user_id,
            "otp_verifier": verifier,
            "payload": payload,
            "created_at_ms": now_ms,
            "expires_at_ms": expires_at_ms,
            "max_attempts": settings.OTP_MAX_ATTEMPTS,
            "resend_count": resend_count,
            "max_resends": settings.OTP_MAX_RESENDS,
            "ip_address": ip_address,
            "status": "active",
        }

        active_key = active_pointer_key(normalized_email, purpose)
        try:
            prev_id = await client.get(active_key)
            pipe = client.pipeline(transaction=True)
            if prev_id and prev_id != challenge_id:
                prev_raw = await client.get(challenge_key(prev_id))
                if prev_raw:
                    try:
                        prev_data = json.loads(prev_raw)
                        if prev_data.get("status") == "active":
                            prev_data["status"] = "superseded"
                            prev_data["otp_verifier"] = ""
                            pipe.set(challenge_key(prev_id), json.dumps(prev_data), ex=120)
                    except json.JSONDecodeError:
                        pipe.delete(challenge_key(prev_id))
                pipe.delete(attempts_key(prev_id), resend_key(prev_id))

            pipe.set(challenge_key(challenge_id), json.dumps(record), ex=settings.OTP_EXPIRY_SECONDS)
            pipe.set(attempts_key(challenge_id), "0", ex=settings.OTP_EXPIRY_SECONDS)
            pipe.set(resend_key(challenge_id), "1", ex=settings.OTP_RESEND_COOLDOWN_SECONDS)
            pipe.set(active_key, challenge_id, ex=settings.OTP_EXPIRY_SECONDS)
            await pipe.execute()
            return record
        except RedisError as exc:
            raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc

    async def get_challenge(self, challenge_id: str) -> dict[str, Any] | None:
        client = await self.get_client()
        try:
            raw = await client.get(challenge_key(challenge_id))
            if not raw:
                return None
            return json.loads(raw)
        except (RedisError, json.JSONDecodeError) as exc:
            if isinstance(exc, RedisError):
                raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc
            return None

    async def invalidate_challenge(self, challenge_id: str) -> None:
        client = await self.get_client()
        try:
            await client.delete(challenge_key(challenge_id), attempts_key(challenge_id), resend_key(challenge_id))
        except RedisError as exc:
            raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc

    async def verify_atomic(
        self,
        *,
        challenge_id: str,
        otp_code: str,
        expected_purpose: str | None = None,
        expected_email: str | None = None,
        expected_subject_ref: str | None = None,
    ) -> VerifyOtpOutcome:
        settings = get_settings()
        record = await self.get_challenge(challenge_id)
        if not record:
            return VerifyOtpOutcome(ok=False, code="not_found")

        verifier = build_otp_verifier(
            hmac_secret=settings.OTP_HMAC_SECRET,
            challenge_id=challenge_id,
            purpose=str(record.get("purpose", "")),
            subject_ref=expected_subject_ref or str(record.get("subject_ref", "")),
            email=str(record.get("email", "")),
            otp_code=otp_code,
        )

        client = await self.get_client()
        now_ms = int(time.time() * 1000)
        try:
            res = await client.eval(
                VERIFY_OTP_LUA,
                3,
                challenge_key(challenge_id),
                attempts_key(challenge_id),
                resend_key(challenge_id),
                str(now_ms),
                expected_purpose or "",
                normalize_email(expected_email) if expected_email else "",
                expected_subject_ref or "",
                verifier,
            )
        except RedisError as exc:
            raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc

        status = res[0] if res else "NOT_FOUND"
        if status == "OK":
            snapshot = json.loads(res[1])
            return VerifyOtpOutcome(ok=True, code="ok", challenge=snapshot)
        if status == "INVALID_CODE":
            return VerifyOtpOutcome(ok=False, code="invalid_code", attempts_remaining=int(res[1]))
        if status == "LOCKED":
            return VerifyOtpOutcome(ok=False, code="locked", attempts_remaining=0)
        return VerifyOtpOutcome(ok=False, code=status.lower())

    async def prepare_resend_atomic(self, challenge_id: str) -> ResendPrepOutcome:
        client = await self.get_client()
        now_ms = int(time.time() * 1000)
        try:
            res = await client.eval(
                ROTATE_RESEND_LUA,
                3,
                challenge_key(challenge_id),
                attempts_key(challenge_id),
                resend_key(challenge_id),
                str(now_ms),
            )
        except RedisError as exc:
            raise RedisUnavailableError("Email verification is temporarily unavailable.") from exc

        status = res[0] if res else "NOT_FOUND"
        if status == "OK":
            return ResendPrepOutcome(
                ok=True,
                code="ok",
                challenge=json.loads(res[1]),
                next_resend_count=int(res[2]),
            )
        if status == "COOLDOWN":
            return ResendPrepOutcome(ok=False, code="cooldown", retry_after_seconds=max(1, int(res[1])))
        return ResendPrepOutcome(ok=False, code=status.lower())


redis_otp_service = RedisOtpService()
