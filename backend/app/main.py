"""FastAPI application factory for Nirav Hairstorm."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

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
        docs_url="/docs",
        redoc_url="/redoc",
        lifespan=lifespan,
    )

    # ── Middleware ────────────────────────────────────────────────────
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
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


def _register_exception_handlers(app: FastAPI) -> None:
    """Wire domain exceptions to HTTP responses."""
    from fastapi import Request
    from fastapi.responses import JSONResponse

    from backend.app.core.exceptions import (
        CatalogueNotPublishedError,
        HairstormError,
        InsufficientEvidenceError,
        NotFoundError,
        SafetyBlockError,
        ValidationError,
        VerificationError,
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
