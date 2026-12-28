"""Application configuration via Pydantic Settings."""

import os
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

# ── Static Application Metadata & Internal Flags ────────────────────
APP_NAME: str = "Nirav Hairstorm"
VERSION: str = "1.0.0"
ENABLE_TIER2_FALLBACK: bool = True


class Settings(BaseSettings):
    """Central configuration for Nirav Hairstorm.

    Values are loaded from environment variables (case-insensitive) and
    the env file specified by `HAIRSTORM_ENV_FILE` (defaults to `.env.local`).
    In production containers, inject `.env.prod` values via orchestrator env
    or set `HAIRSTORM_ENV_FILE=.env.prod`.
    """

    model_config = SettingsConfigDict(
        env_file=os.getenv("HAIRSTORM_ENV_FILE", ".env.local"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────────
    DEBUG: bool = False

    # ── Rate Limiting & Reverse Proxy ────────────────────────────────
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_PER_MINUTE: int = 300
    # Trusted reverse-proxy IPs/CIDRs allowed to supply X-Forwarded-For / X-Real-IP.
    # Defaults to loopback only; explicitly list your proxy IP/CIDR when deployed behind Nginx/LB.
    TRUSTED_PROXY_IPS: list[str] = [
        "127.0.0.1",
        "::1",
    ]

    # ── CORS ─────────────────────────────────────────────────────────
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3050",
        "http://localhost:5173",
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:3050",
    ]


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
