"""Application configuration via Pydantic Settings."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Central configuration for Nirav Hairstorm.

    Values are loaded from environment variables (case-insensitive) and
    an optional `.env` file at the project root.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Application ──────────────────────────────────────────────────
    APP_NAME: str = "Nirav Hairstorm"
    VERSION: str = "1.0.0"
    DEBUG: bool = False

    # ── Rate Limiting & Reverse Proxy ────────────────────────────────
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_PER_MINUTE: int = 300
    # Trusted reverse-proxy IPs/CIDRs allowed to supply X-Forwarded-For / X-Real-IP.
    # Private Docker/Nginx/loopback ranges are trusted by default; public IPs are never trusted unless listed.
    TRUSTED_PROXY_IPS: list[str] = [
        "127.0.0.1",
        "::1",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
    ]

    # ── Database / Catalogue Mode ────────────────────────────────────
    # Default to in-memory JSON catalogue loading (zero SQLite runtime dependency).
    # Set USE_JSON_CATALOGUE=false to use DATABASE_URL (PostgreSQL / SQLite).
    USE_JSON_CATALOGUE: bool = True
    DATABASE_URL: str = "sqlite+aiosqlite:///./data/hairstorm.db"

    # ── Formulation Fallback Tuning ──────────────────────────────────
    ENABLE_TIER2_FALLBACK: bool = True

    # ── Optional Lightweight Write Guard for Shared Stock API ────────
    INVENTORY_API_KEY: str | None = None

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

    # ── Derived helpers ──────────────────────────────────────────────
    @property
    def async_database_url(self) -> str:
        """Ensure the URL uses the appropriate async driver."""
        url = self.DATABASE_URL
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        elif url.startswith("sqlite://") and not url.startswith("sqlite+aiosqlite://"):
            url = url.replace("sqlite://", "sqlite+aiosqlite://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    """Return a cached Settings instance."""
    return Settings()
