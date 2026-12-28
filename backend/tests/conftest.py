"""Shared test fixtures for Nirav Hairstorm.

Provides:
- A loaded ``JsonCatalogueStore`` fixture serving the verified JSON catalogues.
- An ``httpx.AsyncClient`` fixture wired to the FastAPI test app.
"""

from __future__ import annotations

from collections.abc import AsyncGenerator

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from backend.app.catalogue.store import JsonCatalogueStore
from backend.app.main import create_app


@pytest.fixture
def catalogue_store() -> JsonCatalogueStore:
    """Return the in-memory JSON catalogue store loaded from data/manufacturers."""
    store = JsonCatalogueStore.get()
    store.ensure_loaded()
    return store


@pytest_asyncio.fixture
async def client(catalogue_store: JsonCatalogueStore) -> AsyncGenerator[AsyncClient, None]:
    """Yield an ``httpx.AsyncClient`` bound to the FastAPI app."""
    del catalogue_store
    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
