"""FastAPI application factory for Nirav Hairstorm."""

from __future__ import annotations

import ipaddress
import math
import time
from collections import OrderedDict, deque
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.app.api.v1.router import router as v1_router
from backend.app.config import get_settings
from backend.app.database.session import engine


# pyrefly: ignore[deprecated]
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Manage application startup and shutdown.

    On startup:
      - Ensures database schema is created.
      - Auto-seeds catalogues from local data if unpopulated.
    On shutdown:
      - Disposes of connection engine gracefully.
    """
    settings = get_settings()
    if settings.USE_JSON_CATALOGUE:
        from backend.app.catalogue.store import JsonCatalogueStore

        JsonCatalogueStore.get().ensure_loaded()
        yield
        return

    from pathlib import Path

    from sqlalchemy import select

    from backend.app.database.base import Base
    from backend.app.database.session import async_session_factory
    from backend.app.manufacturers.importer import CatalogueImporter
    from backend.app.manufacturers.loreal_seeder import seed_loreal_india
    from backend.app.manufacturers.wella_seeder import seed_wella_india
    from backend.app.models.manufacturers import Manufacturer

    # Startup — ensure tables exist
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Auto-seed if empty
    async with async_session_factory() as session:
        res = await session.execute(select(Manufacturer).limit(1))
        if res.scalars().first() is None:
            await seed_wella_india(session)
            await seed_loreal_india(session)
            for brand_dir in (
                "schwarzkopf",
                "alfaparf",
                "proads",
                "keune",
                "goldwell",
                "matrix",
                "wella_illumina",
                "wella_pure_perfection",
            ):
                bpath = Path(f"data/manufacturers/{brand_dir}")
                if bpath.exists():
                    await CatalogueImporter.import_from_directory(
                        session=session,
                        directory=bpath,
                        market="IN",
                    )

    yield

    # Shutdown — release all pooled connections
    await engine.dispose()


def create_app() -> FastAPI:
    """Build and return the configured FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title=settings.APP_NAME,
        version=settings.VERSION,
        description="Universal Hair Colour Intelligence Platform",
        docs_url="/docs" if settings.DEBUG else None,
        redoc_url="/redoc" if settings.DEBUG else None,
        openapi_url="/openapi.json" if settings.DEBUG else None,
        lifespan=lifespan,
    )

    # ── Middleware ────────────────────────────────────────────────────
    MAX_BODY_BYTES = 1_048_576  # 1 MiB cap for JSON API requests
    rate_buckets: OrderedDict[str, deque[float]] = OrderedDict()
    MAX_TRACKED_IPS = 10_000

    def _is_trusted_proxy(ip_str: str, trusted_entries: list[str]) -> bool:
        if "*" in trusted_entries:
            return True
        try:
            addr = ipaddress.ip_address(ip_str)
        except ValueError:
            return ip_str in trusted_entries
        for entry in trusted_entries:
            try:
                if "/" in entry:
                    if addr in ipaddress.ip_network(entry, strict=False):
                        return True
                elif addr == ipaddress.ip_address(entry):
                    return True
            except ValueError:
                if ip_str == entry:
                    return True
        return False

    def _resolve_client_ip(request: Request, trusted_entries: list[str]) -> str:
        peer_ip = request.client.host if request.client else "unknown"
        if not _is_trusted_proxy(peer_ip, trusted_entries):
            return peer_ip

        xff = request.headers.get("x-forwarded-for")
        if xff:
            # Walk right-to-left skipping trusted proxy hops so client-prepended headers cannot spoof IP
            hops = [part.strip() for part in xff.split(",") if part.strip()]
            for hop in reversed(hops):
                try:
                    ipaddress.ip_address(hop)
                except ValueError:
                    continue
                if not _is_trusted_proxy(hop, trusted_entries):
                    return hop
            for hop in reversed(hops):
                try:
                    ipaddress.ip_address(hop)
                    return hop
                except ValueError:
                    continue

        x_real = (request.headers.get("x-real-ip") or "").strip()
        if x_real:
            try:
                ipaddress.ip_address(x_real)
                return x_real
            except ValueError:
                pass
        return peer_ip

    @app.middleware("http")
    async def enforce_rate_limit(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        live_settings = get_settings()
        path = request.url.path
        if (
            not live_settings.RATE_LIMIT_ENABLED
            or live_settings.RATE_LIMIT_PER_MINUTE <= 0
            or request.method == "OPTIONS"
            or not path.startswith("/api/")
            or path == "/api/v1/ping"
        ):
            return await call_next(request)

        now = time.monotonic()
        cutoff = now - 60.0
        client_ip = _resolve_client_ip(request, live_settings.TRUSTED_PROXY_IPS)

        bucket = rate_buckets.get(client_ip)
        if bucket is None:
            if len(rate_buckets) >= MAX_TRACKED_IPS:
                stale_ips = [ip for ip, b in rate_buckets.items() if not b or b[-1] < cutoff]
                for ip in stale_ips:
                    del rate_buckets[ip]
                while len(rate_buckets) >= MAX_TRACKED_IPS:
                    rate_buckets.popitem(last=False)
            bucket = deque()
            rate_buckets[client_ip] = bucket
        else:
            rate_buckets.move_to_end(client_ip)

        while bucket and bucket[0] < cutoff:
            bucket.popleft()

        limit = live_settings.RATE_LIMIT_PER_MINUTE
        if len(bucket) >= limit:
            retry_after = max(1, int(math.ceil(60.0 - (now - bucket[0]))))
            return JSONResponse(
                status_code=429,
                content={
                    "error": {
                        "code": "RATE_LIMIT_EXCEEDED",
                        "detail": "Too many requests. Please slow down.",
                    }
                },
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Reset": str(retry_after),
                },
            )

        bucket.append(now)
        remaining = max(0, limit - len(bucket))
        reset_sec = max(1, int(math.ceil(60.0 - (now - bucket[0]))))
        response = await call_next(request)
        response.headers.setdefault("X-RateLimit-Limit", str(limit))
        response.headers.setdefault("X-RateLimit-Remaining", str(remaining))
        response.headers.setdefault("X-RateLimit-Reset", str(reset_sec))
        return response

    @app.middleware("http")
    async def limit_request_body_size(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        content_length = request.headers.get("content-length")
        if content_length:
            try:
                if int(content_length) > MAX_BODY_BYTES:
                    return JSONResponse(
                        status_code=413,
                        content={"error": {"code": "PAYLOAD_TOO_LARGE", "detail": "Request body exceeds 1 MiB limit."}},
                    )
            except ValueError:
                return JSONResponse(
                    status_code=400,
                    content={"error": {"code": "INVALID_CONTENT_LENGTH", "detail": "Invalid Content-Length header."}},
                )
        body = await request.body()
        if len(body) > MAX_BODY_BYTES:
            return JSONResponse(
                status_code=413,
                content={"error": {"code": "PAYLOAD_TOO_LARGE", "detail": "Request body exceeds 1 MiB limit."}},
            )
        return await call_next(request)

    @app.middleware("http")
    async def add_security_headers(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if request.url.path not in ("/docs", "/redoc", "/openapi.json"):
            response.headers.setdefault(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Inventory-Key"],
    )

    # ── Exception handlers ───────────────────────────────────────────
    _register_exception_handlers(app)

    # ── Routers ──────────────────────────────────────────────────────
    app.include_router(v1_router, prefix="/api/v1")

    # ── Root health check ────────────────────────────────────────────
    @app.get("/health", tags=["health"])
    async def health_check() -> dict[str, str]:
        return {
            "status": "healthy",
            "app": settings.APP_NAME,
            "version": settings.VERSION,
        }

    return app


def _sanitize_for_json(value: Any) -> Any:
    """Replace non-finite floats and non-JSON objects so validation errors serialize safely."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, BaseException):
        return str(value)
    if isinstance(value, list):
        return [_sanitize_for_json(item) for item in value]
    if isinstance(value, tuple):
        return [_sanitize_for_json(item) for item in value]
    if isinstance(value, dict):
        return {str(k): _sanitize_for_json(v) for k, v in value.items()}
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    return str(value)


def _register_exception_handlers(app: FastAPI) -> None:
    """Wire domain and validation exceptions to safe HTTP responses."""
    from backend.app.core.exceptions import (
        CatalogueNotPublishedError,
        HairstormError,
        InsufficientEvidenceError,
        NotFoundError,
        SafetyBlockError,
        ValidationError,
        VerificationError,
    )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={"detail": _sanitize_for_json(exc.errors())},
        )

    status_map: dict[type[HairstormError], int] = {
        ValidationError: 422,
        NotFoundError: 404,
        VerificationError: 409,
        InsufficientEvidenceError: 422,
        SafetyBlockError: 403,
        CatalogueNotPublishedError: 404,
    }

    @app.exception_handler(HairstormError)
    async def hairstorm_exception_handler(
        _request: Request,
        exc: HairstormError,
    ) -> JSONResponse:
        status_code = status_map.get(type(exc), 500)
        return JSONResponse(
            status_code=status_code,
            content={"error": {"code": exc.code, "detail": exc.detail}},
        )


# Default application instance (used by uvicorn / gunicorn)
app = create_app()
