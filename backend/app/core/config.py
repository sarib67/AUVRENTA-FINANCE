import os
import secrets
from functools import lru_cache
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_EPHEMERAL_DEV_JWT_SECRET = secrets.token_urlsafe(48)
_EPHEMERAL_DEV_OTP_HMAC_SECRET = secrets.token_urlsafe(48)

_PLACEHOLDER_SECRETS = {
    "",
    "change-me-in-production-min-32-chars",
    "replace_with_secure_random_secret",
    "replace_with_independent_secure_secret",
    "replace_with_real_provider_key",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")
    DATABASE_URL: str = "sqlite:///./app.db"
    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    REMEMBER_ME_REFRESH_DAYS: int = 30

    REDIS_URL: str = "redis://localhost:6379/0"
    OTP_EXPIRY_SECONDS: int = 300
    OTP_MAX_ATTEMPTS: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 60
    OTP_MAX_RESENDS: int = 5
    OTP_HMAC_SECRET: str = ""

    EMAIL_PROVIDER: str = "resend"
    EMAIL_API_KEY: str = ""
    EMAIL_FROM_ADDRESS: str = "verify@your-verified-domain.com"
    EMAIL_FROM_NAME: str = "AUVRENTA"
    EMAIL_REPLY_TO: str = "support@your-verified-domain.com"

    FRONTEND_URL: str = "http://localhost:5173"
    BACKEND_URL: str = "http://localhost:8000"
    GEMINI_API_KEY: str = ""

    @model_validator(mode="after")
    def validate_secrets_and_otp_bounds(self) -> "Settings":
        is_prod = self.ENVIRONMENT.lower() == "production"

        jwt_key = (self.JWT_SECRET_KEY or "").strip()
        if jwt_key in _PLACEHOLDER_SECRETS:
            if is_prod:
                raise ValueError("JWT_SECRET_KEY must be configured with a strong secret in production.")
            self.JWT_SECRET_KEY = _EPHEMERAL_DEV_JWT_SECRET
        elif is_prod and len(jwt_key) < 32:
            raise ValueError("JWT_SECRET_KEY must be at least 32 characters in production.")

        otp_secret = (self.OTP_HMAC_SECRET or "").strip()
        if otp_secret in _PLACEHOLDER_SECRETS:
            if is_prod:
                raise ValueError("OTP_HMAC_SECRET must be configured independently in production.")
            self.OTP_HMAC_SECRET = _EPHEMERAL_DEV_OTP_HMAC_SECRET
        elif is_prod and len(otp_secret) < 32:
            raise ValueError("OTP_HMAC_SECRET must be at least 32 characters in production.")

        self.OTP_EXPIRY_SECONDS = min(600, max(300, int(self.OTP_EXPIRY_SECONDS)))
        self.OTP_MAX_ATTEMPTS = min(10, max(3, int(self.OTP_MAX_ATTEMPTS)))
        self.OTP_RESEND_COOLDOWN_SECONDS = min(300, max(5, int(self.OTP_RESEND_COOLDOWN_SECONDS)))
        self.OTP_MAX_RESENDS = min(20, max(1, int(self.OTP_MAX_RESENDS)))
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
