"""FastAPI application factory for Nirav Hairstorm."""

from __future__ import annotations

import ipaddress
import json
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
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from backend.app.api.v1.router import router as v1_router
from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.config import APP_NAME, VERSION, get_settings


# pyrefly: ignore[deprecated]
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Load the in-memory JSON manufacturer catalogue on application startup."""
    JsonCatalogueStore.get().ensure_loaded()
    yield


class RequestBodyLimitMiddleware:
    """Pure ASGI body-size limiter that rejects oversized chunked/streamed bodies without buffering past the cap."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = dict(scope.get("headers") or [])
        raw_cl = headers.get(b"content-length")
        if raw_cl is not None:
            try:
                if int(raw_cl) > self.max_bytes:
                    await self._send_json(
                        send,
                        413,
                        {"error": {"code": "PAYLOAD_TOO_LARGE", "detail": "Request body exceeds 1 MiB limit."}},
                    )
                    return
            except ValueError:
                await self._send_json(
                    send,
                    400,
                    {"error": {"code": "INVALID_CONTENT_LENGTH", "detail": "Invalid Content-Length header."}},
                )
                return

        total = 0
        chunks: list[bytes] = []
        more_body = True
        while more_body:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body_part = message.get("body", b"")
            total += len(body_part)
            if total > self.max_bytes:
                await self._send_json(
                    send,
                    413,
                    {"error": {"code": "PAYLOAD_TOO_LARGE", "detail": "Request body exceeds 1 MiB limit."}},
                )
                return
            if body_part:
                chunks.append(body_part)
            more_body = bool(message.get("more_body", False))

        buffered = b"".join(chunks)
        sent = False

        async def replay_receive() -> Message:
            nonlocal sent
            if not sent:
                sent = True
                return {"type": "http.request", "body": buffered, "more_body": False}
            return await receive()

        await self.app(scope, replay_receive, send)

    @staticmethod
    async def _send_json(send: Send, status_code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})


def create_app() -> FastAPI:
    """Build and return the configured FastAPI application."""
    settings = get_settings()

    app = FastAPI(
        title=APP_NAME,
        version=VERSION,
        description="Universal Hair Colour Intelligence Platform",
        docs_url="/docs" if settings.DEBUG else None,
        redoc_url="/redoc" if settings.DEBUG else None,
        openapi_url="/openapi.json" if settings.DEBUG else None,
        lifespan=lifespan,
    )

    # ── Middleware (registered inner -> outer; Starlette executes LIFO) ──
    # Execution order: CORS -> SecurityHeaders -> RateLimit -> BodyLimit -> Router
    MAX_BODY_BYTES = 1_048_576  # 1 MiB cap for JSON API requests
    rate_buckets: OrderedDict[str, deque[float]] = OrderedDict()
    MAX_TRACKED_IPS = 10_000

    app.add_middleware(RequestBodyLimitMiddleware, max_bytes=MAX_BODY_BYTES)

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
                # OrderedDict is sorted by recency via move_to_end; evict oldest entries in O(1) amortized
                for _ in range(min(64, len(rate_buckets))):
                    oldest_ip, oldest_bucket = next(iter(rate_buckets.items()))
                    if not oldest_bucket or oldest_bucket[-1] < cutoff:
                        rate_buckets.popitem(last=False)
                    else:
                        break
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
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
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
            "app": APP_NAME,
            "version": VERSION,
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
