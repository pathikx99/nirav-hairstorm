"""Async SQLAlchemy engine, session factory, and FastAPI dependency."""

from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Any

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from backend.app.config import get_settings

settings = get_settings()

is_sqlite = settings.async_database_url.startswith("sqlite")

engine_kwargs: dict[str, Any] = {
    "echo": settings.DEBUG,
}

if is_sqlite:
    engine_kwargs["connect_args"] = {"check_same_thread": False}
else:
    engine_kwargs["pool_size"] = 5
    engine_kwargs["max_overflow"] = 10
    engine_kwargs["pool_pre_ping"] = True

engine = create_async_engine(
    settings.async_database_url,
    **engine_kwargs,
)

async_session_factory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_db() -> AsyncGenerator[Any, None]:
    """FastAPI dependency returning either the in-memory JSON catalogue store
    or an async SQLAlchemy database session when USE_JSON_CATALOGUE is False.
    """
    if get_settings().USE_JSON_CATALOGUE:
        from backend.app.catalogue.store import JsonCatalogueStore

        yield JsonCatalogueStore.get()
        return

    async with async_session_factory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()
